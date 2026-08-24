// בדיקה עצמית של המערכת על נתוני דוגמה:
//
//     npm run selftest --prefix server
//
// החלקים שאינם דורשים מפתח (חילוץ טקסט, תיקון עברית הפוכה, סיווג מסמכים,
// ייצוא Word, חישוב עלות) רצים תמיד. החלקים שדורשים ANTHROPIC_API_KEY
// (תדריך, החלטה, משימות) רצים רק אם המפתח מוגדר, ועולים כמה סנטים.

import 'dotenv/config';
import fs from 'fs';
import os from 'os';
import path from 'path';

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'shira-selftest-'));
process.env.DATA_DIR = TMP;

const [rtl, extract, cases, brief, decision, tasks, usage, exportDocx, claude, store] =
  await Promise.all([
    import('./rtl.js'),
    import('./extract.js'),
    import('./cases.js'),
    import('./brief.js'),
    import('./decision.js'),
    import('./tasks.js'),
    import('./usage.js'),
    import('./exportDocx.js'),
    import('./claude.js'),
    import('./store.js'),
  ]);

let failures = 0;
const check = (label, condition, detail = '') => {
  const mark = condition ? '✓' : '✗';
  if (!condition) failures += 1;
  console.log(`  ${mark} ${label}${!condition && detail ? '  — ' + detail : ''}`);
};

const CLAIM = `בית הדין הרבני האזורי חיפה
כתב תביעה לגירושין

התובע: משה כהן, ת.ז. 123456789
הנתבעת: שרה כהן, ת.ז. 987654321

הצדדים נישאו כדין ביום 12/05/2010. מנישואין אלו נולדו שלושה ילדים.
בשנים האחרונות עלו יחסי הצדדים על שרטון, והתובע עזב את הבית ביום 03/01/2026.

אשר על כן מתבקש בית הדין לחייב את הנתבעת בקבלת גט פיטורין, ולקבוע כי אינה
זכאית לכתובה בסך 120,000 ש"ח.`;

const DECISION_DOC = `בית הדין הרבני האזורי חיפה
החלטה

לאחר עיון בבקשה ובתגובה, בית הדין מורה על עיכוב יציאתו של המשיב מן הארץ
עד להסדרת ענייני הגט והרכוש. ניתן ביום 02/04/2026.`;

const SEGMENTS = [
  ['speaker_0', 'בית הדין פותח את הדיון. מי מייצג את הצדדים?'],
  ['speaker_1', 'אני מייצגת את הנתבעת. מרשתי מעוניינת בשלום בית ועומדת על כתובתה.'],
  ['speaker_2', 'זה לא נכון! היא עזבה את הבית!'],
  ['speaker_0', 'הצדדים יפנו ליחידת הסיוע תוך שלושים יום. ב"כ הנתבעת תגיש סיכומים עד 15/06/2026.'],
].map(([speaker, text], i) => ({
  id: `seg_${i + 1}`,
  speaker,
  start: i * 8,
  end: i * 8 + 7,
  text,
  reviewed: false,
}));

try {
  console.log('\n1. תיקון עברית הפוכה');
  check('שורה הפוכה מתוקנת', rtl.flipLine('ינברה ןידה תיבב').trim() === 'בבית הדין הרבני');
  check('מספר נשמר בסדרו', rtl.flipLine('1413054 קית').trim() === 'תיק 1413054');
  check('טקסט תקין לא נפגע', rtl.fix('בבית הדין הרבני האזורי') === 'בבית הדין הרבני האזורי');
  check('אנגלית לא נפגעת', rtl.fix('Case 123') === 'Case 123');
  // כך מחלץ PDF פולט מסמך עברי: העברית הפוכה, אבל מספרים ולטינית נשארים
  // בסדרם. היפוך נאיבי של כל השורה אינו משקף את הקלט האמיתי.
  const asPdfEmits = (line) =>
    [...line]
      .reverse()
      .join('')
      .replace(/[0-9]+(?:[.,:/-][0-9]+)*/g, (m) => [...m].reverse().join(''));
  const reversed = CLAIM.split('\n').map(asPdfEmits).join('\n');
  check('מסמך הפוך שלם מזוהה', rtl.isReversed(reversed));
  check('מסמך תקין אינו מזוהה כהפוך', !rtl.isReversed(CLAIM));
  check('מסמך הפוך שלם מתוקן', rtl.fix(reversed) === CLAIM, rtl.fix(reversed).slice(0, 120));

  console.log('\n2. סיווג מסמכים');
  check('כתב תביעה סווג', extract.classify('כתב תביעה לגירושין.pdf')?.category === 'claim');
  check('אישור מסירה נזרק', extract.classify('אישור מסירה אישית.pdf') === null);
  check('אגרה נזרקה', extract.classify('קבלה על תשלום אגרה.pdf') === null);
  check('החלטה נוהלית נזרקה', extract.classify('החלטה - קביעת מועד דיון.pdf') === null);
  check(
    'החלטה מהותית עולה בעדיפות',
    extract.classify('החלטה - שינוי מועד - בבקשה לעיקול')?.priority < 2,
    JSON.stringify(extract.classify('החלטה - שינוי מועד - בבקשה לעיקול'))
  );

  console.log('\n3. חילוץ טקסט');
  const asText = await extract.extractText(Buffer.from(CLAIM, 'utf8'), 'כתב תביעה.txt');
  check('טקסט חולץ', asText.text.includes('גט פיטורין'));
  check('מספיק תוכן כדי להיחשב שמיש', extract.isUseful(asText.text));
  check('מסמך ריק מזוהה כלא שמיש', !extract.isUseful('כמה מילים'));

  console.log('\n4. תיק ומסמכיו');
  const record = cases.createCase({
    caseNumber: '1234567/8',
    court: 'בית הדין הרבני האזורי חיפה',
    subject: 'גירושין',
  });
  cases.addDocument(record.id, { name: 'כתב תביעה לגירושין.pdf', ...extract.classify('כתב תביעה לגירושין.pdf') }, CLAIM);
  cases.addDocument(record.id, { name: 'החלטה בבקשה לעיכוב יציאה.pdf', ...extract.classify('החלטה בבקשה לעיכוב יציאה.pdf') }, DECISION_DOC);
  const loaded = cases.readCase(record.id);
  check('שני מסמכים נשמרו', loaded.documents.length === 2);
  check('טקסט המסמך נשלף בחזרה', cases.documentText(record.id, loaded.documents[0].id).includes('גט פיטורין'));
  const selection = brief.selectDocuments(loaded);
  check('שני המסמכים נבחרו לתדריך', selection.included.length === 2, JSON.stringify(selection.skipped));
  check('אומדן טוקנים סביר', selection.estimateTokens > 100 && selection.estimateTokens < 2000);

  console.log('\n5. ייצוא Word');
  const session = store.createSession({
    title: 'דיון הוכחות',
    caseId: record.id,
    caseNumber: '1234567/8',
    court: 'בית הדין הרבני האזורי חיפה',
    judges: 'הרב יעקב ישראלי — אב"ד',
    date: '2026-04-02',
  });
  session.segments = SEGMENTS;
  session.speakers = {
    speaker_0: { name: 'אב בית הדין', role: 'אב בית הדין' },
    speaker_1: { name: 'ב"כ הנתבעת', role: 'ב"כ האישה' },
    speaker_2: { name: 'התובע', role: 'הבעל' },
  };
  session.status = 'ready';
  store.writeSession(session);

  const protocolBlob = await exportDocx.buildProtocolDocx(session);
  check('קובץ פרוטוקול נוצר', protocolBlob.subarray(0, 2).toString() === 'PK' && protocolBlob.length > 5000);
  const mammoth = (await import('mammoth')).default;
  const body = (await mammoth.extractRawText({ buffer: protocolBlob })).value;
  check('כותרת בקובץ', body.includes('פרוטוקול דיון'));
  check('תאריך עברי הומר', /תשפ/.test(body), body.slice(0, 200));
  check('דברי הדוברים בקובץ', body.includes('יחידת הסיוע'));
  const briefBlob = await exportDocx.buildBriefDocx(cases.readCase(record.id));
  check('קובץ תדריך נוצר', briefBlob.length > 5000);

  console.log('\n6. חישוב עלות');
  usage.recordLlm({
    model: 'claude-opus-5',
    usage: { input_tokens: 1_000_000, output_tokens: 0 },
    kind: 'refine',
    sessionId: session.id,
  });
  const afterInput = usage.sessionCost(session.id).cost;
  check('מיליון טוקני קלט = $5', Math.abs(afterInput - 5) < 0.001, String(afterInput));
  usage.recordLlm({
    model: 'claude-opus-5',
    usage: { input_tokens: 0, output_tokens: 1_000_000 },
    kind: 'refine',
    sessionId: session.id,
  });
  check('מיליון טוקני פלט = $25', Math.abs(usage.sessionCost(session.id).cost - 30) < 0.001);
  usage.recordStt({ provider: 'openai', seconds: 3600, sessionId: session.id });
  check('שעת תמלול ב-OpenAI = $0.36', Math.abs(usage.sessionCost(session.id).cost - 30.36) < 0.001);
  const report = usage.summary();
  check('הסיכום מפולח לפי חודש', report.byMonth.length === 1);

  console.log('\n7. משימות');
  const manual = tasks.createTask({ title: 'הגשת סיכומים', owner: 'ב"כ התובע', dueDate: '2026-09-15' });
  check('משימה נוצרה', tasks.listTasks().length === 1);
  tasks.updateTask(manual.id, { status: 'done' });
  check('סימון בוצע נשמר', tasks.listTasks({ status: 'done' }).length === 1);

  if (!claude.available()) {
    console.log('\n8–10. חלקי ה-AI — דילוג (לא הוגדר ANTHROPIC_API_KEY)');
    console.log('     כדי לבדוק אותם: הגדירו מפתח ב-.env והריצו שוב.');
  } else {
    console.log(`\n8. תדריך תיק  (מודל: ${claude.modelFor('brief')})`);
    const generated = await brief.generateBrief(record.id);
    check('תדריך הופק', generated.text.length > 100);
    check('נושא זוהה', Boolean(generated.structured.subject), generated.structured.subject);
    check('צדדים זוהו', (generated.structured.parties || []).length >= 2);
    check('סעד מבוקש עלה בתדריך', /גט|כתובה/.test(generated.text));
    console.log('\n' + generated.text.split('\n').map((l) => '     ' + l).join('\n'));

    console.log('\n9. טיוטת החלטה');
    const context = cases.caseContext(cases.readCase(record.id));
    const draft = await decision.draftDecision(store.readSession(session.id), context, { kind: 'decision' });
    check('טיוטה הופקה', draft.text.length > 100);
    check('יש סעיף אופרטיבי', (draft.structured.operative || []).length > 0);
    check('יחידת הסיוע מהדיון נכנסה', /סיוע/.test(draft.text));
    console.log('\n' + draft.text.split('\n').slice(0, 25).map((l) => '     ' + l).join('\n'));

    console.log('\n10. חילוץ משימות מהפרוטוקול');
    const extracted = await tasks.extractFromSession(store.readSession(session.id), cases.readCase(record.id));
    check('נמצאה לפחות משימה אחת', extracted.length > 0);
    check('מועד יחסי הומר לתאריך', extracted.some((t) => t.dueDate), JSON.stringify(extracted));
    for (const t of extracted) {
      console.log(`     · ${t.title} — ${t.owner || '?'} — ${t.dueDate || t.dueText || 'ללא מועד'}`);
    }

    const total = usage.summary().total.cost - 30.36; // בניכוי הרישומים הסינתטיים
    console.log(`\n     עלות הבדיקה: $${total.toFixed(4)}`);
  }

  console.log(failures === 0 ? '\nכל הבדיקות עברו ✓\n' : `\n${failures} בדיקות נכשלו ✗\n`);
} finally {
  fs.rmSync(TMP, { recursive: true, force: true });
}

process.exit(failures === 0 ? 0 : 1);
