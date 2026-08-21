// צנרת העיבוד: תמלול + הפרדת דוברים → ליטוש → מוכן לביקורת הקלדן.

import fs from 'fs';
import { readSession, writeSession, audioPath } from './store.js';
import { getProvider } from './providers/index.js';
import { refineSegments } from './refine.js';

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
  const provider = getProvider(session.meta.provider);
  const numSpeakers = session.meta.numSpeakers || process.env.STT_NUM_SPEAKERS || null;

  const segments = await provider.transcribe({
    buffer,
    filename: session.audioFile,
    mimetype: null,
    numSpeakers: numSpeakers ? Number(numSpeakers) : null,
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
  session.status = 'refining';
  writeSession(session);

  const { segments: refined, speakerRoles } = await refineSegments(segments, speakers, (done, total) => {
    const s = readSession(id);
    s.refineProgress = { done, total };
    writeSession(s);
  });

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
  session.status = 'ready';
  session.refineProgress = null;
  writeSession(session);
}
