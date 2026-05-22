import { BookOpen, ExternalLink, Plus, RefreshCcw, Save, Wand2 } from 'lucide-react';
import { useState } from 'react';
import { EmptyState } from '../components/EmptyState';
import { MealSuggestionCard } from '../components/MealSuggestionCard';
import { memorySummary } from '../lib/behavior';
import type { BookRecipe, MealSuggestion, PreferenceMemory, RecipeBookSource } from '../types';

interface MealsPageProps {
  suggestions: MealSuggestion[];
  preferenceMemory: PreferenceMemory;
  recipeBookSources: RecipeBookSource[];
  bookRecipes: BookRecipe[];
  onGenerate: () => void;
  onCook: (suggestion: MealSuggestion) => void;
  onAddMissing: (suggestion: MealSuggestion) => void;
  onDislike: (suggestionId: string) => void;
  onFeedback: (suggestion: MealSuggestion, feedback: 'aimé' | 'bof' | 'pas aimé') => void;
  onAddRecipeSource: (source: Omit<RecipeBookSource, 'id' | 'addedAt' | 'enabled'>) => void;
  onAddBookRecipe: (recipe: Omit<BookRecipe, 'id' | 'addedAt'>) => void;
}

export function MealsPage({
  suggestions,
  preferenceMemory,
  recipeBookSources,
  bookRecipes,
  onGenerate,
  onCook,
  onAddMissing,
  onDislike,
  onFeedback,
  onAddRecipeSource,
  onAddBookRecipe,
}: MealsPageProps) {
  const summary = memorySummary(preferenceMemory);
  const [sourceTitle, setSourceTitle] = useState('');
  const [sourceUrl, setSourceUrl] = useState('');
  const [recipeTitle, setRecipeTitle] = useState('');
  const [recipeIngredients, setRecipeIngredients] = useState('');
  const [recipeNotes, setRecipeNotes] = useState('');

  return (
    <>
      <section className="app-panel p-4">
        <div>
          <p className="text-sm font-bold text-leaf-700">Repas</p>
          <h2 className="text-2xl font-black text-stone-950">Que puis-je cuisiner ?</h2>
          <p className="mt-2 text-sm leading-6 text-stone-600">
            Les idées priorisent les dates proches, évitent avoine, bœuf et jambon, et restent douces sur gluten et lactose.
          </p>
        </div>
        <button type="button" className="primary-button mt-4 w-full" onClick={onGenerate}>
          {suggestions.length ? <RefreshCcw aria-hidden className="h-5 w-5" /> : <Wand2 aria-hidden className="h-5 w-5" />}
          {suggestions.length ? 'Regénérer les suggestions' : 'Que puis-je cuisiner ?'}
        </button>
      </section>

      <section className="app-panel space-y-3 p-4">
        <h3 className="text-lg font-black text-stone-950">Mémoire culinaire locale</h3>
        <p className="text-sm leading-6 text-stone-600">
          L’app apprend des repas cuisinés et refusés. Elle garde aussi une suggestion plus créative pour éviter la routine.
        </p>
        <div className="grid gap-2 text-sm">
          <p><span className="font-bold">Ingrédients appréciés :</span> {summary.likedIngredients.join(', ') || 'encore à apprendre'}</p>
          <p><span className="font-bold">À éviter naturellement :</span> {summary.dislikedIngredients.join(', ') || 'rien pour le moment'}</p>
          <p><span className="font-bold">Récemment cuisiné :</span> {summary.recentTitles.join(', ') || 'aucun historique récent'}</p>
        </div>
      </section>

      <section className="app-panel space-y-4 p-4">
        <div>
          <p className="text-sm font-bold text-leaf-700">Livres de recettes</p>
          <h3 className="text-lg font-black text-stone-950">NotebookLM et bibliothèque</h3>
          <p className="mt-2 text-sm leading-6 text-stone-600">
            NotebookLM ne fournit pas d’API grand public stable pour synchroniser ton compte dans cette PWA. Ici, l’app stocke un lien vers ton notebook cuisine et ouvre la conversation dans une fenêtre externe.
          </p>
        </div>

        <form
          className="grid gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            if (!sourceTitle.trim()) return;
            onAddRecipeSource({ title: sourceTitle.trim(), notebookLmUrl: sourceUrl.trim(), notes: 'Lien NotebookLM ajouté depuis Frigo Vivant.' });
            setSourceTitle('');
            setSourceUrl('');
          }}
        >
          <input className="field" value={sourceTitle} onChange={(event) => setSourceTitle(event.target.value)} placeholder="Nom du livre ou notebook" />
          <input className="field" value={sourceUrl} onChange={(event) => setSourceUrl(event.target.value)} placeholder="Lien NotebookLM partagé" />
          <button type="submit" className="secondary-button">
            <Plus aria-hidden className="h-5 w-5" />
            Ajouter la source
          </button>
        </form>

        <div className="grid gap-2">
          {recipeBookSources.map((source) => (
            <article key={source.id} className="rounded-[8px] border border-leaf-100 bg-white p-3">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p className="font-black text-stone-950">{source.title}</p>
                  <p className="mt-1 text-sm text-stone-600">{source.notes}</p>
                </div>
                <BookOpen aria-hidden className="h-5 w-5 text-leaf-700" />
              </div>
              {source.notebookLmUrl ? (
                <a className="secondary-button mt-3 w-full" href={source.notebookLmUrl} target="_blank" rel="noreferrer">
                  <ExternalLink aria-hidden className="h-5 w-5" />
                  Ouvrir NotebookLM
                </a>
              ) : null}
            </article>
          ))}
        </div>

        <form
          className="grid gap-2 rounded-[8px] border border-leaf-100 bg-white p-3"
          onSubmit={(event) => {
            event.preventDefault();
            if (!recipeTitle.trim()) return;
            onAddBookRecipe({
              sourceId: recipeBookSources[0]?.id,
              title: recipeTitle.trim(),
              ingredients: recipeIngredients.split(',').map((item) => item.trim()).filter(Boolean),
              tags: ['livre', 'anti-routine'],
              notes: recipeNotes.trim(),
            });
            setRecipeTitle('');
            setRecipeIngredients('');
            setRecipeNotes('');
          }}
        >
          <input className="field" value={recipeTitle} onChange={(event) => setRecipeTitle(event.target.value)} placeholder="Titre d’une recette de livre" />
          <input className="field" value={recipeIngredients} onChange={(event) => setRecipeIngredients(event.target.value)} placeholder="Ingrédients séparés par des virgules" />
          <textarea className="field min-h-20 py-3" value={recipeNotes} onChange={(event) => setRecipeNotes(event.target.value)} placeholder="Notes, page, variante" />
          <button type="submit" className="secondary-button">
            <Save aria-hidden className="h-5 w-5" />
            Ajouter la recette
          </button>
        </form>

        <p className="text-sm text-stone-600">{bookRecipes.length} recette{bookRecipes.length > 1 ? 's' : ''} de livre disponible{bookRecipes.length > 1 ? 's' : ''} pour inspirer les suggestions.</p>
      </section>

      {suggestions.length ? (
        <section className="grid gap-4">
          {suggestions.map((suggestion) => (
            <MealSuggestionCard
              key={suggestion.id}
              suggestion={suggestion}
              onCook={onCook}
              onAddMissing={onAddMissing}
              onFeedback={onFeedback}
              onDislike={(suggestionId) => {
                onFeedback(suggestion, 'pas aimé');
                onDislike(suggestionId);
              }}
            />
          ))}
        </section>
      ) : (
        <EmptyState title="Aucune suggestion pour l’instant">
          Lance la génération pour obtenir un repas express, un repas équilibré et un repas anti-gaspi.
        </EmptyState>
      )}
    </>
  );
}
