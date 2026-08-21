import 'dotenv/config';
import express from 'express';
import cors from 'cors';
import multer from 'multer';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

import {
  createSession,
  readSession,
  writeSession,
  listSessions,
  deleteSession,
  saveAudio,
  audioPath,
} from './store.js';
import { processSession } from './pipeline.js';
import { buildProtocolDocx } from './exportDocx.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const app = express();
app.use(cors());
app.use(express.json({ limit: '10mb' }));

const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 1024 * 1024 * 1024 } });

app.get('/api/health', (req, res) => {
  res.json({
    ok: true,
    providers: {
      elevenlabs: Boolean(process.env.ELEVENLABS_API_KEY),
      openai: Boolean(process.env.OPENAI_API_KEY),
      custom: Boolean(process.env.CUSTOM_STT_URL),
      refine: Boolean(process.env.ANTHROPIC_API_KEY),
    },
    defaultProvider: process.env.STT_PROVIDER || 'elevenlabs',
  });
});

app.get('/api/sessions', (req, res) => {
  res.json(listSessions());
});

app.post('/api/sessions', upload.single('audio'), (req, res) => {
  if (!req.file) return res.status(400).json({ error: 'חסר קובץ אודיו' });
  const meta = {};
  for (const key of ['title', 'caseNumber', 'court', 'hearingType', 'judges', 'present', 'date', 'provider', 'numSpeakers']) {
    if (req.body[key]) meta[key] = req.body[key];
  }
  const session = createSession(meta);
  session.audioFile = saveAudio(session.id, req.file.originalname, req.file.buffer);
  writeSession(session);
  processSession(session.id);
  res.status(201).json(session);
});

app.get('/api/sessions/:id', (req, res) => {
  const session = readSession(req.params.id);
  if (!session) return res.status(404).json({ error: 'לא נמצא' });
  res.json(session);
});

app.put('/api/sessions/:id', (req, res) => {
  const session = readSession(req.params.id);
  if (!session) return res.status(404).json({ error: 'לא נמצא' });
  const { meta, speakers, segments } = req.body || {};
  if (meta) session.meta = { ...session.meta, ...meta };
  if (speakers) session.speakers = speakers;
  if (segments) session.segments = segments;
  writeSession(session);
  res.json(session);
});

app.post('/api/sessions/:id/reprocess', (req, res) => {
  const session = readSession(req.params.id);
  if (!session) return res.status(404).json({ error: 'לא נמצא' });
  if (req.body?.provider) {
    session.meta.provider = req.body.provider;
    writeSession(session);
  }
  processSession(session.id);
  res.json({ ok: true });
});

app.delete('/api/sessions/:id', (req, res) => {
  deleteSession(req.params.id);
  res.json({ ok: true });
});

app.get('/api/sessions/:id/audio', (req, res) => {
  const session = readSession(req.params.id);
  if (!session || !session.audioFile) return res.status(404).end();
  res.sendFile(audioPath(session.id, session));
});

app.get('/api/sessions/:id/export.docx', async (req, res) => {
  const session = readSession(req.params.id);
  if (!session) return res.status(404).json({ error: 'לא נמצא' });
  try {
    const buffer = await buildProtocolDocx(session);
    const name = `protocol-${session.meta.caseNumber || session.id}.docx`;
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document');
    res.setHeader('Content-Disposition', `attachment; filename="${encodeURIComponent(name)}"`);
    res.send(buffer);
  } catch (err) {
    res.status(500).json({ error: String(err.message || err) });
  }
});

// בסביבת ייצור — הגשת ה-client הבנוי
const clientDist = path.join(__dirname, '..', '..', 'client', 'dist');
if (fs.existsSync(clientDist)) {
  app.use(express.static(clientDist));
  app.get(/^(?!\/api\/).*/, (req, res) => res.sendFile(path.join(clientDist, 'index.html')));
}

const PORT = process.env.PORT || 3001;
app.listen(PORT, () => {
  console.log(`שירה — שרת פרוטוקולים פועל על פורט ${PORT}`);
});
