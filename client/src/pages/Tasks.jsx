import React, { useEffect, useMemo, useState } from 'react';
import { api, formatDate } from '../api.js';

const BLANK = { title: '', owner: '', dueDate: '', caseNumber: '' };

/** מסווג משימה לפי מועדה — זה מה שקובע את הצבע ואת סדר הדחיפות. */
function urgency(task) {
  if (task.status === 'done') return { cls: 'done', label: 'בוצע' };
  if (!task.dueDate) return { cls: 'nodate', label: 'ללא מועד' };
  const today = new Date().toISOString().slice(0, 10);
  const inWeek = new Date(Date.now() + 7 * 864e5).toISOString().slice(0, 10);
  if (task.dueDate < today) return { cls: 'late', label: 'באיחור' };
  if (task.dueDate <= inWeek) return { cls: 'soon', label: 'השבוע' };
  return { cls: 'later', label: formatDate(task.dueDate) };
}

export default function Tasks() {
  const [tasks, setTasks] = useState(null);
  const [error, setError] = useState(null);
  const [filter, setFilter] = useState('open');
  const [draft, setDraft] = useState(BLANK);

  const load = () => api.listTasks().then(setTasks).catch((e) => setError(e.message));
  useEffect(() => {
    load();
  }, []);

  const toggle = async (task) => {
    await api.updateTask(task.id, { status: task.status === 'done' ? 'open' : 'done' });
    load();
  };

  const remove = async (task) => {
    if (!window.confirm('למחוק את המשימה?')) return;
    await api.deleteTask(task.id);
    load();
  };

  const add = async () => {
    if (!draft.title.trim()) return;
    await api.createTask({ ...draft, dueDate: draft.dueDate || null });
    setDraft(BLANK);
    load();
  };

  const visible = useMemo(
    () => (tasks || []).filter((t) => (filter === 'all' ? true : t.status === filter)),
    [tasks, filter]
  );

  const openCount = (tasks || []).filter((t) => t.status === 'open').length;
  const lateCount = (tasks || []).filter((t) => urgency(t).cls === 'late').length;

  const set = (key) => (e) => setDraft((d) => ({ ...d, [key]: e.target.value }));

  return (
    <div className="page">
      <h1>משימות</h1>
      <p className="hint page-intro">
        הוראות אופרטיביות שנאמרו בדיונים — מי צריך להגיש מה ועד מתי — נאספות לכאן אוטומטית
        בסיום עיבוד כל דיון. אפשר גם להוסיף ידנית.
      </p>

      {error && <div className="card error-box">{error}</div>}

      <div className="card">
        <div className="form-grid four">
          <label>
            משימה
            <input value={draft.title} onChange={set('title')} placeholder="הגשת סיכומים" />
          </label>
          <label>
            מי מבצע
            <input value={draft.owner} onChange={set('owner')} placeholder="ב״כ התובע" />
          </label>
          <label>
            עד מתי
            <input type="date" value={draft.dueDate} onChange={set('dueDate')} />
          </label>
          <label>
            תיק
            <input value={draft.caseNumber} onChange={set('caseNumber')} placeholder="1413054/4" />
          </label>
        </div>
        <button className="btn btn-primary" onClick={add}>+ הוספת משימה</button>
      </div>

      <div className="filters row">
        {[
          ['open', `פתוחות (${openCount})`],
          ['done', 'בוצעו'],
          ['all', 'הכול'],
        ].map(([value, label]) => (
          <button
            key={value}
            className={`btn btn-sm ${filter === value ? 'active' : ''}`}
            onClick={() => setFilter(value)}
          >
            {label}
          </button>
        ))}
        {lateCount > 0 && <span className="badge badge-err">{lateCount} באיחור</span>}
      </div>

      {!tasks && <div className="card">טוען…</div>}
      {tasks && visible.length === 0 && <div className="card empty">אין משימות להצגה.</div>}

      <div className="session-list">
        {visible.map((t) => {
          const u = urgency(t);
          return (
            <div className={`card task-card ${u.cls}`} key={t.id}>
              <label className="task-check">
                <input type="checkbox" checked={t.status === 'done'} onChange={() => toggle(t)} />
              </label>
              <div className="task-main">
                <div className={`task-title ${t.status === 'done' ? 'struck' : ''}`}>{t.title}</div>
                <div className="session-sub">
                  {t.owner && <>{t.owner} · </>}
                  {t.caseNumber && (
                    <>
                      {t.caseId ? <a href={`#/case/${t.caseId}`}>תיק {t.caseNumber}</a> : `תיק ${t.caseNumber}`}
                      {' · '}
                    </>
                  )}
                  {t.dueText || (t.dueDate ? formatDate(t.dueDate) : 'ללא מועד')}
                  {t.sessionId && (
                    <>
                      {' · '}
                      <a href={`#/session/${t.sessionId}`}>לפרוטוקול</a>
                    </>
                  )}
                </div>
                {t.quote && <div className="task-quote">״{t.quote}״</div>}
              </div>
              <div className="session-side">
                <span className={`badge badge-${u.cls}`}>{u.label}</span>
                <button className="btn btn-ghost btn-sm" onClick={() => remove(t)}>מחיקה</button>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
