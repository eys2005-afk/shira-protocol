// ליטוש הפרוטוקול באמצעות Claude: תיקון פיסוק וכתיב, ניקוי מילות מילוי
// (אה, אממ, כאילו), הצעת תפקיד לכל דובר, וסימון מקטעים שדורשים בדיקה
// אנושית — כדי שהקלדן יבקר ולא יקליד.

const API_URL = 'https://api.anthropic.com/v1/messages';
const BATCH_SIZE = 60;

const SYSTEM_PROMPT = `אתה עוזר להכנת פרוטוקול דיון בבית הדין הרבני בישראל מתוך תמלול אוטומטי.
עבור כל מקטע תמלול עליך להחזיר גרסה מלוטשת של הטקסט לפי הכללים:
1. תקן פיסוק, כתיב ורווחים. אל תשנה את משמעות הדברים ואל תוסיף תוכן שלא נאמר.
2. הסר מילות מילוי וגמגומים (אה, אממ, כאילו, יעני, חזרות מיותרות של מילה) — אך שמור על סגנון הדיבור ועל כל תוכן מהותי.
3. שמור מונחים הלכתיים ומשפטיים כלשונם (כתובה, גט, שלום בית, מזונות, צו עיקול, אב"ד, טו"ר וכו').
4. אם קטע נשמע משובש, קטוע או דו-משמעי — סמן uncertain=true כדי שהקלדן יאזין לו. במקום טקסט שלא ניתן לשחזר כתוב [לא ברור].
5. אל תאחד ואל תפצל מקטעים — החזר בדיוק את אותם מזהים (id) שקיבלת, באותו סדר.
6. בנוסף, נסה לזהות את תפקיד כל דובר מתוך תוכן דבריו (למשל: אב בית הדין, דיין, הבעל, האישה, ב"כ הבעל, ב"כ האישה, טוען רבני, עד, מזכיר). אם אין ודאות — השאר ריק.

החזר JSON בלבד, ללא טקסט נוסף, במבנה:
{"segments":[{"id":"seg_1","text":"...","uncertain":false}],"speakerRoles":{"speaker_0":"אב בית הדין"}}`;

export async function refineSegments(segments, speakers, onProgress) {
  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey) {
    // ללא מפתח — מדלגים על הליטוש; התמלול הגולמי עדיין שמיש.
    return { segments, speakerRoles: {} };
  }
  const model = process.env.ANTHROPIC_MODEL || 'claude-sonnet-5';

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

    const res = await fetch(API_URL, {
      method: 'POST',
      headers: {
        'x-api-key': apiKey,
        'anthropic-version': '2023-06-01',
        'content-type': 'application/json',
      },
      body: JSON.stringify({
        model,
        max_tokens: 8192,
        system: SYSTEM_PROMPT,
        messages: [{ role: 'user', content: JSON.stringify(payload) }],
      }),
    });
    if (!res.ok) {
      const body = await res.text().catch(() => '');
      throw new Error(`Anthropic ‎${res.status}: ${body.slice(0, 500)}`);
    }
    const data = await res.json();
    const text = (data.content || []).map((c) => c.text || '').join('');
    const parsed = parseJson(text);
    if (parsed) {
      for (const seg of parsed.segments || []) {
        if (seg && seg.id) refined.set(seg.id, seg);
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

  return { segments: merged, speakerRoles };
}

function parseJson(text) {
  const attempt = (t) => {
    try {
      return JSON.parse(t);
    } catch {
      return null;
    }
  };
  let parsed = attempt(text);
  if (parsed) return parsed;
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  if (start >= 0 && end > start) parsed = attempt(text.slice(start, end + 1));
  return parsed;
}
