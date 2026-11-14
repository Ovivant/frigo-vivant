import { Check, ChevronLeft, ChevronRight, Mic, MicOff, RotateCcw, Volume2, VolumeX, X } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { BasilVoicePreferences, FoodItem, MealSuggestion } from '../types';
import { bestVoiceAlternative, canRecognizeVoice, canSpeakWithPreferences, getVoiceRecognition, normalizeVoiceText, prepareMicrophone, speakBasil, stopSpeaking, type VoiceRecognition } from '../lib/voice';

export interface CookingConsumption {
  foodId: string;
  quantity: number;
}

interface CookingSessionProps {
  suggestion: MealSuggestion;
  foods: FoodItem[];
  voice?: BasilVoicePreferences;
  onClose: () => void;
  onComplete: (consumptions: CookingConsumption[]) => void;
}

const cleanNumber = (value: number) => Math.round(value * 1000) / 1000;

const comparableAmount = (quantity: number, sourceUnit: string | undefined, targetUnit: string) => {
  const source = normalizeVoiceText(sourceUnit ?? '');
  const target = normalizeVoiceText(targetUnit);
  if (!source || source === target) return quantity;
  if ((source === 'kg' || source === 'kilogramme' || source === 'kilogrammes') && (target === 'g' || target === 'gramme' || target === 'grammes')) return quantity * 1000;
  if ((source === 'g' || source === 'gramme' || source === 'grammes') && (target === 'kg' || target === 'kilogramme' || target === 'kilogrammes')) return quantity / 1000;
  if ((source === 'l' || source === 'litre' || source === 'litres') && (target === 'ml' || target === 'millilitre' || target === 'millilitres')) return quantity * 1000;
  if ((source === 'ml' || source === 'millilitre' || source === 'millilitres') && (target === 'l' || target === 'litre' || target === 'litres')) return quantity / 1000;
  return quantity;
};

export function CookingSession({ suggestion, foods, voice, onClose, onComplete }: CookingSessionProps) {
  const steps = suggestion.steps?.length ? suggestion.steps : [
    `Prépare ${suggestion.foodsUsed.join(', ') || 'les ingrédients prévus'}.`,
    'Cuisine à ton rythme, puis goûte et ajuste l’assaisonnement.',
    'Dresse le repas et valide les quantités utilisées.',
  ];
  const [stepIndex, setStepIndex] = useState(0);
  const [isListening, setIsListening] = useState(false);
  const [isSummaryOpen, setIsSummaryOpen] = useState(false);
  const [status, setStatus] = useState('Sarah est prête.');
  const [quantities, setQuantities] = useState<Record<string, number>>({});
  const recognitionRef = useRef<VoiceRecognition | null>(null);
  const listeningWantedRef = useRef(false);
  const speakingRef = useRef(false);
  const restartTimerRef = useRef<number | null>(null);
  const launchRecognitionRef = useRef<() => void>(() => undefined);
  const processVoiceTextRef = useRef<(text: string) => void>(() => undefined);
  const stepIndexRef = useRef(0);
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  stepIndexRef.current = stepIndex;

  const cookingFoods = useMemo(
    () => foods.filter((food) => suggestion.foodItemIds.includes(food.id)),
    [foods, suggestion.foodItemIds],
  );

  const stopVoice = () => {
    listeningWantedRef.current = false;
    speakingRef.current = false;
    if (restartTimerRef.current !== null) window.clearTimeout(restartTimerRef.current);
    recognitionRef.current?.abort();
    recognitionRef.current = null;
    setIsListening(false);
    stopSpeaking();
  };

  const closeSession = () => {
    stopVoice();
    onClose();
  };

  const speakWithBasil = (text: string) => {
    const shouldResume = listeningWantedRef.current;
    speakingRef.current = true;
    recognitionRef.current?.abort();
    recognitionRef.current = null;
    void speakBasil(text, voice, () => {
      speakingRef.current = false;
      if (shouldResume && listeningWantedRef.current && document.visibilityState === 'visible') launchRecognitionRef.current();
    }).then((spoken) => {
      if (spoken) return;
      speakingRef.current = false;
      setStatus('La lecture vocale n’est pas disponible sur cet appareil.');
      if (shouldResume && listeningWantedRef.current) launchRecognitionRef.current();
    }).catch(() => {
      speakingRef.current = false;
      setStatus('La lecture vocale est indisponible pour le moment.');
      if (shouldResume && listeningWantedRef.current) launchRecognitionRef.current();
    });
    return true;
  };

  const readCurrentStep = () => {
    const current = stepIndexRef.current;
    speakWithBasil(`Étape ${current + 1}. ${steps[current]}`);
  };

  const setFoodQuantity = (food: FoodItem, value: number) => {
    const amount = cleanNumber(Math.max(0, Math.min(food.quantity, value)));
    setQuantities((current) => ({ ...current, [food.id]: amount }));
  };

  const processVoiceText = (rawText: string) => {
    const text = normalizeVoiceText(rawText);
    setStatus(`Sarah a entendu : ${rawText}`);

    if (/\b(suivant|continue|avance|prochaine etape)\b/.test(text)) {
      const target = Math.min(steps.length - 1, stepIndexRef.current + 1);
      stepIndexRef.current = target;
      setStepIndex(target);
      speakWithBasil(`Étape ${target + 1}. ${steps[target]}`);
      return;
    }
    if (/\b(precedent|retour|reviens|etape precedente)\b/.test(text)) {
      const target = Math.max(0, stepIndexRef.current - 1);
      stepIndexRef.current = target;
      setStepIndex(target);
      speakWithBasil(`Étape ${target + 1}. ${steps[target]}`);
      return;
    }
    if (/\b(repete|relis|encore)\b/.test(text)) {
      readCurrentStep();
      return;
    }
    if (/\b(ou j en suis|quelle etape|ou en suis je)\b/.test(text)) {
      const current = stepIndexRef.current;
      const progress = `Tu es à l’étape ${current + 1} sur ${steps.length}. ${steps[current]}`;
      setStatus(progress);
      speakWithBasil(progress);
      return;
    }
    const stepMatch = text.match(/\b(?:etape|etape numero)\s*(\d+)\b/);
    if (stepMatch) {
      const targetStep = Math.max(1, Math.min(steps.length, Number(stepMatch[1])));
      stepIndexRef.current = targetStep - 1;
      setStepIndex(targetStep - 1);
      setStatus(`Sarah passe à l’étape ${targetStep}.`);
      speakWithBasil(`Étape ${targetStep}. ${steps[targetStep - 1]}`);
      return;
    }
    if (/\b(stop|pause|arrete)\b/.test(text)) {
      stopSpeaking();
      setStatus('Lecture arrêtée.');
      return;
    }
    if (/\b(termine|terminer|finir|recapitulatif)\b/.test(text)) {
      setIsSummaryOpen(true);
      return;
    }

    const food = cookingFoods.find((item) => {
      const foodName = normalizeVoiceText(item.name);
      const keywords = foodName.split(' ').filter((word) => word.length >= 4);
      return (foodName.length > 2 && text.includes(foodName)) || keywords.some((word) => text.split(' ').includes(word));
    });
    if (!food) return;

    if (/\b(tout|entier|entiere|totalite)\b/.test(text)) {
      setFoodQuantity(food, food.quantity);
      setStatus(`${food.name} sera entièrement décompté à la validation.`);
      return;
    }

    const amountMatch = text.match(/\b(\d+(?:[,.]\d+)?)\s*(kg|kilogrammes?|g|grammes?|l|litres?|ml|millilitres?|pieces?|portions?)?\b/);
    if (!amountMatch) {
      setStatus(`Sarah a reconnu ${food.name}. Indique aussi une quantité.`);
      return;
    }

    const amount = comparableAmount(Number(amountMatch[1].replace(',', '.')), amountMatch[2], food.unit);
    setFoodQuantity(food, amount);
    setStatus(`${cleanNumber(amount)} ${food.unit} de ${food.name} seront décomptés à la validation.`);
  };
  processVoiceTextRef.current = processVoiceText;

  const launchRecognition = () => {
    if (!listeningWantedRef.current || recognitionRef.current || speakingRef.current) return;
    const recognition = getVoiceRecognition();
    if (!recognition) return;
    recognition.lang = 'fr-FR';
    recognition.continuous = true;
    recognition.interimResults = true;
    recognition.maxAlternatives = 3;
    recognition.onresult = (event) => {
      const finalParts: string[] = [];
      const interimParts: string[] = [];
      for (let index = event.resultIndex ?? 0; index < event.results.length; index += 1) {
        const result = event.results[index];
        const transcript = bestVoiceAlternative(result);
        if (!transcript) continue;
        if (result.isFinal === false) interimParts.push(transcript);
        else finalParts.push(transcript);
      }
      if (interimParts.length) setStatus(`Sarah entend : ${interimParts.join(' ')}`);
      if (finalParts.length) processVoiceTextRef.current(finalParts.join(' '));
    };
    recognition.onerror = (event) => {
      if (event.error === 'not-allowed' || event.error === 'service-not-allowed') {
        listeningWantedRef.current = false;
        setIsListening(false);
        setStatus('L’autorisation du microphone est requise.');
      } else if (event.error === 'audio-capture') {
        listeningWantedRef.current = false;
        setIsListening(false);
        setStatus('Le microphone n’est pas disponible. Vérifie qu’aucun appel ne l’utilise.');
      } else if (event.error !== 'aborted' && event.error !== 'no-speech') {
      setStatus('Sarah écoute encore. Rapproche-toi du téléphone et reparle naturellement.');
      }
    };
    recognition.onend = () => {
      recognitionRef.current = null;
      if (listeningWantedRef.current && !speakingRef.current && document.visibilityState === 'visible') {
        restartTimerRef.current = window.setTimeout(() => launchRecognitionRef.current(), 250);
      } else if (!listeningWantedRef.current) {
        setIsListening(false);
      }
    };
    recognitionRef.current = recognition;
    try {
      recognition.start();
    } catch {
      recognitionRef.current = null;
      if (listeningWantedRef.current) restartTimerRef.current = window.setTimeout(() => launchRecognitionRef.current(), 350);
    }
  };
  launchRecognitionRef.current = launchRecognition;

  const startListening = async () => {
    if (!canRecognizeVoice()) {
      setStatus('La reconnaissance vocale n’est pas disponible dans ce navigateur.');
      return;
    }
    stopSpeaking();
    listeningWantedRef.current = true;
    setIsListening(true);
    setStatus('Activation du micro…');
    try {
      await prepareMicrophone();
      if (!listeningWantedRef.current) return;
      setStatus('Sarah écoute en continu. Parle normalement.');
      launchRecognitionRef.current();
    } catch {
      listeningWantedRef.current = false;
      setIsListening(false);
      setStatus('Autorise le microphone pour que Sarah puisse t’entendre.');
    }
  };

  useEffect(() => {
    const handleVisibility = () => {
      if (document.visibilityState !== 'visible') stopVoice();
    };
    const handlePageExit = () => stopVoice();
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') closeSession();
    };

    const originalOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    closeButtonRef.current?.focus();
    document.addEventListener('visibilitychange', handleVisibility);
    window.addEventListener('pagehide', handlePageExit);
    window.addEventListener('blur', handlePageExit);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.body.style.overflow = originalOverflow;
      document.removeEventListener('visibilitychange', handleVisibility);
      window.removeEventListener('pagehide', handlePageExit);
      window.removeEventListener('blur', handlePageExit);
      window.removeEventListener('keydown', handleKeyDown);
      stopVoice();
    };
  }, []);

  const consumptions = cookingFoods
    .map((food) => ({ foodId: food.id, quantity: quantities[food.id] ?? 0 }))
    .filter((item) => item.quantity > 0);

  return (
    <div className="fixed inset-0 z-[60] bg-oat-50 text-stone-800" role="dialog" aria-modal="true" aria-labelledby="cooking-session-title">
      <div className="mx-auto flex h-dvh max-w-md flex-col">
        <header className="flex items-center justify-between border-b border-leaf-100 bg-white px-4 pb-3 pt-[calc(env(safe-area-inset-top)+0.75rem)]">
          <div>
            <p className="text-xs font-bold uppercase tracking-[0.12em] text-clay-500">Sarah</p>
            <h2 id="cooking-session-title" className="text-lg font-black text-stone-950">{suggestion.title}</h2>
          </div>
          <button ref={closeButtonRef} type="button" className="icon-button !h-10 !w-10" onClick={closeSession} aria-label="Quitter le mode repas">
            <X aria-hidden className="h-5 w-5" />
          </button>
        </header>

        <main className="flex-1 overflow-y-auto px-4 py-5 pb-[calc(9rem+env(safe-area-inset-bottom))]">
          <div className="mb-4 flex items-center justify-between text-sm font-bold text-stone-600">
            <span>Étape {stepIndex + 1} sur {steps.length}</span>
            <span>{suggestion.prepTimeMinutes} min</span>
          </div>
          <div className="h-2 overflow-hidden rounded-full bg-leaf-100" aria-hidden="true">
            <div className="h-full rounded-full bg-leaf-600 transition-[width]" style={{ width: `${((stepIndex + 1) / steps.length) * 100}%` }} />
          </div>

          <section className="mt-5 rounded-[8px] border border-leaf-100 bg-white p-5 shadow-soft">
            <p className="text-sm font-bold text-leaf-700">Sarah</p>
            <p className="mt-2 text-xl font-black leading-8 text-stone-950">{steps[stepIndex]}</p>
            <div className="mt-5 grid grid-cols-2 gap-3">
              <button type="button" className="secondary-button !min-h-12 !px-3" onClick={readCurrentStep} disabled={!canSpeakWithPreferences(voice)}>
                <Volume2 aria-hidden className="h-5 w-5" />
                Lire
              </button>
              <button type="button" className="secondary-button !min-h-12 !px-3" onClick={() => { stopSpeaking(); setStatus('Lecture arrêtée.'); }} disabled={!canSpeakWithPreferences(voice)} aria-label="Arrêter la lecture">
                <VolumeX aria-hidden className="h-5 w-5" />
                Stop
              </button>
            </div>
          </section>

          <div className="mt-4 grid grid-cols-2 gap-3">
            <button type="button" className="secondary-button !min-h-12 !px-3" onClick={() => setStepIndex((current) => Math.max(0, current - 1))} disabled={stepIndex === 0}>
              <ChevronLeft aria-hidden className="h-5 w-5" />
              Précédent
            </button>
            <button type="button" className="primary-button !min-h-12 !px-3" onClick={() => setStepIndex((current) => Math.min(steps.length - 1, current + 1))} disabled={stepIndex === steps.length - 1}>
              Suivant
              <ChevronRight aria-hidden className="h-5 w-5" />
            </button>
          </div>

          <section className="mt-6">
            <div className="flex items-center justify-between gap-3">
              <h3 className="text-lg font-black text-stone-950">Ce que tu as utilisé</h3>
              <button type="button" className={isListening ? 'primary-button !min-h-11 !px-3' : 'secondary-button !min-h-11 !px-3'} onClick={isListening ? stopVoice : startListening} aria-pressed={isListening}>
                {isListening ? <MicOff aria-hidden className="h-5 w-5" /> : <Mic aria-hidden className="h-5 w-5" />}
                {isListening ? 'Couper' : 'Parler à Sarah'}
              </button>
            </div>
            <div className="mt-2 flex min-h-6 items-start gap-2 text-sm font-semibold text-stone-600" aria-live="polite">
              {isListening ? <span className="mt-1.5 h-2 w-2 shrink-0 animate-pulse rounded-full bg-red-500" aria-hidden /> : null}
              <p>{status}</p>
            </div>
            <div className="mt-3 space-y-3">
              {cookingFoods.map((food) => {
                const value = quantities[food.id] ?? 0;
                return (
                  <article key={food.id} className="rounded-[8px] border border-leaf-100 bg-white p-3">
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <h4 className="font-black text-stone-900">{food.name}</h4>
                        <p className="text-sm text-stone-600">Stock : {food.quantity} {food.unit}</p>
                      </div>
                      <button type="button" className="secondary-button !min-h-10 !px-3 !text-sm" onClick={() => setFoodQuantity(food, food.quantity)}>Tout</button>
                    </div>
                    <label className="mt-3 grid grid-cols-[1fr_auto] items-center gap-2 text-sm font-semibold text-stone-700">
                      Quantité utilisée
                      <span className="text-right font-bold text-leaf-700">{food.unit}</span>
                      <input
                        className="field !min-h-11 py-1 text-center"
                        type="number"
                        inputMode="decimal"
                        min="0"
                        max={food.quantity}
                        step="any"
                        value={value || ''}
                        onChange={(event) => setFoodQuantity(food, Number(event.target.value.replace(',', '.')) || 0)}
                        aria-label={`Quantité de ${food.name} utilisée, en ${food.unit}`}
                      />
                    </label>
                  </article>
                );
              })}
              {!cookingFoods.length ? <p className="rounded-[8px] border border-leaf-100 bg-white p-4 text-sm text-stone-600">Aucun ingrédient de l’inventaire n’est lié à cette suggestion.</p> : null}
            </div>
          </section>
        </main>

        <footer className="border-t border-leaf-100 bg-white p-4 pb-[calc(1rem+env(safe-area-inset-bottom))]">
          <button type="button" className="primary-button w-full" onClick={() => setIsSummaryOpen(true)}>
            <Check aria-hidden className="h-5 w-5" />
            Terminer et vérifier le stock
          </button>
        </footer>
      </div>

      {isSummaryOpen ? (
        <div className="absolute inset-0 flex items-end bg-black/40 p-4 sm:items-center" onClick={() => setIsSummaryOpen(false)}>
          <div className="w-full rounded-[8px] bg-white p-5 shadow-xl" onClick={(event) => event.stopPropagation()} role="dialog" aria-modal="true" aria-labelledby="cooking-summary-title">
            <h3 id="cooking-summary-title" className="text-xl font-black text-stone-950">Récapitulatif de Sarah</h3>
            <div className="mt-3 space-y-2 text-sm text-stone-700">
              {consumptions.length ? consumptions.map((consumption) => {
                const food = cookingFoods.find((item) => item.id === consumption.foodId);
                return <p key={consumption.foodId}>{food?.name} : <strong>{consumption.quantity} {food?.unit}</strong></p>;
              }) : <p>Aucune quantité ne sera retirée du frigo.</p>}
            </div>
            <div className="mt-5 grid grid-cols-2 gap-3">
              <button type="button" className="secondary-button" onClick={() => setIsSummaryOpen(false)}>
                <RotateCcw aria-hidden className="h-5 w-5" />
                Modifier
              </button>
              <button type="button" className="primary-button" onClick={() => { stopVoice(); onComplete(consumptions); }}>
                <Check aria-hidden className="h-5 w-5" />
                Valider
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
