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

  const doc = new Document({
    sections: [{ properties: {}, children }],
    styles: {
      default: { document: { run: { font: FONT, rightToLeft: true } } },
    },
  });

  return Packer.toBuffer(doc);
}
