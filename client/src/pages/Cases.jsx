import React, { useEffect, useState } from 'react';
import { api, formatDate } from '../api.js';

const BLANK = { caseNumber: '', court: 'בית הדין הרבני האזורי', subject: '' };

export default function Cases() {
  const [cases, setCases] = useState(null);
  const [error, setError] = useState(null);
  const [draft, setDraft] = useState(BLANK);
  const [creating, setCreating] = useState(false);
  const [search, setSearch] = useState('');

  const load = () => api.listCases().then(setCases).catch((e) => setError(e.message));
  useEffect(() => {
    load();
  }, []);

  const create = async () => {
    if (!draft.caseNumber.trim()) return setError('נדרש מספר תיק');
    setCreating(true);
    setError(null);
    try {
      const record = await api.createCase(draft);
      window.location.hash = `#/case/${record.id}`;
    } catch (e) {
      setError(e.message);
      setCreating(false);
    }
  };

  const remove = async (id, number) => {
    if (!window.confirm(`למחוק את תיק ${number} על כל מסמכיו?`)) return;
    await api.deleteCase(id);
    load();
  };

  const set = (key) => (e) => setDraft((d) => ({ ...d, [key]: e.target.value }));

  const visible = (cases || []).filter((c) => {
    const q = search.trim();
    if (!q) return true;
    const hay = [c.caseNumber, c.subject, c.court, ...(c.parties || []).map((p) => p.name)]
      .filter(Boolean)
      .join(' ');
    return hay.includes(q);
  });

  return (
    <div className="page">
      <h1>תיקים</h1>

      <div className="card">
        <h2>פתיחת תיק</h2>
        <div className="form-grid">
          <label>
            מספר תיק
            <input value={draft.caseNumber} onChange={set('caseNumber')} placeholder="1413054/4" />
          </label>
          <label>
            בית הדין
            <input value={draft.court} onChange={set('court')} />
          </label>
          <label>
            נושא
            <input value={draft.subject} onChange={set('subject')} placeholder="גירושין / מזונות / כתובה…" />
          </label>
        </div>
        <p className="hint">
          התיק הוא הבסיס לכל השאר: מעלים אליו את מסמכי התיק, מפיקים תדריך, ומשייכים אליו את הדיונים.
          פרוטוקול שנבנה על תיק יודע מראש מי הצדדים ומי בהרכב.
        </p>
        <button className="btn btn-primary" disabled={creating} onClick={create}>
          {creating ? 'פותח…' : 'פתיחת תיק'}
        </button>
      </div>

      {error && <div className="card error-box">{error}</div>}

      {cases && cases.length > 3 && (
        <input
          className="search card-search"
          placeholder="חיפוש לפי מספר תיק, נושא או שם צד…"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
      )}

      {!cases && <div className="card">טוען…</div>}
      {cases && cases.length === 0 && (
        <div className="card empty">אין עדיין תיקים. פתחו תיק ראשון למעלה.</div>
      )}

      <div className="session-list">
        {visible.map((c) => (
          <div className="card session-card" key={c.id}>
            <div className="session-main">
              <a href={`#/case/${c.id}`} className="session-title">
                {c.caseNumber || 'תיק ללא מספר'}
                {c.subject && <span className="subject-tag"> · {c.subject}</span>}
              </a>
              <div className="session-sub">
                {(c.parties || []).map((p) => p.name).filter(Boolean).join(' נ׳ ') || c.court}
                {' · '}
                עודכן {formatDate(c.updatedAt)}
              </div>
            </div>
            <div className="session-side">
              <span className="badge badge-wait">{c.documentCount} מסמכים</span>
              <span className={`badge ${c.hasBrief ? 'badge-ok' : 'badge-wait'}`}>
                {c.hasBrief ? 'יש תדריך' : 'אין תדריך'}
              </span>
              <button className="btn btn-ghost btn-sm" onClick={() => remove(c.id, c.caseNumber)}>
                מחיקה
              </button>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
