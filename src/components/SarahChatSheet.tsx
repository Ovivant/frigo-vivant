import { CalendarDays, Mic, MicOff, SendHorizontal, Sparkles, Undo2, Volume2, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { daysUntil, getUrgencyLabel, sortByExpiration } from '../lib/date';
import { canListen, createListener, type Listener } from '../lib/listen';
import { parseSarahCommand, sanitizeActions, type SarahAction } from '../lib/sarahActions';
import { askSarahAgent, SarahUnavailableError } from '../lib/sarahDraft';
import { speakBasil, stopSpeaking } from '../lib/voice';
import type { FoodItem, MealPlanItem, ShoppingItem, UserProfile } from '../types';

type ChatMessage = { id: string; author: 'sarah' | 'user'; text: string; undo?: () => void; undone?: boolean };

export interface AppliedSarahActions { summary: string; undo: () => void }

interface SarahChatSheetProps {
  profile: UserProfile;
  foods: FoodItem[];
  mealPlan: MealPlanItem[];
  shoppingItems: ShoppingItem[];
  recipeTitles?: string[];
  startWithVoice?: boolean;
  onClose: () => void;
  onOpenMeals: () => void;
  onApplyActions: (actions: SarahAction[]) => AppliedSarahActions;
  onDraftRecipe: (text: string) => void;
}

const aiKey = 'frigo:sarah-ai';
const readAiChoice = () => { try { return window.localStorage.getItem(aiKey); } catch { return null; } };
const writeAiChoice = (value: '1' | '0') => { try { window.localStorage.setItem(aiKey, value); } catch { /* stockage indisponible */ } };

const today = () => new Date().toISOString().slice(0, 10);
const dateLabel = (value: string) => new Intl.DateTimeFormat('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' }).format(new Date(`${value}T12:00:00`));
const shortList = (items: string[], maximum = 3) => items.slice(0, maximum).join(', ') + (items.length > maximum ? ` et ${items.length - maximum} autre${items.length - maximum > 1 ? 's' : ''}` : '');
const upcoming = (mealPlan: MealPlanItem[]) => mealPlan
  .filter((item) => !item.cookedAt && item.plannedFor >= today())
  .sort((a, b) => (a.scheduledStart ?? `${a.plannedFor}T23:59:59`).localeCompare(b.scheduledStart ?? `${b.plannedFor}T23:59:59`));

/** Réponses locales aux questions courantes, sans IA. */
const localAnswer = (question: string, foods: FoodItem[], mealPlan: MealPlanItem[], shoppingItems: ShoppingItem[]) => {
  const value = question.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
  const next = upcoming(mealPlan)[0];
  const urgent = sortByExpiration(foods).filter((food) => food.quantity > 0 && daysUntil(food.expirationDate) <= 3);
  const pending = shoppingItems.filter((item) => !item.purchased);
  if (/course|acheter|magasin|liste/.test(value)) {
    return pending.length ? `Il reste ${pending.length} article${pending.length > 1 ? 's' : ''} : ${shortList(pending.map((item) => item.name), 5)}.` : 'Ta liste de courses est vide.';
  }
  if (/perim|urgen|sauver|utiliser|frigo|stock|reste/.test(value)) {
    return urgent.length ? `À utiliser vite : ${shortList(urgent.map((food) => `${food.name} (${getUrgencyLabel(food.expirationDate)})`))}.` : 'Rien d’urgent dans ton stock.';
  }
  if (/repas|prevu|manger|aujourd|demain|diner|dejeuner|soir|midi/.test(value)) {
    return next ? `Prochain repas prévu : ${next.title}, ${dateLabel(next.plannedFor)} (${next.mealType}).` : 'Aucun repas n’est prévu. Dis par exemple « prévois des pâtes demain midi ».';
  }
  return 'Je peux ajouter ou retirer du stock, remplir les courses et prévoir des repas. Dis par exemple « j’ai acheté 2 poireaux » ou « il n’y a plus de lait ».';
};

const contextFor = (foods: FoodItem[], mealPlan: MealPlanItem[], shoppingItems: ShoppingItem[], recipeTitles: string[]) => [
  `Stock (${foods.length}) : ${foods.slice(0, 90).map((food) => `${food.name} ${food.quantity} ${food.unit}${daysUntil(food.expirationDate) <= 3 ? ` (à utiliser ${getUrgencyLabel(food.expirationDate)})` : ''}`).join(' ; ')}`,
  `Courses à faire : ${shoppingItems.filter((item) => !item.purchased).slice(0, 60).map((item) => item.name).join(' ; ') || 'aucune'}`,
  `Repas prévus : ${upcoming(mealPlan).slice(0, 12).map((item) => `${item.plannedFor} ${item.mealType} : ${item.title}`).join(' ; ') || 'aucun'}`,
  `Quelques recettes disponibles : ${recipeTitles.slice(0, 80).join(' ; ')}`,
].join('\n').slice(0, 15000);

const intro = 'Dis-moi ce que tu as acheté, mangé ou ce qu’il faut prévoir : je m’en occupe. Tu peux annuler chaque action.';

export function SarahChatSheet({ profile, foods, mealPlan, shoppingItems, recipeTitles = [], startWithVoice, onClose, onOpenMeals, onApplyActions, onDraftRecipe }: SarahChatSheetProps) {
  const [messages, setMessages] = useState<ChatMessage[]>([{ id: 'intro', author: 'sarah', text: intro }]);
  const [question, setQuestion] = useState('');
  const [busy, setBusy] = useState(false);
  const [listening, setListening] = useState(false);
  const [heard, setHeard] = useState('');
  const [voiceStatus, setVoiceStatus] = useState('');
  const [aiChoice, setAiChoice] = useState(readAiChoice);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const listenerRef = useRef<Listener | null>(null);
  const conversationRef = useRef(false);
  const busyRef = useRef(false);
  const sendRef = useRef<(text: string) => Promise<void>>(async () => undefined);
  const historyRef = useRef<{ role: 'user' | 'assistant'; content: string }[]>([]);

  const stopListening = (message = '') => {
    conversationRef.current = false;
    listenerRef.current?.stop();
    listenerRef.current = null;
    setListening(false);
    setHeard('');
    if (message) setVoiceStatus(message);
  };

  const startListening = async () => {
    if (listenerRef.current) return;
    if (!canListen()) { setVoiceStatus('La voix n’est pas disponible ici : écris ton message.'); return; }
    stopSpeaking();
    conversationRef.current = true;
    const listener = createListener({
      onText: (text) => { listener.pause(); setHeard(''); void sendRef.current(text); },
      onInterim: (text) => setHeard(text),
      onStatus: (message) => setVoiceStatus(message),
      onStop: (reason) => stopListening(reason),
    });
    listenerRef.current = listener;
    setListening(true);
    setVoiceStatus('Je t’écoute…');
    await listener.start();
  };

  useEffect(() => {
    const originalOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKeyDown = (event: KeyboardEvent) => { if (event.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKeyDown);
    if (startWithVoice) void startListening(); else inputRef.current?.focus();
    return () => {
      listenerRef.current?.stop();
      listenerRef.current = null;
      stopSpeaking();
      document.body.style.overflow = originalOverflow;
      window.removeEventListener('keydown', onKeyDown);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: 'smooth' });
  }, [messages]);

  const reply = (text: string, undo?: () => void) => {
    setMessages((current) => [...current, { id: `sarah-${Date.now()}-${current.length}`, author: 'sarah', text, undo }]);
    historyRef.current = [...historyRef.current, { role: 'assistant' as const, content: text }].slice(-8);
    if (conversationRef.current) {
      void speakBasil(text, profile.basilVoice, () => listenerRef.current?.resume())
        .then((spoken) => { if (!spoken) listenerRef.current?.resume(); })
        .catch(() => listenerRef.current?.resume());
    } else {
      listenerRef.current?.resume();
    }
  };

  const apply = (actions: SarahAction[], fallbackText: string) => {
    if (!actions.length) { reply(fallbackText); return; }
    const result = onApplyActions(actions);
    reply(result.summary || fallbackText, result.undo);
  };

  const send = async (value: string) => {
    const trimmed = value.trim();
    if (!trimmed || busyRef.current) return;
    setMessages((current) => [...current, { id: `user-${Date.now()}`, author: 'user', text: trimmed }]);
    setQuestion('');
    if (/^(merci|c est tout|au revoir|stop|arrete)\b/i.test(trimmed.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/['’]/g, ' ').toLowerCase())) {
      reply('Avec plaisir !');
      stopListening();
      return;
    }
    const history = historyRef.current;
    historyRef.current = [...history, { role: 'user' as const, content: trimmed }].slice(-8);
    if (aiChoice === '1') {
      busyRef.current = true;
      setBusy(true);
      try {
        const answer = await askSarahAgent(trimmed, contextFor(foods, mealPlan, shoppingItems, recipeTitles), history);
        const actions = sanitizeActions(answer.actions);
        if (actions.length) { apply(actions, answer.reply || 'C’est noté.'); return; }
        const local = parseSarahCommand(trimmed);
        if (local) { apply(local, answer.reply || 'C’est noté.'); return; }
        reply(answer.reply || 'C’est noté.');
        return;
      } catch (error) {
        setVoiceStatus(`${error instanceof SarahUnavailableError ? error.message : 'IA indisponible.'} Je réponds sans IA.`);
      } finally {
        busyRef.current = false;
        setBusy(false);
      }
    }
    const local = parseSarahCommand(trimmed);
    if (local) apply(local, 'C’est noté.');
    else reply(localAnswer(trimmed, foods, mealPlan, shoppingItems));
  };
  sendRef.current = send;

  const undoMessage = (id: string) => {
    const target = messages.find((message) => message.id === id);
    if (!target?.undo || target.undone) return;
    target.undo();
    setMessages((current) => current.map((message) => message.id === id ? { ...message, undone: true } : message));
  };

  const shortcuts: Array<[string, boolean]> = [['Qu’est-ce que je dois utiliser vite ?', true], ['Quelles courses restent à faire ?', true], ['J’ai acheté ', false], ['Il n’y a plus de ', false]];

  return (
    <div className="fixed inset-0 z-[60] flex items-end bg-black/40 p-3 sm:items-center" onClick={onClose}>
      <section className="flex max-h-[92dvh] w-full max-w-md flex-col overflow-hidden rounded-[8px] bg-oat-50 shadow-xl" role="dialog" aria-modal="true" aria-labelledby="sarah-chat-title" onClick={(event) => event.stopPropagation()}>
        <header className="flex items-center justify-between gap-3 border-b border-leaf-100 bg-white p-4">
          <div>
            <p className="text-sm font-bold text-plum-400">Sarah</p>
            <h2 id="sarah-chat-title" className="text-xl font-black text-stone-950">Dis-moi tout</h2>
          </div>
          <button type="button" className="icon-button !h-10 !w-10" onClick={onClose} aria-label="Fermer la discussion avec Sarah"><X aria-hidden className="h-5 w-5" /></button>
        </header>

        <div ref={scrollRef} className="min-h-0 flex-1 space-y-3 overflow-y-auto p-4" aria-live="polite">
          {messages.map((message) => message.author === 'user' ? (
            <div key={message.id} className="ml-auto max-w-[88%] rounded-[8px] bg-leaf-700 px-3 py-2 text-sm font-medium leading-6 text-white">{message.text}</div>
          ) : (
            <article key={message.id} className="max-w-[92%] rounded-[8px] border border-leaf-100 bg-white px-3 py-3 text-sm leading-6 text-stone-700">
              <div className="flex items-start gap-2">
                <p className={`min-w-0 flex-1 ${message.undone ? 'line-through opacity-60' : ''}`}>{message.text}</p>
                <button type="button" className="grid h-8 w-8 shrink-0 place-items-center rounded-[8px] text-leaf-700" onClick={() => void speakBasil(message.text, profile.basilVoice)} aria-label="Écouter Sarah"><Volume2 aria-hidden className="h-4 w-4" /></button>
              </div>
              {message.undo ? (
                message.undone
                  ? <p className="mt-1 text-xs font-bold text-stone-500">Annulé.</p>
                  : <button type="button" className="mt-2 inline-flex min-h-9 items-center gap-1 rounded-[8px] border border-leaf-200 px-3 text-xs font-bold text-leaf-800" onClick={() => undoMessage(message.id)}><Undo2 aria-hidden className="h-3.5 w-3.5" />Annuler</button>
              ) : null}
            </article>
          ))}
          {busy ? <p className="text-sm text-stone-500">Sarah réfléchit…</p> : null}
        </div>

        <div className="border-t border-leaf-100 bg-white p-4 pb-[calc(1rem+env(safe-area-inset-bottom))]">
          {aiChoice === null ? (
            <div className="mb-3 rounded-[8px] bg-leaf-50 p-3 text-xs leading-5 text-stone-700">
              <p><Sparkles aria-hidden className="mr-1 inline h-3.5 w-3.5 text-leaf-700" />Pour comprendre les phrases libres, Sarah peut envoyer ton message et un résumé de ton stock à l’IA (OpenRouter). Sans IA, elle comprend les phrases simples.</p>
              <div className="mt-2 grid grid-cols-2 gap-2">
                <button type="button" className="primary-button !min-h-10 !text-xs" onClick={() => { writeAiChoice('1'); setAiChoice('1'); }}>Activer l’IA</button>
                <button type="button" className="secondary-button !min-h-10 !text-xs" onClick={() => { writeAiChoice('0'); setAiChoice('0'); }}>Rester sans IA</button>
              </div>
            </div>
          ) : null}
          <div className="flex gap-2 overflow-x-auto pb-2">
            {shortcuts.map(([shortcut, direct]) => <button key={shortcut} type="button" className="chip shrink-0 !min-h-10 !px-3 !text-xs" onClick={() => { if (direct) void send(shortcut); else { setQuestion(shortcut); inputRef.current?.focus(); } }}>{shortcut.trim()}{direct ? '' : '…'}</button>)}
          </div>
          <form className="mt-1 flex gap-2" onSubmit={(event) => { event.preventDefault(); void send(question); }}>
            <textarea ref={inputRef} className="field min-w-0 !min-h-12 !px-3 py-3" rows={2} value={question} onChange={(event) => setQuestion(event.target.value)} onKeyDown={(event) => { if (event.key === 'Enter' && !event.shiftKey) { event.preventDefault(); void send(question); } }} placeholder="« J’ai acheté 2 poireaux et du comté »" aria-label="Ton message pour Sarah" />
            <button type="button" className={`icon-button !h-12 !w-12 ${listening ? 'bg-red-50 !text-red-700' : ''}`} onClick={listening ? () => stopListening('Micro coupé.') : () => void startListening()} aria-label={listening ? 'Couper le micro' : 'Parler à Sarah'} aria-pressed={listening}>{listening ? <MicOff aria-hidden className="h-5 w-5" /> : <Mic aria-hidden className="h-5 w-5" />}</button>
            <button type="submit" className="icon-button !h-12 !w-12 bg-leaf-700 !text-white" disabled={!question.trim() || busy} aria-label="Envoyer"><SendHorizontal aria-hidden className="h-5 w-5" /></button>
          </form>
          {listening ? <p className="mt-2 flex items-center gap-2 text-sm font-bold text-leaf-800"><span className="h-2 w-2 animate-pulse rounded-full bg-red-500" aria-hidden />{heard ? `« ${heard} »` : 'Je t’écoute… (dis « merci » pour finir)'}</p> : null}
          {voiceStatus && !listening ? <p role="status" className="mt-2 text-sm text-stone-600">{voiceStatus}</p> : null}
          <div className="mt-3 grid grid-cols-2 gap-2">
            <button type="button" className="secondary-button !min-h-10 !text-xs" disabled={!question.trim()} onClick={() => onDraftRecipe(question.trim())}>En faire une recette</button>
            <button type="button" className="secondary-button !min-h-10 !text-xs" onClick={onOpenMeals}><CalendarDays aria-hidden className="h-4 w-4" />Planning</button>
          </div>
          {aiChoice !== null ? <button type="button" className="mt-2 w-full text-center text-xs text-stone-500 underline" onClick={() => { const next = aiChoice === '1' ? '0' : '1'; writeAiChoice(next); setAiChoice(next); }}>{aiChoice === '1' ? 'IA activée · désactiver' : 'Sans IA · activer l’IA'}</button> : null}
        </div>
      </section>
    </div>
  );
}
