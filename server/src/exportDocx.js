// ייצוא הפרוטוקול לקובץ Word בפורמט המקובל בבתי הדין הרבניים:
// כותרת עם פרטי התיק וההרכב, גוף עם שם הדובר מודגש ולאחריו דבריו, RTL מלא.

import {
  Document,
  Packer,
  Paragraph,
  TextRun,
  AlignmentType,
  BorderStyle,
} from 'docx';

const FONT = 'David';

function rtl(children, opts = {}) {
  return new Paragraph({
    bidirectional: true,
    alignment: opts.alignment || AlignmentType.RIGHT,
    spacing: { after: opts.after ?? 120 },
    border: opts.border,
    children,
  });
}

function run(text, opts = {}) {
  return new TextRun({
    text,
    font: FONT,
    rightToLeft: true,
    size: opts.size || 24, // חצאי נקודות: 24 = 12pt
    bold: opts.bold || false,
    underline: opts.underline ? {} : undefined,
  });
}

function hebrewDate(isoDate) {
  try {
    const d = new Date(isoDate + 'T12:00:00');
    return new Intl.DateTimeFormat('he-u-ca-hebrew', { dateStyle: 'long' }).format(d);
  } catch {
    return '';
  }
}

function formatDate(isoDate) {
  try {
    const d = new Date(isoDate + 'T12:00:00');
    return d.toLocaleDateString('he-IL');
  } catch {
    return isoDate || '';
  }
}

export async function buildProtocolDocx(session) {
  const { meta, speakers, segments } = session;
  const children = [];

  children.push(
    rtl([run('ב"ה', { size: 22 })], { alignment: AlignmentType.CENTER, after: 60 }),
    rtl([run(meta.court || 'בית הדין הרבני האזורי', { bold: true, size: 32 })], {
      alignment: AlignmentType.CENTER,
      after: 60,
    }),
    rtl([run('פרוטוקול דיון', { bold: true, size: 28, underline: true })], {
      alignment: AlignmentType.CENTER,
      after: 240,
    })
  );

  const detail = (label, value) =>
    value ? [rtl([run(label + ': ', { bold: true }), run(value)])] : [];

  children.push(
    ...detail('מספר תיק', meta.caseNumber),
    ...detail('סוג הדיון', meta.hearingType),
    ...detail(
      'תאריך',
      [hebrewDate(meta.date), formatDate(meta.date)].filter(Boolean).join(' — ')
    ),
    ...detail('בפני כבוד הדיינים', meta.judges),
    ...detail('נוכחים', meta.present)
  );

  children.push(
    rtl([run('')], {
      after: 240,
      border: { bottom: { style: BorderStyle.SINGLE, size: 6, color: '000000' } },
    })
  );

  for (const seg of segments) {
    const sp = speakers[seg.speaker] || {};
    const label = [sp.name, sp.role && sp.role !== sp.name ? `(${sp.role})` : '']
      .filter(Boolean)
      .join(' ') || seg.speaker;
    children.push(
      rtl([run(label + ':', { bold: true }), run(' ' + seg.text)])
    );
  }

  children.push(
    rtl([run('')], { after: 360 }),
    rtl([run('הופק באמצעות מערכת "שירה" — תמלול והפקת פרוטוקולים. הפרוטוקול בוקר ואושר על ידי הקלדן.', { size: 18 })])
  );

  return pack(children);
}

function pack(children) {
  const doc = new Document({
    sections: [{ properties: {}, children }],
    styles: {
      default: { document: { run: { font: FONT, rightToLeft: true } } },
    },
  });
  return Packer.toBuffer(doc);
}

/** מפריד את גוף הטקסט לפסקאות, ומדגיש שורות שהן כותרת סעיף. */
function bodyParagraphs(text) {
  return String(text || '')
    .split('\n')
    .map((line) => {
      const trimmed = line.trim();
      if (!trimmed) return rtl([run('')], { after: 60 });
      // שורה שמסתיימת בנקודתיים ואין בה משפט — כותרת סעיף
      const isHeading = /^[^.]{2,40}:$/.test(trimmed);
      return rtl([run(trimmed, { bold: isHeading })], { after: isHeading ? 60 : 120 });
    });
}

/**
 * ייצוא טיוטת החלטה / פסק דין. הטיוטה מסומנת ככזו בכותרת ובכותרת
 * התחתונה — מסמך שיצא מכאן לא אמור להתבלבל עם החלטה חתומה.
 */
export async function buildDecisionDocx(session, draft, caseRecord) {
  const meta = session.meta;
  const children = [];

  children.push(
    rtl([run('ב"ה', { size: 22 })], { alignment: AlignmentType.CENTER, after: 60 }),
    rtl([run(caseRecord?.court || meta.court || 'בית הדין הרבני האזורי', { bold: true, size: 32 })], {
      alignment: AlignmentType.CENTER,
      after: 60,
    }),
    rtl([run(draft.structured?.title || draft.kindLabel || 'החלטה', { bold: true, size: 28, underline: true })], {
      alignment: AlignmentType.CENTER,
      after: 60,
    }),
    rtl([run('טיוטה לעריכת בית הדין — אינה החלטה חתומה', { size: 20 })], {
      alignment: AlignmentType.CENTER,
      after: 240,
    })
  );

  const detail = (label, value) =>
    value ? [rtl([run(label + ': ', { bold: true }), run(value)])] : [];

  children.push(
    ...detail('מספר תיק', caseRecord?.caseNumber || meta.caseNumber),
    ...detail('תאריך הדיון', [hebrewDate(meta.date), formatDate(meta.date)].filter(Boolean).join(' — ')),
    ...detail('בפני כבוד הדיינים', meta.judges),
    rtl([run('')], {
      after: 240,
      border: { bottom: { style: BorderStyle.SINGLE, size: 6, color: '000000' } },
    })
  );

  children.push(...bodyParagraphs(draft.text));

  children.push(
    rtl([run('')], { after: 360 }),
    rtl([
      run(
        'טיוטה שהופקה באמצעות מערכת "שירה" על בסיס הפרוטוקול ומסמכי התיק. ' +
          'סימוני [להכרעת בית הדין] ו-[חסר] מציינים מקומות שדורשים השלמה של הדיין.',
        { size: 18 }
      ),
    ])
  );

  return pack(children);
}

/** ייצוא תדריך התיק — לקריאה לפני הדיון. */
export async function buildBriefDocx(caseRecord) {
  const children = [];
  children.push(
    rtl([run('תדריך תיק', { bold: true, size: 32 })], { alignment: AlignmentType.CENTER, after: 60 }),
    rtl([run(caseRecord.court || '', { size: 24 })], { alignment: AlignmentType.CENTER, after: 240 })
  );

  const detail = (label, value) =>
    value ? [rtl([run(label + ': ', { bold: true }), run(value)])] : [];

  children.push(
    ...detail('מספר תיק', caseRecord.caseNumber),
    ...detail('נושא', caseRecord.subject),
    ...detail('סטטוס', caseRecord.status),
    rtl([run('')], {
      after: 240,
      border: { bottom: { style: BorderStyle.SINGLE, size: 6, color: '000000' } },
    })
  );

  children.push(...bodyParagraphs(caseRecord.brief?.text || 'טרם הופק תדריך.'));

  if (caseRecord.brief?.skipped?.length) {
    children.push(
      rtl([run('')], { after: 240 }),
      rtl([run('מסמכים שלא נכללו:', { bold: true })]),
      ...caseRecord.brief.skipped.map((s) =>
        rtl([run(`· ${s.name} — ${s.reason}`, { size: 20 })], { after: 60 })
      )
    );
  }

  return pack(children);
}
