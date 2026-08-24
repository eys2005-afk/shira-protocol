// מעקב עלויות — כל קריאה לספק חיצוני נרשמת לקובץ יומן, כדי שאפשר יהיה
// לראות בדיוק כמה עולה דיון אחד וכמה עולה חודש שלם.
//
// מדוע זה כאן: התמחור של תמלול + ליטוש נראה זניח על דיון בודד ומצטבר
// למספר גדול על פני עשרות קלדנים. בלי מדידה אין דרך להחליט אם כדאי
// לרדת למודל זול יותר או להעביר עבודה ל-Batch.

import fs from 'fs';
import path from 'path';
import { DATA_ROOT } from './paths.js';

const LOG_FILE = path.join(DATA_ROOT, 'usage.jsonl');

// מחירי Anthropic לכל מיליון טוקנים (דולר). קריאת מטמון עולה ~0.1 מהקלט,
// כתיבת מטמון ~1.25 ממנו.
const MODEL_PRICES = {
  'claude-opus-5': { in: 5, out: 25 },
  'claude-opus-4-8': { in: 5, out: 25 },
  'claude-sonnet-5': { in: 3, out: 15 },
  'claude-sonnet-4-6': { in: 3, out: 15 },
  'claude-haiku-4-5': { in: 1, out: 5 },
};
const CACHE_READ_RATIO = 0.1;
const CACHE_WRITE_RATIO = 1.25;

// מחירי תמלול לדקת אודיו. ניתנים לעדכון ב-.env כי הם משתנים לפי חבילה
// ולפי הסכם מסחרי — הערכים כאן הם ברירת מחדל לפי המחירונים הפומביים.
function sttPricePerMinute(provider) {
  const override = Number(process.env[`STT_PRICE_${String(provider).toUpperCase()}`]);
  if (Number.isFinite(override) && override >= 0) return override;
  if (provider === 'openai') return 0.006;
  // Scribe v2 באצווה: $0.22 לשעה. המחיר ירד משמעותית ב-2026, ולכן
  // כדאי לאמת אותו מול המחירון בעת ההתקנה ולעדכן ב-.env אם השתנה.
  if (provider === 'elevenlabs') return 0.22 / 60;
  return 0; // ספק מקומי / עצמי — אין עלות לכל דקה
}

function append(entry) {
  fs.mkdirSync(DATA_ROOT, { recursive: true });
  fs.appendFileSync(LOG_FILE, JSON.stringify(entry) + '\n');
}

/** רישום קריאת מודל שפה. מחזיר את העלות בדולרים. */
export function recordLlm({ model, usage, kind, sessionId, caseId }) {
  const price = MODEL_PRICES[model] || MODEL_PRICES['claude-opus-5'];
  const input = usage?.input_tokens || 0;
  const output = usage?.output_tokens || 0;
  const cacheRead = usage?.cache_read_input_tokens || 0;
  const cacheWrite = usage?.cache_creation_input_tokens || 0;

  const cost =
    (input * price.in +
      output * price.out +
      cacheRead * price.in * CACHE_READ_RATIO +
      cacheWrite * price.in * CACHE_WRITE_RATIO) /
    1e6;

  const entry = {
    at: new Date().toISOString(),
    type: 'llm',
    kind, // refine | brief | decision | tasks
    model,
    sessionId: sessionId || null,
    caseId: caseId || null,
    inputTokens: input,
    outputTokens: output,
    cacheReadTokens: cacheRead,
    cacheWriteTokens: cacheWrite,
    cost,
  };
  append(entry);
  return cost;
}

/** רישום תמלול. seconds = אורך ההקלטה בשניות. */
export function recordStt({ provider, seconds, sessionId, caseId }) {
  const minutes = (seconds || 0) / 60;
  const cost = minutes * sttPricePerMinute(provider);
  append({
    at: new Date().toISOString(),
    type: 'stt',
    kind: 'transcribe',
    provider,
    sessionId: sessionId || null,
    caseId: caseId || null,
    minutes,
    cost,
  });
  return cost;
}

export function readLog() {
  if (!fs.existsSync(LOG_FILE)) return [];
  return fs
    .readFileSync(LOG_FILE, 'utf8')
    .split('\n')
    .filter(Boolean)
    .map((line) => {
      try {
        return JSON.parse(line);
      } catch {
        return null;
      }
    })
    .filter(Boolean);
}

function blank() {
  return { cost: 0, calls: 0, inputTokens: 0, outputTokens: 0, minutes: 0 };
}

function add(bucket, entry) {
  bucket.cost += entry.cost || 0;
  bucket.calls += 1;
  bucket.inputTokens += entry.inputTokens || 0;
  bucket.outputTokens += entry.outputTokens || 0;
  bucket.minutes += entry.minutes || 0;
  return bucket;
}

/**
 * סיכום עלויות: סה"כ, לפי חודש, לפי סוג פעולה, ולפי דיון.
 * הסיכום לפי דיון הוא מה שמאפשר לענות על "כמה עלה הדיון הזה".
 */
export function summary() {
  const entries = readLog();
  const total = blank();
  const byMonth = {};
  const byKind = {};
  const bySession = {};

  for (const e of entries) {
    add(total, e);
    const month = (e.at || '').slice(0, 7);
    add((byMonth[month] ||= blank()), e);
    add((byKind[e.kind || e.type] ||= blank()), e);
    if (e.sessionId) add((bySession[e.sessionId] ||= blank()), e);
  }

  return {
    total,
    byMonth: Object.entries(byMonth)
      .sort((a, b) => b[0].localeCompare(a[0]))
      .map(([month, v]) => ({ month, ...v })),
    byKind: Object.entries(byKind).map(([kind, v]) => ({ kind, ...v })),
    bySession,
    prices: {
      models: MODEL_PRICES,
      sttPerMinute: {
        elevenlabs: sttPricePerMinute('elevenlabs'),
        openai: sttPricePerMinute('openai'),
        custom: sttPricePerMinute('custom'),
      },
      note: 'מחירי התמלול הם הערכה לפי מחירון פומבי; אפשר לעדכן ב-.env דרך STT_PRICE_ELEVENLABS וכדומה.',
    },
  };
}

/** עלות דיון בודד — לתצוגה בתוך מסך הדיון. */
export function sessionCost(sessionId) {
  const bucket = blank();
  for (const e of readLog()) if (e.sessionId === sessionId) add(bucket, e);
  return bucket;
}
