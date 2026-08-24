import React, { useEffect, useRef, useState } from 'react';
import { api } from '../api.js';

function formatTimer(sec) {
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = sec % 60;
  const pad = (n) => String(n).padStart(2, '0');
  return h > 0 ? `${h}:${pad(m)}:${pad(s)}` : `${m}:${pad(s)}`;
}

export default function NewSession() {
  const [meta, setMeta] = useState({
    title: '',
    caseId: '',
    caseNumber: '',
    court: 'בית הדין הרבני האזורי',
    hearingType: '',
    judges: '',
    present: '',
    date: new Date().toISOString().slice(0, 10),
    numSpeakers: '',
  });
  const [cases, setCases] = useState([]);
  const [file, setFile] = useState(null);
  const [recording, setRecording] = useState(false);
  const [paused, setPaused] = useState(false);
  const [seconds, setSeconds] = useState(0);
  const [recordedBlob, setRecordedBlob] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [providers, setProviders] = useState(null);

  const recorderRef = useRef(null);
  const chunksRef = useRef([]);
  const timerRef = useRef(null);

  useEffect(() => {
    api.health().then(setProviders).catch(() => {});
    api.listCases().then(setCases).catch(() => {});
    return () => stopTimer();
  }, []);

  const set = (key) => (e) => setMeta((m) => ({ ...m, [key]: e.target.value }));

  // בחירת תיק ממלאת את פרטי הכותרת מהתיק — ומחברת את הדיון למסמכים
  // ולתדריך, שהם מה שמשפר את שיוך הדוברים.
  const pickCase = (e) => {
    const caseId = e.target.value;
    const record = cases.find((c) => c.id === caseId);
    setMeta((m) => ({
      ...m,
      caseId,
      caseNumber: record ? record.caseNumber : m.caseNumber,
      court: record?.court || m.court,
      hearingType: m.hearingType || record?.subject || '',
    }));
  };

  const selectedCase = cases.find((c) => c.id === meta.caseId);

  const startTimer = () => {
    stopTimer();
    timerRef.current = setInterval(() => setSeconds((s) => s + 1), 1000);
  };
  const stopTimer = () => {
    if (timerRef.current) clearInterval(timerRef.current);
    timerRef.current = null;
  };

  const startRecording = async () => {
    setError(null);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: false, noiseSuppression: true, channelCount: 1 },
      });
      const mime = MediaRecorder.isTypeSupported('audio/webm;codecs=opus')
        ? 'audio/webm;codecs=opus'
        : 'audio/webm';
      const rec = new MediaRecorder(stream, { mimeType: mime, audioBitsPerSecond: 128000 });
      chunksRef.current = [];
      rec.ondataavailable = (e) => {
        if (e.data.size > 0) chunksRef.current.push(e.data);
      };
      rec.onstop = () => {
        stream.getTracks().forEach((t) => t.stop());
        setRecordedBlob(new Blob(chunksRef.current, { type: 'audio/webm' }));
      };
      rec.start(10000); // צבירת נתונים כל 10 שניות — הגנה מאובדן בקריסה
      recorderRef.current = rec;
      setRecording(true);
      setPaused(false);
      setSeconds(0);
      setRecordedBlob(null);
      startTimer();
    } catch (e) {
      setError('אין גישה למיקרופון: ' + e.message);
    }
  };

  const togglePause = () => {
    const rec = recorderRef.current;
    if (!rec) return;
    if (rec.state === 'recording') {
      rec.pause();
      setPaused(true);
      stopTimer();
    } else if (rec.state === 'paused') {
      rec.resume();
      setPaused(false);
      startTimer();
    }
  };

  const stopRecording = () => {
    recorderRef.current?.stop();
    setRecording(false);
    setPaused(false);
    stopTimer();
  };

  const submit = async () => {
    setError(null);
    const audio = recordedBlob || file;
    if (!audio) {
      setError('נדרשת הקלטה או קובץ אודיו');
      return;
    }
    setBusy(true);
    try {
      const fd = new FormData();
      const name = file ? file.name : `recording-${Date.now()}.webm`;
      fd.append('audio', audio, name);
      for (const [k, v] of Object.entries(meta)) if (v) fd.append(k, v);
      const session = await api.createSession(fd);
      window.location.hash = `#/session/${session.id}`;
    } catch (e) {
      setError(e.message);
      setBusy(false);
    }
  };

  return (
    <div className="page narrow">
      <h1>דיון חדש</h1>

      {providers && !providers.providers[providers.defaultProvider] && (
        <div className="card warn-box">
          ⚠️ לא הוגדר מפתח API לספק התמלול ({providers.defaultProvider}). ראו קובץ ‎.env.example.
        </div>
      )}

      <div className="card">
        <h2>שיוך לתיק</h2>
        <label className="stacked">
          תיק
          <select value={meta.caseId} onChange={pickCase}>
            <option value="">— ללא תיק —</option>
            {cases.map((c) => (
              <option key={c.id} value={c.id}>
                {c.caseNumber} {c.subject ? `· ${c.subject}` : ''}
              </option>
            ))}
          </select>
        </label>
        {selectedCase ? (
          <p className={`hint ${selectedCase.hasBrief ? 'ok-hint' : ''}`}>
            {selectedCase.hasBrief
              ? '✓ לתיק יש תדריך — הוא יישלח לזיהוי הדוברים ויעלה משמעותית את דיוק הפרוטוקול.'
              : `לתיק ${selectedCase.documentCount} מסמכים אך אין תדריך. כדאי להפיק תדריך לפני הדיון.`}
          </p>
        ) : (
          <p className="hint">
            בלי תיק, שיוך הדוברים נעשה מתוך תוכן הדברים בלבד. שיוך לתיק נותן למערכת את שמות
            הצדדים, באי הכוח וההרכב מראש. <a href="#/">פתיחת תיק</a>
          </p>
        )}
      </div>

      <div className="card">
        <h2>פרטי הדיון</h2>
        <div className="form-grid">
          <label>
            כותרת פנימית
            <input value={meta.title} onChange={set('title')} placeholder="למשל: כהן נ׳ כהן — דיון ראשון" />
          </label>
          <label>
            מספר תיק
            <input value={meta.caseNumber} onChange={set('caseNumber')} placeholder="1234567/8" />
          </label>
          <label>
            בית הדין
            <input value={meta.court} onChange={set('court')} />
          </label>
          <label>
            סוג הדיון
            <input value={meta.hearingType} onChange={set('hearingType')} placeholder="גירושין / מזונות / שלום בית…" />
          </label>
          <label>
            הרכב הדיינים
            <input value={meta.judges} onChange={set('judges')} placeholder="הרב … — אב״ד, הרב …, הרב …" />
          </label>
          <label>
            נוכחים
            <input value={meta.present} onChange={set('present')} placeholder="הבעל, האישה, ב״כ הצדדים…" />
          </label>
          <label>
            תאריך הדיון
            <input type="date" value={meta.date} onChange={set('date')} />
          </label>
          <label>
            מספר דוברים משוער (לדיוק הפרדת הדוברים)
            <input
              type="number"
              min="1"
              max="20"
              value={meta.numSpeakers}
              onChange={set('numSpeakers')}
              placeholder="ריק = אוטומטי"
            />
          </label>
        </div>
      </div>

      <div className="card">
        <h2>הקלטה באולם</h2>
        <div className="recorder">
          {!recording && !recordedBlob && (
            <button className="btn btn-record" onClick={startRecording}>● התחלת הקלטה</button>
          )}
          {recording && (
            <>
              <span className={`rec-timer ${paused ? '' : 'pulsing'}`}>
                {paused ? '⏸' : '⏺'} {formatTimer(seconds)}
              </span>
              <button className="btn" onClick={togglePause}>{paused ? 'המשך' : 'השהיה'}</button>
              <button className="btn btn-danger" onClick={stopRecording}>סיום הקלטה</button>
            </>
          )}
          {recordedBlob && !recording && (
            <>
              <audio controls src={URL.createObjectURL(recordedBlob)} />
              <button className="btn btn-ghost" onClick={() => setRecordedBlob(null)}>מחיקה והקלטה מחדש</button>
            </>
          )}
        </div>
        <p className="hint">
          💡 לאיכות הפרדת דוברים מיטבית: מיקרופון שולחני במרכז האולם, קרוב ככל האפשר לכל הדוברים,
          וללא רעשי רקע (מזגן, דפדוף ניירות ליד המיקרופון).
        </p>
      </div>

      <div className="card">
        <h2>או העלאת קובץ הקלטה קיים</h2>
        <input
          type="file"
          accept="audio/*,video/mp4,.m4a,.mp3,.wav,.ogg,.webm,.mp4"
          onChange={(e) => setFile(e.target.files[0] || null)}
        />
      </div>

      {error && <div className="card error-box">{error}</div>}

      <button className="btn btn-primary btn-lg" disabled={busy || recording} onClick={submit}>
        {busy ? 'מעלה ומתחיל תמלול…' : 'שליחה לתמלול והפקת פרוטוקול'}
      </button>
    </div>
  );
}
