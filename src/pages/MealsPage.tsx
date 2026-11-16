import { BookOpen, ChefHat, ExternalLink, FileText, Minus, Plus, RefreshCcw, Save, Upload, Wand2, X } from 'lucide-react';
import { useState } from 'react';
import { EmptyState } from '../components/EmptyState';
import { CulinaryMemory } from '../components/CulinaryMemory';
import { GoogleAgenda } from '../components/GoogleAgenda';
import { MealSuggestionCard } from '../components/MealSuggestionCard';
import { Toast } from '../components/Toast';
import { newId } from '../lib/format';
import { isRecipeReady, recipeDiet } from '../lib/health';
import type { BookRecipe, ImportedRecipe, MealPlanItem, MealSuggestion, PreferenceMemory, RecipeBookSource, UserProfile } from '../types';

interface MealsPageProps {
  suggestions: MealSuggestion[];
  preferenceMemory: PreferenceMemory;
  recipeBookSources: RecipeBookSource[];
  bookRecipes: BookRecipe[];
  importedRecipes: ImportedRecipe[];
  profile: UserProfile;
  mealPlan: MealPlanItem[];
  onGenerate: () => void;
  onCook: (suggestion: MealSuggestion) => void;
  onAddMissing: (suggestion: MealSuggestion) => void;
  onDislike: (suggestionId: string) => void;
  onFeedback: (suggestion: MealSuggestion, feedback: 'aimé' | 'bof' | 'pas aimé') => void;
  onAddRecipeSource: (source: Omit<RecipeBookSource, 'id' | 'addedAt' | 'enabled'>) => void;
  onAddBookRecipe: (recipe: Omit<BookRecipe, 'id' | 'addedAt'>) => void;
  onImportRecipes: (recipes: ImportedRecipe[]) => void;
  onGoRecipes: () => void;
  onCookPlannedRecipe: (item: MealPlanItem) => void;
  onRemovePlannedRecipe: (itemId: string) => void;
  onUpdatePlannedRecipeServings: (itemId: string, delta: number) => void;
  calendarConnected: boolean;
  onConnectCalendar: () => void;
}

const parseMarkdownRecipe = (text: string): ImportedRecipe | null => {
  const lines = text.trim().split('\n').map((l) => l.trim());
  if (!lines.length) return null;

  let title = '';
  const ingredients: ImportedRecipe['ingredients'] = [];
  const steps: string[] = [];
  const tags: string[] = [];
  let prepTime: number | undefined;
  let section: 'none' | 'ingredients' | 'steps' | 'tags' = 'none';

  for (const line of lines) {
    if (!line) continue;
    const headingMatch = line.match(/^#{1,3}\s+(.+)/);
    if (headingMatch) {
      const heading = headingMatch[1].toLowerCase();
      if (!title) title = headingMatch[1];
      else if (/ingr[ée]dient/i.test(heading)) section = 'ingredients';
      else if (/[ée]tape|pr[ée]paration|instruction/i.test(heading)) section = 'steps';
      else if (/tag|cat[ée]gori/i.test(heading)) section = 'tags';
      continue;
    }

    const timeMatch = line.match(/(?:temps|pr[ée]paration|durée)\s*:?\s*(\d+)\s*min/i);
    if (timeMatch) { prepTime = Number(timeMatch[1]); continue; }

    const tagMatch = line.match(/^tags?\s*:?\s*(.+)/i);
    if (tagMatch) { tags.push(...tagMatch[1].split(',').map((t) => t.trim()).filter(Boolean)); continue; }

    if (section === 'ingredients' && /^[-*]\s/.test(line)) {
      const itemText = line.replace(/^[-*]\s+/, '');
      const qtyMatch = itemText.match(/^(\d+(?:[.,]\d+)?)\s*(g|kg|ml|L|cl|pièces?|c\.?\s?[àa]\s?s\.?|c\.?\s?[àa]\s?c\.?)?\s+(.+)/i);
      if (qtyMatch) {
        ingredients.push({ name: qtyMatch[3].trim(), quantity: Number(qtyMatch[1].replace(',', '.')), unit: qtyMatch[2] ?? '' });
      } else {
        ingredients.push({ name: itemText });
      }
    } else if (section === 'steps' && (/^[-*\d]/.test(line))) {
      steps.push(line.replace(/^[-*\d]+[.)]\s*/, ''));
    } else if (section === 'none' && !title) {
      title = line;
    }
  }

  if (!title) return null;
  return {
    id: newId('recipe'),
    title,
    ingredients,
    steps,
    prepTimeMinutes: prepTime,
    tags,
    addedAt: new Date().toISOString(),
  };
};

const parseJsonRecipes = (text: string): ImportedRecipe[] => {
  try {
    const parsed = JSON.parse(text);
    const items = Array.isArray(parsed) ? parsed : [parsed];
    return items.filter((r: Record<string, unknown>) => r.title).map((r: Record<string, unknown>) => ({
      id: newId('recipe'),
      title: String(r.title ?? ''),
      ingredients: Array.isArray(r.ingredients)
        ? r.ingredients.map((i: Record<string, unknown> | string) =>
            typeof i === 'string' ? { name: i } : { name: String(i.name ?? ''), quantity: Number(i.quantity) || undefined, unit: String(i.unit ?? '') || undefined })
        : [],
      steps: Array.isArray(r.steps) ? r.steps.map(String) : [],
      prepTimeMinutes: typeof r.prepTimeMinutes === 'number' ? r.prepTimeMinutes : undefined,
      tags: Array.isArray(r.tags) ? r.tags.map(String) : [],
      notes: typeof r.notes === 'string' ? r.notes : undefined,
      addedAt: new Date().toISOString(),
    }));
  } catch {
    return [];
  }
};

export function MealsPage({
  suggestions,
  preferenceMemory,
  recipeBookSources,
  bookRecipes,
  importedRecipes,
  profile,
  mealPlan,
  onGenerate,
  onCook,
  onAddMissing,
  onDislike,
  onFeedback,
  onAddRecipeSource,
  onAddBookRecipe,
  onImportRecipes,
  onGoRecipes,
  onCookPlannedRecipe,
  onRemovePlannedRecipe,
  onUpdatePlannedRecipeServings,
  calendarConnected,
  onConnectCalendar,
}: MealsPageProps) {
  const [sourceTitle, setSourceTitle] = useState('');
  const [sourceUrl, setSourceUrl] = useState('');
  const [recipeTitle, setRecipeTitle] = useState('');
  const [recipeIngredients, setRecipeIngredients] = useState('');
  const [recipeNotes, setRecipeNotes] = useState('');
  const [importText, setImportText] = useState('');
  const [importResult, setImportResult] = useState('');
  const [toast, setToast] = useState('');
  const plannedItems = mealPlan.filter((item) => !item.cookedAt).sort((a, b) => a.plannedFor.localeCompare(b.plannedFor));
  const titleForPlan = (item: MealPlanItem) => importedRecipes.find((recipe) => recipe.id === item.recipeId)?.title ?? item.title;
  const compatibleRecipes = importedRecipes.filter((recipe) => !recipeDiet(recipe, profile).blocked.length);

  const handleImport = () => {
    const trimmed = importText.trim();
    if (!trimmed) return;

    let recipes: ImportedRecipe[] = [];
    if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
      recipes = parseJsonRecipes(trimmed);
    } else {
      const md = parseMarkdownRecipe(trimmed);
      if (md) recipes = [md];
    }

    if (recipes.length) {
      onImportRecipes(recipes);
      setImportResult(`${recipes.length} recette${recipes.length > 1 ? 's' : ''} importée${recipes.length > 1 ? 's' : ''}.`);
      setImportText('');
      setToast(`${recipes.length} recette${recipes.length > 1 ? 's' : ''} importée${recipes.length > 1 ? 's' : ''}`);
    } else {
      setImportResult('Aucune recette détectée. Vérifie le format (Markdown avec titres ou JSON).');
    }
  };

  return (
    <>
      <section className="overflow-hidden rounded-[8px] bg-leaf-700 p-5 text-white shadow-soft">
        <div>
          <p className="text-sm font-bold text-leaf-100">Tes prochains repas</p>
          <h2 className="mt-1 text-3xl font-black leading-tight">Quatre jours sans te prendre la tête.</h2>
          <p className="mt-3 text-sm leading-6 text-white/90">
            Choisis tes recettes, Sarah vérifie ton stock et construit les courses manquantes.
          </p>
        </div>
        <button type="button" className="mt-5 flex min-h-14 w-full items-center justify-center gap-2 rounded-[8px] bg-white px-5 font-bold text-leaf-700" onClick={onGoRecipes}>
          <Plus aria-hidden className="h-5 w-5" />
          Choisir une recette
        </button>
      </section>

      <GoogleAgenda connected={calendarConnected} onConnect={onConnectCalendar} />

      <section className="space-y-3">
        <div className="flex items-end justify-between gap-3 px-1">
          <div>
            <p className="text-sm font-bold text-leaf-700">Planning</p>
            <h3 className="text-xl font-black text-stone-950">Futurs repas</h3>
          </div>
          <span className="text-sm font-bold text-stone-500">{plannedItems.length} repas</span>
        </div>
        {plannedItems.length ? plannedItems.map((item) => {
          const recipe = importedRecipes.find((entry) => entry.id === item.recipeId);
          const warnings = recipe ? recipeDiet(recipe, profile).warnings : [];
          return (
          <article key={item.id} className="app-panel p-4">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="text-sm font-bold text-leaf-700">{new Intl.DateTimeFormat('fr-FR', { weekday: 'long', day: 'numeric', month: 'short' }).format(new Date(`${item.plannedFor}T12:00:00`))}</p>
                <h4 className="mt-1 text-lg font-black text-stone-950">{titleForPlan(item)}</h4>
                <div className="mt-2 flex items-center gap-2 text-sm text-stone-600">
                  <span className="font-semibold">{item.servings || 1} portion{(item.servings || 1) > 1 ? 's' : ''}</span>
                  <button type="button" className="icon-button !h-8 !w-8 !border-stone-200 !text-stone-600" onClick={() => onUpdatePlannedRecipeServings(item.id, -1)} aria-label="Retirer une portion">
                    <Minus aria-hidden className="h-4 w-4" />
                  </button>
                  <button type="button" className="icon-button !h-8 !w-8 !border-stone-200 !text-stone-600" onClick={() => onUpdatePlannedRecipeServings(item.id, 1)} aria-label="Ajouter une portion">
                    <Plus aria-hidden className="h-4 w-4" />
                  </button>
                </div>
              </div>
              <button type="button" className="icon-button !h-10 !w-10 !border-stone-200 !text-stone-500" onClick={() => onRemovePlannedRecipe(item.id)} aria-label="Retirer ce repas du planning"><X aria-hidden className="h-5 w-5" /></button>
            </div>
            {warnings.length ? <p className="mt-2 text-sm font-bold text-orange-800">À limiter : {warnings.join(', ')}</p> : null}
            {recipe && !isRecipeReady(recipe, profile) ? <p className="mt-2 text-sm font-bold text-orange-800">Recette à vérifier : fiche incomplète ou restriction alimentaire.</p> : null}
            <button type="button" className="secondary-button mt-4 w-full !min-h-12" disabled={Boolean(recipe && !isRecipeReady(recipe, profile))} onClick={() => onCookPlannedRecipe(item)}>
              <ChefHat aria-hidden className="h-5 w-5" />
              Cuisiner avec Sarah
            </button>
          </article>
        ); }) : (
          <button type="button" className="tap-card w-full border-dashed text-center" onClick={onGoRecipes}>Ajoute une recette pour commencer ton planning.</button>
        )}
      </section>

      <section className="app-panel p-4">
        <div>
          <p className="text-sm font-bold text-leaf-700">Idées express</p>
          <h3 className="text-xl font-black text-stone-950">Que peux-tu cuisiner maintenant ?</h3>
        </div>
        <button type="button" className="primary-button mt-4 w-full" onClick={onGenerate}>
          {suggestions.length ? <RefreshCcw aria-hidden className="h-5 w-5" /> : <Wand2 aria-hidden className="h-5 w-5" />}
          {suggestions.length ? 'Regénérer les suggestions' : 'Trouver une idée rapide'}
        </button>
      </section>

      <CulinaryMemory memory={preferenceMemory} />

      {/* Recipe import section */}
      <section className="app-panel space-y-4 p-4">
        <div>
          <p className="text-sm font-bold text-leaf-700">Recettes</p>
          <h3 className="text-lg font-black text-stone-950">Importer des recettes</h3>
          <p className="mt-2 text-sm leading-6 text-stone-600">
            Colle une recette en Markdown ou JSON depuis NotebookLM, Claude, ou un fichier. Le format JSON cible est documenté ci-dessous.
          </p>
        </div>

        <textarea
          className="field min-h-32 py-3"
          value={importText}
          onChange={(e) => { setImportText(e.target.value); setImportResult(''); }}
          placeholder={'Colle ici en Markdown ou JSON :\n\n# Soupe de courgettes\n## Ingrédients\n- 500g courgettes\n- 80g chèvre\n## Étapes\n1. Couper les courgettes\n2. Cuire 15 min\nTemps : 20 min\nTags : rapide, végétarien'}
        />

        <button type="button" className="primary-button w-full" onClick={handleImport} disabled={!importText.trim()}>
          <Upload aria-hidden className="h-5 w-5" />
          Importer
        </button>

        {importResult ? <p className="text-sm font-bold text-leaf-700">{importResult}</p> : null}

        <details className="rounded-[8px] border border-leaf-100 bg-white p-3">
          <summary className="cursor-pointer list-none text-sm font-black text-leaf-700 [&::-webkit-details-marker]:hidden">
            Format JSON attendu
          </summary>
          <pre className="mt-3 overflow-auto whitespace-pre-wrap rounded-[8px] bg-oat-50 p-3 text-xs leading-5 text-stone-700">{`{
  "title": "Soupe de courgettes au chèvre",
  "ingredients": [
    { "name": "courgettes", "quantity": 500, "unit": "g" },
    { "name": "chèvre", "quantity": 80, "unit": "g" }
  ],
  "steps": ["Couper les courgettes", "Cuire 15 min", "Mixer avec le chèvre"],
  "prepTimeMinutes": 20,
  "tags": ["rapide", "végétarien", "anti-gaspi"]
}`}</pre>
        </details>

        {compatibleRecipes.length ? (
          <div className="space-y-2">
            <p className="text-sm font-black text-stone-700">{compatibleRecipes.length} fiches dans la bibliothèque</p>
            {compatibleRecipes.slice(0, 10).map((recipe) => (
              <article key={recipe.id} className="rounded-[8px] border border-leaf-100 bg-white p-3">
                <p className="font-black text-stone-950">{recipe.title}</p>
                {recipeDiet(recipe, profile).warnings.length ? <p className="text-xs font-bold text-orange-800">À limiter : {recipeDiet(recipe, profile).warnings.join(', ')}</p> : null}
                <p className="mt-1 text-sm text-stone-600">
                  {recipe.ingredients.map((i) => i.name).join(', ')}
                </p>
                <div className="mt-1 flex flex-wrap gap-1">
                  {recipe.tags.map((tag) => (
                    <span key={tag} className="rounded-[8px] bg-oat-50 px-2 py-0.5 text-xs font-semibold text-stone-600">{tag}</span>
                  ))}
                  {recipe.prepTimeMinutes ? <span className="text-xs text-stone-500">{recipe.prepTimeMinutes} min</span> : null}
                </div>
              </article>
            ))}
          </div>
        ) : null}
      </section>

      <section className="app-panel space-y-4 p-4">
        <div>
          <p className="text-sm font-bold text-leaf-700">Livres de recettes</p>
          <h3 className="text-lg font-black text-stone-950">NotebookLM et bibliothèque</h3>
          <p className="mt-2 text-sm leading-6 text-stone-600">
            Stocke un lien vers ton notebook cuisine et ouvre la conversation dans une fenêtre externe.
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
          <input className="field" value={recipeTitle} onChange={(event) => setRecipeTitle(event.target.value)} placeholder="Titre d'une recette de livre" />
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
        <EmptyState title="Aucune suggestion pour l'instant">
          Lance la génération pour obtenir un repas express, un repas équilibré et un repas anti-gaspi.
        </EmptyState>
      )}

      {toast ? <Toast message={toast} onDone={() => setToast('')} /> : null}
    </>
  );
}
