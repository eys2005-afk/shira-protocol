// ספק גיבוי: OpenAI Whisper. תמלול עברית טוב אך ללא הפרדת דוברים —
// כל המקטעים משויכים לדובר יחיד, והקלדן מפצל ידנית בעורך.

const API_URL = 'https://api.openai.com/v1/audio/transcriptions';

export async function transcribe({ buffer, filename, mimetype }) {
  const apiKey = process.env.OPENAI_API_KEY;
  if (!apiKey) throw new Error('חסר OPENAI_API_KEY בקובץ ‎.env');

  const form = new FormData();
  form.append('file', new Blob([buffer], { type: mimetype || 'audio/webm' }), filename || 'audio.webm');
  form.append('model', 'whisper-1');
  form.append('language', 'he');
  form.append('response_format', 'verbose_json');

  const res = await fetch(API_URL, {
    method: 'POST',
    headers: { Authorization: `Bearer ${apiKey}` },
    body: form,
  });
  if (!res.ok) {
    const body = await res.text().catch(() => '');
    throw new Error(`OpenAI ‎${res.status}: ${body.slice(0, 500)}`);
  }
  const data = await res.json();

  return (data.segments || []).map((s, i) => ({
    id: 'seg_' + (i + 1),
    speaker: 'speaker_0',
    start: Math.round(s.start * 100) / 100,
    end: Math.round(s.end * 100) / 100,
    text: (s.text || '').trim(),
    reviewed: false,
    uncertain: false,
  })).filter((s) => s.text);
}
