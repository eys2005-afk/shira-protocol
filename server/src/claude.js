// לקוח Claude משותף לכל חלקי המערכת (ליטוש פרוטוקול, תדריך תיק, טיוטת
// החלטה, חילוץ משימות). ריכוז במקום אחד נותן שלושה דברים שחסרו כשכל
// מודול קרא ל-API בעצמו: רישום עלות אוטומטי, מטמון על ההקשר הקבוע,
// וטיפול אחיד בשגיאות ובפלט JSON.

import Anthropic from '@anthropic-ai/sdk';
import { recordLlm } from './usage.js';

const DEFAULT_MODEL = 'claude-opus-5';

let client = null;

export function available() {
  return Boolean(process.env.ANTHROPIC_API_KEY);
}

function getClient() {
  if (!available()) throw new Error('חסר ANTHROPIC_API_KEY');
  client ||= new Anthropic();
  return client;
}

/**
 * בוחר מודל לפי סוג המשימה. ליטוש הוא הפעולה היקרה (עשרות קריאות לדיון),
 * ולכן ניתן להגדיר לו מודל נפרד וזול יותר בלי לפגוע בהחלטות ובתדריכים.
 */
export function modelFor(kind) {
  if (kind === 'refine' && process.env.ANTHROPIC_MODEL_REFINE) {
    return process.env.ANTHROPIC_MODEL_REFINE;
  }
  return process.env.ANTHROPIC_MODEL || DEFAULT_MODEL;
}

/**
 * קריאה אחת ל-Claude.
 *
 * system  — מחרוזת, או מערך מקטעים. מקטע עם cache:true נשמר במטמון —
 *           מתאים להקשר תיק שחוזר על עצמו בכל אצווה של ליטוש.
 * effort  — low | medium | high | xhigh | max. עומק החשיבה ומידת ההשקעה.
 */
export async function ask({
  kind,
  system,
  user,
  maxTokens = 16000,
  effort = 'high',
  thinking = false,
  model = null,
  sessionId = null,
  caseId = null,
}) {
  const useModel = model || modelFor(kind);
  const request = {
    model: useModel,
    max_tokens: maxTokens,
    system: buildSystem(system),
    output_config: { effort },
    messages: [{ role: 'user', content: user }],
  };
  if (thinking) request.thinking = { type: 'adaptive' };

  const response = await withRetry(() => getClient().messages.create(request));

  recordLlm({ model: useModel, usage: response.usage, kind, sessionId, caseId });

  if (response.stop_reason === 'refusal') {
    throw new Error('המודל סירב לענות: ' + (response.stop_details?.explanation || ''));
  }

  return response.content
    .filter((block) => block.type === 'text')
    .map((block) => block.text)
    .join('');
}

/** כמו ask, אבל מצפה ל-JSON ומחזיר אובייקט. זורק אם לא הצליח לפענח. */
export async function askJson(options) {
  const text = await ask(options);
  const parsed = parseJson(text);
  if (!parsed) throw new Error('התשובה מהמודל אינה JSON תקין');
  return parsed;
}

function buildSystem(system) {
  if (!system) return undefined;
  if (typeof system === 'string') return system;
  return system.filter(Boolean).map((part) => {
    if (typeof part === 'string') return { type: 'text', text: part };
    const block = { type: 'text', text: part.text };
    if (part.cache) block.cache_control = { type: 'ephemeral' };
    return block;
  });
}

// שגיאות זמניות (מגבלת קצב, תקלת שרת) מקבלות שלושה נסיונות עם המתנה
// גדלה. שגיאת בקשה או אימות נזרקת מיד — ניסיון חוזר לא יעזור לה.
async function withRetry(fn, attempts = 3) {
  let lastError;
  for (let i = 0; i < attempts; i += 1) {
    try {
      return await fn();
    } catch (err) {
      lastError = err;
      const retryable =
        err instanceof Anthropic.RateLimitError ||
        err instanceof Anthropic.InternalServerError ||
        err instanceof Anthropic.APIConnectionError;
      if (!retryable || i === attempts - 1) throw err;
      await new Promise((r) => setTimeout(r, 2000 * 2 ** i));
    }
  }
  throw lastError;
}

/** פענוח JSON סלחני — המודל לעיתים עוטף את הפלט בטקסט או בגדר קוד. */
export function parseJson(text) {
  const attempt = (t) => {
    try {
      return JSON.parse(t);
    } catch {
      return null;
    }
  };
  const trimmed = String(text || '').trim();
  let parsed = attempt(trimmed);
  if (parsed) return parsed;

  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/);
  if (fenced) {
    parsed = attempt(fenced[1].trim());
    if (parsed) return parsed;
  }

  const start = trimmed.indexOf('{');
  const end = trimmed.lastIndexOf('}');
  if (start >= 0 && end > start) parsed = attempt(trimmed.slice(start, end + 1));
  return parsed;
}
