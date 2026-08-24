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
import { buildProtocolDocx, buildDecisionDocx, buildBriefDocx } from './exportDocx.js';
import * as cases from './cases.js';
import * as tasks from './tasks.js';
import * as usage from './usage.js';
import { extractText, classify } from './extract.js';
import { generateBrief, selectDocuments } from './brief.js';
import { draftDecision, reviseDecision, DECISION_KINDS } from './decision.js';
import { available as claudeAvailable, modelFor } from './claude.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const app = express();
app.use(cors());
app.use(express.json({ limit: '10mb' }));

const uploadAudio = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 1024 * 1024 * 1024 },
});
const uploadDocs = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 60 * 1024 * 1024, files: 40 },
});

// עוטף מטפל אסינכרוני כדי שדחייה תגיע ל-handler השגיאות ולא תיפול בשקט.
const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

const notFound = (res, what = 'לא נמצא') => res.status(404).json({ error: what });

// ── בריאות המערכת ──────────────────────────────────────────────────────

app.get('/api/health', (req, res) => {
  res.json({
    ok: true,
    providers: {
      elevenlabs: Boolean(process.env.ELEVENLABS_API_KEY),
      openai: Boolean(process.env.OPENAI_API_KEY),
      custom: Boolean(process.env.CUSTOM_STT_URL),
      claude: claudeAvailable(),
    },
    defaultProvider: process.env.STT_PROVIDER || 'elevenlabs',
    models: { general: modelFor('brief'), refine: modelFor('refine') },
    decisionKinds: Object.entries(DECISION_KINDS).map(([id, v]) => ({ id, label: v.label })),
  });
});

// ── תיקים ──────────────────────────────────────────────────────────────

app.get('/api/cases', (req, res) => res.json(cases.listCases()));

app.post('/api/cases', (req, res) => {
  const fields = pick(req.body, ['caseNumber', 'court', 'subject', 'status', 'notes', 'parties', 'panel']);
  res.status(201).json(cases.createCase(fields));
});

app.get('/api/cases/:id', (req, res) => {
  const record = cases.readCase(req.params.id);
  if (!record) return notFound(res, 'תיק לא נמצא');
  res.json({ ...record, sessions: listSessions({ caseId: record.id }) });
});

app.put('/api/cases/:id', (req, res) => {
  const record = cases.readCase(req.params.id);
  if (!record) return notFound(res, 'תיק לא נמצא');
  Object.assign(
    record,
    pick(req.body, ['caseNumber', 'court', 'subject', 'status', 'notes', 'parties', 'panel'])
  );
  cases.writeCase(record);
  res.json(record);
});

app.delete('/api/cases/:id', (req, res) => {
  cases.deleteCase(req.params.id);
  res.json({ ok: true });
});

app.get('/api/cases/:id/sessions', (req, res) => res.json(listSessions({ caseId: req.params.id })));

// ── מסמכי תיק ──────────────────────────────────────────────────────────

app.post(
  '/api/cases/:id/documents',
  uploadDocs.array('files'),
  wrap(async (req, res) => {
    const record = cases.readCase(req.params.id);
    if (!record) return notFound(res, 'תיק לא נמצא');
    if (!req.files?.length) return res.status(400).json({ error: 'לא צורפו קבצים' });

    const added = [];
    const rejected = [];

    for (const file of req.files) {
      // דפדפנים שולחים שם קובץ בעברית ב-latin1; בלי התיקון הסיווג נכשל.
      const name = Buffer.from(file.originalname, 'latin1').toString('utf8');
      const info = classify(name);
      if (!info) {
        rejected.push({ name, reason: 'מסמך טכני שאינו רלוונטי לדיון' });
        continue;
      }
      try {
        const { text, pages, chars, rtlFixed } = await extractText(file.buffer, name);
        added.push(
          cases.addDocument(
            record.id,
            {
              name,
              filename: name,
              date: req.body.date || '',
              category: info.category,
              priority: info.priority,
              full: info.full,
              pages,
              chars,
              rtlFixed,
            },
            text
          )
        );
      } catch (err) {
        rejected.push({ name, reason: 'חילוץ הטקסט נכשל: ' + err.message });
      }
    }

    res.status(201).json({ added, rejected, documents: cases.readCase(record.id).documents });
  })
);

app.get('/api/cases/:id/documents/:docId/text', (req, res) => {
  const record = cases.readCase(req.params.id);
  if (!record) return notFound(res, 'תיק לא נמצא');
  res.json({ text: cases.documentText(req.params.id, req.params.docId) });
});

app.delete('/api/cases/:id/documents/:docId', (req, res) => {
  cases.removeDocument(req.params.id, req.params.docId);
  res.json({ ok: true });
});

// ── תדריך תיק ──────────────────────────────────────────────────────────

/** תצוגה מקדימה: מה ייכנס לתדריך ומה יידחה — בלי לשלם על קריאה למודל. */
app.get('/api/cases/:id/brief/preview', (req, res) => {
  const record = cases.readCase(req.params.id);
  if (!record) return notFound(res, 'תיק לא נמצא');
  const budget = Number(req.query.budget) || undefined;
  const { included, skipped, estimateTokens } = selectDocuments(record, budget);
  res.json({
    included: included.map((d) => ({ id: d.id, name: d.name, category: d.category, truncated: d.truncated })),
    skipped,
    estimateTokens,
  });
});

app.post(
  '/api/cases/:id/brief',
  wrap(async (req, res) => {
    const brief = await generateBrief(req.params.id, {
      budgetTokens: Number(req.body?.budgetTokens) || undefined,
    });
    res.json(brief);
  })
);

app.get(
  '/api/cases/:id/brief.docx',
  wrap(async (req, res) => {
    const record = cases.readCase(req.params.id);
    if (!record) return notFound(res, 'תיק לא נמצא');
    send(res, await buildBriefDocx(record), `brief-${record.caseNumber || record.id}.docx`);
  })
);

// ── דיונים ─────────────────────────────────────────────────────────────

app.get('/api/sessions', (req, res) => res.json(listSessions({ caseId: req.query.caseId || null })));

app.post('/api/sessions', uploadAudio.single('audio'), (req, res) => {
  if (!req.file) return res.status(400).json({ error: 'חסר קובץ אודיו' });
  const meta = pick(req.body, [
    'title', 'caseId', 'caseNumber', 'court', 'hearingType',
    'judges', 'present', 'date', 'provider', 'numSpeakers',
  ]);

  // שיוך לתיק ממלא את פרטי הכותרת אוטומטית — אלה בדיוק הפרטים שהקלדן
  // היה מקליד ידנית בכל דיון.
  if (meta.caseId) {
    const record = cases.readCase(meta.caseId);
    if (record) {
      meta.caseNumber ||= record.caseNumber;
      meta.court ||= record.court;
      meta.judges ||= record.panel.map((p) => p.name).filter(Boolean).join(', ');
      meta.title ||= [record.caseNumber, record.subject].filter(Boolean).join(' — ');
    }
  }

  const session = createSession(meta);
  session.audioFile = saveAudio(session.id, req.file.originalname, req.file.buffer);
  writeSession(session);
  processSession(session.id);
  res.status(201).json(session);
});

app.get('/api/sessions/:id', (req, res) => {
  const session = readSession(req.params.id);
  if (!session) return notFound(res);
  res.json({ ...session, cost: usage.sessionCost(session.id) });
});

app.put('/api/sessions/:id', (req, res) => {
  const session = readSession(req.params.id);
  if (!session) return notFound(res);
  const { meta, speakers, segments, decision } = req.body || {};
  if (meta) session.meta = { ...session.meta, ...meta };
  if (speakers) session.speakers = speakers;
  if (segments) session.segments = segments;
  if (decision) session.decision = { ...session.decision, ...decision };
  writeSession(session);
  res.json(session);
});

app.post('/api/sessions/:id/reprocess', (req, res) => {
  const session = readSession(req.params.id);
  if (!session) return notFound(res);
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

app.get(
  '/api/sessions/:id/export.docx',
  wrap(async (req, res) => {
    const session = readSession(req.params.id);
    if (!session) return notFound(res);
    send(res, await buildProtocolDocx(session), `protocol-${session.meta.caseNumber || session.id}.docx`);
  })
);

// ── החלטות ─────────────────────────────────────────────────────────────

app.post(
  '/api/sessions/:id/decision',
  wrap(async (req, res) => {
    const session = readSession(req.params.id);
    if (!session) return notFound(res);
    if (session.status !== 'ready') {
      return res.status(400).json({ error: 'הפרוטוקול עדיין בעיבוד' });
    }
    const record = session.meta.caseId ? cases.readCase(session.meta.caseId) : null;
    const draft = await draftDecision(session, record ? cases.caseContext(record) : '', {
      kind: req.body?.kind,
      instructions: req.body?.instructions || '',
    });
    const fresh = readSession(req.params.id);
    fresh.decision = draft;
    writeSession(fresh);
    res.json(draft);
  })
);

app.post(
  '/api/sessions/:id/decision/revise',
  wrap(async (req, res) => {
    const session = readSession(req.params.id);
    if (!session?.decision) return notFound(res, 'אין טיוטה לעריכה');
    if (!req.body?.note) return res.status(400).json({ error: 'חסרה הערה' });
    const revised = await reviseDecision(session, session.decision, req.body.note);
    const fresh = readSession(req.params.id);
    fresh.decision = revised;
    writeSession(fresh);
    res.json(revised);
  })
);

app.get(
  '/api/sessions/:id/decision.docx',
  wrap(async (req, res) => {
    const session = readSession(req.params.id);
    if (!session?.decision) return notFound(res, 'אין טיוטה לייצוא');
    const record = session.meta.caseId ? cases.readCase(session.meta.caseId) : null;
    send(
      res,
      await buildDecisionDocx(session, session.decision, record),
      `decision-${session.meta.caseNumber || session.id}.docx`
    );
  })
);

// ── משימות ─────────────────────────────────────────────────────────────

app.get('/api/tasks', (req, res) =>
  res.json(
    tasks.listTasks({
      caseId: req.query.caseId || null,
      sessionId: req.query.sessionId || null,
      status: req.query.status || null,
    })
  )
);

app.post('/api/tasks', (req, res) => res.status(201).json(tasks.createTask(req.body || {})));

app.put('/api/tasks/:id', (req, res) => {
  const task = tasks.updateTask(req.params.id, req.body || {});
  if (!task) return notFound(res, 'משימה לא נמצאה');
  res.json(task);
});

app.delete('/api/tasks/:id', (req, res) => {
  tasks.deleteTask(req.params.id);
  res.json({ ok: true });
});

app.post(
  '/api/sessions/:id/tasks/extract',
  wrap(async (req, res) => {
    const session = readSession(req.params.id);
    if (!session) return notFound(res);
    const record = session.meta.caseId ? cases.readCase(session.meta.caseId) : null;
    res.json(await tasks.extractFromSession(session, record));
  })
);

// ── עלויות ─────────────────────────────────────────────────────────────

app.get('/api/usage', (req, res) => res.json(usage.summary()));

// ── הגשת הממשק הבנוי ───────────────────────────────────────────────────

const clientDist = path.join(__dirname, '..', '..', 'client', 'dist');
if (fs.existsSync(clientDist)) {
  app.use(express.static(clientDist));
  app.get(/^(?!\/api\/).*/, (req, res) => res.sendFile(path.join(clientDist, 'index.html')));
}

// שגיאה שלא נתפסה חוזרת כ-JSON בעברית ולא כדף HTML של Express.
app.use((err, req, res, next) => {
  console.error('[api]', err);
  if (res.headersSent) return next(err);
  res.status(err.status || 500).json({ error: String(err.message || err) });
});

function pick(source, keys) {
  const out = {};
  for (const key of keys) if (source?.[key] !== undefined) out[key] = source[key];
  return out;
}

function send(res, buffer, name) {
  res.setHeader(
    'Content-Type',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
  );
  res.setHeader('Content-Disposition', `attachment; filename="${encodeURIComponent(name)}"`);
  res.send(buffer);
}

const PORT = process.env.PORT || 3001;
app.listen(PORT, () => {
  console.log(`שירה — שרת פרוטוקולים פועל על פורט ${PORT}`);
});
