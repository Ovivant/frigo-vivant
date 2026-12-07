import { ArrowRight, CalendarCheck, CalendarDays, ChefHat, Clock3, MessageCircle, Mic, RefreshCw, ShoppingBasket, Snowflake, Sparkles } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { SarahChatSheet, type AppliedSarahActions } from '../components/SarahChatSheet';
import type { FoodItem, ImportedRecipe, MealPlanItem, PreferenceMemory, ShoppingItem, StorageLocation, UserProfile } from '../types';
import { daysUntil, getUrgencyLabel, sortByExpiration } from '../lib/date';
import { missingForPlanned, prepAheadTasks, rankRecipesForSlot, upcomingMeals, type MealPick } from '../lib/nextMeal';
import { normalizeIngredient } from '../lib/recipePlanning';
import type { SarahAction } from '../lib/sarahActions';

interface HomePageProps {
  profile: UserProfile;
  foods: FoodItem[];
  storageLocations: StorageLocation[];
  mealPlan: MealPlanItem[];
  recipes: ImportedRecipe[];
  shoppingItems: ShoppingItem[];
  preferenceMemory: PreferenceMemory;
  onGoInventory: () => void;
  onGoMeals: () => void;
  onGoShopping: () => void;
  onCreateMonthPlan: () => void;
  onCook: (pick: MealPick) => void;
  onPlanPicks: (picks: MealPick[]) => void;
  onApplySarahActions: (actions: SarahAction[]) => AppliedSarahActions;
  onDraftSarahRecipe: (text: string) => void;
}

const useNow = () => {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 5 * 60_000);
    const onVisible = () => { if (document.visibilityState === 'visible') setNow(new Date()); };
    document.addEventListener('visibilitychange', onVisible);
    return () => { window.clearInterval(timer); document.removeEventListener('visibilitychange', onVisible); };
  }, []);
  return now;
};

function StockLine({ pick }: { pick: MealPick }) {
  if (!pick.total) return null;
  const complete = pick.inStock === pick.total;
  return (
    <p className={`mt-2 text-sm font-bold ${complete ? 'text-leaf-700' : 'text-stone-700'}`}>
      {complete ? 'Tout est en stock' : `${pick.inStock}/${pick.total} ingrédients en stock · manque ${pick.missing.slice(0, 3).join(', ').toLowerCase()}${pick.missing.length > 3 ? '…' : ''}`}
    </p>
  );
}

export function HomePage({
  profile,
  foods,
  storageLocations,
  mealPlan,
  recipes,
  shoppingItems,
  preferenceMemory,
  onGoInventory,
  onGoMeals,
  onGoShopping,
  onCreateMonthPlan,
  onCook,
  onPlanPicks,
  onApplySarahActions,
  onDraftSarahRecipe,
}: HomePageProps) {
  const now = useNow();
  const [sarahMode, setSarahMode] = useState<'closed' | 'text' | 'voice'>('closed');
  const [alternativeIndex, setAlternativeIndex] = useState(-1);

  const meals = useMemo(
    () => upcomingMeals({ recipes, foods, profile, memory: preferenceMemory, now, mealPlan }, 3),
    [recipes, foods, profile, preferenceMemory, now, mealPlan],
  );
  const next = meals[0];
  const alternatives = useMemo(() => {
    if (!next) return [];
    const exclude = new Set(meals.map((meal) => meal.recipe?.id).filter((id): id is string => Boolean(id)));
    return rankRecipesForSlot(next.target, { recipes, foods, profile, memory: preferenceMemory, now, exclude }).slice(0, 12);
  }, [next, meals, recipes, foods, profile, preferenceMemory, now]);
  useEffect(() => setAlternativeIndex(-1), [next?.target.date, next?.target.slot, next?.planItem?.id]);

  const shown: MealPick | undefined = alternativeIndex >= 0 && alternatives.length ? alternatives[alternativeIndex % alternatives.length] : next;
  const following = meals.slice(1);
  const plannedCount = meals.filter((meal) => meal.kind === 'planned').length;
  const tasks = useMemo(() => prepAheadTasks(meals.filter((meal) => meal.kind === 'planned'), foods, storageLocations, now), [meals, foods, storageLocations, now]);
  const missing = useMemo(() => missingForPlanned(meals, recipes, foods), [meals, recipes, foods]);
  const onList = new Set(shoppingItems.filter((item) => !item.purchased).map((item) => normalizeIngredient(item.name)));
  const missingNotListed = missing.filter((need) => !onList.has(normalizeIngredient(need.name)));
  const priorityFoods = sortByExpiration(foods.filter((food) => food.quantity > 0)).filter((food) => daysUntil(food.expirationDate) <= 3).slice(0, 3);
  const unplannedSuggestions = meals.filter((meal) => meal.kind === 'suggested' && meal.recipe);
  const recipeTitles = useMemo(() => recipes.filter((recipe) => recipe.preparationAdapted || recipe.isFavorite || !recipe.id.startsWith('fv-')).map((recipe) => recipe.title), [recipes]);

  if (!shown) return null;
  const isAlternative = shown !== next;

  return (
    <>
      <section className="app-panel overflow-hidden p-0">
        {shown.recipe?.image ? <img className="h-36 w-full object-cover" src={shown.recipe.image} alt="" /> : null}
        <div className="p-4">
          <p className="text-sm font-black uppercase tracking-[0.08em] text-clay-500">
            {shown.target.label}{shown.kind === 'planned' ? ' · prévu' : isAlternative ? ' · autre idée' : ''}
          </p>
          <h2 className="mt-1 text-2xl font-black leading-7 text-stone-950">{shown.title}</h2>
          <p className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-stone-600">
            {shown.prepTimeMinutes ? <span className="inline-flex items-center gap-1"><Clock3 aria-hidden className="h-4 w-4" />{shown.prepTimeMinutes} min</span> : null}
            {shown.recipe?.steps.length ? <span>{shown.recipe.steps.length} étapes</span> : null}
          </p>
          <StockLine pick={shown} />
          <p className="mt-1 text-sm leading-5 text-stone-600">{shown.reason}</p>
          <div className="mt-4 grid grid-cols-[1fr_auto] gap-2">
            <button type="button" className="primary-button" disabled={!shown.recipe} onClick={() => onCook(shown)}>
              <ChefHat aria-hidden className="h-5 w-5" />Je cuisine
            </button>
            <button type="button" className="secondary-button" disabled={!alternatives.length} onClick={() => setAlternativeIndex((index) => index + 1)}>
              <RefreshCw aria-hidden className="h-4 w-4" />Autre idée
            </button>
          </div>
          {shown.kind === 'suggested' && shown.recipe ? (
            <button type="button" className="mt-2 w-full text-center text-sm font-bold text-leaf-700 underline-offset-2 hover:underline" onClick={() => { onPlanPicks([{ ...shown, target: next.target }]); setAlternativeIndex(-1); }}>
              <CalendarCheck aria-hidden className="mr-1 inline h-4 w-4" />Garder pour {next.target.label.toLowerCase()}
            </button>
          ) : null}
        </div>
      </section>

      <div className="app-panel flex min-h-14 items-center gap-3 p-3">
        <button type="button" className="flex min-w-0 flex-1 items-center gap-3 text-left" onClick={() => setSarahMode('voice')}>
          <span className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-leaf-700 text-white"><Mic aria-hidden className="h-5 w-5" /></span>
          <span className="min-w-0 flex-1">
            <strong className="block text-stone-950">Parler à Sarah</strong>
            <span className="block truncate text-sm text-stone-600">« J’ai acheté 2 poireaux », « prévois des pâtes demain midi »…</span>
          </span>
        </button>
        <button type="button" className="icon-button !h-10 !w-10 shrink-0" onClick={() => setSarahMode('text')} aria-label="Écrire à Sarah"><MessageCircle aria-hidden className="h-5 w-5" /></button>
      </div>

      <section className="app-panel p-4">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 className="text-lg font-black text-stone-950">À préparer d’avance</h2>
            <p className="mt-1 text-sm text-stone-600">{plannedCount ? `Pour tes ${plannedCount} prochain${plannedCount > 1 ? 's' : ''} repas prévu${plannedCount > 1 ? 's' : ''}.` : 'Prévois tes prochains repas et je te dirai quoi anticiper.'}</p>
          </div>
          <Snowflake aria-hidden className="h-5 w-5 shrink-0 text-leaf-700" />
        </div>
        {tasks.length ? (
          <ul className="mt-3 space-y-2">
            {tasks.map((task) => (
              <li key={task.id} className="rounded-[8px] bg-leaf-50 p-3">
                <span className="block text-xs font-black uppercase tracking-[0.06em] text-leaf-700">{task.when}</span>
                <span className="mt-0.5 block text-sm leading-5 text-stone-800">{task.text}</span>
              </li>
            ))}
          </ul>
        ) : plannedCount ? <p className="mt-3 text-sm text-stone-600">Rien à anticiper : tout se prépare au moment du repas.</p> : null}
        {unplannedSuggestions.length ? (
          <button type="button" className="secondary-button mt-3 w-full" onClick={() => onPlanPicks(unplannedSuggestions)}>
            <Sparkles aria-hidden className="h-4 w-4" />Prévoir {unplannedSuggestions.length === meals.length ? `les ${meals.length} prochains repas` : unplannedSuggestions.length === 1 ? unplannedSuggestions[0].target.label.toLowerCase() : `les ${unplannedSuggestions.length} repas suivants`}
          </button>
        ) : null}
        {following.length ? (
          <div className="mt-3 divide-y divide-leaf-100 border-t border-leaf-100">
            {following.map((meal) => (
              <button type="button" key={`${meal.target.date}-${meal.target.slot}`} className="flex min-h-12 w-full items-center gap-3 py-2 text-left" onClick={onGoMeals}>
                <span className="w-24 shrink-0 text-xs font-black text-clay-500">{meal.target.label}</span>
                <span className="min-w-0 flex-1 text-sm text-stone-900"><strong className="block truncate">{meal.title}</strong>{meal.kind === 'suggested' ? <span className="text-xs text-stone-500">suggestion</span> : null}</span>
                <ArrowRight aria-hidden className="h-4 w-4 shrink-0 text-leaf-700" />
              </button>
            ))}
          </div>
        ) : null}
      </section>

      {missing.length ? (
        <section className="app-panel p-4">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h2 className="text-lg font-black text-stone-950">Courses utiles</h2>
              <p className="mt-1 text-sm text-stone-600">Seulement ce qui manque pour les repas prévus.</p>
            </div>
            <ShoppingBasket aria-hidden className="h-5 w-5 shrink-0 text-clay-500" />
          </div>
          <p className="mt-3 text-sm leading-6 text-stone-800">{missing.map((need) => need.name).join(' · ')}</p>
          <button type="button" className="secondary-button mt-3 w-full" onClick={onGoShopping}>
            {missingNotListed.length ? `Ouvrir les courses (${missingNotListed.length} à ajouter)` : 'Tout est sur la liste de courses'}<ArrowRight aria-hidden className="h-4 w-4" />
          </button>
        </section>
      ) : null}

      {priorityFoods.length ? (
        <section className="app-panel p-4">
          <div className="flex items-center justify-between gap-3">
            <h2 className="text-lg font-black text-stone-950">À utiliser vite</h2>
            <button type="button" className="icon-button !h-10 !w-10" onClick={onGoInventory} aria-label="Voir tout le stock"><ArrowRight aria-hidden className="h-5 w-5" /></button>
          </div>
          <div className="mt-2 space-y-2">
            {priorityFoods.map((food) => (
              <button key={food.id} type="button" className="tap-card flex w-full items-center justify-between gap-3" onClick={onGoInventory}>
                <span className="min-w-0 text-left"><strong className="block truncate text-stone-900">{food.name}</strong><span className="text-sm text-stone-500">{food.quantity} {food.unit}</span></span>
                <span className="shrink-0 text-xs font-black text-orange-700">{getUrgencyLabel(food.expirationDate)}</span>
              </button>
            ))}
          </div>
        </section>
      ) : null}

      <button type="button" className="secondary-button" onClick={onCreateMonthPlan}><CalendarDays aria-hidden className="h-4 w-4" />Préparer le mois</button>

      {sarahMode !== 'closed' ? (
        <SarahChatSheet
          profile={profile}
          foods={foods}
          mealPlan={mealPlan}
          shoppingItems={shoppingItems}
          recipeTitles={recipeTitles}
          startWithVoice={sarahMode === 'voice'}
          onApplyActions={onApplySarahActions}
          onDraftRecipe={onDraftSarahRecipe}
          onClose={() => setSarahMode('closed')}
          onOpenMeals={() => { setSarahMode('closed'); onGoMeals(); }}
        />
      ) : null}
    </>
  );
}
