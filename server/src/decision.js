// הכנת טיוטת החלטה או פסק דין על בסיס הפרוטוקול ותדריך התיק.
//
// זו טיוטה לעריכת הדיין — לא תחליף להכרעה. לכן שני כללים מנחים את
// הניסוח: המודל לא ממציא ממצא שלא נאמר בדיון או במסמכים, וכל מקום
// שדורש הכרעה שיפוטית מסומן במפורש במקום להיסתם בניסוח חלק.

import { ask, available, askJson, modelFor } from './claude.js';

export const DECISION_KINDS = {
  decision: {
    label: 'החלטה',
    guidance:
      'החלטה דיונית: מה נקבע להמשך הטיפול — מועדים, הפניות, צווים זמניים, הוראות לצדדים.',
  },
  ruling: {
    label: 'פסק דין',
    guidance:
      'פסק דין: הכרעה לגופה של התביעה, כולל נימוק הלכתי ומשפטי וסעד אופרטיבי מלא.',
  },
  minutes: {
    label: 'סיכום דיון',
    guidance:
      'סיכום דיון קצר לתיק: מה נטען, מה הוסכם, ומה נותר במחלוקת. בלי הכרעה.',
  },
};

const SYSTEM = `אתה עוזר משפטי בבית הדין הרבני בישראל. אתה מכין טיוטה עבור דיין, שיערוך ויכריע בעצמו.

כללים מחייבים:
1. הסתמך אך ורק על הפרוטוקול ועל תדריך התיק שצורפו. אל תמציא עובדה, תאריך, סכום או הסכמה שלא נאמרו.
2. אינך מכריע. במקום שנדרשת הכרעה שיפוטית — נסח את החלופות וסמן אותן במפורש בתוך [להכרעת בית הדין: ...].
3. פרט חסר שנדרש לניסוח (סכום, תאריך, מספר תיק) — סמן [חסר: ...] ואל תשלים אותו.
4. שמור על לשון בית הדין הרבני ועל מונחי ההלכה כלשונם.
5. אל תצטט מקור הלכתי או פסיקה אלא אם הוזכרו בפרוטוקול או במסמכים.
6. כתוב עברית ברורה ותמציתית, בגוף שלישי.

החזר JSON בלבד במבנה:
{
  "title": "כותרת (למשל: החלטה / פסק דין)",
  "opening": "פסקת פתיחה — מה בא לפני בית הדין ומתי התקיים הדיון",
  "facts": ["ממצא עובדתי שעלה בדיון או במסמכים"],
  "arguments": [{"side": "התובע/ת או הנתבע/ת", "gist": "עיקר הטענה כפי שנטענה"}],
  "discussion": "פסקאות הדיון והנימוק",
  "operative": ["סעיף אופרטיבי ממוספר — מה בית הדין מורה בפועל"],
  "openForCourt": ["נקודה שהושארה להכרעת בית הדין"],
  "missing": ["פרט שחסר כדי להשלים את הטיוטה"]
}`;

/** גוף הפרוטוקול כטקסט רציף, כפי שהוא נקרא. */
export function protocolText(session) {
  return session.segments
    .map((seg) => {
      const sp = session.speakers[seg.speaker] || {};
      const label = [sp.name, sp.role && sp.role !== sp.name ? `(${sp.role})` : '']
        .filter(Boolean)
        .join(' ') || seg.speaker;
      return `${label}: ${seg.text}`;
    })
    .join('\n');
}

export async function draftDecision(session, caseContext, { kind = 'decision', instructions = '' } = {}) {
  if (!available()) throw new Error('הכנת החלטה דורשת ANTHROPIC_API_KEY');
  const spec = DECISION_KINDS[kind] || DECISION_KINDS.decision;

  const parts = [`סוג המסמך המבוקש: ${spec.label}.`, spec.guidance, ''];
  if (caseContext) parts.push('── תדריך התיק ──', caseContext, '');
  parts.push('── פרוטוקול הדיון ──', protocolText(session), '');
  if (session.meta.hearingType) parts.push(`סוג הדיון: ${session.meta.hearingType}`);
  if (session.meta.date) parts.push(`תאריך הדיון: ${session.meta.date}`);
  if (instructions) parts.push('', '── הנחיות הדיין / הקלדן ──', instructions);

  const structured = await askJson({
    kind: 'decision',
    sessionId: session.id,
    caseId: session.meta.caseId || null,
    system: SYSTEM,
    user: parts.join('\n'),
    maxTokens: 24000,
    effort: 'high',
    thinking: true,
  });

  return {
    kind,
    kindLabel: spec.label,
    structured,
    text: toText(structured),
    instructions,
    generatedAt: new Date().toISOString(),
    model: modelFor('decision'),
  };
}

export function toText(d) {
  const out = [];
  if (d.title) out.push(d.title, '');
  if (d.opening) out.push(d.opening, '');
  if (d.facts?.length) {
    out.push('העובדות שאינן שנויות במחלוקת:');
    d.facts.forEach((f) => out.push('· ' + f));
    out.push('');
  }
  if (d.arguments?.length) {
    out.push('טענות הצדדים:');
    d.arguments.forEach((a) => out.push(`· ${a.side}: ${a.gist}`));
    out.push('');
  }
  if (d.discussion) out.push('דיון והכרעה:', d.discussion, '');
  if (d.operative?.length) {
    out.push('לפיכך בית הדין מורה:');
    d.operative.forEach((o, i) => out.push(`${hebrewLetter(i)}. ${o}`));
    out.push('');
  }
  if (d.openForCourt?.length) {
    out.push('— להכרעת בית הדין —');
    d.openForCourt.forEach((o) => out.push('· ' + o));
    out.push('');
  }
  if (d.missing?.length) {
    out.push('— פרטים חסרים להשלמה —');
    d.missing.forEach((m) => out.push('· ' + m));
  }
  return out.join('\n').trim();
}

// סעיפים בהחלטות בית הדין ממוספרים באותיות: א. ב. ג.
const LETTERS = 'אבגדהוזחטיכלמנסעפצקרשת';
function hebrewLetter(i) {
  return LETTERS[i] || String(i + 1);
}

/** שכתוב טיוטה קיימת לפי הערת הדיין, בלי לאבד את מה שכבר אושר. */
export async function reviseDecision(session, draft, note) {
  if (!available()) throw new Error('עריכת החלטה דורשת ANTHROPIC_API_KEY');
  const text = await ask({
    kind: 'decision',
    sessionId: session.id,
    caseId: session.meta.caseId || null,
    system:
      'אתה עורך טיוטת החלטה של בית הדין הרבני לפי הערת הדיין. שנה רק את מה שההערה מבקשת, ' +
      'ושמור על שאר הנוסח מילה במילה. אל תוסיף עובדות שלא היו בטיוטה. החזר את הנוסח המלא בלבד, בלי הסברים.',
    user: `── הטיוטה הנוכחית ──\n${draft.text}\n\n── הערת הדיין ──\n${note}`,
    maxTokens: 24000,
    effort: 'high',
  });
  return { ...draft, text: text.trim(), revisedAt: new Date().toISOString(), lastNote: note };
}
