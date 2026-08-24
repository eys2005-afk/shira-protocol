import React, { useEffect, useState } from 'react';
import { api, formatDate } from '../api.js';

export default function SessionTasks({ sessionId }) {
  const [tasks, setTasks] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);

  const load = () =>
    api.listTasks({ sessionId }).then(setTasks).catch((e) => setError(e.message));
  useEffect(() => {
    load();
  }, [sessionId]);

  const extract = async () => {
    setBusy(true);
    setError(null);
    try {
      await api.extractTasks(sessionId);
      await load();
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };

  const toggle = async (task) => {
    await api.updateTask(task.id, { status: task.status === 'done' ? 'open' : 'done' });
    load();
  };

  return (
    <div className="card">
      <h2>משימות מהדיון</h2>
      <p className="hint">
        הוראות אופרטיביות שנאמרו בדיון. הן נאספות אוטומטית בסיום העיבוד; הרצה חוזרת אחרי
        תיקוני הקלדן מעדכנת את הרשימה, ומשימות שכבר סומנו כבוצעו נשמרות.
      </p>

      <div className="btn-row">
        <button className="btn" disabled={busy} onClick={extract}>
          {busy ? 'קורא את הפרוטוקול…' : 'חילוץ משימות מחדש'}
        </button>
        <a className="btn btn-ghost" href="#/tasks">כל המשימות →</a>
      </div>

      {error && <div className="error-box inline">{error}</div>}
      {!tasks && <div className="hint">טוען…</div>}
      {tasks && tasks.length === 0 && (
        <div className="empty">לא נמצאו משימות בדיון זה.</div>
      )}

      {tasks?.map((t) => (
        <div className="row-item task-inline" key={t.id}>
          <input type="checkbox" checked={t.status === 'done'} onChange={() => toggle(t)} />
          <div className="task-main">
            <div className={t.status === 'done' ? 'struck' : ''}>{t.title}</div>
            <div className="session-sub">
              {t.owner && <>{t.owner} · </>}
              {t.dueText || (t.dueDate ? formatDate(t.dueDate) : 'ללא מועד')}
            </div>
            {t.quote && <div className="task-quote">״{t.quote}״</div>}
          </div>
        </div>
      ))}
    </div>
  );
}
