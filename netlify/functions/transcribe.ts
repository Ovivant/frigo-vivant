import { authorizeAiRequest } from './lib/ai-auth';

// Transcription d'un court enregistrement vocal (repli quand la reconnaissance
// du navigateur ne fonctionne pas, notamment dans l'app installée sur iPhone).
// Utilise ElevenLabs Speech-to-Text avec la clé déjà prévue pour la voix.

const env = (name: string) => {
  const runtime = (globalThis as unknown as { Netlify?: { env?: { get: (key: string) => string | undefined } } }).Netlify;
  return runtime?.env?.get(name) ?? process.env[name] ?? '';
};
const json = (body: unknown, status = 200) => Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } });
const maxBytes = 3 * 1024 * 1024;
const allowedTypes = /^audio\/(webm|mp4|aac|mpeg|ogg|wav|x-m4a)(;.*)?$/;

export default async (request: Request) => {
  if (request.method !== 'POST') return json({ error: 'Méthode non autorisée.' }, 405);
  const denied = await authorizeAiRequest(request);
  if (denied) return denied;
  const key = env('ELEVENLABS_API_KEY');
  if (!key) return json({ error: 'Transcription non configurée : ajoute ELEVENLABS_API_KEY sur Netlify.' }, 503);
  const type = request.headers.get('content-type') ?? '';
  if (!allowedTypes.test(type)) return json({ error: 'Format audio non pris en charge.' }, 415);
  try {
    const audio = await request.arrayBuffer();
    if (!audio.byteLength || audio.byteLength > maxBytes) return json({ error: 'Enregistrement trop long.' }, 413);
    const extension = type.includes('mp4') || type.includes('aac') || type.includes('m4a') ? 'm4a' : type.includes('mpeg') ? 'mp3' : type.includes('wav') ? 'wav' : type.includes('ogg') ? 'ogg' : 'webm';
    const form = new FormData();
    form.append('model_id', env('ELEVENLABS_STT_MODEL') || 'scribe_v1');
    form.append('language_code', 'fra');
    form.append('tag_audio_events', 'false');
    form.append('file', new Blob([audio], { type: type.split(';')[0] }), `parole.${extension}`);
    const response = await fetch('https://api.elevenlabs.io/v1/speech-to-text', {
      method: 'POST', headers: { 'xi-api-key': key }, body: form, signal: AbortSignal.timeout(20000),
    });
    if (!response.ok) return json({ error: 'La transcription a échoué.' }, 502);
    const payload = await response.json() as { text?: unknown };
    return json({ text: typeof payload.text === 'string' ? payload.text.trim().slice(0, 2000) : '' });
  } catch {
    return json({ error: 'Transcription indisponible pour le moment.' }, 502);
  }
};
