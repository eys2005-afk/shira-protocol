// ליטוש הפרוטוקול: תיקון פיסוק וכתיב, ניקוי מילות מילוי, שיוך תפקיד
// לכל דובר, וסימון מקטעים שדורשים האזנה של הקלדן.
//
// כאשר לדיון משויך תיק, תדריך התיק נשלח כהקשר קבוע. זה משנה את איכות
// שיוך הדוברים מהותית: במקום לנחש "כנראה זו האישה" לפי תוכן הדברים,
// המודל מקבל את שמות הצדדים, ההרכב ובאי הכוח מראש. ההקשר נשמר במטמון
// ולכן חוזר על עצמו בכל אצווה כמעט בלי עלות.

import { ask, available, parseJson, modelFor } from './claude.js';

const BATCH_SIZE = 60;

const SYSTEM = `אתה עוזר להכנת פרוטוקול דיון בבית הדין הרבני בישראל מתוך תמלול אוטומטי.
עבור כל מקטע תמלול עליך להחזיר גרסה מלוטשת של הטקסט לפי הכללים:
1. תקן פיסוק, כתיב ורווחים. אל תשנה את משמעות הדברים ואל תוסיף תוכן שלא נאמר.
2. הסר מילות מילוי וגמגומים (אה, אממ, כאילו, יעני, חזרות מיותרות של מילה) — אך שמור על סגנון הדיבור ועל כל תוכן מהותי.
3. שמור מונחים הלכתיים ומשפטיים כלשונם (כתובה, גט, שלום בית, מזונות, צו עיקול, אב"ד, טו"ר וכו').
4. אם קטע נשמע משובש, קטוע או דו-משמעי — סמן uncertain=true כדי שהקלדן יאזין לו. במקום טקסט שלא ניתן לשחזר כתוב [לא ברור].
5. אל תאחד ואל תפצל מקטעים — החזר בדיוק את אותם מזהים (id) שקיבלת, באותו סדר.
6. זהה את תפקיד כל דובר. אם צורף תדריך תיק — השתמש בו: שמות הצדדים, באי הכוח וההרכב מופיעים שם, והם הנכונים. שייך דובר לשם מהתדריך רק כשתוכן הדברים תומך בכך; בספק השאר ריק.

החזר JSON בלבד, ללא טקסט נוסף, במבנה:
{"segments":[{"id":"seg_1","text":"...","uncertain":false}],"speakerRoles":{"speaker_0":"אב בית הדין"}}`;

export async function refineSegments(
  segments,
  speakers,
  { caseContext = '', sessionId = null, caseId = null } = {},
  onProgress
) {
  if (!available()) {
    // ללא מפתח — מדלגים על הליטוש; התמלול הגולמי עדיין שמיש לביקורת.
    return { segments, speakerRoles: {}, refined: false };
  }

  // ההקשר הקבוע יושב ראשון ומסומן למטמון; רק המקטעים משתנים בין אצוות.
  const system = [{ text: SYSTEM }];
  if (caseContext) {
    system.push({
      text: 'להלן תדריך התיק שבו מתקיים הדיון. השתמש בו לזיהוי הדוברים ולהבנת ההקשר:\n\n' + caseContext,
      cache: true,
    });
  } else {
    system[0].cache = true;
  }

  const refined = new Map();
  const speakerRoles = {};

  for (let i = 0; i < segments.length; i += BATCH_SIZE) {
    const batch = segments.slice(i, i + BATCH_SIZE);
    const payload = {
      speakers: Object.fromEntries(
        Object.entries(speakers).map(([id, s]) => [id, s.role || s.name || ''])
      ),
      segments: batch.map((s) => ({ id: s.id, speaker: s.speaker, text: s.text })),
    };

    const text = await ask({
      kind: 'refine',
      sessionId,
      caseId,
      system,
      user: JSON.stringify(payload),
      maxTokens: 16000,
      effort: 'medium', // תיקון פיסוק אינו דורש חשיבה עמוקה, ורץ עשרות פעמים
    });

    const parsed = parseJson(text);
    if (parsed) {
      for (const seg of parsed.segments || []) {
        if (seg?.id) refined.set(seg.id, seg);
      }
      Object.assign(speakerRoles, parsed.speakerRoles || {});
    }
    onProgress?.(Math.min(i + BATCH_SIZE, segments.length), segments.length);
  }

  const merged = segments.map((s) => {
    const r = refined.get(s.id);
    if (!r || typeof r.text !== 'string' || !r.text.trim()) return s;
    return { ...s, text: r.text.trim(), uncertain: Boolean(r.uncertain) };
  });

  return { segments: merged, speakerRoles, refined: true, model: modelFor('refine') };
}
