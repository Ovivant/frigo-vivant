import type { BasilVoicePreferences } from '../types';
import { getCurrentSession } from './supabaseClient';

export interface VoiceAlternative {
  transcript: string;
  confidence?: number;
}

export interface VoiceResult extends ArrayLike<VoiceAlternative> {
  isFinal?: boolean;
}

export interface VoiceRecognitionEvent {
  results: ArrayLike<VoiceResult>;
  resultIndex?: number;
}

export interface VoiceRecognition {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  maxAlternatives: number;
  onresult: ((event: VoiceRecognitionEvent) => void) | null;
  onerror: ((event: { error: string; message?: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
}

type VoiceRecognitionConstructor = new () => VoiceRecognition;

const getWindowWithRecognition = () => window as typeof window & {
  SpeechRecognition?: VoiceRecognitionConstructor;
  webkitSpeechRecognition?: VoiceRecognitionConstructor;
};

export const getVoiceRecognition = () => {
  if (typeof window === 'undefined') return null;
  const BrowserRecognition = getWindowWithRecognition().SpeechRecognition ?? getWindowWithRecognition().webkitSpeechRecognition;
  return BrowserRecognition ? new BrowserRecognition() : null;
};

export const canRecognizeVoice = () => typeof window !== 'undefined' && Boolean(
  getWindowWithRecognition().SpeechRecognition ?? getWindowWithRecognition().webkitSpeechRecognition,
);

export const canSpeak = () => typeof window !== 'undefined' && 'speechSynthesis' in window;
export const canSpeakWithPreferences = (preferences?: BasilVoicePreferences) => preferences?.provider === 'elevenlabs' || canSpeak();

const voiceScore = (voice: SpeechSynthesisVoice) => {
  const name = voice.name.toLocaleLowerCase('fr-FR');
  const language = voice.lang.toLocaleLowerCase('fr-FR');
  let score = language === 'fr-fr' ? 40 : language.startsWith('fr') ? 25 : 0;
  if (/premium|enhanced|améliorée|amelioree|neural/.test(name)) score += 35;
  if (/audrey|aurélie|aurelie|amélie|amelie|thomas|siri/.test(name)) score += 15;
  if (voice.localService) score += 8;
  return score;
};

export const getFrenchVoices = () => {
  if (!canSpeak()) return [];
  return window.speechSynthesis.getVoices()
    .filter((voice) => voice.lang.toLocaleLowerCase('fr-FR').startsWith('fr'))
    .sort((a, b) => voiceScore(b) - voiceScore(a));
};

let activeAudio: HTMLAudioElement | null = null;
let activeAudioUrl: string | null = null;
let speechGeneration = 0;

const clearRemoteAudio = () => {
  if (activeAudio) {
    activeAudio.pause();
    activeAudio.src = '';
    activeAudio = null;
  }
  if (activeAudioUrl) {
    URL.revokeObjectURL(activeAudioUrl);
    activeAudioUrl = null;
  }
};

export const stopSpeaking = () => {
  speechGeneration += 1;
  clearRemoteAudio();
  if (canSpeak()) window.speechSynthesis.cancel();
};

const speakWithDevice = (text: string, preferences?: BasilVoicePreferences, onEnd?: () => void) => {
  if (!canSpeak()) return false;
  const utterance = new SpeechSynthesisUtterance(text);
  utterance.lang = 'fr-FR';
  utterance.rate = preferences?.rate ?? 0.92;
  utterance.pitch = preferences?.pitch ?? 1.02;
  const voices = getFrenchVoices();
  const selectedVoice = voices.find((voice) => voice.voiceURI === preferences?.voiceURI) ?? voices[0];
  if (selectedVoice) utterance.voice = selectedVoice;
  if (onEnd) {
    utterance.onend = onEnd;
    utterance.onerror = onEnd;
  }
  window.speechSynthesis.speak(utterance);
  return true;
};

export const speak = (text: string, preferences?: BasilVoicePreferences, onEnd?: () => void) => {
  stopSpeaking();
  return speakWithDevice(text, preferences, onEnd);
};

export interface ElevenLabsVoiceStatus {
  configured: boolean;
  message: string;
}

const basilVoiceEndpoint = '/.netlify/functions/basil-voice';

export const getElevenLabsVoiceStatus = async (): Promise<ElevenLabsVoiceStatus> => {
  try {
    const session = await getCurrentSession();
    if (!session?.access_token) return { configured: false, message: 'Connecte-toi pour utiliser la voix ElevenLabs.' };
    const response = await fetch(basilVoiceEndpoint, { headers: { Accept: 'application/json', Authorization: `Bearer ${session.access_token}` } });
    if (!response.ok) return { configured: false, message: 'ElevenLabs n’est pas configuré sur ce déploiement.' };
    const payload = await response.json() as Partial<ElevenLabsVoiceStatus>;
    return { configured: Boolean(payload.configured), message: String(payload.message ?? 'ElevenLabs indisponible.') };
  } catch {
    return { configured: false, message: 'ElevenLabs est indisponible hors ligne.' };
  }
};

const speakWithElevenLabs = async (text: string, preferences: BasilVoicePreferences | undefined, generation: number, onEnd?: () => void) => {
  const session = await getCurrentSession();
  if (!session?.access_token) throw new Error('Connexion requise.');
  if (generation !== speechGeneration) return false;
  const response = await fetch(basilVoiceEndpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'audio/mpeg', Authorization: `Bearer ${session.access_token}` },
    body: JSON.stringify({
      text,
      voiceId: preferences?.elevenLabsVoiceId,
      speed: preferences?.rate ?? 0.92,
    }),
  });
  if (!response.ok) throw new Error(`ElevenLabs HTTP ${response.status}`);
  const audioBlob = await response.blob();
  if (!audioBlob.size || generation !== speechGeneration) return false;

  const url = URL.createObjectURL(audioBlob);
  const audio = new Audio(url);
  activeAudio = audio;
  activeAudioUrl = url;
  const finish = () => {
    if (activeAudio !== audio) return;
    clearRemoteAudio();
    onEnd?.();
  };
  audio.onended = finish;
  audio.onerror = finish;
  await audio.play();
  return true;
};

export const speakBasil = async (text: string, preferences?: BasilVoicePreferences, onEnd?: () => void) => {
  stopSpeaking();
  const generation = speechGeneration;
  if (preferences?.provider === 'elevenlabs') {
    try {
      return await speakWithElevenLabs(text, preferences, generation, onEnd);
    } catch {
      if (generation !== speechGeneration) return false;
    }
  }
  return speakWithDevice(text, preferences, onEnd);
};

export const prepareMicrophone = async () => {
  if (!navigator.mediaDevices?.getUserMedia) return;
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: {
      echoCancellation: true,
      noiseSuppression: true,
      autoGainControl: true,
      channelCount: 1,
    },
  });
  stream.getTracks().forEach((track) => track.stop());
};

export const bestVoiceAlternative = (result: VoiceResult) => Array.from({ length: result.length }, (_, index) => result[index])
  .filter(Boolean)
  .sort((a, b) => (b.confidence ?? 0) - (a.confidence ?? 0))[0]?.transcript?.trim() ?? '';

export const normalizeVoiceText = (value: string) => value
  .normalize('NFD')
  .replace(/[\u0300-\u036f]/g, '')
  .toLowerCase()
  .replace(/[^a-z0-9]+/g, ' ')
  .trim();
