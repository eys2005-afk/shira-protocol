// ElevenLabs Scribe: תמלול עברית + הפרדת דוברים (diarization) ברמת מילה.
// https://elevenlabs.io/docs/api-reference/speech-to-text

const API_URL = 'https://api.elevenlabs.io/v1/speech-to-text';

// מקטע חדש נפתח כשמתחלף דובר או כשיש שתיקה ארוכה — כך התפרצויות קצרות
// נשמרות כמקטע נפרד המשויך לדובר המתפרץ ולא נבלעות בדברי הדובר הראשי.
const MAX_GAP_SECONDS = 1.2;
const MAX_SEGMENT_SECONDS = 30;

export async function transcribe({ buffer, filename, mimetype, numSpeakers }) {
  const apiKey = process.env.ELEVENLABS_API_KEY;
  if (!apiKey) throw new Error('חסר ELEVENLABS_API_KEY בקובץ ‎.env');

  const form = new FormData();
  form.append('file', new Blob([buffer], { type: mimetype || 'audio/webm' }), filename || 'audio.webm');
  form.append('model_id', 'scribe_v1');
  form.append('language_code', 'heb');
  form.append('diarize', 'true');
  form.append('tag_audio_events', 'false');
  if (numSpeakers) form.append('num_speakers', String(numSpeakers));

  const res = await fetch(API_URL, {
    method: 'POST',
    headers: { 'xi-api-key': apiKey },
    body: form,
  });
  if (!res.ok) {
    const body = await res.text().catch(() => '');
    throw new Error(`ElevenLabs ‎${res.status}: ${body.slice(0, 500)}`);
  }
  const data = await res.json();
  return wordsToSegments(data.words || [], data.text || '');
}

function wordsToSegments(words, fullText) {
  const segments = [];
  let current = null;

  for (const w of words) {
    if (w.type === 'audio_event') continue;
    const speaker = w.speaker_id || 'speaker_0';
    const isSpacing = w.type === 'spacing';

    const needNew =
      !current ||
      (!isSpacing &&
        (current.speaker !== speaker ||
          w.start - current.end > MAX_GAP_SECONDS ||
          w.end - current.start > MAX_SEGMENT_SECONDS));

    if (needNew) {
      if (isSpacing) continue;
      if (current) segments.push(current);
      current = { speaker, start: w.start ?? 0, end: w.end ?? w.start ?? 0, text: w.text || '' };
    } else {
      current.text += w.text || '';
      if (!isSpacing) {
        current.end = w.end ?? current.end;
        current.speaker = speaker;
      }
    }
  }
  if (current) segments.push(current);

  if (!segments.length && fullText.trim()) {
    segments.push({ speaker: 'speaker_0', start: 0, end: 0, text: fullText.trim() });
  }

  return segments
    .map((s, i) => ({
      id: 'seg_' + (i + 1),
      speaker: s.speaker,
      start: round2(s.start),
      end: round2(s.end),
      text: s.text.trim(),
      reviewed: false,
      uncertain: false,
    }))
    .filter((s) => s.text.length > 0);
}

const round2 = (n) => Math.round((n || 0) * 100) / 100;
