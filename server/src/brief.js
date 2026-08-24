// בניית תדריך תיק: קריאת מסמכי התיק והפיכתם לתקציר קצר שאפשר להזין
// לכל פעולה אחרת — ליטוש פרוטוקול, טיוטת החלטה, חילוץ משימות.
//
// התדריך הוא הגשר בין התיק לדיון. בלעדיו המערכת שומעת קולות ומנחשת מי
// מדבר; איתו היא יודעת מראש מי הצדדים, במה נחלקו, ומה כבר הוחלט.

import * as cases from './cases.js';
import { askJson, modelFor } from './claude.js';
import { CATEGORY_LABELS, isUseful } from './extract.js';

// עברית צורכת יותר טוקנים לתו מאנגלית. היחס נמדד על מסמכי בית דין
// אמיתיים ומשמש רק לאומדן תקציב, לא לחיוב.
const CHARS_PER_TOKEN = 2.2;
const DEFAULT_BUDGET_TOKENS = 20000;

const SYSTEM = `אתה עוזר משפטי בבית הדין הרבני בישראל. לפניך מסמכים מתוך תיק אחד.
הפק תדריך תיק תמציתי שישמש קלדן ודיין לקראת דיון.

כללים:
1. הסתמך אך ורק על מה שכתוב במסמכים. אל תשלים פרטים ואל תשער.
2. פרט שלא מופיע במסמכים — השאר ריק. אל תכתוב "לא ידוע" בתוך שדה טקסט.
3. שמור מונחים הלכתיים ומשפטיים כלשונם (כתובה, גט, שלום בית, מזונות, מדור, עיקול, אב"ד, טו"ר).
4. בציר הזמן ובהחלטות — ציין תאריכים כפי שהם מופיעים במסמך.
5. כתוב בעברית, בגוף שלישי, ענייני וקצר. בלי ניסוח פרקליטי.

החזר JSON בלבד במבנה:
{
  "subject": "נושא התיק במשפט אחד",
  "parties": [{"role": "התובע/הנתבעת/ב\\"כ התובע", "name": "שם", "counsel": "שם ב\\"כ אם צוין"}],
  "panel": [{"role": "אב בית הדין/דיין", "name": "שם"}],
  "timeline": [{"date": "תאריך", "event": "מה קרה"}],
  "claims": ["טענת התובע/ת בנקודות"],
  "defenses": ["טענת הנתבע/ת בנקודות"],
  "decisions": [{"date": "תאריך", "gist": "עיקר ההחלטה"}],
  "openIssues": ["מה עדיין במחלוקת ודורש הכרעה"],
  "summary": "פסקה אחת עד שתיים המסכמות את מצב התיק"
}`;

/** בוחר את המסמכים שייכנסו לתדריך, לפי עדיפות ובתוך תקציב טוקנים. */
export function selectDocuments(record, budgetTokens = DEFAULT_BUDGET_TOKENS) {
  const budgetChars = budgetTokens * CHARS_PER_TOKEN;
  const sorted = [...record.documents].sort((a, b) => {
    if (a.priority !== b.priority) return a.priority - b.priority;
    return String(b.date || '').localeCompare(String(a.date || ''));
  });

  const included = [];
  const skipped = [];
  let used = 0;

  for (const doc of sorted) {
    const text = cases.documentText(record.id, doc.id);
    if (!isUseful(text)) {
      skipped.push({ name: doc.name, reason: 'לא הופק טקסט קריא (ככל הנראה מסמך סרוק)' });
      continue;
    }
    // מסמך שסווג כמשני נכנס בקטע קצר בלבד; כתבי טענות והחלטות נכנסים במלואם.
    const cap = doc.full ? budgetChars : 3000;
    const remaining = budgetChars - used;
    if (remaining < 800) {
      skipped.push({ name: doc.name, reason: 'התקציב מוצה' });
      continue;
    }
    const slice = text.slice(0, Math.min(cap, remaining));
    included.push({ ...doc, text: slice, truncated: slice.length < text.length });
    used += slice.length;
  }

  return { included, skipped, usedChars: used, estimateTokens: Math.round(used / CHARS_PER_TOKEN) };
}

/** מרכיב את גוף ההודעה שנשלח למודל. */
function buildPrompt(record, included) {
  const parts = [];
  if (record.caseNumber) parts.push(`מספר תיק: ${record.caseNumber}`);
  if (record.court) parts.push(`בית הדין: ${record.court}`);
  if (record.subject) parts.push(`נושא לפי רישום התיק: ${record.subject}`);
  if (record.notes) parts.push(`הערות הקלדן: ${record.notes}`);
  parts.push('');

  for (const doc of included) {
    parts.push('─'.repeat(50));
    parts.push(
      `מסמך: ${doc.name}` +
        (doc.date ? ` | תאריך: ${doc.date}` : '') +
        ` | סוג: ${CATEGORY_LABELS[doc.category] || doc.category}`
    );
    parts.push('');
    parts.push(doc.text);
    if (doc.truncated) parts.push('[…המשך המסמך נחתך מטעמי אורך]');
    parts.push('');
  }
  return parts.join('\n');
}

/**
 * מפיק תדריך ושומר אותו על התיק.
 * budgetTokens שולט בכמות חומר הגלם שנשלחת — לא באורך התשובה.
 */
export async function generateBrief(caseId, { budgetTokens = DEFAULT_BUDGET_TOKENS } = {}) {
  const record = cases.readCase(caseId);
  if (!record) throw new Error('תיק לא נמצא');

  const { included, skipped, estimateTokens } = selectDocuments(record, budgetTokens);
  if (included.length === 0) {
    throw new Error('אין מסמכים שאפשר לקרוא. יש להעלות כתב תביעה או מסמך אחר בפורמט טקסט.');
  }

  const structured = await askJson({
    kind: 'brief',
    caseId,
    system: SYSTEM,
    user: buildPrompt(record, included),
    maxTokens: 16000,
    effort: 'high',
    thinking: true,
  });

  const brief = {
    text: toText(structured),
    structured,
    generatedAt: new Date().toISOString(),
    model: modelFor('brief'),
    documentsUsed: included.map((d) => ({ id: d.id, name: d.name, truncated: d.truncated })),
    skipped,
    sourceTokens: estimateTokens,
    stale: false,
  };

  const fresh = cases.readCase(caseId);
  fresh.brief = brief;
  // פרטים שהמודל חילץ מהמסמכים ממלאים שדות שהקלדן השאיר ריקים —
  // אבל לעולם לא דורסים מה שהוא הזין בעצמו.
  if (!fresh.subject && structured.subject) fresh.subject = structured.subject;
  if (!fresh.parties.length && Array.isArray(structured.parties)) {
    fresh.parties = structured.parties.filter((p) => p?.name);
  }
  if (!fresh.panel.length && Array.isArray(structured.panel)) {
    fresh.panel = structured.panel.filter((p) => p?.name);
  }
  cases.writeCase(fresh);

  return brief;
}

/** גרסת טקסט של התדריך — זה מה שנכנס כהקשר לפעולות האחרות. */
export function toText(b) {
  const out = [];
  const list = (title, items, render) => {
    if (!items?.length) return;
    out.push(title + ':');
    for (const item of items) out.push('· ' + render(item));
    out.push('');
  };

  if (b.subject) out.push(`נושא: ${b.subject}`, '');
  list('צדדים', b.parties, (p) =>
    [p.role, p.name].filter(Boolean).join(' — ') + (p.counsel ? ` (ב"כ: ${p.counsel})` : '')
  );
  list('הרכב', b.panel, (p) => [p.role, p.name].filter(Boolean).join(' — '));
  list('ציר זמן', b.timeline, (t) => `${t.date || ''} ${t.event || ''}`.trim());
  list('טענות התובע/ת', b.claims, (c) => c);
  list('טענות הנתבע/ת', b.defenses, (d) => d);
  list('החלטות קודמות', b.decisions, (d) => `${d.date || ''} — ${d.gist || ''}`.trim());
  list('פתוח להכרעה', b.openIssues, (i) => i);
  if (b.summary) out.push('תמצית:', b.summary);

  return out.join('\n').trim();
}
