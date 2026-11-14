import { ArrowRight, CalendarDays, ChefHat, ChevronDown, ChevronUp, MessageCircle, ShoppingBasket, Sparkles } from 'lucide-react';
import { useState } from 'react';
import { CulinaryMemory } from '../components/CulinaryMemory';
import { GardenProgress } from '../components/GardenProgress';
import { ProgressSummary } from '../components/ProgressSummary';
import { SarahChatSheet } from '../components/SarahChatSheet';
import type { ConsumptionHistoryItem, FoodItem, GardenActivity, ImportedRecipe, MealPlanItem, MealSuggestion, PreferenceMemory, ShoppingItem, UserProfile } from '../types';
import type { AppProgress } from '../lib/progression';
import { daysUntil, getUrgencyLabel, sortByExpiration } from '../lib/date';
import { formatMealWindow } from '../lib/mealRhythm';
import type { SarahDraftItem, SarahDraftKind } from '../lib/sarahDraft';

interface HomePageProps {
  profile: UserProfile;
  foods: FoodItem[];
  mealSuggestions: MealSuggestion[];
  mealPlan: MealPlanItem[];
  recipes: ImportedRecipe[];
  gardenActivities: GardenActivity[];
  shoppingCount: number;
  shoppingItems: ShoppingItem[];
  consumptionHistory: ConsumptionHistoryItem[];
  progress: AppProgress;
  preferenceMemory: PreferenceMemory;
  onGoInventory: () => void;
  onGoMeals: () => void;
  onGoRecipes: () => void;
  onGoShopping: () => void;
  onCreateMonthPlan: () => void;
  onConfirmSarahDraft: (kind: SarahDraftKind, items: SarahDraftItem[]) => void;
  onDraftSarahRecipe: (text: string) => void;
}

const mealLabel = (mealType: MealPlanItem['mealType']) => mealType === 'petit-déjeuner' ? 'Petit-déjeuner' : mealType[0].toUpperCase() + mealType.slice(1);

export function HomePage({
  profile,
  foods,
  mealSuggestions,
  mealPlan,
  recipes,
  gardenActivities,
  shoppingCount,
  shoppingItems,
  consumptionHistory,
  progress,
  preferenceMemory,
  onGoInventory,
  onGoMeals,
  onGoRecipes,
  onGoShopping,
  onCreateMonthPlan,
  onConfirmSarahDraft,
  onDraftSarahRecipe,
}: HomePageProps) {
  const [welcomeCollapsed, setWelcomeCollapsed] = useState(false);
  const [isSarahChatOpen, setIsSarahChatOpen] = useState(false);
  const [showPlannedMeals, setShowPlannedMeals] = useState(false);
  const priorityFoods = sortByExpiration(foods).slice(0, 3);
  const urgentFoods = priorityFoods.filter((food) => daysUntil(food.expirationDate) <= 3);
  const plannedMeals = mealPlan
    .filter((item) => !item.cookedAt)
    .sort((a, b) => (a.scheduledStart ?? `${a.plannedFor}T23:59:59`).localeCompare(b.scheduledStart ?? `${b.plannedFor}T23:59:59`));
  const nextMeal = plannedMeals[0];
  const nextAction = urgentFoods[0]
    ? { eyebrow: 'À sauver en priorité', title: `Cuisine ${urgentFoods[0].name.toLowerCase()}`, detail: `${urgentFoods[0].quantity} ${urgentFoods[0].unit} · ${getUrgencyLabel(urgentFoods[0].expirationDate)}`, action: onGoMeals, label: 'Trouver une idée' }
    : nextMeal
      ? { eyebrow: mealLabel(nextMeal.mealType), title: nextMeal.title, detail: `${nextMeal.plannedFor} · ${formatMealWindow(profile, nextMeal.mealType)}`, action: onGoMeals, label: 'Voir le repas' }
      : { eyebrow: 'Prochaine bonne idée', title: 'Composer le prochain repas', detail: `Sarah s’appuie sur ton stock et ton rythme ${formatMealWindow(profile, 'dîner')}.`, action: onGoMeals, label: 'Voir Sarah' };
  const idea = mealSuggestions[0];

  return (
    <>
      <section className={`basil-hero overflow-hidden text-white ${welcomeCollapsed ? 'p-4' : 'p-5'}`}>
        <div className="relative z-10">
          <div className="flex items-start justify-between gap-3">
            <p className="pt-1 text-sm font-bold text-leaf-100">Bonjour {profile.name}, je suis Sarah.</p>
            <button type="button" className="grid h-9 w-9 shrink-0 place-items-center rounded-[8px] border border-white/30 bg-black/15 text-white" onClick={() => setWelcomeCollapsed((value) => !value)} aria-expanded={!welcomeCollapsed} aria-label={welcomeCollapsed ? 'Développer le message de Sarah' : 'Réduire le message de Sarah'}>
              {welcomeCollapsed ? <ChevronDown aria-hidden className="h-5 w-5" /> : <ChevronUp aria-hidden className="h-5 w-5" />}
            </button>
          </div>
          {!welcomeCollapsed ? <>
            <h2 className="mt-1 max-w-72 text-3xl font-black leading-tight">Un repas à la fois, sans se mettre la pression.</h2>
            <p className="mt-3 max-w-80 text-sm font-semibold leading-6 text-white/90">Du local ou du bio quand cela te convient, du plaisir quand tu en as envie, et moins de bonnes choses oubliées.</p>
            <button type="button" className="mt-4 inline-flex min-h-11 items-center gap-2 rounded-[8px] border border-white/35 bg-white/15 px-4 text-sm font-bold text-white" onClick={() => setIsSarahChatOpen(true)}><MessageCircle aria-hidden className="h-4 w-4" />Discuter avec Sarah</button>
          </> : null}
        </div>
      </section>

      <section className="app-panel p-4">
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="text-sm font-bold text-clay-500">{nextAction.eyebrow}</p>
            <h2 className="mt-1 text-xl font-black leading-6 text-stone-950">{nextAction.title}</h2>
            <p className="mt-2 text-sm leading-5 text-stone-600">{nextAction.detail}</p>
          </div>
          <div className="grid h-10 w-10 shrink-0 place-items-center rounded-[8px] bg-oat-100 text-clay-500"><ChefHat aria-hidden className="h-5 w-5" /></div>
        </div>
        <button type="button" className="primary-button mt-4 w-full" onClick={nextAction.action}>
          {nextAction.label}<ArrowRight aria-hidden className="h-5 w-5" />
        </button>
      </section>

      <section className="app-panel p-4">
        <button type="button" className="flex w-full items-center justify-between gap-3 text-left" onClick={() => setShowPlannedMeals((value) => !value)} aria-expanded={showPlannedMeals}>
          <span><strong className="block text-lg font-black text-stone-950">Mes repas prévus</strong><span className="text-sm text-stone-600">{plannedMeals.length} repas à retrouver</span></span>
          {showPlannedMeals ? <ChevronUp className="h-5 w-5 shrink-0 text-leaf-700" /> : <ChevronDown className="h-5 w-5 shrink-0 text-leaf-700" />}
        </button>
        {showPlannedMeals ? <div className="mt-3 divide-y divide-leaf-100">
          {plannedMeals.length ? plannedMeals.map((meal) => {
            const recipe = recipes.find((item) => item.id === meal.recipeId);
            const date = new Date(`${meal.plannedFor}T12:00:00`);
            const dateLabel = Number.isNaN(date.getTime()) ? meal.plannedFor : date.toLocaleDateString('fr-FR', { weekday: 'short', day: 'numeric', month: 'short' });
            return <button type="button" key={meal.id} className="flex min-h-16 w-full items-center gap-3 py-2 text-left" onClick={onGoMeals}>
              {recipe?.image ? <img className="h-12 w-12 shrink-0 rounded-[8px] object-cover" src={recipe.image} alt="" /> : <span className="grid h-12 w-12 shrink-0 place-items-center rounded-[8px] bg-leaf-50 text-leaf-700"><ChefHat aria-hidden className="h-5 w-5" /></span>}
              <span className="min-w-0 flex-1"><strong className="block break-words text-sm text-stone-950">{meal.title}</strong><span className="text-xs text-stone-600">{dateLabel} · {mealLabel(meal.mealType)}</span></span><ArrowRight aria-hidden className="h-4 w-4 shrink-0 text-leaf-700" />
            </button>;
          }) : <p className="py-3 text-sm text-stone-600">Aucun repas prévu pour le moment.</p>}
          <button type="button" className="secondary-button mt-3 w-full" onClick={onGoMeals}><CalendarDays aria-hidden className="h-4 w-4" /> Ouvrir le planning</button>
        </div> : null}
      </section>

      <ProgressSummary progress={progress} />

      <CulinaryMemory memory={preferenceMemory} compact />

      <GardenProgress activities={gardenActivities} />

      <section className="app-panel overflow-hidden p-4">
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="text-sm font-bold text-leaf-700">Rendez-vous du mois</p>
            <h2 className="mt-1 text-xl font-black text-stone-950">Sarah prépare la suite.</h2>
            <p className="mt-2 text-sm leading-6 text-stone-600">Recettes, stock, saison, lumière et temps de respiration sont réunis dans un brouillon ajustable.</p>
          </div>
          <button type="button" className="icon-button !h-10 !w-10 shrink-0" onClick={onGoMeals} aria-label="Ouvrir l’agenda des repas">
            <CalendarDays aria-hidden className="h-5 w-5" />
          </button>
        </div>
        <button type="button" className="secondary-button mt-4 w-full" onClick={onCreateMonthPlan}>
          <Sparkles aria-hidden className="h-5 w-5" /> Préparer le mois
        </button>
      </section>

      <section className="app-panel p-4">
        <div className="flex items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-black text-stone-950">À utiliser bientôt</h2>
            <p className="mt-1 text-sm text-stone-600">Les aliments proches de leur date restent visibles ici.</p>
          </div>
          <button type="button" className="icon-button !h-10 !w-10" onClick={onGoInventory} aria-label="Voir tout le stock"><ArrowRight aria-hidden className="h-5 w-5" /></button>
        </div>
        <div className="mt-3 space-y-2">
          {priorityFoods.length ? priorityFoods.map((food) => (
            <button key={food.id} type="button" className="tap-card flex w-full items-center justify-between gap-3" onClick={onGoInventory}>
              <span className="min-w-0 text-left"><strong className="block truncate text-stone-900">{food.name}</strong><span className="text-sm text-stone-500">{food.quantity} {food.unit}</span></span>
              <span className={`shrink-0 text-xs font-black ${daysUntil(food.expirationDate) <= 3 ? 'text-orange-700' : 'text-leaf-700'}`}>{getUrgencyLabel(food.expirationDate)}</span>
            </button>
          )) : <p className="text-sm leading-6 text-stone-600">Ajoute ce qu’il y a dans ta cuisine et Sarah fera émerger les priorités.</p>}
        </div>
      </section>

      <section className="grid grid-cols-2 gap-3">
        <button type="button" className="app-panel min-h-28 p-4 text-left" onClick={onGoRecipes}>
          <ChefHat aria-hidden className="h-5 w-5 text-leaf-700" />
          <strong className="mt-3 block text-stone-950">Recettes réalistes</strong>
          <span className="mt-1 block text-sm text-stone-600">Selon ton matériel.</span>
        </button>
        <button type="button" className="app-panel min-h-28 p-4 text-left" onClick={onGoShopping}>
          <ShoppingBasket aria-hidden className="h-5 w-5 text-clay-500" />
          <strong className="mt-3 block text-stone-950">Courses à prévoir</strong>
          <span className="mt-1 block text-sm text-stone-600">{shoppingCount} article{shoppingCount > 1 ? 's' : ''} à cocher.</span>
        </button>
      </section>

      {idea ? <button type="button" className="app-panel flex items-center gap-3 p-4 text-left" onClick={onGoMeals}><Sparkles aria-hidden className="h-5 w-5 shrink-0 text-clay-500" /><span><strong className="block text-stone-950">{idea.title}</strong><span className="mt-1 block text-sm text-stone-600">{idea.reason}</span></span></button> : null}
      {consumptionHistory.length ? <p className="px-1 text-center text-xs font-semibold text-stone-500">Dernière action : {consumptionHistory[0].foodName} · {consumptionHistory[0].action}</p> : null}
      {isSarahChatOpen ? <SarahChatSheet profile={profile} foods={foods} mealPlan={mealPlan} shoppingItems={shoppingItems} onConfirmDraft={onConfirmSarahDraft} onDraftRecipe={onDraftSarahRecipe} onClose={() => setIsSarahChatOpen(false)} onOpenMeals={() => { setIsSarahChatOpen(false); onGoMeals(); }} /> : null}
    </>
  );
}
