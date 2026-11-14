import { BookOpen, CalendarDays, Check, Clock3, CookingPot, Edit3, ExternalLink, FileText, Gift, Heart, Link2, LoaderCircle, Minus, Plus, Search, Sparkles, UtensilsCrossed, X } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { EmptyState } from '../components/EmptyState';
import { formatDecimal, newId } from '../lib/format';
import { recipeAvailability } from '../lib/recipePlanning';
import { extractRecipeBatch, readRecipeFile, readRecipeUrl, type RecipeImportJob } from '../lib/recipeImport';
import { loadRecipeImportJob, saveRecipeImportJob } from '../lib/recipeImportJobs';
import { recipeTextChunks } from '../lib/recipeText';
import { mergeRecipeLibrary } from '../lib/recipeLibrary';
import { isRecipeReady, recipeDiet } from '../lib/health';
import { relatedRecipes } from '../lib/relatedRecipes';
import { transcribeRecipePhoto } from '../lib/ticketAi';
import { surpriseRecipes } from '../data/surpriseRecipes';
import type { FoodItem, ImportedRecipe, MealPlanItem, RecipeBookSource, UserProfile } from '../types';

interface RecipesPageProps {
  initialDraft?: string;
  onConsumeInitialDraft?: () => void;
  recipes: ImportedRecipe[];
  recipeBookSources: RecipeBookSource[];
  foods: FoodItem[];
  profile: UserProfile;
  mealPlan: MealPlanItem[];
  discoveredRecipeIds: string[];
  onAddRecipe: (recipe: ImportedRecipe) => void;
  onImportRecipes: (recipes: ImportedRecipe[]) => void;
  onAddRecipeSource: (source: Omit<RecipeBookSource, 'id' | 'addedAt' | 'enabled'>) => void;
  onDiscoverRecipe: (recipeId: string) => void;
  onPlanRecipe: (recipe: ImportedRecipe, plannedFor: string, servings: number) => void;
  onToggleFavorite: (recipeId: string) => void;
}

const nextDays = () => Array.from({ length: 4 }, (_, offset) => {
  const date = new Date();
  date.setHours(12, 0, 0, 0);
  date.setDate(date.getDate() + offset);
  return {
    value: date.toISOString().slice(0, 10),
    label: offset === 0 ? 'Aujourd’hui' : offset === 1 ? 'Demain' : new Intl.DateTimeFormat('fr-FR', { weekday: 'short', day: 'numeric' }).format(date),
  };
});

const parseIngredients = (value: string) => value
  .split('\n')
  .map((line) => line.trim().replace(/^[-*]\s*/, ''))
  .filter(Boolean)
  .map((line) => {
    const match = line.match(/^(\d+(?:[,.]\d+)?)\s*(kg|g|ml|cl|l|litres?|pièces?|boîtes?|portions?)?\s+(.+)$/i);
    return match
      ? { name: match[3].trim(), quantity: Number(match[1].replace(',', '.')), unit: match[2] ?? 'portion' }
      : { name: line };
  });

export function RecipesPage({ initialDraft, onConsumeInitialDraft, recipes, recipeBookSources, foods, profile, mealPlan, discoveredRecipeIds, onAddRecipe, onImportRecipes, onAddRecipeSource, onDiscoverRecipe, onPlanRecipe, onToggleFavorite }: RecipesPageProps) {
  const [query, setQuery] = useState('');
  const [visibleLimit, setVisibleLimit] = useState(30);
  const [filter, setFilter] = useState<'toutes' | 'stock' | 'vite' | 'favoris' | 'matériel'>('toutes');
  const [selectedRecipe, setSelectedRecipe] = useState<ImportedRecipe | null>(null);
  const [detailRecipe, setDetailRecipe] = useState<ImportedRecipe | null>(null);
  const [surpriseRecipe, setSurpriseRecipe] = useState<ImportedRecipe | null>(null);
  const [surpriseWasNew, setSurpriseWasNew] = useState(false);
  const [servings, setServings] = useState(1);
  const [selectedDate, setSelectedDate] = useState(nextDays()[0].value);
  const [isComposerOpen, setIsComposerOpen] = useState(false);
  const [draftTitle, setDraftTitle] = useState('');
  const [draftIngredients, setDraftIngredients] = useState('');
  const [draftSteps, setDraftSteps] = useState('');
  const [draftServings, setDraftServings] = useState(1);
  const [draftEquipment, setDraftEquipment] = useState<string[]>([]);
  const [editingRecipe, setEditingRecipe] = useState<ImportedRecipe | null>(null);
  const [draftNotes, setDraftNotes] = useState('');
  const [draftImage, setDraftImage] = useState<string | undefined>();
  const [draftRaw, setDraftRaw] = useState('');
  useEffect(() => { if (initialDraft) { setDraftRaw(initialDraft); setIsComposerOpen(true); onConsumeInitialDraft?.(); } }, [initialDraft, onConsumeInitialDraft]);
  const [draftStatus, setDraftStatus] = useState('');
  const [isStructuring, setIsStructuring] = useState(false);
  const [recipePhotos, setRecipePhotos] = useState<File[]>([]);
  const [recipePhotoConsent, setRecipePhotoConsent] = useState(false);
  const [readingRecipePhotos, setReadingRecipePhotos] = useState(false);
  const [originalIngredientsText, setOriginalIngredientsText] = useState('');
  const [sourceUrl, setSourceUrl] = useState('');
  const [sourceFile, setSourceFile] = useState<File | null>(null);
  const [sourceText, setSourceText] = useState('');
  const [importMode, setImportMode] = useState<'web' | 'file' | 'text' | 'notebook'>('file');
  const [importJob, setImportJob] = useState<RecipeImportJob | null>(null);
  const recipesRef = useRef(recipes);
  recipesRef.current = recipes;
  const runningRef = useRef(false);
  const mountedRef = useRef(true);
  const pauseRef = useRef(false);
  useEffect(() => {
    mountedRef.current = true;
    void loadRecipeImportJob(profile.id).then((job) => { if (mountedRef.current && job) setImportJob(job); }).catch(() => {});
    return () => { mountedRef.current = false; pauseRef.current = true; };
  }, [profile.id]);
  const [importStatus, setImportStatus] = useState('');
  const [isImporting, setIsImporting] = useState(false);
  const [notebookTitle, setNotebookTitle] = useState('');
  const [notebookUrl, setNotebookUrl] = useState('');
  const availableEquipment = (profile.kitchenEquipment ?? []).filter((item) => item.enabled);
  const cookableSurprises = surpriseRecipes.filter((recipe) => isRecipeReady(recipe, profile) && !recipeDiet(recipe, profile).warnings.length && (recipe.requiredEquipment ?? []).every((id) => availableEquipment.some((equipment) => equipment.id === id)));
  const hasNewSurprise = cookableSurprises.some((recipe) => !discoveredRecipeIds.includes(recipe.id));

  const compatibleRecipes = useMemo(() => recipes.filter((recipe) => !recipeDiet(recipe, profile).blocked.length), [recipes, profile]);
  const related = useMemo(() => detailRecipe ? relatedRecipes(detailRecipe, compatibleRecipes, profile) : [], [detailRecipe, compatibleRecipes, profile]);
  const availableRecipes = useMemo(() => compatibleRecipes.filter((recipe) => !recipe.parentRecipeId || !compatibleRecipes.some((parent) => parent.id === recipe.parentRecipeId)).map((recipe) => ({
    recipe,
    availability: recipeAvailability(recipe, foods),
    isCookable: isRecipeReady(recipe, profile) && (recipe.requiredEquipment ?? []).every((id) => availableEquipment.some((equipment) => equipment.id === id)),
  })), [compatibleRecipes, foods, availableEquipment, profile]);

  const visibleRecipes = availableRecipes.filter(({ recipe, availability, isCookable }) => {
    const versions = compatibleRecipes.filter((item) => item.id === recipe.id || item.parentRecipeId === recipe.id);
    const haystack = versions.map((item) => `${item.title} ${item.tags.join(' ')} ${item.ingredients.map((ingredient) => ingredient.name).join(' ')}`).join(' ').toLowerCase();
    if (query && !haystack.includes(query.toLowerCase())) return false;
    if (filter === 'stock') return availability.needs.some((need) => need.availability !== 'manquant');
    if (filter === 'vite') return availability.availableCount > 0 && availability.missingCount < recipe.ingredients.length;
    if (filter === 'favoris') return Boolean(recipe.isFavorite);
    if (filter === 'matériel') return isCookable;
    return true;
  }).sort((a, b) => filter === 'stock' ? b.availability.completionPercent - a.availability.completionPercent : 0);

  const openPlanner = (recipe: ImportedRecipe) => {
    if (!isRecipeReady(recipe, profile)) return;
    setSelectedRecipe(recipe);
    setServings(recipe.baseServings || 1);
    setSelectedDate(nextDays()[0].value);
  };

  const saveRecipe = () => {
    const previousLines = originalIngredientsText.split('\n');
    const ingredients = draftIngredients.split('\n').map((line) => line.trim()).filter(Boolean).map((line) => {
      const originalIndex = editingRecipe ? previousLines.indexOf(line) : -1;
      return originalIndex >= 0 ? editingRecipe!.ingredients[originalIndex] : parseIngredients(line)[0];
    }).filter(Boolean);
    if (!draftTitle.trim() || !ingredients.length) return;
    onAddRecipe({
      ...editingRecipe,
      id: editingRecipe?.id ?? newId('recipe'),
      title: draftTitle.trim(),
      ingredients,
      steps: draftSteps.split('\n').map((step) => step.trim()).filter(Boolean),
      tags: editingRecipe?.tags ?? [],
      requiredEquipment: draftEquipment,
      baseServings: Math.max(1, draftServings),
      notes: draftNotes.trim() || undefined,
      image: draftImage,
      addedAt: editingRecipe?.addedAt ?? new Date().toISOString(),
    });
    setDraftTitle('');
    setDraftIngredients('');
    setDraftSteps('');
    setDraftServings(1);
    setDraftEquipment([]);
    setDraftNotes(''); setDraftImage(undefined); setDraftRaw(''); setDraftStatus(''); setEditingRecipe(null);
    setIsComposerOpen(false);
  };

  const editRecipe = (recipe: ImportedRecipe) => {
    const lines = recipe.ingredients.map((item) => [item.quantity ?? '', item.unit ?? '', item.name].filter((part) => part !== '').join(' ')).join('\n');
    setEditingRecipe(recipe); setDraftTitle(recipe.title); setDraftIngredients(lines); setOriginalIngredientsText(lines);
    setDraftSteps(recipe.steps.join('\n')); setDraftServings(recipe.baseServings ?? 1); setDraftEquipment(recipe.requiredEquipment ?? []);
    setDraftNotes(recipe.notes ?? ''); setDraftImage(recipe.image); setDraftRaw(''); setDraftStatus('');
    setDetailRecipe(null); setIsComposerOpen(true);
  };

  const structureDraft = async () => {
    if (!draftRaw.trim()) return;
    if (draftRaw.length > 16000) { setDraftStatus('Ce texte dépasse 16 000 caractères. Utilise l’import multiple pour un document plus long.'); return; }
    setIsStructuring(true); setDraftStatus('Structuration en cours…');
    try {
      const result = await extractRecipeBatch({ text: draftRaw, title: 'Texte saisi', format: 'texte' }, 0);
      const candidate = result.recipes[0] ?? result.incomplete[0];
      if (!candidate) throw new Error('Aucune recette détectée. Complète les champs manuellement.');
      if (result.recipes.length + result.incomplete.length > 1) { setDraftStatus('Plusieurs recettes détectées. Utilise l’import multiple pour toutes les ajouter.'); return; }
      setDraftTitle(candidate.title); setDraftIngredients(candidate.ingredients.map((item) => [item.quantity ?? '', item.unit ?? '', item.name].filter((part) => part !== '').join(' ')).join('\n'));
      setDraftSteps(candidate.steps.join('\n')); setDraftServings(candidate.baseServings ?? 1); setDraftNotes(candidate.notes ?? '');
      setDraftStatus(result.warning ? `${result.warning} Vérifie et complète les champs.` : 'Recette structurée. Vérifie les champs avant de l’enregistrer.');
    } catch (error) { setDraftStatus(error instanceof Error ? error.message : 'Structuration impossible.'); }
    finally { setIsStructuring(false); }
  };

  const loadPhoto = async (file: File) => {
    if (!file.type.startsWith('image/')) { setDraftStatus('Choisis un fichier image.'); return; }
    const url = URL.createObjectURL(file);
    try {
      const image = new Image(); image.src = url; await image.decode();
      const scale = Math.min(1, 800 / Math.max(image.naturalWidth, image.naturalHeight));
      const canvas = document.createElement('canvas'); canvas.width = Math.max(1, Math.round(image.naturalWidth * scale)); canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
      const context = canvas.getContext('2d'); if (!context) throw new Error('Image impossible à préparer.');
      context.drawImage(image, 0, 0, canvas.width, canvas.height);
      const data = canvas.toDataURL('image/jpeg', 0.65);
      if (data.length > 350000) throw new Error('Photo trop volumineuse après réduction. Choisis une image plus légère.');
      setDraftImage(data); setDraftStatus('Photo prête à enregistrer.');
    } catch { setDraftStatus('Photo illisible ou trop volumineuse. Essaie une autre image.'); }
    finally { URL.revokeObjectURL(url); }
  };

  const readRecipePhotos = async () => {
    if (!recipePhotoConsent || !recipePhotos.length || readingRecipePhotos) return;
    setReadingRecipePhotos(true);
    let completed = 0;
    try {
      for (const [index, file] of recipePhotos.entries()) {
        setDraftStatus(`Lecture photo ${index + 1}/${recipePhotos.length}…`);
        const text = await transcribeRecipePhoto(file);
        setDraftRaw((current) => [current.trim(), text.trim()].filter(Boolean).join('\n\n'));
        completed += 1;
      }
      setRecipePhotos([]);
      setRecipePhotoConsent(false);
      setDraftStatus('Transcription ajoutée. Vérifie les passages illisibles avant de structurer et enregistrer.');
    } catch (error) {
      setRecipePhotos((current) => current.slice(completed));
      setRecipePhotoConsent(false);
      setDraftStatus(`${completed ? `${completed} photo(s) déjà transcrite(s). ` : ''}${error instanceof Error ? error.message : 'Lecture impossible.'}`);
    } finally { setReadingRecipePhotos(false); }
  };

  const importSource = async () => {
    if (runningRef.current) return;
    runningRef.current = true;
    pauseRef.current = false;
    setIsImporting(true);
    setImportStatus('Lecture de la source…');
    try {
      const document = importMode === 'file' && sourceFile ? await readRecipeFile(sourceFile, setImportStatus)
        : importMode === 'web' ? await readRecipeUrl(sourceUrl.trim())
        : { text: sourceText, title: importMode === 'notebook' ? notebookTitle || 'Notebook' : 'Texte collé', format: 'texte' as const };
      if (!document.text.trim()) throw new Error('Ajoute du texte ou un fichier à lire.');
      const job: RecipeImportJob = { id: newId('import'), document, next: 0, failures: [], incomplete: [], added: [], status: 'En cours' };
      await saveRecipeImportJob(profile.id, job);
      await processImport(job);
    } catch (error) {
      setImportStatus(error instanceof Error ? error.message : 'Import impossible.');
    } finally {
      runningRef.current = false;
      setIsImporting(false);
    }
  };

  const processImport = async (job: RecipeImportJob, retry = false) => {
    const total = recipeTextChunks(job.document.text).length;
    const indices = retry ? [...job.failures] : Array.from({ length: total - job.next }, (_, offset) => job.next + offset);
    let current = { ...job, status: 'En cours' };
    let library = recipesRef.current;
    if (job.extracted?.length) onImportRecipes(job.extracted);
    let added = 0, variants = 0, duplicates = 0;
    for (const index of indices) {
      if (!mountedRef.current || pauseRef.current) break;
      setImportStatus(`Analyse ${index + 1}/${total} · ${added} recettes · ${variants} variantes · ${duplicates} copies ignorées`);
      try {
        const result = await extractRecipeBatch(job.document, index);
        const merged = mergeRecipeLibrary(library, result.recipes);
        library = merged.recipes;
        added += merged.added; variants += merged.variants; duplicates += merged.duplicates;
        onImportRecipes(result.recipes);
        current = { ...current, failures: current.failures.filter((part) => part !== index), incomplete: [...current.incomplete, ...result.incomplete], extracted: [...(current.extracted ?? []), ...result.recipes], added: [...current.added, ...result.recipes.map((recipe) => recipe.title)] };
        if (result.warning) current.failures.push(index);
      } catch {
        if (!current.failures.includes(index)) current.failures.push(index);
      }
      current.next = Math.max(current.next, index + 1);
      // Commit the checkpoint after the library update; replay is idempotent after a crash.
      await saveRecipeImportJob(profile.id, current);
      if (mountedRef.current) setImportJob({ ...current });
    }
    current.status = pauseRef.current || current.next < total ? 'Interrompu' : current.failures.length ? 'À reprendre' : 'Terminé';
    await saveRecipeImportJob(profile.id, current);
    if (mountedRef.current) {
      setImportJob(current);
      setImportStatus(`${added} recettes ajoutées · ${variants} variantes · ${duplicates} copies ignorées${current.failures.length ? ` · ${current.failures.length} portions à reprendre (lecture IA indisponible ou incomplète)` : ''}`);
    }
  };

  const openSurpriseChest = () => {
    const undiscovered = cookableSurprises.filter((recipe) => !discoveredRecipeIds.includes(recipe.id));
    const pool = undiscovered.length ? undiscovered : cookableSurprises;
    const recipe = pool[Math.floor(Math.random() * pool.length)];
    if (!recipe) return;
    setSurpriseWasNew(!discoveredRecipeIds.includes(recipe.id));
    setSurpriseRecipe(recipe);
    onDiscoverRecipe(recipe.id);
  };

  const ingredientLabel = (ingredient: ImportedRecipe['ingredients'][number]) => [ingredient.quantity ? formatDecimal(ingredient.quantity) : '', ingredient.unit ?? '', ingredient.name].filter(Boolean).join(' ');

  return (
    <>
      <section className="overflow-hidden rounded-[8px] bg-stone-950 text-white shadow-soft">
        <div className="relative min-h-56 overflow-hidden p-5">
          <img src="/meal-planning-hero.png" alt="Bol de légumes, pois chiches et citron" className="absolute inset-0 h-full w-full object-cover opacity-65" />
          <div className="absolute inset-0 bg-stone-950/45" />
          <div className="relative flex h-full min-h-44 flex-col justify-between">
            <div>
              <p className="text-sm font-bold text-leaf-100">Recettes</p>
              <h2 className="mt-1 max-w-64 text-3xl font-black leading-tight">Choisis, Sarah prépare la suite.</h2>
            </div>
            <p className="max-w-72 text-sm font-semibold leading-6 text-white/90">Les ingrédients déjà présents sont vérifiés avant d’ajouter quoi que ce soit aux courses.</p>
          </div>
        </div>
        <button type="button" className="flex min-h-14 w-full items-center justify-center gap-2 bg-white px-5 font-bold text-leaf-700" onClick={() => { setEditingRecipe(null); setDraftTitle(''); setDraftIngredients(''); setDraftSteps(''); setDraftServings(1); setDraftEquipment([]); setDraftNotes(''); setDraftImage(undefined); setDraftRaw(''); setDraftStatus(''); setIsComposerOpen(true); }}>
          <Plus aria-hidden className="h-5 w-5" />
          Ajouter une recette
        </button>
      </section>

      <section className="app-panel overflow-hidden p-4">
        <div className="flex items-start gap-3">
          <div className="grid h-12 w-12 shrink-0 place-items-center rounded-[8px] bg-clay-100 text-clay-600"><Gift aria-hidden className="h-6 w-6" /></div>
          <div>
            <p className="text-sm font-bold text-clay-500">Coffre à surprises</p>
            <h2 className="text-lg font-black text-stone-950">Une recette que tu n’attendais pas</h2>
            <p className="mt-1 text-sm text-stone-600">Compatible avec ton matériel, sans obligation de la cuisiner.</p>
          </div>
        </div>
        <button type="button" className="secondary-button mt-4 w-full" disabled={!cookableSurprises.length} onClick={openSurpriseChest}><Gift aria-hidden className="h-5 w-5" />{!cookableSurprises.length ? 'Aucune surprise adaptée' : hasNewSurprise ? 'Ouvrir le coffre · +10 XP' : 'Revoir une surprise'}</button>
      </section>

      <div className="relative">
        <Search aria-hidden className="pointer-events-none absolute left-4 top-1/2 h-5 w-5 -translate-y-1/2 text-stone-400" />
        <input className="field !min-h-12 pl-12" value={query} onChange={(event) => { setQuery(event.target.value); setVisibleLimit(30); }} placeholder="Rechercher une recette" aria-label="Rechercher une recette" />
      </div>

      <div className="flex gap-2 overflow-x-auto pb-1 [-ms-overflow-style:none] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        {([
          ['toutes', 'Toutes'],
          ['stock', 'Avec mon stock'],
          ['vite', 'À cuisiner vite'],
          ['favoris', 'Favoris'],
          ['matériel', 'Avec mon matériel'],
        ] as const).map(([value, label]) => (
          <button key={value} type="button" className={`chip shrink-0 !min-h-10 !px-3 !text-sm ${filter === value ? 'chip-active' : ''}`} onClick={() => setFilter(value)}>{label}</button>
        ))}
      </div>

      {visibleRecipes.length ? (
        <section className="space-y-3">
          <p className="text-sm text-stone-600">{visibleRecipes.length} fiches · {recipes.length - compatibleRecipes.length} masquées par tes restrictions</p>
          {visibleRecipes.slice(0, visibleLimit).map(({ recipe, availability, isCookable }) => {
            const warnings = recipeDiet(recipe, profile).warnings;
            const plannedCount = mealPlan.filter((item) => item.recipeId === recipe.id && !item.cookedAt).length;
            const ready = availability.missingCount === 0;
            return (
              <article key={recipe.id} className="app-panel overflow-hidden">
                <div className="flex gap-4 p-4">
                  <div className="grid h-16 w-16 shrink-0 place-items-center rounded-[8px] bg-leaf-100 text-leaf-700">
                    {recipe.image ? <img src={recipe.image} alt="" className="h-full w-full rounded-[8px] object-cover" /> : <UtensilsCrossed aria-hidden className="h-7 w-7" />}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-start gap-2">
                      <div className="min-w-0 flex-1">
                        <h3 className="text-lg font-black leading-6 text-stone-950">{recipe.title}</h3>
                        <p className="mt-1 text-sm text-stone-600">
                          {recipe.prepTimeMinutes ? <><Clock3 aria-hidden className="mr-1 inline h-4 w-4" />{recipe.prepTimeMinutes} min</> : 'Temps à définir'}
                          {' · '}{recipe.baseServings || 1} portion{(recipe.baseServings || 1) > 1 ? 's' : ''}
                        </p>
                      </div>
                      <button type="button" className="icon-button !h-10 !w-10" onClick={() => onToggleFavorite(recipe.id)} aria-label={recipe.isFavorite ? 'Retirer des favoris' : 'Ajouter aux favoris'}>
                        <Heart aria-hidden className={`h-5 w-5 ${recipe.isFavorite ? 'fill-clay-400 text-clay-500' : ''}`} />
                      </button>
                    </div>
                    <p className={`mt-3 inline-flex rounded-[8px] px-2 py-1 text-xs font-bold ${ready ? 'bg-leaf-100 text-leaf-700' : 'bg-oat-100 text-stone-700'}`}>
                      {availability.completionPercent}% · {ready ? 'Tout est disponible' : `${availability.availableCount} déjà là · ${availability.missingCount - availability.unclearCount} à prévoir${availability.unclearCount ? ` · ${availability.unclearCount} à vérifier` : ''}`}
                    </p>
                    {(recipe.requiredEquipment ?? []).length ? <p className={`mt-2 inline-flex items-center gap-1 text-xs font-bold ${isCookable ? 'text-leaf-700' : 'text-orange-800'}`}><CookingPot aria-hidden className="h-3.5 w-3.5" />{isCookable ? 'Matériel prêt' : 'Appareil à ajouter ou remplacer'}</p> : null}
                    {plannedCount ? <p className="mt-2 text-xs font-bold text-leaf-700">Prévue {plannedCount} fois</p> : null}
                    {warnings.length ? <p className="mt-2 text-sm font-bold text-orange-800">À limiter : {warnings.join(', ')}</p> : null}
                    {!isRecipeReady(recipe, profile) ? <p className="mt-2 text-sm text-stone-600">Fiche à vérifier avant de cuisiner</p> : null}
                  </div>
                </div>
                <div className="grid grid-cols-2 border-t border-leaf-100">
                  <button type="button" className="flex min-h-12 items-center justify-center gap-2 border-r border-leaf-100 bg-white px-3 text-sm font-black text-stone-700" onClick={() => setDetailRecipe(recipe)}><BookOpen aria-hidden className="h-4 w-4" />Voir la recette{recipes.filter((item) => item.parentRecipeId === recipe.id).length ? ` · ${recipes.filter((item) => item.parentRecipeId === recipe.id).length} variantes` : ''}</button>
                  <button type="button" className="flex min-h-12 items-center justify-center gap-2 bg-leaf-50 px-3 text-sm font-black text-leaf-700 disabled:cursor-not-allowed disabled:opacity-50" disabled={!isCookable} onClick={() => openPlanner(recipe)}><CalendarDays aria-hidden className="h-4 w-4" />Planifier</button>
                </div>
              </article>
            );
          })}
          {visibleRecipes.length > visibleLimit ? <button type="button" className="secondary-button w-full" onClick={() => setVisibleLimit((count) => count + 30)}>Afficher 30 fiches de plus</button> : null}
        </section>
      ) : (
        <EmptyState title="Ta bibliothèque attend ses recettes">Ajoute une recette, puis Sarah calculera ce qu’il reste à acheter.</EmptyState>
      )}

      {detailRecipe ? (
        <div className="fixed inset-0 z-[60] flex items-end bg-black/40 p-3 sm:items-center" onClick={() => setDetailRecipe(null)}>
          <section key={detailRecipe.id} className="max-h-[92dvh] w-full overflow-y-auto rounded-[8px] bg-white p-5 shadow-xl" role="dialog" aria-modal="true" aria-labelledby="recipe-detail-title" onClick={(event) => event.stopPropagation()}>
            <div className="flex items-start justify-between gap-3">
              <div><p className="text-sm font-bold text-leaf-700">Recette traduite pour Sarah</p><h3 id="recipe-detail-title" className="mt-1 text-xl font-black text-stone-950">{detailRecipe.title}</h3></div>
              <button type="button" className="icon-button !h-10 !w-10" onClick={() => setDetailRecipe(null)} aria-label="Fermer"><X aria-hidden className="h-5 w-5" /></button>
            </div>
            <div className="mt-4 flex flex-wrap gap-2 text-xs font-bold text-stone-600">
              {compatibleRecipes.filter((item) => item.id === (detailRecipe.parentRecipeId ?? detailRecipe.id) || item.parentRecipeId === (detailRecipe.parentRecipeId ?? detailRecipe.id)).map((version) => <button key={version.id} type="button" className={`chip ${version.id === detailRecipe.id ? 'chip-active' : ''}`} onClick={() => setDetailRecipe(version)}>{version.parentRecipeId ? `Variante inspirée · ${version.sourceTitle || version.title}` : 'Originale'}</button>)}
              <span className="rounded-[8px] bg-oat-50 px-2 py-1">{detailRecipe.baseServings ?? 1} portion{(detailRecipe.baseServings ?? 1) > 1 ? 's' : ''}</span>
              {detailRecipe.prepTimeMinutes ? <span className="rounded-[8px] bg-oat-50 px-2 py-1">{detailRecipe.prepTimeMinutes} min</span> : null}
              {detailRecipe.sourceFormat ? <span className="rounded-[8px] bg-leaf-50 px-2 py-1 text-leaf-700">Source {detailRecipe.sourceFormat}</span> : null}
            </div>
            {detailRecipe.variantSummary ? <p className="mt-3 text-sm font-bold text-leaf-700">{detailRecipe.variantSummary}</p> : null}
            {detailRecipe.preparationAdapted ? <p className="mt-3 text-sm text-stone-600">Préparation reconstituée ou adaptée à partir de la fiche source.</p> : null}
            {detailRecipe.image ? <img src={detailRecipe.image} alt={`Photo de ${detailRecipe.title}`} className="mt-4 aspect-[4/3] w-full rounded-[8px] object-cover" /> : null}
            {recipeDiet(detailRecipe, profile).warnings.length ? <p className="mt-3 text-sm font-bold text-orange-800">À limiter : {recipeDiet(detailRecipe, profile).warnings.join(', ')}</p> : null}
            {detailRecipe.notes ? <section className="mt-4"><h4 className="font-black">Notes, astuces et variantes</h4><p className="mt-1 whitespace-pre-line text-sm text-stone-600">{detailRecipe.notes}</p></section> : null}
            {detailRecipe.sources?.map((source, index) => <p key={index} className="mt-1 break-words text-xs text-stone-500">{source.url ? <a href={source.url} target="_blank" rel="noreferrer" className="underline">{source.title || 'Source'}</a> : source.title}{source.locator ? ` · ${source.locator}` : ''}</p>)}
            <h4 className="mt-5 font-black text-stone-950">Ingrédients</h4>
            <ul className="mt-2 space-y-2">{detailRecipe.ingredients.map((ingredient, index) => <li key={`${ingredient.name}-${index}`} className="rounded-[8px] bg-oat-50 px-3 py-2 text-sm text-stone-700">{ingredientLabel(ingredient)}</li>)}</ul>
            <h4 className="mt-5 font-black text-stone-950">Étapes</h4>
            {detailRecipe.steps.length ? <ol className="mt-2 space-y-2">{detailRecipe.steps.map((step, index) => <li key={`${index}-${step.slice(0, 16)}`} className="flex gap-3 rounded-[8px] border border-leaf-100 p-3 text-sm leading-5 text-stone-700"><strong className="text-leaf-700">{index + 1}</strong><span>{step}</span></li>)}</ol> : <p className="mt-2 text-sm text-stone-600">Les étapes restent à compléter.</p>}
            <button type="button" className="secondary-button mt-5 w-full" onClick={() => editRecipe(detailRecipe)}><Edit3 aria-hidden className="h-4 w-4" />Modifier cette recette</button>
            <button type="button" className="primary-button mt-2 w-full" disabled={!isRecipeReady(detailRecipe, profile)} onClick={() => { setDetailRecipe(null); openPlanner(detailRecipe); }}><CalendarDays aria-hidden className="h-5 w-5" />Planifier cette recette</button>
            {related.length ? <section className="mt-5 border-t border-leaf-100 pt-4" aria-label="Recettes proches et variantes">
              <h4 className="font-black text-stone-950">Recettes proches et variantes</h4>
              <div className="mt-2 grid gap-2">
                {related.map(({ recipe, variant, warnings }) => <button key={recipe.id} type="button" className="secondary-button min-w-0 justify-between text-left" onClick={() => setDetailRecipe(recipe)}>
                  <span className="min-w-0 break-words">{recipe.title}{variant ? <span className="block text-xs">Variante</span> : null}{warnings.length ? <span className="block text-xs text-orange-800">À limiter : {warnings.join(', ')}</span> : null}</span>
                  <BookOpen aria-hidden className="h-4 w-4 shrink-0" />
                </button>)}
              </div>
            </section> : null}
          </section>
        </div>
      ) : null}

      {surpriseRecipe ? (
        <div className="fixed inset-0 z-[65] flex items-end bg-black/40 p-3 sm:items-center" onClick={() => setSurpriseRecipe(null)}>
          <section className="w-full rounded-[8px] bg-white p-5 shadow-xl" role="dialog" aria-modal="true" aria-labelledby="surprise-title" onClick={(event) => event.stopPropagation()}>
            <div className="flex items-start justify-between gap-3"><div><p className="text-sm font-bold text-clay-500">{surpriseWasNew ? 'Surprise découverte · +10 XP' : 'Une surprise à revoir'}</p><h3 id="surprise-title" className="mt-1 text-xl font-black text-stone-950">{surpriseRecipe.title}</h3></div><button type="button" className="icon-button !h-10 !w-10" onClick={() => setSurpriseRecipe(null)} aria-label="Fermer"><X aria-hidden className="h-5 w-5" /></button></div>
            <p className="mt-3 text-sm leading-6 text-stone-600">{surpriseRecipe.ingredients.slice(0, 4).map((ingredient) => ingredient.name).join(', ')}.</p>
            <div className="mt-4 grid grid-cols-2 gap-2"><button type="button" className="secondary-button" onClick={() => { setDetailRecipe(surpriseRecipe); setSurpriseRecipe(null); }}><BookOpen aria-hidden className="h-5 w-5" />Découvrir</button><button type="button" className="primary-button" onClick={() => { onAddRecipe(surpriseRecipe); setSurpriseRecipe(null); }}><Check aria-hidden className="h-5 w-5" />Garder</button></div>
          </section>
        </div>
      ) : null}

      {selectedRecipe ? (
        <div className="fixed inset-0 z-[60] flex items-end bg-black/40 p-3 sm:items-center" onClick={() => setSelectedRecipe(null)}>
          <section className="w-full rounded-[8px] bg-white p-5 shadow-xl" role="dialog" aria-modal="true" aria-labelledby="planner-title" onClick={(event) => event.stopPropagation()}>
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="text-sm font-bold text-leaf-700">Planifier un repas</p>
                <h3 id="planner-title" className="mt-1 text-xl font-black text-stone-950">{selectedRecipe.title}</h3>
              </div>
              <button type="button" className="icon-button !h-10 !w-10" onClick={() => setSelectedRecipe(null)} aria-label="Fermer"><X aria-hidden className="h-5 w-5" /></button>
            </div>
            <div className="mt-5 grid grid-cols-4 gap-2">
              {nextDays().map((day) => <button key={day.value} type="button" className={`chip !min-h-12 !px-2 !text-xs ${selectedDate === day.value ? 'chip-active' : ''}`} onClick={() => setSelectedDate(day.value)}>{day.label}</button>)}
            </div>
            <div className="mt-5 flex items-center justify-between rounded-[8px] bg-oat-50 p-3">
              <span className="font-bold text-stone-800">Portions</span>
              <div className="flex items-center gap-3">
                <button type="button" className="icon-button !h-10 !w-10" onClick={() => setServings((value) => Math.max(1, value - 1))} aria-label="Retirer une portion"><Minus aria-hidden className="h-5 w-5" /></button>
                <strong className="w-12 text-center text-lg text-stone-950">{formatDecimal(servings)}</strong>
                <button type="button" className="icon-button !h-10 !w-10" onClick={() => setServings((value) => value + 1)} aria-label="Ajouter une portion"><Plus aria-hidden className="h-5 w-5" /></button>
              </div>
            </div>
            <button type="button" className="primary-button mt-5 w-full" onClick={() => { onPlanRecipe(selectedRecipe, selectedDate, servings); setSelectedRecipe(null); }}>
              <Check aria-hidden className="h-5 w-5" />
              Ajouter au planning
            </button>
          </section>
        </div>
      ) : null}

      {isComposerOpen ? (
        <div className="fixed inset-0 z-[60] flex items-end bg-black/40 p-3 sm:items-center" onClick={() => setIsComposerOpen(false)}>
          <section className="max-h-[92dvh] w-full overflow-y-auto rounded-[8px] bg-white p-5 shadow-xl" role="dialog" aria-modal="true" aria-labelledby="recipe-composer-title" onClick={(event) => event.stopPropagation()}>
            <div className="flex items-center justify-between gap-3">
              <h3 id="recipe-composer-title" className="text-xl font-black text-stone-950">Nouvelle recette</h3>
              <button type="button" className="icon-button !h-10 !w-10" onClick={() => setIsComposerOpen(false)} aria-label="Fermer"><X aria-hidden className="h-5 w-5" /></button>
            </div>
            <div className="mt-4 space-y-4">
              <section className="rounded-[8px] border border-leaf-100 bg-leaf-50 p-3">
                <div className="flex items-start gap-3">
                  <div className="grid h-10 w-10 shrink-0 place-items-center rounded-[8px] bg-white text-leaf-700"><Sparkles aria-hidden className="h-5 w-5" /></div>
                  <div>
                    <p className="font-black text-stone-950">Importer des recettes</p>
                  </div>
                </div>
                <div className="mt-3 grid gap-2">
                  <div className="grid grid-cols-2 gap-1" role="tablist" aria-label="Source des recettes">
                    {([['file', 'Livre ou fichier'], ['web', 'Lien web'], ['text', 'Copier-coller'], ['notebook', 'Notebook']] as const).map(([mode, label]) => <button key={mode} type="button" role="tab" aria-selected={importMode === mode} disabled={isImporting} className={`chip ${importMode === mode ? 'chip-active' : ''}`} onClick={() => setImportMode(mode)}>{label}</button>)}
                  </div>
                  {importMode === 'web' ? <label className="field-label">Lien web<input className="field mt-1" type="url" value={sourceUrl} onChange={(event) => setSourceUrl(event.target.value)} placeholder="https://…" /></label> : null}
                  {importMode === 'file' ? <label className="field-label">PDF, EPUB sans DRM, TXT, MD, HTML · 25 Mo maximum<input className="field mt-1" type="file" accept=".pdf,.epub,.txt,.md,.html,.htm" onChange={(event) => setSourceFile(event.target.files?.[0] ?? null)} /></label> : null}
                  {importMode === 'notebook' ? <><label className="field-label">Nom du notebook<input className="field mt-1" value={notebookTitle} onChange={(event) => setNotebookTitle(event.target.value)} /></label><p className="text-sm text-stone-600">Colle les recettes du notebook ci-dessous, ou importe son export PDF/TXT dans Livre ou fichier. Un lien privé seul ne donne pas accès au contenu.</p></> : null}
                  {importMode === 'text' || importMode === 'notebook' ? <label className="field-label">Recettes à importer<textarea className="field mt-1 min-h-40" value={sourceText} onChange={(event) => setSourceText(event.target.value)} placeholder="Titre, ingrédients, préparation… Plusieurs recettes acceptées." /></label> : null}
                  <button type="button" className="secondary-button w-full" onClick={() => void importSource()} disabled={isImporting || (importMode === 'file' ? !sourceFile : importMode === 'web' ? !sourceUrl.trim() : !sourceText.trim())}>
                    {isImporting ? <LoaderCircle aria-hidden className="h-5 w-5 animate-spin" /> : sourceFile ? <FileText aria-hidden className="h-5 w-5" /> : <Link2 aria-hidden className="h-5 w-5" />}
                    {isImporting ? 'Lecture…' : 'Importer toutes les recettes'}
                  </button>
                </div>
                {importStatus ? <p role="status" className="mt-2 text-sm font-bold text-leaf-700">{importStatus}</p> : null}
                {importJob ? <div className="mt-3 space-y-2 border-t border-leaf-200 pt-3">
                  <p className="text-sm font-bold">{importJob.document.title} · {importJob.status}</p>
                  <progress className="w-full" value={importJob.next} max={recipeTextChunks(importJob.document.text).length} aria-label="Progression de l’import" />
                  <p className="text-sm">{importJob.incomplete.length} fiches à compléter · {importJob.failures.length} portions à reprendre</p>
                  {isImporting ? <button type="button" className="secondary-button w-full" onClick={() => { pauseRef.current = true; setImportStatus('Pause après la portion en cours…'); }}>Mettre en pause</button> : <button type="button" className="secondary-button w-full" onClick={async () => { if (runningRef.current) return; runningRef.current = true; pauseRef.current = false; setIsImporting(true); try { await processImport(importJob, importJob.next >= recipeTextChunks(importJob.document.text).length); } catch (error) { setImportStatus(String(error)); } finally { runningRef.current = false; setIsImporting(false); } }}>{importJob.status === 'Terminé' ? 'Restaurer les recettes de cet import' : 'Reprendre l’import'}</button>}
                  {importJob.incomplete.map((recipe, index) => <button key={index} type="button" className="secondary-button w-full text-left" onClick={() => { setDraftTitle(recipe.title); setDraftIngredients(recipe.ingredients.map(ingredientLabel).join('\n')); setDraftSteps(recipe.steps.join('\n')); }}>{recipe.title} · Compléter</button>)}
                  <ul className="max-h-40 overflow-y-auto text-sm">{[...new Set(importJob.added)].map((title) => <li key={title} className="py-1">{title}</li>)}</ul>
                </div> : null}
              </section>
              <section className="rounded-[8px] border border-stone-200 bg-oat-50 p-3">
                <div className="flex items-start gap-3">
                  <div className="grid h-10 w-10 shrink-0 place-items-center rounded-[8px] bg-white text-plum-400"><BookOpen aria-hidden className="h-5 w-5" /></div>
                  <div>
                    <p className="font-black text-stone-950">Gemini Notebook</p>
                    <p className="mt-1 text-sm leading-5 text-stone-600">Enregistre le lien partagé d’un notebook de cuisine pour le retrouver avec tes sources.</p>
                  </div>
                </div>
                <div className="mt-3 grid gap-2">
                  <label className="field-label">Nom du livre ou notebook<input className="field mt-1" value={notebookTitle} onChange={(event) => setNotebookTitle(event.target.value)} placeholder="Ex. Desserts du dimanche" /></label>
                  <label className="field-label">Lien Gemini Notebook partagé<input className="field mt-1" type="url" value={notebookUrl} onChange={(event) => setNotebookUrl(event.target.value)} placeholder="https://notebooklm.google.com/…" /></label>
                  <button
                    type="button"
                    className="secondary-button w-full"
                    disabled={!notebookTitle.trim() || !notebookUrl.trim()}
                    onClick={() => {
                      onAddRecipeSource({ title: notebookTitle.trim(), notebookLmUrl: notebookUrl.trim(), notes: 'Source Gemini Notebook' });
                      setNotebookTitle('');
                      setNotebookUrl('');
                    }}
                  >
                    <Plus aria-hidden className="h-5 w-5" />Ajouter le notebook
                  </button>
                </div>
                {recipeBookSources.length ? (
                  <div className="mt-3 space-y-2">
                    {recipeBookSources.slice(0, 3).map((source) => (
                      <a key={source.id} className="flex min-h-11 items-center justify-between gap-3 rounded-[8px] bg-white px-3 py-2 text-sm font-bold text-stone-800" href={source.notebookLmUrl} target="_blank" rel="noreferrer">
                        <span className="truncate">{source.title}</span><ExternalLink aria-hidden className="h-4 w-4 shrink-0 text-leaf-700" />
                      </a>
                    ))}
                  </div>
                ) : null}
              </section>
              <label className="field-label">Photos du texte de la recette<input className="field mt-1" type="file" accept="image/*" multiple disabled={readingRecipePhotos} onChange={(event) => { setRecipePhotos(Array.from(event.target.files ?? [])); setRecipePhotoConsent(false); }} /></label>
              {recipePhotos.length ? <div className="space-y-2"><p className="text-sm text-stone-600">{recipePhotos.length} photo(s) sélectionnée(s), traitées dans l’ordre.</p><label className="flex items-start gap-2 text-sm"><input type="checkbox" checked={recipePhotoConsent} onChange={(event) => setRecipePhotoConsent(event.target.checked)} /> J’accepte l’envoi des photos à OpenRouter et au fournisseur du modèle configuré.</label><button type="button" className="secondary-button w-full" disabled={!recipePhotoConsent || readingRecipePhotos} onClick={() => void readRecipePhotos()}>{readingRecipePhotos ? 'Lecture…' : 'Lire les photos'}</button></div> : null}
              <label className="field-label">Recette en vrac<textarea className="field mt-1 min-h-32 py-3" value={draftRaw} onChange={(event) => setDraftRaw(event.target.value)} placeholder="Écris tes idées, ingrédients et étapes…" /></label>
              <button type="button" className="secondary-button w-full" disabled={!draftRaw.trim() || isStructuring} onClick={() => void structureDraft()}><Sparkles aria-hidden className="h-4 w-4" />{isStructuring ? 'Structuration…' : 'Structurer la recette'}</button>
              {draftStatus ? <p role="status" className="text-sm text-stone-700">{draftStatus}</p> : null}
              <label className="field-label">Nom<input className="field mt-1" value={draftTitle} onChange={(event) => setDraftTitle(event.target.value)} placeholder="Ex. poêlée courgettes et pois chiches" /></label>
              <label className="field-label">Ingrédients, une ligne par produit<textarea className="field mt-1 min-h-32 py-3" value={draftIngredients} onChange={(event) => setDraftIngredients(event.target.value)} placeholder={'200 g courgettes\n1 boîte pois chiches\n1 citron'} /></label>
              <label className="field-label">Étapes, une ligne par étape<textarea className="field mt-1 min-h-28 py-3" value={draftSteps} onChange={(event) => setDraftSteps(event.target.value)} placeholder={'Couper les courgettes\nFaire revenir 10 minutes\nAjouter les pois chiches'} /></label>
              <label className="field-label">Portions de référence<input className="field mt-1" type="number" min="1" value={draftServings} onChange={(event) => setDraftServings(Math.max(1, Number(event.target.value) || 1))} /></label>
              <label className="field-label">Notes<textarea className="field mt-1 min-h-24 py-3" value={draftNotes} onChange={(event) => setDraftNotes(event.target.value)} placeholder="Ajustements, idées, variantes…" /></label>
              <label className="field-label">Photo du plat<input className="field mt-1" type="file" accept="image/*" onChange={(event) => { const file = event.target.files?.[0]; if (file) void loadPhoto(file); event.target.value = ''; }} /></label>
              {draftImage ? <div><img src={draftImage} alt="Aperçu du plat" className="aspect-[4/3] w-full rounded-[8px] object-cover" /><button type="button" className="secondary-button mt-2" onClick={() => setDraftImage(undefined)}>Retirer la photo</button></div> : null}
              <fieldset>
                <legend className="field-label">Matériel nécessaire</legend>
                <div className="mt-2 flex flex-wrap gap-2">
                  {availableEquipment.length ? availableEquipment.map((equipment) => <label key={equipment.id} className={`chip !min-h-10 !px-3 !text-xs ${draftEquipment.includes(equipment.id) ? 'chip-active' : ''}`}><input type="checkbox" checked={draftEquipment.includes(equipment.id)} onChange={(event) => setDraftEquipment((current) => event.target.checked ? [...current, equipment.id] : current.filter((id) => id !== equipment.id))} />{equipment.label}</label>) : <p className="text-sm text-stone-600">Ajoute d’abord tes appareils dans le profil.</p>}
                </div>
              </fieldset>
            </div>
            <button type="button" className="primary-button mt-5 w-full" onClick={saveRecipe} disabled={!draftTitle.trim() || !draftIngredients.trim()}><Sparkles aria-hidden className="h-5 w-5" />Enregistrer la recette</button>
            <section className="mt-5 border-t border-stone-200 pt-4">
              <h4 className="font-black text-stone-950">Éléments importés</h4>
              <p className="mt-1 text-sm text-stone-600">Recettes traduites et notebooks enregistrés.</p>
              {(recipes.some((recipe) => recipe.sourceFormat || recipe.sourceUrl) || recipeBookSources.length) ? (
                <div className="mt-3 space-y-2">
                  {compatibleRecipes.filter((recipe) => recipe.sourceFormat || recipe.sourceUrl).slice(0, 5).map((recipe) => (
                    <button key={recipe.id} type="button" className="flex min-h-12 w-full items-center justify-between gap-3 rounded-[8px] border border-leaf-100 bg-leaf-50 px-3 py-2 text-left" onClick={() => { setIsComposerOpen(false); setDetailRecipe(recipe); }}>
                      <span className="min-w-0"><span className="block truncate text-sm font-black text-stone-900">{recipe.title}</span><span className="text-xs font-semibold text-leaf-700">Recette traduite · {recipe.sourceFormat ?? 'web'}</span></span><BookOpen aria-hidden className="h-4 w-4 shrink-0 text-leaf-700" />
                    </button>
                  ))}
                  {recipeBookSources.slice(-5).reverse().map((source) => (
                    <a key={source.id} className="flex min-h-12 items-center justify-between gap-3 rounded-[8px] border border-stone-200 bg-white px-3 py-2" href={source.notebookLmUrl} target="_blank" rel="noreferrer">
                      <span className="min-w-0"><span className="block truncate text-sm font-black text-stone-900">{source.title}</span><span className="text-xs font-semibold text-plum-400">Gemini Notebook</span></span><ExternalLink aria-hidden className="h-4 w-4 shrink-0 text-stone-500" />
                    </a>
                  ))}
                </div>
              ) : <p className="mt-3 rounded-[8px] bg-oat-50 px-3 py-3 text-sm text-stone-600">Aucun élément importé pour le moment.</p>}
            </section>
          </section>
        </div>
      ) : null}
    </>
  );
}
