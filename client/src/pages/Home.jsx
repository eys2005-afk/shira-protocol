import React, { useEffect, useState } from 'react';
import { api } from '../api.js';

const STATUS_LABELS = {
  uploaded: { text: 'ממתין לעיבוד', cls: 'badge-wait' },
  transcribing: { text: 'מתמלל…', cls: 'badge-work' },
  refining: { text: 'מלטש פרוטוקול…', cls: 'badge-work' },
  ready: { text: 'מוכן לביקורת', cls: 'badge-ok' },
  error: { text: 'שגיאה', cls: 'badge-err' },
};

export default function Home() {
  const [sessions, setSessions] = useState(null);
  const [error, setError] = useState(null);

  const load = () => api.listSessions().then(setSessions).catch((e) => setError(e.message));

  useEffect(() => {
    load();
    const t = setInterval(load, 5000);
    return () => clearInterval(t);
  }, []);

  const remove = async (id) => {
    if (!window.confirm('למחוק את הדיון וההקלטה לצמיתות?')) return;
    await api.deleteSession(id);
    load();
  };

  if (error) return <div className="card error-box">שגיאה: {error}</div>;
  if (!sessions) return <div className="card">טוען…</div>;

  return (
    <div className="page">
      <h1>הדיונים שלי</h1>
      {sessions.length === 0 && (
        <div className="card empty">
          <p>אין עדיין דיונים.</p>
          <a href="#/new" className="btn btn-primary">התחלת דיון חדש — הקלטה או העלאת קובץ</a>
        </div>
      )}
      <div className="session-list">
        {sessions.map((s) => {
          const st = STATUS_LABELS[s.status] || STATUS_LABELS.uploaded;
          const reviewed = s.segmentCount
            ? Math.round((s.reviewedCount / s.segmentCount) * 100)
            : 0;
          return (
            <div className="card session-card" key={s.id}>
              <div className="session-main">
                <a href={`#/session/${s.id}`} className="session-title">
                  {s.meta.title || s.meta.caseNumber || 'דיון ללא כותרת'}
                </a>
                <div className="session-sub">
                  {s.meta.caseNumber && (
                    <span>
                      {s.meta.caseId ? (
                        <a href={`#/case/${s.meta.caseId}`}>תיק {s.meta.caseNumber}</a>
                      ) : (
                        <>תיק {s.meta.caseNumber}</>
                      )}
                      {' · '}
                    </span>
                  )}
                  {new Date(s.createdAt).toLocaleString('he-IL')}
                  {s.durationSeconds > 0 && <> · {Math.round(s.durationSeconds / 60)} דק׳</>}
                </div>
              </div>
              <div className="session-side">
                <span className={`badge ${st.cls}`}>{st.text}</span>
                {s.hasDecision && <span className="badge badge-ok">טיוטת החלטה</span>}
                {s.status === 'ready' && s.segmentCount > 0 && (
                  <span className="review-progress">בוקר {reviewed}%</span>
                )}
                <button className="btn btn-ghost btn-sm" onClick={() => remove(s.id)}>
                  מחיקה
                </button>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
