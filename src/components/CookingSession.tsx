import { Check, ChevronDown, ChevronLeft, ChevronRight, ChevronUp, Hand, Mic, MicOff, RotateCcw, Timer, Volume2, X } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { BasilVoicePreferences, FoodItem, ImportedRecipe, MealSuggestion } from '../types';
import { canListen, createListener, keepScreenAwake, type Listener } from '../lib/listen';
import { defaultConsumptions, formatRemaining, ingredientAnswer, ingredientsSpoken, parseCookingCommand, stepDurationMinutes } from '../lib/cookingVoice';
import { speakBasil, stopSpeaking } from '../lib/voice';

export interface CookingConsumption {
  foodId: string;
  quantity: number;
}

interface CookingSessionProps {
  suggestion: MealSuggestion;
  recipe?: ImportedRecipe;
  servings?: number;
  foods: FoodItem[];
  voice?: BasilVoicePreferences;
  onClose: () => void;
  onComplete: (consumptions: CookingConsumption[]) => void;
}

interface CookingTimer { id: number; label: string; endsAt: number; minutes: number }

const cleanNumber = (value: number) => Math.round(value * 1000) / 1000;
const minutesLabel = (minutes: number) => minutes < 1 ? `${Math.round(minutes * 60)} s` : `${String(Math.round(minutes * 10) / 10).replace('.', ',')} min`;

const beep = () => {
  try {
    const AudioCtor = window.AudioContext ?? (window as typeof window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    const context = new AudioCtor();
    [0, 0.35, 0.7].forEach((delay) => {
      const oscillator = context.createOscillator();
      const gain = context.createGain();
      oscillator.frequency.value = 880;
      gain.gain.setValueAtTime(0.25, context.currentTime + delay);
      gain.gain.exponentialRampToValueAtTime(0.001, context.currentTime + delay + 0.3);
      oscillator.connect(gain).connect(context.destination);
      oscillator.start(context.currentTime + delay);
      oscillator.stop(context.currentTime + delay + 0.3);
    });
    window.setTimeout(() => void context.close(), 1500);
  } catch { /* son indisponible */ }
  navigator.vibrate?.([300, 150, 300]);
};

export function CookingSession({ suggestion, recipe, servings, foods, voice, onClose, onComplete }: CookingSessionProps) {
  const steps = suggestion.steps?.length ? suggestion.steps : [
    `Prépare ${suggestion.foodsUsed.join(', ') || 'les ingrédients prévus'}.`,
    'Cuisine à ton rythme, puis goûte et ajuste l’assaisonnement.',
    'Dresse le repas.',
  ];
  const [stepIndex, setStepIndex] = useState(0);
  const [handsFree, setHandsFree] = useState(false);
  const [status, setStatus] = useState('');
  const [heard, setHeard] = useState('');
  const [showIngredients, setShowIngredients] = useState(true);
  const [showStock, setShowStock] = useState(false);
  const [isSummaryOpen, setIsSummaryOpen] = useState(false);
  const [timers, setTimers] = useState<CookingTimer[]>([]);
  const [clock, setClock] = useState(() => Date.now());
  const stepRef = useRef(0);
  const handsFreeRef = useRef(false);
  const listenerRef = useRef<Listener | null>(null);
  const timersRef = useRef<CookingTimer[]>([]);
  const commandRef = useRef<(text: string) => void>(() => undefined);
  stepRef.current = stepIndex;
  handsFreeRef.current = handsFree;
  timersRef.current = timers;

  const cookingFoods = useMemo(() => foods.filter((food) => suggestion.foodItemIds.includes(food.id)), [foods, suggestion.foodItemIds]);
  const [quantities, setQuantities] = useState<Record<string, number>>(() => defaultConsumptions(recipe, servings, foods));
  const factor = recipe ? (servings || recipe.baseServings || 1) / (recipe.baseServings || 1) : 1;

  const say = (text: string) => {
    setStatus(text);
    listenerRef.current?.pause();
    void speakBasil(text, voice, () => listenerRef.current?.resume()).then((spoken) => {
      if (!spoken) listenerRef.current?.resume();
    }).catch(() => listenerRef.current?.resume());
  };

  const goTo = (index: number, speakIt = handsFreeRef.current) => {
    const target = Math.max(0, Math.min(steps.length - 1, index));
    stepRef.current = target;
    setStepIndex(target);
    if (speakIt) {
      const duration = stepDurationMinutes(steps[target]);
      say(`Étape ${target + 1}${target === steps.length - 1 ? ', la dernière' : ''}. ${steps[target]}${duration ? ` Dis « minuteur » pour lancer ${minutesLabel(duration)}.` : ''}`);
    }
  };

  const startTimer = (minutes: number, label: string) => {
    setTimers((current) => [...current, { id: Date.now(), label, minutes, endsAt: Date.now() + minutes * 60_000 }]);
  };

  const handleText = (raw: string) => {
    setHeard(raw);
    const command = parseCookingCommand(raw);
    if (!command) {
      setStatus('Je n’ai pas compris. Dis « suivant », « répète », « minuteur » ou « combien de… ».');
      return;
    }
    const current = stepRef.current;
    switch (command.type) {
      case 'next':
        if (current >= steps.length - 1) { say('C’était la dernière étape. Dis « terminé » quand c’est prêt.'); return; }
        goTo(current + 1, true); return;
      case 'previous': goTo(current - 1, true); return;
      case 'repeat': goTo(current, true); return;
      case 'goto': goTo(command.step - 1, true); return;
      case 'where': say(`Tu es à l’étape ${current + 1} sur ${steps.length}.`); return;
      case 'timer': {
        const minutes = command.minutes ?? stepDurationMinutes(steps[current]);
        if (!minutes) { say('Combien de minutes ? Dis par exemple « minuteur 10 minutes ».'); return; }
        startTimer(minutes, `Étape ${current + 1}`);
        say(`Minuteur de ${minutesLabel(minutes)} lancé.`);
        return;
      }
      case 'timer_left': {
        const next = [...timersRef.current].sort((a, b) => a.endsAt - b.endsAt)[0];
        if (!next) { say('Aucun minuteur en cours.'); return; }
        const [minutes, seconds] = formatRemaining(next.endsAt - Date.now()).split(':');
        say(`Il reste ${minutes} minute${minutes === '1' ? '' : 's'} ${Number(seconds)}.`);
        return;
      }
      case 'stop_timer': setTimers([]); say('Minuteur arrêté.'); return;
      case 'how_much': say(ingredientAnswer(command.ingredient, recipe, servings)); return;
      case 'ingredients': say(ingredientsSpoken(recipe, servings)); return;
      case 'quiet': stopSpeaking(); listenerRef.current?.resume(); setStatus('Je me tais. Je t’écoute toujours.'); return;
      case 'finish': stopSpeaking(); setIsSummaryOpen(true); return;
    }
  };
  commandRef.current = handleText;

  const stopHandsFree = (message = '') => {
    listenerRef.current?.stop();
    listenerRef.current = null;
    setHandsFree(false);
    handsFreeRef.current = false;
    setHeard('');
    if (message) setStatus(message);
  };

  const startHandsFree = async () => {
    if (!canListen()) { setStatus('L’écoute vocale n’est pas disponible sur cet appareil.'); return; }
    stopSpeaking();
    const listener = createListener({
      onText: (text) => commandRef.current(text),
      onInterim: (text) => setHeard(text),
      onStatus: (message) => setStatus(message),
      onStop: (reason) => stopHandsFree(reason),
    });
    listenerRef.current = listener;
    setHandsFree(true);
    handsFreeRef.current = true;
    await listener.start();
    goTo(stepRef.current, true);
  };

  // Écran allumé, horloge des minuteurs, raccourcis clavier, nettoyage.
  useEffect(() => {
    const release = keepScreenAwake();
    const tick = window.setInterval(() => setClock(Date.now()), 500);
    const originalOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'ArrowRight') goTo(stepRef.current + 1);
      if (event.key === 'ArrowLeft') goTo(stepRef.current - 1);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      release();
      window.clearInterval(tick);
      document.body.style.overflow = originalOverflow;
      window.removeEventListener('keydown', onKeyDown);
      listenerRef.current?.stop();
      stopSpeaking();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const finished = timers.filter((timer) => timer.endsAt <= clock);
    if (!finished.length) return;
    setTimers((current) => current.filter((timer) => timer.endsAt > clock));
    beep();
    say(`Minuteur terminé : ${finished.map((timer) => `${timer.label}, ${minutesLabel(timer.minutes)}`).join(', ')}.`);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [clock]);

  const consumptions = Object.entries(quantities)
    .map(([foodId, quantity]) => ({ foodId, quantity }))
    .filter((item) => item.quantity > 0 && foods.some((food) => food.id === item.foodId));
  const stockFoods = foods.filter((food) => food.id in quantities || cookingFoods.some((item) => item.id === food.id));
  const duration = stepDurationMinutes(steps[stepIndex]);
  const close = () => { stopHandsFree(); stopSpeaking(); onClose(); };

  return (
    <div className="fixed inset-0 z-[60] bg-oat-50 text-stone-800" role="dialog" aria-modal="true" aria-labelledby="cooking-session-title">
      <div className="mx-auto flex h-dvh max-w-md flex-col">
        <header className="flex items-center justify-between gap-3 border-b border-leaf-100 bg-white px-4 pb-3 pt-[calc(env(safe-area-inset-top)+0.75rem)]">
          <div className="min-w-0">
            <p className="text-xs font-bold uppercase tracking-[0.12em] text-clay-500">Étape {stepIndex + 1} sur {steps.length}</p>
            <h2 id="cooking-session-title" className="truncate text-lg font-black text-stone-950">{suggestion.title}</h2>
          </div>
          <button type="button" className="icon-button !h-11 !w-11 shrink-0" onClick={close} aria-label="Quitter le mode cuisine"><X aria-hidden className="h-5 w-5" /></button>
        </header>
        <div className="h-1.5 bg-leaf-100" aria-hidden="true"><div className="h-full bg-leaf-600 transition-[width]" style={{ width: `${((stepIndex + 1) / steps.length) * 100}%` }} /></div>

        <main className="flex-1 overflow-y-auto px-4 py-4 pb-[calc(1rem+env(safe-area-inset-bottom))]">
          {timers.length ? (
            <div className="mb-3 flex flex-wrap gap-2">
              {timers.map((timer) => (
                <button key={timer.id} type="button" className="inline-flex min-h-11 items-center gap-2 rounded-full bg-clay-500 px-4 text-base font-black text-white" onClick={() => setTimers((current) => current.filter((item) => item.id !== timer.id))} aria-label={`Arrêter le minuteur ${timer.label}`}>
                  <Timer aria-hidden className="h-5 w-5" />{formatRemaining(timer.endsAt - clock)}<X aria-hidden className="h-4 w-4 opacity-80" />
                </button>
              ))}
            </div>
          ) : null}

          <section className="rounded-[8px] border border-leaf-100 bg-white p-5 shadow-soft">
            <p className="text-2xl font-black leading-9 text-stone-950">{steps[stepIndex]}</p>
            <div className="mt-4 flex flex-wrap gap-2">
              <button type="button" className="secondary-button !min-h-11 !px-3" onClick={() => goTo(stepIndex, true)}><Volume2 aria-hidden className="h-5 w-5" />Lire</button>
              {duration ? <button type="button" className="secondary-button !min-h-11 !px-3" onClick={() => startTimer(duration, `Étape ${stepIndex + 1}`)}><Timer aria-hidden className="h-5 w-5" />Minuteur {minutesLabel(duration)}</button> : null}
            </div>
          </section>

          <div className="mt-3 grid grid-cols-2 gap-3">
            <button type="button" className="secondary-button !min-h-14" onClick={() => goTo(stepIndex - 1)} disabled={stepIndex === 0}><ChevronLeft aria-hidden className="h-5 w-5" />Précédent</button>
            {stepIndex < steps.length - 1
              ? <button type="button" className="primary-button !min-h-14" onClick={() => goTo(stepIndex + 1)}>Suivant<ChevronRight aria-hidden className="h-5 w-5" /></button>
              : <button type="button" className="primary-button !min-h-14" onClick={() => setIsSummaryOpen(true)}><Check aria-hidden className="h-5 w-5" />C’est prêt</button>}
          </div>

          <section className={`mt-4 rounded-[8px] border p-4 ${handsFree ? 'border-leaf-300 bg-leaf-50' : 'border-leaf-100 bg-white'}`}>
            <button type="button" className={`${handsFree ? 'primary-button' : 'secondary-button'} w-full !min-h-14`} onClick={handsFree ? () => stopHandsFree('Mains libres coupé.') : () => void startHandsFree()} aria-pressed={handsFree}>
              {handsFree ? <MicOff aria-hidden className="h-5 w-5" /> : <Hand aria-hidden className="h-5 w-5" />}
              {handsFree ? 'Couper les mains libres' : 'Mains libres : je parle, Sarah avance'}
            </button>
            <div className="mt-2 min-h-6 text-sm text-stone-700" aria-live="polite">
              {handsFree ? <p className="flex items-center gap-2 font-bold text-leaf-800"><span className="h-2 w-2 animate-pulse rounded-full bg-red-500" aria-hidden /><Mic aria-hidden className="h-4 w-4" />{heard ? `« ${heard} »` : 'J’écoute…'}</p> : null}
              {status ? <p className="mt-1">{status}</p> : null}
            </div>
            <p className="mt-2 text-xs leading-5 text-stone-500">Dis « suivant », « répète », « étape 3 », « minuteur 10 minutes », « combien de farine ? », « terminé ».</p>
          </section>

          {recipe?.ingredients.length ? (
            <section className="mt-4 rounded-[8px] border border-leaf-100 bg-white p-4">
              <button type="button" className="flex w-full items-center justify-between text-left" onClick={() => setShowIngredients((value) => !value)} aria-expanded={showIngredients}>
                <h3 className="text-lg font-black text-stone-950">Ingrédients{servings || recipe.baseServings ? ` · ${servings || recipe.baseServings} pers.` : ''}</h3>
                {showIngredients ? <ChevronUp aria-hidden className="h-5 w-5 text-leaf-700" /> : <ChevronDown aria-hidden className="h-5 w-5 text-leaf-700" />}
              </button>
              {showIngredients ? (
                <ul className="mt-2 space-y-1 text-base text-stone-800">
                  {recipe.ingredients.map((ingredient, index) => (
                    <li key={`${ingredient.name}-${index}`} className="flex gap-2"><span className="min-w-16 font-bold text-leaf-800">{ingredient.quantity ? `${String(Math.round(ingredient.quantity * factor * 100) / 100).replace('.', ',')} ${ingredient.unit && ingredient.unit !== 'pièce' ? ingredient.unit : ''}` : ''}</span><span>{ingredient.name}</span></li>
                  ))}
                </ul>
              ) : null}
            </section>
          ) : null}

          {stockFoods.length ? (
            <section className="mt-4 rounded-[8px] border border-leaf-100 bg-white p-4">
              <button type="button" className="flex w-full items-center justify-between text-left" onClick={() => setShowStock((value) => !value)} aria-expanded={showStock}>
                <span><strong className="block text-stone-950">Retiré du stock à la fin</strong><span className="text-sm text-stone-600">{consumptions.length ? `${consumptions.length} aliment${consumptions.length > 1 ? 's' : ''}, d’après la recette` : 'Rien pour l’instant'}</span></span>
                {showStock ? <ChevronUp aria-hidden className="h-5 w-5 text-leaf-700" /> : <ChevronDown aria-hidden className="h-5 w-5 text-leaf-700" />}
              </button>
              {showStock ? (
                <div className="mt-3 space-y-2">
                  {stockFoods.map((food) => (
                    <label key={food.id} className="grid grid-cols-[minmax(0,1fr)_6rem_auto] items-center gap-2 text-sm">
                      <span className="min-w-0"><strong className="block truncate">{food.name}</strong><span className="text-stone-500">stock {food.quantity} {food.unit}</span></span>
                      <input className="field !min-h-11 text-center" type="number" inputMode="decimal" min="0" max={food.quantity} step="any" value={quantities[food.id] || ''} onChange={(event) => setQuantities((current) => ({ ...current, [food.id]: cleanNumber(Math.max(0, Math.min(food.quantity, Number(event.target.value.replace(',', '.')) || 0))) }))} aria-label={`Quantité de ${food.name} utilisée, en ${food.unit}`} />
                      <span className="font-bold text-leaf-700">{food.unit}</span>
                    </label>
                  ))}
                </div>
              ) : null}
            </section>
          ) : null}
        </main>
      </div>

      {isSummaryOpen ? (
        <div className="absolute inset-0 flex items-end bg-black/40 p-4 sm:items-center" onClick={() => setIsSummaryOpen(false)}>
          <div className="w-full rounded-[8px] bg-white p-5 pb-[calc(1.25rem+env(safe-area-inset-bottom))] shadow-xl" onClick={(event) => event.stopPropagation()} role="dialog" aria-modal="true" aria-labelledby="cooking-summary-title">
            <h3 id="cooking-summary-title" className="text-xl font-black text-stone-950">Bon appétit !</h3>
            <div className="mt-3 space-y-1 text-sm text-stone-700">
              {consumptions.length ? <>
                <p>Je retire du stock :</p>
                {consumptions.map((consumption) => {
                  const food = foods.find((item) => item.id === consumption.foodId);
                  return <p key={consumption.foodId}>· {food?.name} : <strong>{consumption.quantity} {food?.unit}</strong></p>;
                })}
              </> : <p>Rien ne sera retiré du stock.</p>}
            </div>
            <div className="mt-5 grid grid-cols-2 gap-3">
              <button type="button" className="secondary-button" onClick={() => { setIsSummaryOpen(false); setShowStock(true); }}><RotateCcw aria-hidden className="h-5 w-5" />Ajuster</button>
              <button type="button" className="primary-button" onClick={() => { stopHandsFree(); stopSpeaking(); onComplete(consumptions); }}><Check aria-hidden className="h-5 w-5" />Valider</button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
