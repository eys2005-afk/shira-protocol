import React, { useCallback, useEffect, useRef, useState } from 'react';
import { api, formatDate } from '../api.js';

const CATEGORY_LABELS = {
  claim: 'כתב תביעה',
  defense: 'כתב הגנה',
  decision: 'החלטה / פס״ד',
  agreement: 'הסכם',
  protocol: 'פרוטוקול קודם',
  report: 'תסקיר / חוו״ד',
  motion: 'בקשה',
  summation: 'סיכומים',
  other: 'אחר',
};

const PARTY_ROLES = ['התובע', 'התובעת', 'הנתבע', 'הנתבעת', 'המבקש', 'המבקשת', 'המשיב', 'המשיבה', 'הבעל', 'האישה'];
const PANEL_ROLES = ['אב בית הדין', 'דיין'];

export default function CasePage({ id }) {
  const [record, setRecord] = useState(null);
  const [error, setError] = useState(null);
  const [notice, setNotice] = useState(null);
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [briefing, setBriefing] = useState(false);
  const [preview, setPreview] = useState(null);
  const fileInput = useRef(null);
  const saveTimer = useRef(null);
  const recordRef = useRef(null);
  recordRef.current = record;

  const load = useCallback(
    () => api.getCase(id).then(setRecord).catch((e) => setError(e.message)),
    [id]
  );
  useEffect(() => {
    load();
  }, [load]);

  const scheduleSave = useCallback(() => {
    clearTimeout(saveTimer.current);
    saveTimer.current = setTimeout(async () => {
      const c = recordRef.current;
      if (!c) return;
      setSaving(true);
      try {
        await api.updateCase(c.id, {
          caseNumber: c.caseNumber,
          court: c.court,
          subject: c.subject,
          status: c.status,
          notes: c.notes,
          parties: c.parties,
          panel: c.panel,
        });
      } catch (e) {
        setError('שמירה נכשלה: ' + e.message);
      } finally {
        setSaving(false);
      }
    }, 1000);
  }, []);

  const mutate = useCallback(
    (fn) => {
      setRecord((c) => fn(structuredClone(c)));
      scheduleSave();
    },
    [scheduleSave]
  );

  const set = (key) => (e) => mutate((c) => ({ ...c, [key]: e.target.value }));

  const upload = async (files) => {
    if (!files?.length) return;
    setUploading(true);
    setError(null);
    setNotice(null);
    try {
      const fd = new FormData();
      for (const f of files) fd.append('files', f);
      const result = await api.uploadDocuments(id, fd);
      const messages = [`נוספו ${result.added.length} מסמכים`];
      if (result.rejected.length) {
        messages.push(`${result.rejected.length} נדחו: ` + result.rejected.map((r) => `${r.name} (${r.reason})`).join('; '));
      }
      setNotice(messages.join('. '));
      await load();
      setPreview(null);
    } catch (e) {
      setError(e.message);
    } finally {
      setUploading(false);
      if (fileInput.current) fileInput.current.value = '';
    }
  };

  const removeDoc = async (docId, name) => {
    if (!window.confirm(`למחוק את "${name}"?`)) return;
    await api.deleteDocument(id, docId);
    load();
    setPreview(null);
  };

  const showPreview = async () => {
    setError(null);
    try {
      setPreview(await api.briefPreview(id));
    } catch (e) {
      setError(e.message);
    }
  };

  const makeBrief = async () => {
    setBriefing(true);
    setError(null);
    setNotice(null);
    try {
      await api.generateBrief(id);
      await load();
      setNotice('התדריך הופק.');
    } catch (e) {
      setError(e.message);
    } finally {
      setBriefing(false);
    }
  };

  if (error && !record) return <div className="card error-box">שגיאה: {error}</div>;
  if (!record) return <div className="card">טוען…</div>;

  const brief = record.brief;

  return (
    <div className="page">
      <div className="editor-header card">
        <div>
          <h1>
            תיק {record.caseNumber || '—'}
            {record.subject && <span className="subject-tag"> · {record.subject}</span>}
          </h1>
          <div className="session-sub">
            {record.court}
            {' · '}
            {record.documents.length} מסמכים · {record.sessions?.length || 0} דיונים
            {saving && <span className="saving"> · שומר…</span>}
          </div>
        </div>
        <div className="editor-actions">
          <a className="btn" href={api.briefUrl(id)}>⬇ תדריך (Word)</a>
        </div>
      </div>

      {error && <div className="card error-box">{error}</div>}
      {notice && <div className="card notice-box">{notice}</div>}

      <div className="case-body">
        <div>
          {/* ── מסמכי התיק ── */}
          <div className="card">
            <h2>מסמכי התיק</h2>
            <p className="hint">
              PDF, Word או טקסט. המערכת מחלצת את הטקסט, מתקנת עברית שנשלפה הפוך, ומסננת מסמכים
              טכניים (אישורי מסירה, אגרות, ייפויי כוח) שאין להם ערך לדיון.
            </p>
            <input
              ref={fileInput}
              type="file"
              multiple
              accept=".pdf,.docx,.doc,.txt"
              disabled={uploading}
              onChange={(e) => upload(Array.from(e.target.files || []))}
            />
            {uploading && <p className="hint saving">מחלץ טקסט…</p>}

            {record.documents.length === 0 && <div className="empty">אין עדיין מסמכים.</div>}
            {record.documents.length > 0 && (
              <table className="doc-table">
                <thead>
                  <tr>
                    <th>מסמך</th>
                    <th>סוג</th>
                    <th>תווים</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {[...record.documents]
                    .sort((a, b) => a.priority - b.priority)
                    .map((d) => (
                      <tr key={d.id}>
                        <td>
                          {d.name}
                          {d.rtlFixed && <span className="chip" title="עברית הפוכה תוקנה">↔ תוקן</span>}
                        </td>
                        <td>{CATEGORY_LABELS[d.category] || d.category}</td>
                        <td className="num">{d.chars?.toLocaleString('he-IL')}</td>
                        <td>
                          <button className="btn btn-ghost btn-sm" onClick={() => removeDoc(d.id, d.name)}>
                            מחיקה
                          </button>
                        </td>
                      </tr>
                    ))}
                </tbody>
              </table>
            )}
          </div>

          {/* ── תדריך התיק ── */}
          <div className="card">
            <h2>תדריך התיק</h2>
            <p className="hint">
              קריאה של מסמכי התיק והפיכתם לתקציר קצר. התדריך נשלח כהקשר לליטוש הפרוטוקול, להכנת
              החלטות ולחילוץ משימות — זה מה שהופך את הפרוטוקול לבנוי על התיק.
            </p>

            <div className="btn-row">
              <button className="btn" onClick={showPreview}>מה ייכנס לתדריך?</button>
              <button className="btn btn-primary" disabled={briefing || !record.documents.length} onClick={makeBrief}>
                {briefing ? 'קורא מסמכים…' : brief ? 'הפקה מחדש' : 'הפקת תדריך'}
              </button>
            </div>

            {preview && (
              <div className="preview-box">
                <div>
                  <strong>ייכנסו ({preview.included.length}):</strong>{' '}
                  {preview.included.map((d) => d.name).join(', ') || '—'}
                </div>
                {preview.skipped.length > 0 && (
                  <div className="muted">
                    <strong>לא ייכנסו:</strong>{' '}
                    {preview.skipped.map((s) => `${s.name} — ${s.reason}`).join('; ')}
                  </div>
                )}
                <div className="muted">כ־{preview.estimateTokens.toLocaleString('he-IL')} טוקנים של חומר גלם.</div>
              </div>
            )}

            {brief?.stale && (
              <div className="warn-box inline">
                נוספו או נמחקו מסמכים מאז שהתדריך הופק. כדאי להפיק מחדש.
              </div>
            )}

            {brief ? (
              <>
                <div className="session-sub">
                  הופק {formatDate(brief.generatedAt)} · {brief.model} ·{' '}
                  {brief.documentsUsed.length} מסמכים
                </div>
                <pre className="brief-text">{brief.text}</pre>
                {brief.skipped?.length > 0 && (
                  <details>
                    <summary className="hint">מסמכים שלא נכללו ({brief.skipped.length})</summary>
                    <ul className="hint">
                      {brief.skipped.map((s, i) => (
                        <li key={i}>{s.name} — {s.reason}</li>
                      ))}
                    </ul>
                  </details>
                )}
              </>
            ) : (
              <div className="empty">טרם הופק תדריך.</div>
            )}
          </div>

          {/* ── דיונים בתיק ── */}
          <div className="card">
            <h2>דיונים בתיק</h2>
            {(!record.sessions || record.sessions.length === 0) && (
              <div className="empty">
                <p>אין עדיין דיונים מוקלטים בתיק.</p>
                <a className="btn btn-primary" href="#/new">הקלטת דיון בתיק זה</a>
              </div>
            )}
            {record.sessions?.map((s) => (
              <div className="row-item" key={s.id}>
                <a href={`#/session/${s.id}`} className="session-title">
                  {s.meta.title || s.meta.hearingType || 'דיון'} · {formatDate(s.meta.date)}
                </a>
                <span className="session-spacer" />
                <span className="badge badge-wait">{s.segmentCount} מקטעים</span>
                {s.hasDecision && <span className="badge badge-ok">יש טיוטת החלטה</span>}
              </div>
            ))}
          </div>
        </div>

        {/* ── עמודת פרטי התיק ── */}
        <aside className="case-side">
          <div className="card">
            <h2>פרטי התיק</h2>
            <label className="stacked">
              מספר תיק
              <input value={record.caseNumber} onChange={set('caseNumber')} />
            </label>
            <label className="stacked">
              בית הדין
              <input value={record.court} onChange={set('court')} />
            </label>
            <label className="stacked">
              נושא
              <input value={record.subject} onChange={set('subject')} />
            </label>
            <label className="stacked">
              סטטוס
              <input value={record.status} onChange={set('status')} />
            </label>
            <label className="stacked">
              הערות
              <textarea rows={3} value={record.notes} onChange={set('notes')} />
            </label>
          </div>

          <PeopleEditor
            title="הצדדים"
            roles={PARTY_ROLES}
            withCounsel
            people={record.parties}
            onChange={(next) => mutate((c) => ({ ...c, parties: next }))}
          />
          <PeopleEditor
            title="ההרכב"
            roles={PANEL_ROLES}
            people={record.panel}
            onChange={(next) => mutate((c) => ({ ...c, panel: next }))}
          />
        </aside>
      </div>
    </div>
  );
}

function PeopleEditor({ title, roles, people, onChange, withCounsel = false }) {
  const update = (i, key, value) => {
    const next = people.map((p, idx) => (idx === i ? { ...p, [key]: value } : p));
    onChange(next);
  };
  return (
    <div className="card">
      <h2>{title}</h2>
      {people.map((p, i) => (
        <div className="person-row" key={i}>
          <select value={p.role || ''} onChange={(e) => update(i, 'role', e.target.value)}>
            <option value="">— תפקיד —</option>
            {roles.map((r) => (
              <option key={r} value={r}>{r}</option>
            ))}
          </select>
          <input placeholder="שם" value={p.name || ''} onChange={(e) => update(i, 'name', e.target.value)} />
          {withCounsel && (
            <input
              placeholder="ב״כ"
              value={p.counsel || ''}
              onChange={(e) => update(i, 'counsel', e.target.value)}
            />
          )}
          <button className="btn btn-ghost btn-sm" onClick={() => onChange(people.filter((_, idx) => idx !== i))}>
            ✕
          </button>
        </div>
      ))}
      <button className="btn btn-sm" onClick={() => onChange([...people, { role: '', name: '' }])}>
        + הוספה
      </button>
      <p className="hint">מה שמוזן כאן נשלח למערכת בזיהוי הדוברים — ולכן משפר את דיוק הפרוטוקול.</p>
    </div>
  );
}
