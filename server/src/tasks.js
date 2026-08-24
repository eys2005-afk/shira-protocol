// משימות: כל הוראה אופרטיבית שנאמרה בדיון — מי צריך להגיש מה ועד מתי.
//
// בפרוטוקול הן פזורות בין עשרות מקטעים ("הצדדים יגישו סיכומים תוך 30
// יום", "המזכירות תזמן תסקיר"), ובפועל הן נשכחות. כאן הן נאספות לרשימה
// אחת חוצת-תיקים עם תאריך יעד וסטטוס.

import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { DATA_ROOT } from './paths.js';
import { askJson, available } from './claude.js';
import { protocolText } from './decision.js';

const FILE = path.join(DATA_ROOT, 'tasks.json');

const SYSTEM = `אתה מחלץ משימות מפרוטוקול דיון בבית הדין הרבני.

משימה היא הוראה אופרטיבית שמישהו צריך לבצע: הגשת מסמך, תשלום, זימון, המצאה, פנייה לגורם חיצוני, קביעת מועד.

כללים:
1. חלץ רק מה שנאמר במפורש. אמירה כללית ("צריך לחשוב על זה") אינה משימה.
2. owner — מי מבצע, בלשון הפרוטוקול: "התובע", "ב\\"כ הנתבעת", "המזכירות", "יחידת הסיוע", "בית הדין".
3. dueText — נוסח המועד כפי שנאמר ("תוך 30 יום", "עד 15/06/2026", "לפני הדיון הבא"). אם לא נאמר מועד, השאר ריק.
4. dueDays — מספר הימים אם נאמר פרק זמן יחסי, אחרת null.
5. dueDate — תאריך בפורמט YYYY-MM-DD אם נאמר תאריך מפורש, אחרת null.
6. quote — הציטוט הקצר מהפרוטוקול שממנו נלמדה המשימה.
7. אל תמציא מועד שלא נאמר.

החזר JSON בלבד: {"tasks":[{"title":"...","owner":"...","dueText":"","dueDays":null,"dueDate":null,"quote":"..."}]}`;

function readAll() {
  if (!fs.existsSync(FILE)) return [];
  try {
    return JSON.parse(fs.readFileSync(FILE, 'utf8'));
  } catch {
    return [];
  }
}

function writeAll(tasks) {
  fs.mkdirSync(DATA_ROOT, { recursive: true });
  const tmp = FILE + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(tasks, null, 2));
  fs.renameSync(tmp, FILE);
}

export function listTasks({ caseId = null, sessionId = null, status = null } = {}) {
  return readAll()
    .filter((t) => (!caseId || t.caseId === caseId))
    .filter((t) => (!sessionId || t.sessionId === sessionId))
    .filter((t) => (!status || t.status === status))
    .sort(byDueThenCreated);
}

// משימה עם מועד קודמת למשימה בלי מועד; בתוך כך — הקרוב ביותר ראשון.
function byDueThenCreated(a, b) {
  if (a.status !== b.status) return a.status === 'done' ? 1 : -1;
  if (a.dueDate && b.dueDate) return a.dueDate.localeCompare(b.dueDate);
  if (a.dueDate) return -1;
  if (b.dueDate) return 1;
  return String(b.createdAt).localeCompare(String(a.createdAt));
}

export function createTask(fields) {
  const tasks = readAll();
  const task = {
    id: crypto.randomUUID().slice(0, 13),
    createdAt: new Date().toISOString(),
    title: '',
    owner: '',
    dueDate: null,
    dueText: '',
    quote: '',
    caseId: null,
    caseNumber: '',
    sessionId: null,
    status: 'open', // open | done
    source: 'manual', // manual | protocol
    ...fields,
  };
  tasks.push(task);
  writeAll(tasks);
  return task;
}

export function updateTask(id, patch) {
  const tasks = readAll();
  const task = tasks.find((t) => t.id === id);
  if (!task) return null;
  Object.assign(task, patch, { id: task.id, updatedAt: new Date().toISOString() });
  writeAll(tasks);
  return task;
}

export function deleteTask(id) {
  writeAll(readAll().filter((t) => t.id !== id));
}

/** ממיר מועד יחסי ("תוך 30 יום") לתאריך, על בסיס יום הדיון. */
function resolveDue(item, hearingDate) {
  if (item.dueDate && /^\d{4}-\d{2}-\d{2}$/.test(item.dueDate)) return item.dueDate;
  if (Number.isFinite(item.dueDays) && item.dueDays > 0) {
    const base = new Date((hearingDate || new Date().toISOString().slice(0, 10)) + 'T12:00:00');
    if (!Number.isNaN(base.getTime())) {
      base.setDate(base.getDate() + item.dueDays);
      return base.toISOString().slice(0, 10);
    }
  }
  return null;
}

/**
 * חילוץ משימות מדיון. מריצים אותו שוב אחרי עריכות הקלדן —
 * משימות שכבר סומנו כבוצעו נשמרות, והשאר מוחלף.
 */
export async function extractFromSession(session, caseRecord) {
  if (!available()) throw new Error('חילוץ משימות דורש ANTHROPIC_API_KEY');

  const result = await askJson({
    kind: 'tasks',
    sessionId: session.id,
    caseId: session.meta.caseId || null,
    system: SYSTEM,
    user: `תאריך הדיון: ${session.meta.date || 'לא צוין'}\n\n${protocolText(session)}`,
    maxTokens: 8000,
    effort: 'medium',
  });

  const existing = readAll();
  const keep = existing.filter(
    (t) => t.sessionId !== session.id || t.status === 'done' || t.source === 'manual'
  );

  const created = (result.tasks || [])
    .filter((t) => t?.title)
    .map((t) => ({
      id: crypto.randomUUID().slice(0, 13),
      createdAt: new Date().toISOString(),
      title: String(t.title).trim(),
      owner: String(t.owner || '').trim(),
      dueText: String(t.dueText || '').trim(),
      dueDate: resolveDue(t, session.meta.date),
      quote: String(t.quote || '').trim(),
      caseId: session.meta.caseId || null,
      caseNumber: caseRecord?.caseNumber || session.meta.caseNumber || '',
      sessionId: session.id,
      status: 'open',
      source: 'protocol',
    }));

  writeAll([...keep, ...created]);
  return created;
}
