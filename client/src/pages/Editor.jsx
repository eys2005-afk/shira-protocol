import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { api, money, formatDate } from '../api.js';
import DecisionTab from './DecisionTab.jsx';
import SessionTasks from './SessionTasks.jsx';

const ROLE_PRESETS = [
  'אב בית הדין',
  'דיין',
  'הבעל',
  'האישה',
  'ב״כ הבעל',
  'ב״כ האישה',
  'טוען רבני',
  'עו״ד',
  'עד',
  'מזכיר בית הדין',
];

function formatTime(sec) {
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${m}:${String(s).padStart(2, '0')}`;
}

export default function Editor({ id }) {
  const [session, setSession] = useState(null);
  const [error, setError] = useState(null);
  const [activeSeg, setActiveSeg] = useState(null);
  const [saving, setSaving] = useState(false);
  const [filter, setFilter] = useState('all'); // all | uncertain | unreviewed
  const [search, setSearch] = useState('');
  const [tab, setTab] = useState('protocol'); // protocol | decision | tasks

  const audioRef = useRef(null);
  const saveTimer = useRef(null);
  const sessionRef = useRef(null);
  sessionRef.current = session;

  // טעינה + פולינג בזמן עיבוד
  useEffect(() => {
    let stopped = false;
    const load = async () => {
      try {
        const s = await api.getSession(id);
        if (stopped) return;
        setSession((prev) => {
          // לא לדרוס עריכות מקומיות אחרי שהדיון מוכן
          if (prev && prev.status === 'ready' && s.status === 'ready') return prev;
          return s;
        });
        if (s.status !== 'ready' && s.status !== 'error') setTimeout(load, 3000);
      } catch (e) {
        if (!stopped) setError(e.message);
      }
    };
    load();
    return () => {
      stopped = true;
    };
  }, [id]);

  // שמירה אוטומטית עם דחיית כתיבה
  const scheduleSave = useCallback(() => {
    clearTimeout(saveTimer.current);
    saveTimer.current = setTimeout(async () => {
      const s = sessionRef.current;
      if (!s) return;
      setSaving(true);
      try {
        await api.updateSession(s.id, { meta: s.meta, speakers: s.speakers, segments: s.segments });
      } catch (e) {
        setError('שמירה נכשלה: ' + e.message);
      } finally {
        setSaving(false);
      }
    }, 1200);
  }, []);

  const mutate = useCallback(
    (fn) => {
      setSession((s) => {
        const next = fn(structuredClone(s));
        return next;
      });
      scheduleSave();
    },
    [scheduleSave]
  );

  // סנכרון סימון המקטע הפעיל עם הנגן
  useEffect(() => {
    const audio = audioRef.current;
    if (!audio) return;
    const onTime = () => {
      const s = sessionRef.current;
      if (!s) return;
      const t = audio.currentTime;
      const seg = s.segments.find((x) => t >= x.start && t < x.end + 0.3);
      if (seg) setActiveSeg(seg.id);
    };
    audio.addEventListener('timeupdate', onTime);
    return () => audio.removeEventListener('timeupdate', onTime);
  }, [session?.status]);

  // קיצורי מקלדת: Ctrl+Space ניגון/השהיה, Ctrl+חיצים דילוג 3ש׳
  useEffect(() => {
    const onKey = (e) => {
      const audio = audioRef.current;
      if (!audio || !e.ctrlKey) return;
      if (e.code === 'Space') {
        e.preventDefault();
        audio.paused ? audio.play() : audio.pause();
      } else if (e.code === 'ArrowLeft') {
        e.preventDefault();
        audio.currentTime += 3;
      } else if (e.code === 'ArrowRight') {
        e.preventDefault();
        audio.currentTime = Math.max(0, audio.currentTime - 3);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const playSegment = (seg) => {
    const audio = audioRef.current;
    if (!audio) return;
    audio.currentTime = seg.start;
    audio.play();
    setActiveSeg(seg.id);
  };

  const visibleSegments = useMemo(() => {
    if (!session) return [];
    let segs = session.segments;
    if (filter === 'uncertain') segs = segs.filter((s) => s.uncertain || s.text.includes('[לא ברור'));
    if (filter === 'unreviewed') segs = segs.filter((s) => !s.reviewed);
    if (search.trim()) segs = segs.filter((s) => s.text.includes(search.trim()));
    return segs;
  }, [session, filter, search]);

  if (error && !session) return <div className="card error-box">שגיאה: {error}</div>;
  if (!session) return <div className="card">טוען…</div>;

  if (session.status === 'error') {
    return (
      <div className="page">
        <div className="card error-box">
          <h2>העיבוד נכשל</h2>
          <p>{session.error}</p>
          <button className="btn btn-primary" onClick={() => api.reprocess(id).then(() => window.location.reload())}>
            ניסיון חוזר
          </button>
        </div>
      </div>
    );
  }

  if (session.status !== 'ready') {
    const stage =
      session.status === 'transcribing'
        ? 'מתמלל ומפריד דוברים…'
        : session.refineProgress
          ? `מלטש פרוטוקול… (${session.refineProgress.done}/${session.refineProgress.total} מקטעים)`
          : 'מלטש פרוטוקול…';
    return (
      <div className="page">
        <div className="card processing">
          <div className="spinner" />
          <h2>{stage}</h2>
          <p>אפשר לסגור את הדף ולחזור מאוחר יותר — העיבוד ממשיך בשרת.</p>
        </div>
      </div>
    );
  }

  const total = session.segments.length;
  const reviewed = session.segments.filter((s) => s.reviewed).length;
  const uncertainCount = session.segments.filter((s) => s.uncertain || s.text.includes('[לא ברור')).length;

  return (
    <div className="page editor-page">
      <div className="editor-header card">
        <div>
          <h1>{session.meta.title || session.meta.caseNumber || 'דיון'}</h1>
          <div className="session-sub">
            {session.meta.caseId ? (
              <>
                <a href={`#/case/${session.meta.caseId}`}>תיק {session.meta.caseNumber || ''}</a>
                {' · '}
              </>
            ) : (
              session.meta.caseNumber && <>תיק {session.meta.caseNumber} · </>
            )}
            {formatDate(session.meta.date)} · {total} מקטעים · בוקרו {reviewed} (
            {total ? Math.round((reviewed / total) * 100) : 0}%)
            {uncertainCount > 0 && <span className="uncertain-note"> · ⚠️ {uncertainCount} דורשים האזנה</span>}
            {session.cost?.cost > 0 && <> · עלות {money(session.cost.cost)}</>}
            {saving && <span className="saving"> · שומר…</span>}
          </div>
          {!session.usedCaseContext && (
            <div className="session-sub muted">
              הדיון לא שויך לתיק — שיוך הדוברים נעשה מתוך תוכן הדברים בלבד.
            </div>
          )}
        </div>
        <div className="editor-actions">
          <a className="btn btn-primary" href={api.exportUrl(id)}>⬇ ייצוא פרוטוקול (Word)</a>
        </div>
      </div>

      <div className="tabs">
        {[
          ['protocol', 'פרוטוקול'],
          ['decision', session.decision ? 'החלטה ✓' : 'החלטה'],
          ['tasks', 'משימות'],
        ].map(([value, label]) => (
          <button
            key={value}
            className={`tab ${tab === value ? 'active' : ''}`}
            onClick={() => setTab(value)}
          >
            {label}
          </button>
        ))}
      </div>

      {tab === 'decision' && (
        <DecisionTab session={session} onChange={(decision) => setSession((s) => ({ ...s, decision }))} />
      )}
      {tab === 'tasks' && <SessionTasks sessionId={id} />}

      <div className="card audio-bar" hidden={tab !== 'protocol'}>
        <audio ref={audioRef} controls src={api.audioUrl(id)} preload="metadata" />
        <div className="speed-controls">
          {[0.75, 1, 1.25, 1.5, 2].map((r) => (
            <button key={r} className="btn btn-sm" onClick={() => (audioRef.current.playbackRate = r)}>
              ×{r}
            </button>
          ))}
        </div>
        <span className="hint">Ctrl+רווח: ניגון/השהיה · Ctrl+חיצים: דילוג 3ש׳</span>
      </div>

      <div className="editor-body" hidden={tab !== 'protocol'}>
        <aside className="speakers-panel card">
          <h2>דוברים</h2>
          {Object.entries(session.speakers).map(([spkId, sp]) => (
            <div className="speaker-row" key={spkId}>
              <span className={`speaker-dot ${spkId}`} />
              <input
                value={sp.name}
                onChange={(e) =>
                  mutate((s) => {
                    s.speakers[spkId].name = e.target.value;
                    return s;
                  })
                }
              />
              <select
                value={sp.role}
                onChange={(e) =>
                  mutate((s) => {
                    s.speakers[spkId].role = e.target.value;
                    return s;
                  })
                }
              >
                <option value="">— תפקיד —</option>
                {ROLE_PRESETS.map((r) => (
                  <option key={r} value={r}>
                    {r}
                  </option>
                ))}
              </select>
            </div>
          ))}
          <p className="hint">שינוי שם מתעדכן בכל המקטעים ובייצוא.</p>

          <h2>סינון</h2>
          <div className="filters">
            <button className={`btn btn-sm ${filter === 'all' ? 'active' : ''}`} onClick={() => setFilter('all')}>
              הכול ({total})
            </button>
            <button
              className={`btn btn-sm ${filter === 'uncertain' ? 'active' : ''}`}
              onClick={() => setFilter('uncertain')}
            >
              ⚠️ לא ברור ({uncertainCount})
            </button>
            <button
              className={`btn btn-sm ${filter === 'unreviewed' ? 'active' : ''}`}
              onClick={() => setFilter('unreviewed')}
            >
              טרם בוקר ({total - reviewed})
            </button>
          </div>
          <input
            className="search"
            placeholder="חיפוש בטקסט…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </aside>

        <div className="segments">
          {visibleSegments.map((seg) => {
            const sp = session.speakers[seg.speaker] || {};
            return (
              <div
                key={seg.id}
                className={[
                  'segment card',
                  activeSeg === seg.id ? 'active' : '',
                  seg.reviewed ? 'reviewed' : '',
                  seg.uncertain || seg.text.includes('[לא ברור') ? 'uncertain' : '',
                ].join(' ')}
              >
                <div className="segment-head">
                  <button className="btn btn-sm btn-play" onClick={() => playSegment(seg)} title="ניגון מקטע">
                    ▶ {formatTime(seg.start)}
                  </button>
                  <select
                    className="segment-speaker"
                    value={seg.speaker}
                    onChange={(e) =>
                      mutate((s) => {
                        const target = s.segments.find((x) => x.id === seg.id);
                        if (!e.target.value) return s;
                        if (e.target.value === '__new__') {
                          const newId = 'speaker_' + Object.keys(s.speakers).length;
                          s.speakers[newId] = { name: 'דובר חדש', role: '' };
                          target.speaker = newId;
                        } else {
                          target.speaker = e.target.value;
                        }
                        return s;
                      })
                    }
                  >
                    {Object.entries(session.speakers).map(([spkId, x]) => (
                      <option key={spkId} value={spkId}>
                        {x.name}
                      </option>
                    ))}
                    <option value="__new__">+ דובר חדש…</option>
                  </select>
                  <span className="segment-spacer" />
                  <button
                    className="btn btn-sm btn-ghost"
                    title="מיזוג עם המקטע הקודם (התפרצות שפוצלה בטעות)"
                    onClick={() =>
                      mutate((s) => {
                        const idx = s.segments.findIndex((x) => x.id === seg.id);
                        if (idx <= 0) return s;
                        const prev = s.segments[idx - 1];
                        prev.text = (prev.text + ' ' + s.segments[idx].text).trim();
                        prev.end = s.segments[idx].end;
                        prev.uncertain = prev.uncertain || s.segments[idx].uncertain;
                        s.segments.splice(idx, 1);
                        return s;
                      })
                    }
                  >
                    ⤴ מיזוג למעלה
                  </button>
                  <label className="reviewed-toggle">
                    <input
                      type="checkbox"
                      checked={seg.reviewed}
                      onChange={(e) =>
                        mutate((s) => {
                          s.segments.find((x) => x.id === seg.id).reviewed = e.target.checked;
                          return s;
                        })
                      }
                    />
                    בוקר
                  </label>
                </div>
                <textarea
                  dir="rtl"
                  value={seg.text}
                  rows={Math.max(1, Math.ceil(seg.text.length / 80))}
                  onChange={(e) =>
                    mutate((s) => {
                      s.segments.find((x) => x.id === seg.id).text = e.target.value;
                      return s;
                    })
                  }
                />
              </div>
            );
          })}
          {visibleSegments.length === 0 && <div className="card empty">אין מקטעים תואמים לסינון.</div>}
        </div>
      </div>
    </div>
  );
}
