import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { SESSIONS_DIR } from './paths.js';

export const DATA_DIR = SESSIONS_DIR;

fs.mkdirSync(DATA_DIR, { recursive: true });

function sessionDir(id) {
  if (!/^[a-z0-9-]+$/.test(id)) throw new Error('bad session id');
  return path.join(DATA_DIR, id);
}

export function newId() {
  return crypto.randomUUID().slice(0, 13).replace(/[^a-z0-9-]/g, 'x');
}

export function createSession(meta) {
  const id = newId();
  const dir = sessionDir(id);
  fs.mkdirSync(dir, { recursive: true });
  const session = {
    id,
    createdAt: new Date().toISOString(),
    status: 'uploaded', // uploaded | transcribing | refining | ready | error
    error: null,
    meta: {
      title: '',
      caseId: '', // שיוך לתיק — מה שהופך את הפרוטוקול לבנוי על התיק
      caseNumber: '',
      court: '',
      hearingType: '',
      judges: '',
      present: '',
      date: new Date().toISOString().slice(0, 10),
      ...meta,
    },
    audioFile: null,
    speakers: {},
    segments: [],
    decision: null, // טיוטת החלטה / פסק דין שהופקה מהפרוטוקול
  };
  writeSession(session);
  return session;
}

export function writeSession(session) {
  const dir = sessionDir(session.id);
  fs.mkdirSync(dir, { recursive: true });
  const tmp = path.join(dir, 'meta.json.tmp');
  fs.writeFileSync(tmp, JSON.stringify(session, null, 2));
  fs.renameSync(tmp, path.join(dir, 'meta.json'));
}

export function readSession(id) {
  let file;
  try {
    file = path.join(sessionDir(id), 'meta.json');
  } catch {
    return null;
  }
  if (!fs.existsSync(file)) return null;
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}

export function listSessions({ caseId = null } = {}) {
  if (!fs.existsSync(DATA_DIR)) return [];
  return fs
    .readdirSync(DATA_DIR)
    .map((id) => {
      try {
        return readSession(id);
      } catch {
        return null;
      }
    })
    .filter(Boolean)
    .filter((s) => !caseId || s.meta.caseId === caseId)
    .map(({ id, createdAt, status, meta, segments, decision }) => ({
      id,
      createdAt,
      status,
      meta,
      segmentCount: segments.length,
      reviewedCount: segments.filter((s) => s.reviewed).length,
      hasDecision: Boolean(decision),
      durationSeconds: segments.length ? segments[segments.length - 1].end : 0,
    }))
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export function deleteSession(id) {
  fs.rmSync(sessionDir(id), { recursive: true, force: true });
}

export function saveAudio(id, originalName, buffer) {
  const ext = (path.extname(originalName || '').toLowerCase() || '.webm').replace(/[^.a-z0-9]/g, '');
  const name = 'audio' + ext;
  fs.writeFileSync(path.join(sessionDir(id), name), buffer);
  return name;
}

export function audioPath(id, session) {
  return path.join(sessionDir(id), session.audioFile);
}
