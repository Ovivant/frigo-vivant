import { ChefHat, HeartCrack, ListPlus } from 'lucide-react';
import { isWarningCue } from '../lib/health';
import type { MealSuggestion } from '../types';
import { StatusPill } from './StatusPill';

interface MealSuggestionCardProps {
  suggestion: MealSuggestion;
  onCook: (suggestion: MealSuggestion) => void;
  onAddMissing: (suggestion: MealSuggestion) => void;
  onDislike: (suggestionId: string) => void;
  onFeedback?: (suggestion: MealSuggestion, feedback: 'aimé' | 'bof' | 'pas aimé') => void;
}

export function MealSuggestionCard({ suggestion, onCook, onAddMissing, onDislike, onFeedback }: MealSuggestionCardProps) {
  return (
    <article className="app-panel overflow-hidden">
      <div className="border-b border-leaf-100 bg-white px-4 py-4">
        <p className="text-sm font-black uppercase tracking-[0.1em] text-clay-500">{suggestion.type}</p>
        <h3 className="mt-1 text-xl font-black text-stone-950">{suggestion.title}</h3>
        <p className="mt-1 text-sm font-semibold text-stone-600">{suggestion.prepTimeMinutes} min de préparation</p>
      </div>
      <div className="space-y-4 px-4 py-4">
        <StatusPill cue={suggestion.healthCue} tone={isWarningCue(suggestion.healthCue) ? 'warning' : 'health'} />

        <div>
          <h4 className="text-sm font-black text-stone-800">Aliments utilisés</h4>
          <p className="mt-1 text-sm leading-6 text-stone-600">
            {suggestion.foodsUsed.length ? suggestion.foodsUsed.join(', ') : 'Aucun aliment précis, suggestion de base.'}
          </p>
        </div>

        <div>
          <h4 className="text-sm font-black text-stone-800">Ingrédients manquants</h4>
          <p className="mt-1 text-sm leading-6 text-stone-600">
            {suggestion.missingIngredients.length ? suggestion.missingIngredients.join(', ') : 'Rien à ajouter.'}
          </p>
        </div>

        <p className="rounded-[8px] bg-oat-100 px-3 py-2 text-sm leading-6 text-stone-700">{suggestion.reason}</p>
        {suggestion.balanceCue ? (
          <p className="rounded-[8px] border border-leaf-100 bg-leaf-50 px-3 py-2 text-sm leading-6 text-leaf-700">{suggestion.balanceCue}</p>
        ) : null}
        {suggestion.noveltyCue ? (
          <p className="rounded-[8px] border border-plum-100 bg-plum-100/60 px-3 py-2 text-sm leading-6 text-stone-700">{suggestion.noveltyCue}</p>
        ) : null}
        {suggestion.inspiration ? (
          <p className="text-sm leading-6 text-stone-600">Source livre : {suggestion.inspiration}</p>
        ) : null}

        <div className="grid gap-2">
          <button type="button" className="primary-button" onClick={() => onCook(suggestion)}>
            <ChefHat aria-hidden className="h-5 w-5" />
            Cuisiner avec Sarah
          </button>
          <button type="button" className="secondary-button" onClick={() => onAddMissing(suggestion)} disabled={!suggestion.missingIngredients.length}>
            <ListPlus aria-hidden className="h-5 w-5" />
            Ajouter les ingrédients manquants
          </button>
          <div className="grid grid-cols-2 gap-2">
            <button type="button" className="secondary-button !text-sm" onClick={() => onFeedback?.(suggestion, 'aimé')}>
              J’aime
            </button>
            <button type="button" className="secondary-button !text-sm" onClick={() => onFeedback?.(suggestion, 'bof')}>
              Bof
            </button>
          </div>
          <button type="button" className="secondary-button" onClick={() => onDislike(suggestion.id)}>
            <HeartCrack aria-hidden className="h-5 w-5" />
            Je n’aime pas
          </button>
        </div>
      </div>
    </article>
  );
}
