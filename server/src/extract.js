// חילוץ טקסט ממסמכי תיק (PDF / Word / טקסט) וסיווגם לפי שם הקובץ.
//
// תיק בבית הדין מכיל עשרות מסמכים שרובם חסרי ערך לדיון — אישורי מסירה,
// אגרות, ייפויי כוח. הסיווג כאן מסנן אותם ומדרג את השאר, כדי שהתדריך
// ייבנה מכתבי הטענות, ההחלטות המהותיות והפרוטוקולים הקודמים בלבד.

import mammoth from 'mammoth';
import * as rtl from './rtl.js';

// ── סיווג לפי שם המסמך ───────────────────────────────────────────────
// priority: 1 = הכי חשוב. full: לצרף את גוף המסמך ולא רק את כותרתו.
const DOC_RULES = [
  { category: 'claim', priority: 1, full: true, re: /כתב\s*תביעה|תביעה\s*ל|כתב\s*תובענה/ },
  { category: 'defense', priority: 1, full: true, re: /כתב\s*הגנה|כתב\s*תשובה|תגובה\s*לכתב\s*התביעה/ },
  { category: 'agreement', priority: 1, full: true, re: /הסכם\b/ },
  { category: 'decision', priority: 2, full: true, re: /החלטה|פסק[\s-]*דין|פס"ד|צו\b/ },
  { category: 'protocol', priority: 3, full: true, re: /פרוטוקול/ },
  { category: 'report', priority: 3, full: false, re: /תסקיר|חוות\s*דעת|דו"?ח\s*(עו"?ס|פקיד\s*סעד)/ },
  { category: 'motion', priority: 4, full: false, re: /בקשה\b|בקשת\b/ },
  { category: 'summation', priority: 4, full: false, re: /סיכומים/ },
];

// החלטות ובקשות שכל תוכנן ניהול יומן. בתיק ותיק יש עשרות כאלה, והן
// דוחקות החלטות מהותיות אל מחוץ לתדריך בלי לתרום דבר.
const PROCEDURAL =
  /קביעת\s*מועד|שינוי\s*\/?\s*הקדמה|הקדמת\s*מועד|דחיית\s*מועד|ביטול\s*דיון|ביטול\s*זימון|שינוי\s*מועד|לשמוע\s*תגובת|הארכת\s*תקופת|מתן\s*ארכה|דיון\s*שנדחה|בהסכמה\s*לשינוי|רישום\s*להתקשרות|דיווח\s*יח|מכתב\s*נילווה|מהו"?ת/;

// החלטות שקובעות דבר לגופו — נכנסות גם אם הכותרת נראית נוהלית.
const SUBSTANTIVE =
  /סמכות|שיפוט|אישור\s*הסכם|עיקול|עיכוב\s*יציאה|פסק[\s-]*דין|פס"ד|כתובה|מזונות|רכוש|משמורת|גירושין|גט\b|מדור|הוצאות|חיוב|מורדת/;

// נפח גדול, אפס ערך נרטיבי.
const EXCLUDE =
  /אישור\s*מסירה|מסירה\s*אישית|אגרה|קבלה\b|שובר|ייפוי\s*כ(ו|ּ)ח|צילום\s*ת\.?ז|תעודת\s*(זהות|נישואין|לידה)|נספח\b|טופס\b|זימון|הזמנה\s*לדיון|תדפיס|אישור\s*הפקדה|כתובת\s*למסירה/;

export const CATEGORY_LABELS = {
  claim: 'כתב תביעה',
  defense: 'כתב הגנה',
  decision: 'החלטה / פסק דין',
  agreement: 'הסכם',
  protocol: 'פרוטוקול קודם',
  report: 'תסקיר / חוות דעת',
  motion: 'בקשה',
  summation: 'סיכומים',
  other: 'אחר',
};

/**
 * מסווג מסמך לפי שמו. מחזיר null אם המסמך אינו רלוונטי לדיון.
 * מסמך שלא זוהה מסווג כ-other ונכלל בעדיפות נמוכה — עדיף שהקלדן
 * יראה אותו ברשימה ויחליט, מאשר שייעלם בשקט.
 */
export function classify(name) {
  const clean = (name || '').trim();
  if (!clean) return null;
  if (EXCLUDE.test(clean)) return null;

  for (const rule of DOC_RULES) {
    if (!rule.re.test(clean)) continue;
    const substantive = SUBSTANTIVE.test(clean);
    if (PROCEDURAL.test(clean) && !substantive) return null;
    return {
      category: rule.category,
      priority: substantive ? rule.priority - 0.5 : rule.priority,
      full: rule.full,
    };
  }
  return { category: 'other', priority: 5, full: false };
}

/** חילוץ טקסט לפי סוג הקובץ, כולל תיקון עברית הפוכה מ-PDF. */
export async function extractText(buffer, filename) {
  const ext = (filename || '').toLowerCase().split('.').pop();

  let raw = '';
  let pages = null;

  if (ext === 'pdf') {
    const { extractText: pdfText, getDocumentProxy } = await import('unpdf');
    const pdf = await getDocumentProxy(new Uint8Array(buffer), {
      // מסמכי התיק מגיעים מבחוץ. כיבוי eval מונע הרצת קוד מתוך PDF זדוני,
      // ופונטי המערכת מכסים מסמכים שאינם מטמיעים גופן.
      isEvalSupported: false,
      useSystemFonts: true,
      verbosity: 0,
    });
    const result = await pdfText(pdf, { mergePages: true });
    raw = result.text || '';
    pages = result.totalPages || null;
  } else if (ext === 'docx' || ext === 'doc') {
    const result = await mammoth.extractRawText({ buffer });
    raw = result.value || '';
  } else {
    raw = buffer.toString('utf8');
  }

  const cleaned = tidy(raw);
  const rtlStats = rtl.stats(cleaned);
  const text = rtl.fix(cleaned);

  return { text, pages, chars: text.length, rtlFixed: rtlStats.reversed };
}

/** ניקוי רעש טיפוגרפי שמבזבז טוקנים ומקשה על הקריאה. */
function tidy(text) {
  return String(text || '')
    .replace(/\r\n?/g, '\n')
    .replace(/[‎‏‪-‮]/g, '') // סימני כיווניות בלתי נראים
    .replace(/[ \t]+/g, ' ')
    .split('\n')
    .map((line) => line.trim())
    .filter((line, i, arr) => line || arr[i - 1]) // לכל היותר שורה ריקה אחת
    .join('\n')
    .trim();
}

// מסמך סרוק שה-OCR נכשל עליו מחזיר כמה עשרות תווים של רעש. אין טעם
// לשלם עליו טוקנים, ועדיף לומר לקלדן שהמסמך לא נקרא.
export const MIN_USEFUL_CHARS = 120;

export function isUseful(text) {
  return (text || '').trim().length >= MIN_USEFUL_CHARS;
}
