// צנרת העיבוד: תמלול + הפרדת דוברים → ליטוש על בסיס תיק → חילוץ
// משימות → מוכן לביקורת הקלדן.

import fs from 'fs';
import { readSession, writeSession, audioPath } from './store.js';
import { getProvider } from './providers/index.js';
import { refineSegments } from './refine.js';
import * as cases from './cases.js';
import * as tasks from './tasks.js';
import { available } from './claude.js';
import { recordStt } from './usage.js';

const running = new Set();

export function processSession(id) {
  if (running.has(id)) return;
  running.add(id);
  run(id)
    .catch((err) => {
      const session = readSession(id);
      if (session) {
        session.status = 'error';
        session.error = String(err.message || err);
        writeSession(session);
      }
      console.error(`[pipeline] ${id} failed:`, err);
    })
    .finally(() => running.delete(id));
}

async function run(id) {
  let session = readSession(id);
  if (!session || !session.audioFile) throw new Error('אין קובץ אודיו');

  session.status = 'transcribing';
  session.error = null;
  writeSession(session);

  const buffer = fs.readFileSync(audioPath(id, session));
  const providerName = session.meta.provider || process.env.STT_PROVIDER || 'elevenlabs';
  const provider = getProvider(providerName);
  const numSpeakers = session.meta.numSpeakers || process.env.STT_NUM_SPEAKERS || null;

  const segments = await provider.transcribe({
    buffer,
    filename: session.audioFile,
    mimetype: null,
    numSpeakers: numSpeakers ? Number(numSpeakers) : null,
  });

  // אורך ההקלטה נלקח מסוף המקטע האחרון — מדויק דיו לחישוב עלות,
  // ולא דורש כלי חיצוני לקריאת משך האודיו.
  const durationSeconds = segments.length ? segments[segments.length - 1].end : 0;
  recordStt({
    provider: providerName,
    seconds: durationSeconds,
    sessionId: id,
    caseId: session.meta.caseId || null,
  });

  // בניית טבלת דוברים ראשונית מהמקטעים
  const speakers = {};
  let n = 0;
  for (const seg of segments) {
    if (!speakers[seg.speaker]) {
      n += 1;
      speakers[seg.speaker] = { name: 'דובר ' + n, role: '' };
    }
  }

  session = readSession(id);
  session.segments = segments;
  session.speakers = speakers;
  session.durationSeconds = durationSeconds;
  session.status = 'refining';
  writeSession(session);

  // ההקשר מהתיק — הצדדים, ההרכב והתדריך — נשלח לליטוש כדי ששיוך
  // הדוברים ייעשה מול התיק ולא מתוך ניחוש.
  const caseRecord = session.meta.caseId ? cases.readCase(session.meta.caseId) : null;
  const caseContext = caseRecord ? cases.caseContext(caseRecord) : '';

  const { segments: refined, speakerRoles } = await refineSegments(
    segments,
    speakers,
    { caseContext, sessionId: id, caseId: session.meta.caseId || null },
    (done, total) => {
      const s = readSession(id);
      s.refineProgress = { done, total };
      writeSession(s);
    }
  );

  session = readSession(id);
  session.segments = refined;
  for (const [spkId, role] of Object.entries(speakerRoles)) {
    if (session.speakers[spkId] && role) {
      session.speakers[spkId].role = role;
      // אם לדובר עדיין שם גנרי — התפקיד המזוהה הופך לשם המוצג
      if (/^דובר \d+$/.test(session.speakers[spkId].name)) {
        session.speakers[spkId].name = role;
      }
    }
  }
  session.usedCaseContext = Boolean(caseContext);
  session.status = 'ready';
  session.refineProgress = null;
  writeSession(session);

  // חילוץ המשימות הוא בונוס — כישלון בו לא הופך דיון מוכן לשגוי.
  if (available()) {
    try {
      const created = await tasks.extractFromSession(readSession(id), caseRecord);
      const s = readSession(id);
      s.taskCount = created.length;
      writeSession(s);
    } catch (err) {
      console.error(`[pipeline] ${id} task extraction failed:`, err.message);
    }
  }
}
