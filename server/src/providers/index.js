import * as elevenlabs from './elevenlabs.js';
import * as openai from './openai.js';
import * as custom from './custom.js';

const providers = { elevenlabs, openai, custom };

export function getProvider(name) {
  const key = name || process.env.STT_PROVIDER || 'elevenlabs';
  const provider = providers[key];
  if (!provider) throw new Error(`ספק תמלול לא מוכר: ${key}`);
  return { name: key, transcribe: provider.transcribe };
}
