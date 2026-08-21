// ספק מותאם אישית — למשל מודל ivrit.ai (Whisper מכוונן לעברית) בשילוב
// pyannote להפרדת דוברים, מאוחסן על RunPod / שרת GPU משלכם.
//
// חוזה ה-API הצפוי: POST <CUSTOM_STT_URL> עם גוף multipart (שדה "file"),
// כותרת Authorization: Bearer <CUSTOM_STT_TOKEN> אם הוגדר טוקן.
// תשובה: JSON — { "segments": [ { "speaker": "speaker_0", "start": 0.0, "end": 3.2, "text": "..." } ] }

export async function transcribe({ buffer, filename, mimetype }) {
  const url = process.env.CUSTOM_STT_URL;
  if (!url) throw new Error('חסר CUSTOM_STT_URL בקובץ ‎.env');

  const form = new FormData();
  form.append('file', new Blob([buffer], { type: mimetype || 'audio/webm' }), filename || 'audio.webm');

  const headers = {};
  if (process.env.CUSTOM_STT_TOKEN) headers.Authorization = `Bearer ${process.env.CUSTOM_STT_TOKEN}`;

  const res = await fetch(url, { method: 'POST', headers, body: form });
  if (!res.ok) {
    const body = await res.text().catch(() => '');
    throw new Error(`Custom STT ‎${res.status}: ${body.slice(0, 500)}`);
  }
  const data = await res.json();

  return (data.segments || []).map((s, i) => ({
    id: 'seg_' + (i + 1),
    speaker: s.speaker || 'speaker_0',
    start: Math.round((s.start || 0) * 100) / 100,
    end: Math.round((s.end || 0) * 100) / 100,
    text: (s.text || '').trim(),
    reviewed: false,
    uncertain: false,
  })).filter((s) => s.text);
}
