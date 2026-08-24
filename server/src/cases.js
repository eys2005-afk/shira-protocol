// אחסון תיקים. תיק הוא היחידה שמחזיקה הכול: פרטי הצדדים, ההרכב,
// מסמכי התיק ותדריך התיק — וכל דיון מוקלט משויך אליו.
//
// זו ההבדל המרכזי מול מערכת שמטפלת בהקלטה בודדת: כשהפרוטוקול נבנה על
// גבי תיק, המערכת כבר יודעת מי הצדדים ומי בהרכב, ולכן שיוך הדוברים
// מפסיק להיות ניחוש מתוך תוכן הדברים.

import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { CASES_DIR } from './paths.js';

fs.mkdirSync(CASES_DIR, { recursive: true });

function caseDir(id) {
  if (!/^[a-z0-9-]+$/.test(id)) throw new Error('מזהה תיק לא תקין');
  return path.join(CASES_DIR, id);
}

function docsDir(id) {
  return path.join(caseDir(id), 'docs');
}

// מזהה המסמך מגיע מנתיב ה-URL. בלי הבדיקה הזאת ‎"../../.."‎ היה יוצא
// מתיקיית התיק — ובמחיקה גם מוחק קבצים מחוצה לה.
function docFile(caseId, docId) {
  if (!/^[a-z0-9-]+$/.test(String(docId))) throw new Error('מזהה מסמך לא תקין');
  return path.join(docsDir(caseId), docId + '.txt');
}

export function newId() {
  return crypto.randomUUID().slice(0, 13);
}

export function createCase(fields = {}) {
  const id = newId();
  fs.mkdirSync(docsDir(id), { recursive: true });
  const record = {
    id,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    caseNumber: '',
    court: '',
    subject: '',
    status: 'פתוח',
    parties: [],
    panel: [],
    notes: '',
    documents: [],
    brief: null,
    ...fields,
  };
  writeCase(record);
  return record;
}

export function writeCase(record) {
  const dir = caseDir(record.id);
  fs.mkdirSync(dir, { recursive: true });
  record.updatedAt = new Date().toISOString();
  const tmp = path.join(dir, 'case.json.tmp');
  fs.writeFileSync(tmp, JSON.stringify(record, null, 2));
  fs.renameSync(tmp, path.join(dir, 'case.json'));
}

export function readCase(id) {
  let file;
  try {
    file = path.join(caseDir(id), 'case.json');
  } catch {
    return null;
  }
  if (!fs.existsSync(file)) return null;
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}

export function listCases() {
  if (!fs.existsSync(CASES_DIR)) return [];
  return fs
    .readdirSync(CASES_DIR)
    .map((id) => {
      try {
        return readCase(id);
      } catch {
        return null;
      }
    })
    .filter(Boolean)
    .map((c) => ({
      id: c.id,
      caseNumber: c.caseNumber,
      court: c.court,
      subject: c.subject,
      status: c.status,
      parties: c.parties,
      documentCount: c.documents.length,
      hasBrief: Boolean(c.brief),
      createdAt: c.createdAt,
      updatedAt: c.updatedAt,
    }))
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

export function deleteCase(id) {
  fs.rmSync(caseDir(id), { recursive: true, force: true });
}

// ── מסמכים ────────────────────────────────────────────────────────────

export function addDocument(caseId, doc, text) {
  const record = readCase(caseId);
  if (!record) throw new Error('תיק לא נמצא');
  const docId = newId();
  fs.mkdirSync(docsDir(caseId), { recursive: true });
  fs.writeFileSync(docFile(caseId, docId), text || '');
  const entry = { id: docId, addedAt: new Date().toISOString(), ...doc };
  record.documents.push(entry);
  // תדריך שנבנה לפני שהמסמך הזה נוסף כבר אינו מלא.
  if (record.brief) record.brief.stale = true;
  writeCase(record);
  return entry;
}

export function documentText(caseId, docId) {
  let file;
  try {
    file = docFile(caseId, docId);
  } catch {
    return '';
  }
  if (!fs.existsSync(file)) return '';
  return fs.readFileSync(file, 'utf8');
}

export function removeDocument(caseId, docId) {
  const record = readCase(caseId);
  if (!record) return;
  // רק מסמך שרשום בתיק נמחק — כך הבדיקה על המזהה ועל הבעלות נעשית יחד.
  if (!record.documents.some((d) => d.id === docId)) return;
  record.documents = record.documents.filter((d) => d.id !== docId);
  fs.rmSync(docFile(caseId, docId), { force: true });
  if (record.brief) record.brief.stale = true;
  writeCase(record);
}

/**
 * טקסט חופשי שמתאר את התיק, לשימוש כהקשר לכל פעולת AI.
 * זהו החלק שהופך את הפרוטוקול ל"בנוי על התיק" ולא על ההקלטה בלבד.
 */
export function caseContext(record) {
  if (!record) return '';
  const lines = [];
  if (record.caseNumber) lines.push(`מספר תיק: ${record.caseNumber}`);
  if (record.court) lines.push(`בית הדין: ${record.court}`);
  if (record.subject) lines.push(`נושא: ${record.subject}`);
  if (record.parties?.length) {
    lines.push('הצדדים:');
    for (const p of record.parties) {
      const parts = [p.role, p.name].filter(Boolean).join(' — ');
      lines.push(`  · ${parts}${p.counsel ? ` (מיוצג/ת על ידי ${p.counsel})` : ''}`);
    }
  }
  if (record.panel?.length) {
    lines.push('ההרכב:');
    for (const j of record.panel) {
      lines.push(`  · ${[j.role, j.name].filter(Boolean).join(' — ')}`);
    }
  }
  if (record.notes) lines.push(`הערות: ${record.notes}`);
  if (record.brief?.text) {
    lines.push('', 'תדריך התיק:', record.brief.text);
  }
  return lines.join('\n');
}
