import { authorizeAiRequest } from './lib/ai-auth';

type SpeechBody = {
  text?: string;
  voiceId?: string;
  speed?: number;
};

const env = (key: string) => {
  const nodeProcess = (globalThis as unknown as { process?: { env?: Record<string, string | undefined> } }).process;
  return nodeProcess?.env?.[key] ?? '';
};

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
  status,
  headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
});

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

export default async (request: Request) => {
  if (request.method !== 'GET' && request.method !== 'POST') return json({ error: 'Method not allowed' }, 405);
  const denied = await authorizeAiRequest(request);
  if (denied) return denied;
  const apiKey = env('ELEVENLABS_API_KEY');
  const defaultVoiceId = env('ELEVENLABS_VOICE_ID');

  if (request.method === 'GET') {
    return json({
      configured: Boolean(apiKey && defaultVoiceId),
      message: apiKey && defaultVoiceId
        ? 'ElevenLabs est prêt pour Basil.'
        : 'Ajoute ELEVENLABS_API_KEY et ELEVENLABS_VOICE_ID dans Netlify pour activer cette voix.',
    });
  }
  if (!apiKey) return json({ error: 'ElevenLabs n’est pas configuré.' }, 503);

  try {
    const body = await request.json() as SpeechBody;
    const text = body.text?.trim().slice(0, 3000);
    const voiceId = body.voiceId?.trim() || defaultVoiceId;
    if (!text) return json({ error: 'Texte à lire manquant.' }, 400);
    if (!voiceId) return json({ error: 'Identifiant de voix ElevenLabs manquant.' }, 503);

    const response = await fetch(`https://api.elevenlabs.io/v1/text-to-speech/${encodeURIComponent(voiceId)}?output_format=mp3_44100_128`, {
      method: 'POST',
      headers: {
        'xi-api-key': apiKey,
        'Content-Type': 'application/json',
        Accept: 'audio/mpeg',
      },
      body: JSON.stringify({
        text,
        model_id: env('ELEVENLABS_MODEL') || 'eleven_multilingual_v2',
        language_code: 'fr',
        voice_settings: { speed: clamp(Number(body.speed) || 0.92, 0.7, 1.2) },
      }),
    });
    if (!response.ok) {
      const detail = (await response.text()).slice(0, 300);
      return json({ error: `ElevenLabs HTTP ${response.status}`, detail }, response.status);
    }
    return new Response(response.body, {
      headers: {
        'Content-Type': response.headers.get('content-type') || 'audio/mpeg',
        'Cache-Control': 'no-store',
      },
    });
  } catch (error) {
    return json({ error: error instanceof Error ? error.message : 'Synthèse ElevenLabs impossible.' }, 500);
  }
};

export const config = { path: '/.netlify/functions/basil-voice' };
