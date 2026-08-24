import React, { useEffect, useMemo, useState } from 'react';
import { api, money } from '../api.js';

const KIND_LABELS = {
  transcribe: 'תמלול',
  refine: 'ליטוש פרוטוקול',
  brief: 'תדריך תיק',
  decision: 'טיוטת החלטה',
  tasks: 'חילוץ משימות',
};

const MONTH_NAMES = [
  'ינואר', 'פברואר', 'מרץ', 'אפריל', 'מאי', 'יוני',
  'יולי', 'אוגוסט', 'ספטמבר', 'אוקטובר', 'נובמבר', 'דצמבר',
];

function monthLabel(key) {
  const [year, month] = String(key).split('-');
  return `${MONTH_NAMES[Number(month) - 1] || month} ${year}`;
}

export default function Usage() {
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [typists, setTypists] = useState(40);
  const [hoursPerWeek, setHoursPerWeek] = useState(10);

  useEffect(() => {
    api.usage().then(setData).catch((e) => setError(e.message));
  }, []);

  // עלות לשעת דיון — הבסיס היחיד שאפשר להשליך ממנו קדימה. נמדדת מהשימוש
  // בפועל ולא ממחירון, כי היא תלויה בצפיפות הדיבור ובאורך הפרוטוקול.
  const perHour = useMemo(() => {
    if (!data) return null;
    const minutes = data.total.minutes;
    if (minutes < 1) return null;
    return (data.total.cost / minutes) * 60;
  }, [data]);

  if (error) return <div className="card error-box">שגיאה: {error}</div>;
  if (!data) return <div className="card">טוען…</div>;

  const hasData = data.total.calls > 0;
  const monthMax = Math.max(...data.byMonth.map((m) => m.cost), 0.0001);
  const kinds = [...data.byKind].sort((a, b) => b.cost - a.cost);
  const kindMax = Math.max(...kinds.map((k) => k.cost), 0.0001);

  return (
    <div className="page">
      <h1>עלויות</h1>
      <p className="hint page-intro">
        כל קריאה לספק תמלול או למודל שפה נרשמת בזמן אמת. המספרים כאן הם השימוש בפועל
        במערכת הזאת — לא הערכה.
      </p>

      {!hasData && (
        <div className="card empty">
          עדיין לא נרשם שימוש. המספרים יופיעו אחרי הדיון הראשון.
        </div>
      )}

      <div className="stat-row">
        <Stat label="סה״כ עד היום" value={money(data.total.cost)} />
        <Stat label="שעות אודיו שתומללו" value={(data.total.minutes / 60).toFixed(1)} />
        <Stat
          label="עלות לשעת דיון"
          value={perHour ? money(perHour) : '—'}
          note={perHour ? 'ממוצע בפועל' : 'נדרשת לפחות דקה אחת'}
        />
        <Stat label="קריאות למודל" value={data.total.calls.toLocaleString('he-IL')} />
      </div>

      {perHour && (
        <div className="card">
          <h2>תחזית לפי היקף שימוש</h2>
          <p className="hint">
            מבוסס על עלות שעת הדיון שנמדדה למעלה. שנו את המספרים כדי לבדוק תרחישים.
          </p>
          <div className="form-grid">
            <label>
              מספר קלדנים
              <input type="number" min="1" value={typists} onChange={(e) => setTypists(Number(e.target.value) || 0)} />
            </label>
            <label>
              שעות דיון לקלדן בשבוע
              <input
                type="number"
                min="1"
                value={hoursPerWeek}
                onChange={(e) => setHoursPerWeek(Number(e.target.value) || 0)}
              />
            </label>
          </div>
          <div className="projection">
            <div>
              <span className="projection-num">{money(perHour * typists * hoursPerWeek * 4.33)}</span>
              <span className="projection-label">לחודש</span>
            </div>
            <div>
              <span className="projection-num">{money(perHour * typists * hoursPerWeek * 52)}</span>
              <span className="projection-label">לשנה</span>
            </div>
          </div>
        </div>
      )}

      {kinds.length > 0 && (
        <div className="card">
          <h2>לפי סוג פעולה</h2>
          <table className="bar-table">
            <tbody>
              {kinds.map((k) => (
                <tr key={k.kind}>
                  <th scope="row">{KIND_LABELS[k.kind] || k.kind}</th>
                  <td className="bar-cell">
                    <span className="bar" style={{ width: `${Math.max(2, (k.cost / kindMax) * 100)}%` }} />
                  </td>
                  <td className="num">{money(k.cost)}</td>
                  <td className="num muted">{Math.round((k.cost / data.total.cost) * 100) || 0}%</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {data.byMonth.length > 0 && (
        <div className="card">
          <h2>לפי חודש</h2>
          <table className="bar-table">
            <tbody>
              {data.byMonth.map((m) => (
                <tr key={m.month}>
                  <th scope="row">{monthLabel(m.month)}</th>
                  <td className="bar-cell">
                    <span className="bar" style={{ width: `${Math.max(2, (m.cost / monthMax) * 100)}%` }} />
                  </td>
                  <td className="num">{money(m.cost)}</td>
                  <td className="num muted">{(m.minutes / 60).toFixed(1)} ש׳</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <div className="card">
        <h2>המחירון שלפיו מחושב</h2>
        <table className="doc-table">
          <thead>
            <tr>
              <th>מודל</th>
              <th>קלט / מיליון טוקנים</th>
              <th>פלט / מיליון טוקנים</th>
            </tr>
          </thead>
          <tbody>
            {Object.entries(data.prices.models).map(([model, p]) => (
              <tr key={model}>
                <td>{model}</td>
                <td className="num">${p.in}</td>
                <td className="num">${p.out}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <p className="hint">
          תמלול: {Object.entries(data.prices.sttPerMinute)
            .map(([provider, price]) => `${provider} $${price}/דקה`)
            .join(' · ')}
          <br />
          {data.prices.note}
          <br />
          קריאה ממטמון מתומחרת בעשירית ממחיר הקלט — לכן תדריך תיק שחוזר על עצמו בין
          אצוות הליטוש כמעט אינו מוסיף עלות.
        </p>
      </div>
    </div>
  );
}

function Stat({ label, value, note }) {
  return (
    <div className="card stat">
      <div className="stat-label">{label}</div>
      <div className="stat-value">{value}</div>
      {note && <div className="stat-note">{note}</div>}
    </div>
  );
}
