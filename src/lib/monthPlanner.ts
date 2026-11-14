import type { AppData, ImportedRecipe, MealPlanItem } from '../types';
import { newId } from './format';
import { isPleasureRecipe } from './garden';
import { profileMealWindows, schedulePlanItem } from './mealRhythm';
import { recipeAvailability } from './recipePlanning';
import { allRecipes } from './recipeCatalog';
import { isBlockedFoodName, isRecipeReady, recipeDiet } from './health';
import { daysUntil } from './date';

export interface MonthPlanDraft {
  id: string;
  label: string;
  startsAt: string;
  endsAt: string;
  items: MealPlanItem[];
  explanation: string;
}

export interface CalendarBusySlot {
  start: string;
  end: string;
}

const datePlus = (start: Date, days: number) => {
  const next = new Date(start);
  next.setHours(12, 0, 0, 0);
  next.setDate(next.getDate() + days);
  return next.toISOString().slice(0, 10);
};

const scoreRecipe = (recipe: ImportedRecipe, data: AppData) => {
  const availability = recipeAvailability(recipe, data.foods);
  const urgentMatches = data.foods.filter((food) =>
    recipe.ingredients.some((ingredient) => ingredient.name.toLowerCase().includes(food.name.toLowerCase()) || food.name.toLowerCase().includes(ingredient.name.toLowerCase())) && daysUntil(food.expirationDate) <= 3,
  ).length;
  const favorite = Number(Boolean(recipe.isFavorite));
  const practical = recipe.prepTimeMinutes ? Math.max(0, 45 - recipe.prepTimeMinutes) / 30 : 0.4;
  return availability.availableCount * 2 - availability.missingCount + urgentMatches * 3 + favorite + practical;
};

export const mealTitleForFood = (name: string) => {
  const food = name.toLocaleLowerCase('fr-FR');
  if (/poêlée de légumes|poelee de legumes/.test(food)) return 'Poêlée de légumes du jardin';
  if (/courgette/.test(food)) return 'Poêlée de courgettes au citron';
  if (/épinard|epinard/.test(food)) return 'Épinards fondants et riz doré';
  if (/œuf|oeuf/.test(food)) return 'Omelette aux herbes';
  if (/chèvre|chevre|fromage/.test(food)) return 'Galettes fondantes au fromage';
  if (/tofu/.test(food)) return 'Tofu doré aux légumes';
  if (/pomme/.test(food)) return 'Pommes rôties façon dessert';
  if (/riz/.test(food)) return 'Riz complet aux légumes';
  if (/pois chiche/.test(food)) return 'Pois chiches mijotés au citron';
  return `Poêlée de ${food}`;
};

const fallbackRecipe = (data: AppData, offset: number): Pick<MealPlanItem, 'title' | 'foodItemIds' | 'source'> => {
  const urgent = data.foods.filter((food) => !isBlockedFoodName(food.name, data.profile)).sort((a, b) => daysUntil(a.expirationDate) - daysUntil(b.expirationDate));
  const food = urgent[offset % Math.max(urgent.length, 1)];
  return {
    title: food ? mealTitleForFood(food.name) : 'Poêlée surprise du garde-manger',
    foodItemIds: food ? [food.id] : [],
    source: 'suggestion',
  };
};

const overlapsBusySlot = (item: MealPlanItem, busySlots: CalendarBusySlot[]) => {
  if (!item.scheduledStart || !item.scheduledEnd) return false;
  const itemStart = new Date(item.scheduledStart).getTime();
  const itemEnd = new Date(item.scheduledEnd).getTime();
  return busySlots.some((slot) => new Date(slot.start).getTime() < itemEnd && new Date(slot.end).getTime() > itemStart);
};

const nudgeAroundBusySlot = (item: MealPlanItem, data: AppData, busySlots: CalendarBusySlot[]) => {
  const scheduled = schedulePlanItem(item, data.profile);
  if (!overlapsBusySlot(scheduled, busySlots) || !scheduled.scheduledStart || !scheduled.scheduledEnd) return scheduled;

  const window = profileMealWindows(data.profile).find((candidate) => candidate.id === scheduled.mealType);
  const latestEnd = window ? new Date(`${scheduled.plannedFor}T${window.end}:00`).getTime() : Number.POSITIVE_INFINITY;
  const duration = new Date(scheduled.scheduledEnd).getTime() - new Date(scheduled.scheduledStart).getTime();
  let start = new Date(scheduled.scheduledStart).getTime();

  for (let shift = 0; shift < 4; shift += 1) {
    start += 30 * 60_000;
    const candidate = {
      ...scheduled,
      scheduledStart: new Date(start).toISOString(),
      scheduledEnd: new Date(start + duration).toISOString(),
    };
    if (start + duration <= latestEnd && !overlapsBusySlot(candidate, busySlots)) return candidate;
  }

  return {
    ...scheduled,
    notes: `${scheduled.notes ?? ''} Créneau occupé dans Agenda : à ajuster avant validation.`.trim(),
  };
};

export const createMonthPlanDraft = (data: AppData, start = new Date(), busySlots: CalendarBusySlot[] = []): MonthPlanDraft => {
  const recipes = allRecipes(data.importedRecipes)
    .filter((recipe) => isRecipeReady(recipe, data.profile) && !recipeDiet(recipe, data.profile).warnings.length &&
      (!recipe.preparationAdapted || recipe.tags.includes('plat')) &&
      (recipe.requiredEquipment ?? []).every((id) => data.profile.kitchenEquipment?.some((equipment) => equipment.id === id && equipment.enabled)))
    .map((recipe) => ({ recipe, score: scoreRecipe(recipe, data) }))
    .sort((a, b) => b.score - a.score).map(({ recipe }) => recipe);
  const weeklyCookDays = Math.max(2, Math.min(6, data.profile.cooksPerWeek || 5));
  const items: MealPlanItem[] = [];

  for (let offset = 0; offset < 28; offset += 1) {
    const date = datePlus(start, offset);
    const weekday = new Date(`${date}T12:00:00`).getDay();
    const weekIndex = Math.floor(offset / 7);
    const plannedThisWeek = items.filter((item) => Math.floor((new Date(`${item.plannedFor}T12:00:00`).getTime() - start.getTime()) / 86_400_000 / 7) === weekIndex).length;
    const shouldCook = weekday !== 0 && plannedThisWeek < weeklyCookDays;
    if (!shouldCook) continue;
    const recipe = recipes.length ? recipes[(items.length + offset) % recipes.length] : undefined;
    const base: MealPlanItem = {
      id: newId('month-meal'),
      mealType: 'dîner',
      title: recipe?.title ?? fallbackRecipe(data, offset).title,
      plannedFor: date,
      foodItemIds: recipe ? [] : fallbackRecipe(data, offset).foodItemIds,
      notes: recipe
        ? isPleasureRecipe(recipe.tags, recipe.title)
          ? 'Une place pour le plaisir, simplement.'
          : 'Proposition mensuelle de Sarah, ajustable à tout moment.'
        : 'Proposition anti-gaspi à adapter avec ton stock.',
      recipeId: recipe?.id,
      servings: recipe?.baseServings ?? 1,
      source: recipe ? 'recette' : 'suggestion',
    };
    items.push(nudgeAroundBusySlot(base, data, busySlots));
  }

  const startLabel = new Intl.DateTimeFormat('fr-FR', { month: 'long' }).format(start);
  const monthPrefix = /^[aeiouyéèêàâîïôöûü]/i.test(startLabel) ? 'd’' : 'de ';
  return {
    id: newId('month-plan'),
    label: `Menu ${monthPrefix}${startLabel}`,
    startsAt: datePlus(start, 0),
    endsAt: datePlus(start, 27),
    items,
    explanation: recipes.length
      ? 'Sarah alterne tes recettes, privilégie ce qui est déjà présent et garde une place pour les envies gourmandes.'
      : 'Sarah s’appuie sur ton stock. Ajoute des recettes pour rendre le prochain mois encore plus personnel.',
  };
};
