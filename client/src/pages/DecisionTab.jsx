import React, { useEffect, useState } from 'react';
import { api, formatDate } from '../api.js';

/** מסמן את המקומות שהמודל השאיר להכרעה או להשלמה, כדי שלא ייבלעו בטקסט. */
function markGaps(text) {
  return String(text || '')
    .split(/(\[(?:להכרעת בית הדין|חסר)[^\]]*\])/g)
    .map((part, i) =>
      part.startsWith('[להכרעת') || part.startsWith('[חסר') ? (
        <mark key={i} className="gap">{part}</mark>
      ) : (
        <React.Fragment key={i}>{part}</React.Fragment>
      )
    );
}

export default function DecisionTab({ session, onChange }) {
  const [kinds, setKinds] = useState([]);
  const [kind, setKind] = useState('decision');
  const [instructions, setInstructions] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(null); // 'draft' | 'revise' | 'save'
  const [error, setError] = useState(null);
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState('');

  useEffect(() => {
    api.health().then((h) => setKinds(h.decisionKinds || [])).catch(() => {});
  }, []);

  useEffect(() => {
    setText(session.decision?.text || '');
    setEditing(false);
  }, [session.decision?.generatedAt, session.decision?.revisedAt]);

  const draft = session.decision;

  const run = async (label, fn) => {
    setBusy(label);
    setError(null);
    try {
      onChange(await fn());
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(null);
    }
  };

  const saveEdits = () =>
    run('save', async () => {
      await api.updateSession(session.id, { decision: { ...draft, text } });
      setEditing(false);
      return { ...draft, text };
    });

  const unreviewed = session.segments.filter((s) => !s.reviewed).length;

  return (
    <div className="card">
      <h2>הכנת החלטה</h2>
      <p className="hint">
        טיוטה שנבנית מהפרוטוקול ומתדריך התיק. אין בה הכרעה: כל מקום שדורש שיקול דעת שיפוטי
        מסומן <mark className="gap">[להכרעת בית הדין]</mark>, וכל פרט חסר מסומן{' '}
        <mark className="gap">[חסר]</mark>.
      </p>

      {unreviewed > 0 && (
        <div className="warn-box inline">
          {unreviewed} מקטעים בפרוטוקול טרם בוקרו. טיוטה שמבוססת על תמלול שלא בוקר עלולה
          לשקף שגיאות תמלול כעובדות.
        </div>
      )}

      <div className="form-grid">
        <label>
          סוג המסמך
          <select value={kind} onChange={(e) => setKind(e.target.value)}>
            {kinds.map((k) => (
              <option key={k.id} value={k.id}>{k.label}</option>
            ))}
          </select>
        </label>
        <label>
          הנחיות (רשות)
          <input
            value={instructions}
            onChange={(e) => setInstructions(e.target.value)}
            placeholder="למשל: להתמקד בשאלת הסמכות בלבד"
          />
        </label>
      </div>

      <div className="btn-row">
        <button
          className="btn btn-primary"
          disabled={busy !== null}
          onClick={() => run('draft', () => api.draftDecision(session.id, { kind, instructions }))}
        >
          {busy === 'draft' ? 'מנסח…' : draft ? 'ניסוח טיוטה חדשה' : 'הכנת טיוטה'}
        </button>
        {draft && <a className="btn" href={api.decisionUrl(session.id)}>⬇ ייצוא (Word)</a>}
      </div>

      {error && <div className="error-box inline">{error}</div>}

      {draft && (
        <>
          <div className="session-sub draft-meta">
            {draft.kindLabel} · הופק {formatDate(draft.generatedAt)}
            {draft.revisedAt && <> · נערך {formatDate(draft.revisedAt)}</>}
            {' · '}
            {draft.model}
          </div>

          {editing ? (
            <>
              <textarea
                className="draft-editor"
                dir="rtl"
                rows={26}
                value={text}
                onChange={(e) => setText(e.target.value)}
              />
              <div className="btn-row">
                <button className="btn btn-primary" disabled={busy !== null} onClick={saveEdits}>
                  {busy === 'save' ? 'שומר…' : 'שמירת העריכה'}
                </button>
                <button className="btn btn-ghost" onClick={() => { setText(draft.text); setEditing(false); }}>
                  ביטול
                </button>
              </div>
            </>
          ) : (
            <>
              <div className="draft-text">{markGaps(draft.text)}</div>
              <button className="btn" onClick={() => setEditing(true)}>✎ עריכה ידנית</button>
            </>
          )}

          <h2 className="spaced">שינוי לפי הערה</h2>
          <p className="hint">
            הערה חופשית — המערכת תשנה רק את מה שההערה מבקשת ותשאיר את שאר הנוסח כלשונו.
          </p>
          <div className="btn-row">
            <input
              className="grow"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="למשל: להוסיף סעיף על הוצאות משפט"
            />
            <button
              className="btn"
              disabled={busy !== null || !note.trim()}
              onClick={() =>
                run('revise', async () => {
                  const result = await api.reviseDecision(session.id, note);
                  setNote('');
                  return result;
                })
              }
            >
              {busy === 'revise' ? 'משנה…' : 'שינוי'}
            </button>
          </div>
        </>
      )}
    </div>
  );
}
