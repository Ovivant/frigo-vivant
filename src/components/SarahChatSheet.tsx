import { CalendarDays, Mic, MicOff, SendHorizontal, Volume2, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { daysUntil, getUrgencyLabel, sortByExpiration } from '../lib/date';
import { canRecognizeVoice, getVoiceRecognition, speakBasil, stopSpeaking, type VoiceRecognition } from '../lib/voice';
import type { FoodItem, MealPlanItem, ShoppingItem, UserProfile } from '../types';
import { prepareSarahDraft, type SarahDraftItem, type SarahDraftKind } from '../lib/sarahDraft';

type ChatMessage = { id: string; author: 'sarah' | 'user'; text: string };

interface SarahChatSheetProps {
  profile: UserProfile;
  foods: FoodItem[];
  mealPlan: MealPlanItem[];
  shoppingItems: ShoppingItem[];
  onClose: () => void;
  onOpenMeals: () => void;
  onConfirmDraft: (kind: SarahDraftKind, items: SarahDraftItem[]) => void;
  onDraftRecipe: (text: string) => void;
}

const today = () => new Date().toISOString().slice(0, 10);
const mealTypeLabel = (value: MealPlanItem['mealType']) => value === 'petit-déjeuner' ? 'petit-déjeuner' : value;
const dateLabel = (value: string) => new Intl.DateTimeFormat('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' }).format(new Date(`${value}T12:00:00`));
const timeLabel = (value?: string) => value ? new Intl.DateTimeFormat('fr-FR', { hour: '2-digit', minute: '2-digit' }).format(new Date(value)) : '';
const shortList = (items: string[], maximum = 3) => items.slice(0, maximum).join(', ') + (items.length > maximum ? ` et ${items.length - maximum} autre${items.length - maximum > 1 ? 's' : ''}` : '');

const intro = 'Je suis là. Demande-moi le prochain repas, ce que tu peux préparer à l’avance, les courses ou les aliments à utiliser bientôt.';

const nextPlannedMeal = (mealPlan: MealPlanItem[]) => mealPlan
  .filter((item) => !item.cookedAt)
  .sort((a, b) => (a.scheduledStart ?? `${a.plannedFor}T23:59:59`).localeCompare(b.scheduledStart ?? `${b.plannedFor}T23:59:59`))[0];

const answerFor = (question: string, foods: FoodItem[], mealPlan: MealPlanItem[], shoppingItems: ShoppingItem[]) => {
  const normalized = question.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  const nextMeal = nextPlannedMeal(mealPlan);
  const urgentFoods = sortByExpiration(foods).filter((food) => food.quantity > 0 && daysUntil(food.expirationDate) <= 3);
  const pendingShopping = shoppingItems.filter((item) => !item.purchased);

  if (/course|acheter|magasin|liste/.test(normalized)) {
    if (!pendingShopping.length) return 'Ta liste de courses est vide pour le moment. Choisis ou ajoute un repas et je la compléterai avec ce qui manque.';
    return `Il reste ${pendingShopping.length} article${pendingShopping.length > 1 ? 's' : ''} à prévoir : ${shortList(pendingShopping.map((item) => item.name))}.`;
  }

  if (/perim|urgence|sauver|utiliser|frigo|stock/.test(normalized)) {
    if (!urgentFoods.length) return 'Aucun aliment n’est signalé comme urgent aujourd’hui. Ton stock est tranquille.';
    return `À utiliser en priorité : ${shortList(urgentFoods.map((food) => `${food.name} (${getUrgencyLabel(food.expirationDate)})`))}. Je peux ensuite chercher une idée dans tes recettes.`;
  }

  if (/prepare|prepar|avance|anticip/.test(normalized)) {
    if (!nextMeal) return 'Aucun repas n’est planifié pour l’instant. Prépare le mois ou ajoute un repas, puis je t’aiderai à l’anticiper.';
    const linkedFoods = nextMeal.foodItemIds.map((id) => foods.find((food) => food.id === id)?.name).filter((name): name is string => Boolean(name));
    const foodHint = linkedFoods.length ? ` Vérifie que tu as bien : ${shortList(linkedFoods)}.` : '';
    const notes = nextMeal.notes && !/propos|planifi|brouillon/i.test(nextMeal.notes) ? ` ${nextMeal.notes}` : '';
    return `Pour ${nextMeal.title}, prévu ${dateLabel(nextMeal.plannedFor)}${timeLabel(nextMeal.scheduledStart) ? ` à ${timeLabel(nextMeal.scheduledStart)}` : ''}, tu peux commencer par regarder les ingrédients et le temps de préparation.${foodHint}${notes}`;
  }

  if (/repas|prevu|preveu|manger|aujourd|demain|diner|dejeuner|petit/.test(normalized)) {
    const todayMeals = mealPlan.filter((item) => item.plannedFor === today() && !item.cookedAt)
      .sort((a, b) => (a.scheduledStart ?? '').localeCompare(b.scheduledStart ?? ''));
    if (todayMeals.length) return `Aujourd’hui, tu as ${shortList(todayMeals.map((item) => `${mealTypeLabel(item.mealType)} : ${item.title}`), 2)}.`;
    if (!nextMeal) return 'Aucun repas n’est encore prévu. Tu peux ouvrir les repas pour choisir une recette ou préparer un brouillon de mois.';
    return `Le prochain repas prévu est ${nextMeal.title}, ${dateLabel(nextMeal.plannedFor)}${timeLabel(nextMeal.scheduledStart) ? ` à ${timeLabel(nextMeal.scheduledStart)}` : ''}.`;
  }

  return 'Je peux t’aider avec le repas prévu, la préparation à anticiper, les courses et les aliments proches de leur date. Essaie par exemple : « Que dois-je préparer ? »';
};

export function SarahChatSheet({ profile, foods, mealPlan, shoppingItems, onClose, onOpenMeals, onConfirmDraft, onDraftRecipe }: SarahChatSheetProps) {
  const [messages, setMessages] = useState<ChatMessage[]>([{ id: 'intro', author: 'sarah', text: intro }]);
  const [question, setQuestion] = useState('');
  const [listening, setListening] = useState(false);
  const [voiceStatus, setVoiceStatus] = useState('');
  const [draftKind, setDraftKind] = useState<SarahDraftKind | null>(null);
  const [draftItems, setDraftItems] = useState<SarahDraftItem[]>([]);
  const [draftStatus, setDraftStatus] = useState('');
  const [draftBusy, setDraftBusy] = useState(false);
  const [draftConsent, setDraftConsent] = useState(false);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const recognitionRef = useRef<VoiceRecognition | null>(null);

  const stopListening = () => {
    const recognition = recognitionRef.current;
    recognitionRef.current = null;
    if (recognition) { recognition.onresult = null; recognition.onend = null; recognition.onerror = null; recognition.abort(); }
    setListening(false);
  };

  const startListening = () => {
    if (recognitionRef.current) return;
    const recognition = getVoiceRecognition();
    if (!recognition) { setVoiceStatus('La dictée vocale n’est pas disponible dans ce navigateur. Tu peux écrire ton message.'); return; }
    stopSpeaking();
    recognition.lang = 'fr-FR';
    recognition.continuous = false;
    recognition.interimResults = false;
    recognition.maxAlternatives = 1;
    recognition.onresult = (event) => {
      const spoken = Array.from(event.results).filter((result) => result.isFinal !== false).map((result) => result[0]?.transcript ?? '').join(' ').trim();
      if (spoken) setQuestion((current) => [current.trim(), spoken].filter(Boolean).join(' '));
    };
    recognition.onerror = (event) => { setVoiceStatus(event.error === 'not-allowed' ? 'Accès au micro refusé. Vérifie les autorisations du navigateur.' : 'Dictée interrompue. Tu peux réessayer ou écrire.'); };
    recognition.onend = () => { if (recognitionRef.current === recognition) { recognitionRef.current = null; setListening(false); } };
    recognitionRef.current = recognition;
    try { recognition.start(); setListening(true); setVoiceStatus(''); } catch { recognitionRef.current = null; setListening(false); setVoiceStatus('Impossible de démarrer le micro.'); }
  };

  useEffect(() => {
    const originalOverflow = document.body.style.overflow;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    document.body.style.overflow = 'hidden';
    inputRef.current?.focus();
    window.addEventListener('keydown', onKeyDown);
    const onHidden = () => { if (document.hidden) stopListening(); };
    const onPageHide = () => stopListening();
    document.addEventListener('visibilitychange', onHidden);
    window.addEventListener('pagehide', onPageHide);
    return () => {
      const recognition = recognitionRef.current;
      recognitionRef.current = null;
      if (recognition) { recognition.onresult = null; recognition.onend = null; recognition.onerror = null; recognition.abort(); }
      stopSpeaking();
      document.body.style.overflow = originalOverflow;
      window.removeEventListener('keydown', onKeyDown);
      document.removeEventListener('visibilitychange', onHidden);
      window.removeEventListener('pagehide', onPageHide);
    };
  }, [onClose]);

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: 'smooth' });
  }, [messages]);

  const sendQuestion = (value = question) => {
    const trimmed = value.trim();
    if (!trimmed) return;
    setMessages((current) => [
      ...current,
      { id: `user-${Date.now()}`, author: 'user', text: trimmed },
      { id: `sarah-${Date.now()}`, author: 'sarah', text: answerFor(trimmed, foods, mealPlan, shoppingItems) },
    ]);
    setQuestion('');
  };

  const shortcuts = ['Quel repas est prévu ?', 'Que dois-je préparer ?', 'Quelles courses restent à faire ?', 'Que dois-je utiliser bientôt ?'];

  return (
    <div className="fixed inset-0 z-[60] flex items-end bg-black/40 p-3 sm:items-center" onClick={onClose}>
      <section className="flex max-h-[92dvh] w-full max-w-md flex-col overflow-hidden rounded-[8px] bg-oat-50 shadow-xl" role="dialog" aria-modal="true" aria-labelledby="sarah-chat-title" onClick={(event) => event.stopPropagation()}>
        <header className="flex items-start justify-between gap-3 border-b border-leaf-100 bg-white p-4">
          <div>
            <p className="text-sm font-bold text-plum-400">Sarah</p>
            <h2 id="sarah-chat-title" className="mt-1 text-xl font-black text-stone-950">On prépare la suite ?</h2>
          </div>
          <button type="button" className="icon-button !h-10 !w-10" onClick={onClose} aria-label="Fermer la discussion avec Sarah"><X aria-hidden className="h-5 w-5" /></button>
        </header>

        <div ref={scrollRef} className="min-h-0 flex-1 space-y-3 overflow-y-auto p-4" aria-live="polite">
          {messages.map((message) => message.author === 'user' ? (
            <div key={message.id} className="ml-auto max-w-[88%] rounded-[8px] bg-leaf-700 px-3 py-2 text-sm font-medium leading-6 text-white">{message.text}</div>
          ) : (
            <article key={message.id} className="max-w-[92%] rounded-[8px] border border-leaf-100 bg-white px-3 py-3 text-sm leading-6 text-stone-700">
              <div className="flex items-start gap-2"><p className="min-w-0 flex-1">{message.text}</p><button type="button" className="grid h-8 w-8 shrink-0 place-items-center rounded-[8px] text-leaf-700" onClick={() => void speakBasil(message.text, profile.basilVoice)} aria-label="Écouter Sarah"><Volume2 aria-hidden className="h-4 w-4" /></button></div>
            </article>
          ))}
        </div>

        <div className="border-t border-leaf-100 bg-white p-4 pb-[calc(1rem+env(safe-area-inset-bottom))]">
          {draftKind ? <div className="mb-3 max-h-64 space-y-2 overflow-y-auto rounded-[8px] border border-leaf-100 p-3">
            <p className="text-sm font-bold">Vérifier la proposition : {draftKind === 'stock' ? 'stock' : 'courses'}</p>
            {draftKind === 'stock' ? <p className="text-xs text-stone-600">Le rangement et la date seront estimés ; vérifie-les dans le stock.</p> : null}
            {draftItems.map((item, index) => <div key={index} className="grid grid-cols-[minmax(0,1fr)_4.5rem_5rem_auto] gap-1">
              <input className="field min-w-0 !px-2" aria-label={`Nom ${index + 1}`} value={item.name} onChange={(event) => setDraftItems((current) => current.map((row, i) => i === index ? { ...row, name: event.target.value } : row))} />
              <input className="field min-w-0 !px-2" aria-label={`Quantité ${index + 1}`} type="number" min="0.001" step="any" value={item.quantity ?? ''} onChange={(event) => setDraftItems((current) => current.map((row, i) => i === index ? { ...row, quantity: event.target.value === '' ? null : event.target.valueAsNumber } : row))} />
              <input className="field min-w-0 !px-2" aria-label={`Unité ${index + 1}`} value={item.unit} onChange={(event) => setDraftItems((current) => current.map((row, i) => i === index ? { ...row, unit: event.target.value } : row))} />
              <button type="button" className="icon-button !h-10 !w-10" aria-label={`Retirer ${item.name}`} onClick={() => setDraftItems((current) => current.filter((_, i) => i !== index))}><X className="h-4 w-4" /></button>
            </div>)}
            <button type="button" className="primary-button w-full" disabled={!draftItems.length || draftItems.some((item) => !item.name.trim() || !item.unit.trim() || item.quantity === null || !Number.isFinite(item.quantity) || item.quantity <= 0)} onClick={() => { onConfirmDraft(draftKind, draftItems); setDraftKind(null); setDraftItems([]); setDraftConsent(false); setQuestion(''); setDraftStatus('Ajout confirmé.'); }}>Confirmer l’ajout</button>
            <button type="button" className="secondary-button w-full" onClick={() => { setDraftKind(null); setDraftItems([]); }}>Annuler</button>
          </div> : null}
          <div className="flex gap-2 overflow-x-auto pb-2">
            {shortcuts.map((shortcut) => <button key={shortcut} type="button" className="chip shrink-0 !min-h-10 !px-3 !text-xs" onClick={() => sendQuestion(shortcut)}>{shortcut}</button>)}
          </div>
          <form className="mt-1 flex gap-2" onSubmit={(event) => { event.preventDefault(); sendQuestion(); }}>
            <textarea ref={inputRef} className="field min-w-0 !min-h-12 !px-3 py-3" rows={2} value={question} onChange={(event) => setQuestion(event.target.value)} placeholder="Écris ou dicte à Sarah" aria-label="Ton message pour Sarah" />
            <button type="button" className="icon-button !h-12 !w-12" onClick={listening ? stopListening : startListening} aria-label={listening ? 'Arrêter la dictée' : 'Dicter un message'} aria-pressed={listening} title={canRecognizeVoice() ? 'Dicter un message' : 'Dictée indisponible dans ce navigateur'}>{listening ? <MicOff aria-hidden className="h-5 w-5" /> : <Mic aria-hidden className="h-5 w-5" />}</button>
            <button type="submit" className="icon-button !h-12 !w-12 bg-leaf-700 !text-white" disabled={!question.trim()} aria-label="Envoyer"><SendHorizontal aria-hidden className="h-5 w-5" /></button>
          </form>
          {voiceStatus ? <p role="status" className="mt-2 text-sm text-stone-600">{voiceStatus}</p> : null}
          <label className="mt-2 flex items-start gap-2 text-xs text-stone-600"><input type="checkbox" checked={draftConsent} onChange={(event) => setDraftConsent(event.target.checked)} /> J’accepte l’envoi de ce message à OpenRouter et au fournisseur du modèle configuré.</label>
          <div className="mt-2 grid grid-cols-2 gap-2">{(['courses', 'stock'] as const).map((kind) => <button key={kind} type="button" className="secondary-button !min-h-10 !px-2 !text-xs" disabled={!draftConsent || !question.trim() || draftBusy} onClick={async () => { setDraftBusy(true); setDraftStatus('Préparation…'); try { const proposal = await prepareSarahDraft(question, kind); if (!proposal.length) { setDraftStatus('Aucun produit reconnu. Corrige ou précise ton message.'); return; } setDraftKind(kind); setDraftItems(proposal); setDraftStatus('Vérifie les noms, quantités et unités avant de confirmer.'); } catch (error) { setDraftStatus(error instanceof Error ? error.message : 'Préparation impossible.'); } finally { setDraftBusy(false); } }}>Préparer {kind === 'stock' ? 'le stock' : 'les courses'}</button>)}</div>
          <button type="button" className="secondary-button mt-2 w-full !min-h-10 !text-xs" disabled={!question.trim() || draftBusy} onClick={() => onDraftRecipe(question.trim())}>Préparer une recette avec ce texte</button>
          {draftStatus ? <p role="status" className="mt-2 text-xs text-stone-600">{draftStatus}</p> : null}
          <button type="button" className="mt-3 flex min-h-10 w-full items-center justify-center gap-2 text-sm font-bold text-leaf-700" onClick={onOpenMeals}><CalendarDays aria-hidden className="h-4 w-4" />Ouvrir les repas</button>
        </div>
      </section>
    </div>
  );
}
