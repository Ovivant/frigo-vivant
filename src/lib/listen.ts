import { bestVoiceAlternative, getVoiceRecognition, type VoiceRecognition } from './voice';
import { getCurrentSession } from './supabaseClient';

// Écoute mains libres, robuste :
// 1. reconnaissance du navigateur quand elle fonctionne (Chrome, Safari) ;
// 2. sinon (app installée sur iPhone, erreurs répétées), enregistrement court
//    découpé sur les silences, transcrit côté serveur (fonction `transcribe`).

export type ListenMode = 'browser' | 'server';

export interface ListenerCallbacks {
  onText: (text: string) => void;
  onInterim?: (text: string) => void;
  onStatus?: (message: string) => void;
  onStop?: (reason: string) => void;
}

export interface Listener {
  start: () => Promise<void>;
  stop: () => void;
  /** Coupe le micro le temps que Sarah parle, pour qu'elle ne s'entende pas. */
  pause: () => void;
  resume: () => void;
  mode: () => ListenMode;
}

const isIosStandalone = () => {
  if (typeof window === 'undefined') return false;
  const ios = /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const standalone = (navigator as Navigator & { standalone?: boolean }).standalone === true || window.matchMedia?.('(display-mode: standalone)').matches;
  return ios && standalone;
};

const canRecord = () => typeof window !== 'undefined' && typeof MediaRecorder !== 'undefined' && Boolean(navigator.mediaDevices?.getUserMedia);
const recorderType = () => ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/aac'].find((type) => MediaRecorder.isTypeSupported?.(type)) ?? '';

let preferredMode: ListenMode | null = null;
export const initialListenMode = (): ListenMode | null => {
  if (preferredMode) return preferredMode;
  if (getVoiceRecognition() && !isIosStandalone()) return 'browser';
  if (canRecord()) return 'server';
  return getVoiceRecognition() ? 'browser' : null;
};
export const canListen = () => initialListenMode() !== null;

export async function transcribeAudio(blob: Blob): Promise<string> {
  const session = await getCurrentSession();
  if (!session?.access_token) throw new Error('Connecte-toi pour la transcription vocale.');
  const response = await fetch('/.netlify/functions/transcribe', {
    method: 'POST',
    headers: { 'Content-Type': blob.type || 'application/octet-stream', Authorization: `Bearer ${session.access_token}` },
    body: blob,
  });
  const body = await response.json().catch(() => ({})) as { text?: string; error?: string };
  if (!response.ok) throw new Error(body.error || 'Transcription impossible.');
  return (body.text ?? '').trim();
}

export function createListener(callbacks: ListenerCallbacks): Listener {
  let mode: ListenMode = initialListenMode() ?? 'browser';
  let wanted = false;
  let paused = false;
  let recognition: VoiceRecognition | null = null;
  let restartTimer: number | null = null;
  let emptyEnds = 0;
  let stream: MediaStream | null = null;
  let audio: AudioContext | null = null;
  let recorder: MediaRecorder | null = null;
  let loopToken = 0;

  const clearTimer = () => { if (restartTimer !== null) window.clearTimeout(restartTimer); restartTimer = null; };

  // ---------- Navigateur ----------
  const stopBrowser = () => {
    clearTimer();
    const current = recognition;
    recognition = null;
    if (current) { current.onresult = null; current.onend = null; current.onerror = null; try { current.abort(); } catch { /* déjà arrêtée */ } }
  };

  const switchToServer = (why: string) => {
    if (!canRecord()) { wanted = false; callbacks.onStop?.(why); return; }
    stopBrowser();
    mode = 'server';
    preferredMode = 'server';
    callbacks.onStatus?.('Je passe à l’écoute par enregistrement, plus fiable ici.');
    void runServerLoop();
  };

  const launchBrowser = () => {
    if (!wanted || paused || recognition) return;
    const next = getVoiceRecognition();
    if (!next) { switchToServer('Reconnaissance vocale indisponible.'); return; }
    next.lang = 'fr-FR';
    next.continuous = true;
    next.interimResults = true;
    next.maxAlternatives = 3;
    let heard = false;
    next.onresult = (event) => {
      const finals: string[] = [];
      const interims: string[] = [];
      for (let index = event.resultIndex ?? 0; index < event.results.length; index += 1) {
        const result = event.results[index];
        const transcript = bestVoiceAlternative(result);
        if (!transcript) continue;
        if (result.isFinal === false) interims.push(transcript); else finals.push(transcript);
      }
      if (interims.length) callbacks.onInterim?.(interims.join(' '));
      if (finals.length) { heard = true; emptyEnds = 0; callbacks.onText(finals.join(' ')); }
    };
    next.onerror = (event) => {
      if (event.error === 'not-allowed') { wanted = false; stopBrowser(); callbacks.onStop?.('Autorise le micro pour que Sarah t’entende.'); return; }
      if (event.error === 'service-not-allowed' || event.error === 'network' || event.error === 'language-not-supported') switchToServer(event.error);
    };
    next.onend = () => {
      if (recognition !== next) return;
      recognition = null;
      if (!heard) emptyEnds += 1;
      // Sur iOS installé, la reconnaissance s'arrête aussitôt en boucle : on bascule.
      if (emptyEnds >= 4 && canRecord()) { switchToServer('Écoute instable.'); return; }
      if (wanted && !paused && document.visibilityState === 'visible') restartTimer = window.setTimeout(launchBrowser, 250);
    };
    recognition = next;
    try { next.start(); } catch { recognition = null; restartTimer = window.setTimeout(launchBrowser, 400); }
  };

  // ---------- Enregistrement + transcription serveur ----------
  const ensureStream = async () => {
    if (stream && stream.getTracks().every((track) => track.readyState === 'live')) return stream;
    stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 } });
    return stream;
  };

  const recordUtterance = (input: MediaStream, token: number) => new Promise<Blob | null>((resolve) => {
    const AudioCtor = window.AudioContext ?? (window as typeof window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    audio = audio ?? new AudioCtor();
    void audio.resume();
    const source = audio.createMediaStreamSource(input);
    const analyser = audio.createAnalyser();
    analyser.fftSize = 1024;
    source.connect(analyser);
    const samples = new Float32Array(analyser.fftSize);
    const type = recorderType();
    const chunks: Blob[] = [];
    const local = new MediaRecorder(input, type ? { mimeType: type } : undefined);
    recorder = local;
    local.ondataavailable = (event) => { if (event.data.size) chunks.push(event.data); };
    const started = performance.now();
    let floor = 0.01;
    let speechAt = 0;
    let lastLoud = 0;
    let done = false;
    const finish = (keep: boolean) => {
      if (done) return;
      done = true;
      source.disconnect();
      local.onstop = () => resolve(keep && chunks.length ? new Blob(chunks, { type: local.mimeType || type }) : null);
      try { local.stop(); } catch { resolve(null); }
    };
    const tick = () => {
      if (done) return;
      if (token !== loopToken || !wanted || paused) { finish(false); return; }
      analyser.getFloatTimeDomainData(samples);
      let sum = 0;
      for (const value of samples) sum += value * value;
      const rms = Math.sqrt(sum / samples.length);
      const now = performance.now();
      if (!speechAt && now - started < 400) floor = Math.max(0.004, (floor + rms) / 2);
      const loud = rms > Math.max(0.02, floor * 2.6);
      if (loud) { lastLoud = now; if (!speechAt) speechAt = now; }
      if (speechAt && now - lastLoud > 900) { finish(now - speechAt > 300); return; }
      if (speechAt && now - speechAt > 12_000) { finish(true); return; }
      if (!speechAt && now - started > 15_000) { finish(false); return; }
      requestAnimationFrame(tick);
    };
    local.start(250);
    requestAnimationFrame(tick);
  });

  const runServerLoop = async () => {
    const token = ++loopToken;
    try {
      const input = await ensureStream();
      callbacks.onStatus?.('Sarah écoute. Parle normalement.');
      while (wanted && token === loopToken) {
        if (paused || document.visibilityState !== 'visible') { await new Promise((resolve) => window.setTimeout(resolve, 200)); continue; }
        const blob = await recordUtterance(input, token);
        if (!blob || token !== loopToken || !wanted) continue;
        callbacks.onInterim?.('…');
        callbacks.onStatus?.('Je traite ta phrase…');
        try {
          const text = await transcribeAudio(blob);
          if (text && token === loopToken && wanted) callbacks.onText(text);
          else if (token === loopToken && wanted) callbacks.onStatus?.('Je n’ai rien entendu. Redis-le, un peu plus fort.');
        } catch (error) {
          wanted = false;
          callbacks.onStop?.(error instanceof Error ? error.message : 'Transcription impossible.');
        }
      }
    } catch {
      wanted = false;
      callbacks.onStop?.('Autorise le micro pour que Sarah t’entende.');
    }
  };

  const releaseAudio = () => {
    loopToken += 1;
    try { if (recorder?.state === 'recording') recorder.stop(); } catch { /* déjà arrêté */ }
    recorder = null;
    stream?.getTracks().forEach((track) => track.stop());
    stream = null;
    void audio?.close().catch(() => undefined);
    audio = null;
  };

  return {
    mode: () => mode,
    start: async () => {
      // L'AudioContext doit naître pendant le geste (iOS le bloque sinon).
      if (canRecord() && !audio) {
        const AudioCtor = window.AudioContext ?? (window as typeof window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
        try { audio = new AudioCtor(); void audio.resume(); } catch { audio = null; }
      }
      wanted = true;
      paused = false;
      emptyEnds = 0;
      if (mode === 'browser') launchBrowser(); else void runServerLoop();
    },
    stop: () => {
      wanted = false;
      stopBrowser();
      releaseAudio();
    },
    pause: () => {
      paused = true;
      stopBrowser();
    },
    resume: () => {
      if (!wanted) return;
      paused = false;
      if (mode === 'browser') launchBrowser();
    },
  };
}

/** Garde l'écran allumé pendant la cuisine (si le navigateur le permet). */
export function keepScreenAwake() {
  type Sentinel = { release: () => Promise<void>; released?: boolean };
  const nav = navigator as Navigator & { wakeLock?: { request: (type: 'screen') => Promise<Sentinel> } };
  let sentinel: Sentinel | null = null;
  let active = true;
  const acquire = async () => {
    if (!active || !nav.wakeLock || document.visibilityState !== 'visible') return;
    try { sentinel = await nav.wakeLock.request('screen'); } catch { sentinel = null; }
  };
  const onVisible = () => { if (document.visibilityState === 'visible' && (!sentinel || sentinel.released)) void acquire(); };
  document.addEventListener('visibilitychange', onVisible);
  void acquire();
  return () => {
    active = false;
    document.removeEventListener('visibilitychange', onVisible);
    void sentinel?.release().catch(() => undefined);
    sentinel = null;
  };
}
