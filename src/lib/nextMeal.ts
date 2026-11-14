import type { FoodItem, ImportedRecipe, MealPlanItem, MealSlotId, PreferenceMemory, StorageLocation, UserProfile } from '../types';
import { isRecipeReady } from './health';
import { profileMealWindows } from './mealRhythm';
import { calculatePlannedNeeds, compatibleFood, normalizeIngredient, recipeAvailability } from './recipePlanning';

// Le « prochain repas » doit se calculer hors ligne, sans IA, en quelques
// millisecondes : c'est la première chose que l'on voit en ouvrant l'app.

export interface MealSlotTarget {
  slot: MealSlotId;
  date: string;
  label: string;
  startsAt: Date;
}

export interface MealPick {
  kind: 'planned' | 'suggested';
  target: MealSlotTarget;
  recipe?: ImportedRecipe;
  planItem?: MealPlanItem;
  title: string;
  prepTimeMinutes?: number;
  inStock: number;
  total: number;
  missing: string[];
  usesExpiring: string[];
  reason: string;
}

export interface PrepTask {
  id: string;
  when: string;
  text: string;
  forTitles: string[];
}

const pad = (value: number) => String(value).padStart(2, '0');
export const localIsoDate = (date: Date) => `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
const minutesOf = (value: string) => {
  const [hours, mins] = value.split(':').map(Number);
  return hours * 60 + (mins || 0);
};
const at = (date: Date, minutes: number) => {
  const copy = new Date(date);
  copy.setHours(Math.floor(minutes / 60), minutes % 60, 0, 0);
  return copy;
};
const dayDiff = (a: Date, b: Date) => Math.round((at(a, 720).getTime() - at(b, 720).getTime()) / 86_400_000);

const slotWords: Record<MealSlotId, [string, string, string]> = {
  'petit-déjeuner': ['Ce matin', 'Demain matin', 'matin'],
  déjeuner: ['Ce midi', 'Demain midi', 'midi'],
  collation: ['Cet après-midi', 'Demain après-midi', 'goûter'],
  dîner: ['Ce soir', 'Demain soir', 'soir'],
};

export const slotLabel = (slot: MealSlotId, date: Date, now: Date) => {
  const diff = dayDiff(date, now);
  if (diff === 0) return slotWords[slot][0];
  if (diff === 1) return slotWords[slot][1];
  const weekday = date.toLocaleDateString('fr-FR', { weekday: 'long' });
  return `${weekday[0].toUpperCase()}${weekday.slice(1)} ${slotWords[slot][2]}`;
};

/** Repas principaux suivis : déjeuner et dîner, plus le petit-déjeuner s'il est explicitement géré. */
const trackedSlots = (profile: UserProfile) => {
  const managed = profile.managedMeals.join(' ').toLowerCase();
  return profileMealWindows(profile)
    .filter((window) => window.enabled)
    .filter((window) => window.id === 'déjeuner' || window.id === 'dîner' || (window.id === 'petit-déjeuner' && managed.includes('petit')))
    .sort((a, b) => minutesOf(a.start) - minutesOf(b.start));
};

/** Les `count` prochains créneaux de repas. Un créneau reste « à venir » jusqu'à sa fin. */
export const upcomingSlots = (profile: UserProfile, now: Date, count: number): MealSlotTarget[] => {
  const windows = trackedSlots(profile);
  const result: MealSlotTarget[] = [];
  for (let offset = 0; offset < 14 && result.length < count && windows.length; offset++) {
    const day = new Date(now);
    day.setDate(day.getDate() + offset);
    for (const window of windows) {
      const end = at(day, minutesOf(window.end));
      if (end.getTime() <= now.getTime()) continue;
      const startsAt = at(day, minutesOf(window.start));
      result.push({ slot: window.id, date: localIsoDate(day), label: slotLabel(window.id, day, now), startsAt });
      if (result.length >= count) break;
    }
  }
  return result;
};

const staple = /^(sel|poivre|sel et poivre|eau|huile|huile d olive|huile neutre|sucre|vinaigre|epices?)$/;
const isStaple = (name: string) => staple.test(normalizeIngredient(name));

const mealTags = new Set(['plat', 'soupe', 'salade', 'bowls', 'pâtes', 'entrée', 'sandwich et tartine']);
const notAMeal = new Set(['dessert', 'sauce', 'base', 'boisson', 'accompagnement', 'collation', 'féculent']);
const fitsSlot = (recipe: ImportedRecipe, slot: MealSlotId) => {
  if (slot === 'petit-déjeuner') return recipe.tags.includes('petit_dejeuner');
  if (slot === 'collation') return recipe.tags.includes('collation') || recipe.tags.includes('dessert');
  if (recipe.tags.some((tag) => mealTags.has(tag))) return true;
  return !recipe.tags.some((tag) => notAMeal.has(tag) || tag === 'petit_dejeuner');
};

const expiringFoods = (foods: FoodItem[], now: Date) => foods.filter((food) => {
  if (food.quantity <= 0) return false;
  const days = dayDiff(new Date(`${food.expirationDate}T12:00:00`), now);
  return days <= 3;
});

export const describeRecipe = (recipe: ImportedRecipe, foods: FoodItem[], now: Date, servings?: number) => {
  const availability = recipeAvailability(recipe, foods, servings);
  const needs = availability.needs.filter((need) => !isStaple(need.name));
  const missing = needs.filter((need) => need.availability === 'manquant' || need.availability === 'partiel').map((need) => need.name);
  const usesExpiring = expiringFoods(foods, now)
    .filter((food) => recipe.ingredients.some((ingredient) => compatibleFood(ingredient.name, food.name)))
    .map((food) => food.name);
  return { inStock: needs.length - missing.length, total: needs.length, missing, usesExpiring };
};

export interface RankContext {
  recipes: ImportedRecipe[];
  foods: FoodItem[];
  profile: UserProfile;
  memory: PreferenceMemory;
  now: Date;
  exclude?: Set<string>;
}

/** Recettes complètes adaptées au créneau, de la plus évidente à la moins évidente. */
export const rankRecipesForSlot = (target: MealSlotTarget, context: RankContext): MealPick[] => {
  const recent = new Set(context.memory.recentlyCookedTitles.slice(0, 6).map((title) => normalizeIngredient(title)));
  const weekday = target.startsAt.getDay() >= 1 && target.startsAt.getDay() <= 5;
  const scored = context.recipes
    .filter((recipe) => !context.exclude?.has(recipe.id))
    .filter((recipe) => isRecipeReady(recipe, context.profile) && fitsSlot(recipe, target.slot))
    .map((recipe) => {
      const info = describeRecipe(recipe, context.foods, context.now);
      const ratio = info.total ? info.inStock / info.total : 0;
      const names = recipe.ingredients.map((item) => normalizeIngredient(item.name));
      const liked = names.reduce((sum, name) => sum + Math.min(3, context.memory.likedIngredients[name] ?? 0), 0);
      const disliked = names.reduce((sum, name) => sum + Math.min(3, context.memory.dislikedIngredients[name] ?? 0), 0);
      const score = 60 * ratio
        + 18 * Math.min(2, info.usesExpiring.length)
        + (recipe.preparationAdapted ? 10 : 0)
        + (recipe.isFavorite ? 8 : 0)
        + 2 * liked - 8 * disliked
        - (recent.has(normalizeIngredient(recipe.title)) ? 30 : 0)
        - (weekday && (recipe.prepTimeMinutes ?? 0) > 45 ? 6 : 0);
      const reason = info.usesExpiring.length
        ? `Utilise ${info.usesExpiring.slice(0, 2).join(' et ').toLowerCase()} avant qu’il ne se perde.`
        : info.total && !info.missing.length
          ? 'Tout est déjà dans ta cuisine.'
          : info.missing.length <= 2
            ? `Il ne manque que ${info.missing.join(' et ').toLowerCase()}.`
            : 'Une idée à partir de tes recettes.';
      const pick: MealPick = {
        kind: 'suggested', target, recipe, title: recipe.title, prepTimeMinutes: recipe.prepTimeMinutes,
        ...info, reason,
      };
      return { pick, score };
    })
    .sort((a, b) => b.score - a.score || a.pick.title.localeCompare(b.pick.title));
  return scored.map((entry) => entry.pick);
};

export const plannedForSlot = (target: MealSlotTarget, mealPlan: MealPlanItem[]) => mealPlan
  .filter((item) => !item.cookedAt && item.plannedFor === target.date && item.mealType === target.slot)[0];

export const plannedPick = (target: MealSlotTarget, item: MealPlanItem, recipes: ImportedRecipe[], foods: FoodItem[], now: Date): MealPick => {
  const recipe = recipes.find((entry) => entry.id === item.recipeId);
  const info = recipe ? describeRecipe(recipe, foods, now, item.servings) : { inStock: 0, total: 0, missing: [], usesExpiring: [] };
  return {
    kind: 'planned', target, recipe, planItem: item, title: item.title, prepTimeMinutes: recipe?.prepTimeMinutes,
    ...info,
    reason: info.missing.length ? `Prévu. Il manque ${info.missing.slice(0, 3).join(', ').toLowerCase()}.` : 'Prévu, et tout est en stock.',
  };
};

/** Les prochains repas, planifiés ou proposés. Une même recette n'est pas proposée deux fois. */
export const upcomingMeals = (context: RankContext & { mealPlan: MealPlanItem[] }, count = 3): MealPick[] => {
  const used = new Set<string>(context.exclude ?? []);
  return upcomingSlots(context.profile, context.now, count).map((target) => {
    const planned = plannedForSlot(target, context.mealPlan);
    if (planned) {
      if (planned.recipeId) used.add(planned.recipeId);
      return plannedPick(target, planned, context.recipes, context.foods, context.now);
    }
    const pick = rankRecipesForSlot(target, { ...context, exclude: used })[0];
    if (pick?.recipe) used.add(pick.recipe.id);
    return pick ?? {
      kind: 'suggested', target, title: 'Ajoute quelques aliments', inStock: 0, total: 0, missing: [], usesExpiring: [],
      reason: 'Avec ton stock, je pourrai te proposer une recette.',
    };
  });
};

const frozenLocationIds = (locations: StorageLocation[]) => new Set(locations.filter((location) => location.icon === 'snowflake' || /cong[eé]l/i.test(location.name)).map((location) => location.id));
const thawWorthy = /poulet|viande|boeuf|porc|agneau|veau|dinde|canard|poisson|saumon|cabillaud|thon|crevette|steak|filet|escalope|saucisse|pain|pate|soupe|plat|sauce|bouillon|pesto/;
const soakWorthy = /(pois chiches?|haricots? (secs?|blancs?|rouges?|noirs?)|pois casses?|feves? seches?|flageolets?)/;
const precooked = /(boite|cuits?|conserve|bocal)/;
const batchBases: Array<[RegExp, string]> = [
  [/\briz\b/, 'le riz'], [/quinoa/, 'le quinoa'], [/boulgour/, 'le boulgour'], [/semoule/, 'la semoule'],
  [/lentilles?/, 'les lentilles'], [/pommes? de terre/, 'les pommes de terre'], [/\bpates?\b/, 'les pâtes'],
];
const choppable: Array<[RegExp, string]> = [
  [/\boignons?\b/, 'l’oignon'], [/echalotes?/, 'l’échalote'], [/\bail\b/, 'l’ail'], [/carottes?/, 'les carottes'],
  [/poivrons?/, 'le poivron'], [/poireaux?/, 'le poireau'], [/courgettes?/, 'la courgette'], [/celeri/, 'le céleri'],
];
const waitStep = /(marin|mariner|reposer|repos|toute la nuit|une nuit|la veille|au refrigerateur|au frais|lever|tremper)/;

const whenBefore = (target: MealSlotTarget, now: Date) => {
  const days = dayDiff(target.startsAt, now);
  if (days <= 0) return 'Maintenant';
  if (days === 1) return now.getHours() >= 17 ? 'Ce soir' : 'Aujourd’hui';
  return `La veille (${target.startsAt.toLocaleDateString('fr-FR', { weekday: 'long' })})`;
};

const listJoin = (items: string[]) => items.length <= 1 ? items.join('') : `${items.slice(0, -1).join(', ')} et ${items[items.length - 1]}`;

/** Ce qui peut être préparé d'avance pour gagner du temps sur les prochains repas. */
export const prepAheadTasks = (meals: MealPick[], foods: FoodItem[], locations: StorageLocation[], now: Date): PrepTask[] => {
  const tasks: PrepTask[] = [];
  const withRecipe = meals.filter((meal): meal is MealPick & { recipe: ImportedRecipe } => Boolean(meal.recipe));
  const frozenIds = frozenLocationIds(locations);
  const frozenFoods = foods.filter((food) => food.quantity > 0 && (frozenIds.has(food.storageLocationId) || food.dateType === 'congélation' || food.category === 'Surgelé'));
  const seen = new Set<string>();

  withRecipe.forEach((meal) => {
    const hoursAway = (meal.target.startsAt.getTime() - now.getTime()) / 3_600_000;
    frozenFoods
      .filter((food) => thawWorthy.test(normalizeIngredient(food.name)) && meal.recipe.ingredients.some((item) => compatibleFood(item.name, food.name)))
      .forEach((food) => {
        const key = `thaw:${food.id}`;
        if (seen.has(key)) return;
        seen.add(key);
        tasks.push(hoursAway < 8
          ? { id: key, when: 'Maintenant', text: `Décongèle ${food.name.toLowerCase()} (au frigo si tu as le temps, sinon à l’eau froide).`, forTitles: [meal.title] }
          : { id: key, when: whenBefore(meal.target, now), text: `Sors ${food.name.toLowerCase()} du congélateur et mets-le au frigo.`, forTitles: [meal.title] });
      });

    meal.recipe.ingredients
      .filter((item) => soakWorthy.test(normalizeIngredient(item.name)) && !precooked.test(normalizeIngredient(item.name)))
      .forEach((item) => {
        const key = `soak:${normalizeIngredient(item.name)}`;
        if (seen.has(key)) return;
        seen.add(key);
        tasks.push({ id: key, when: whenBefore(meal.target, now), text: `Fais tremper ${item.name.toLowerCase()} dans un grand volume d’eau (8 à 12 h).`, forTitles: [meal.title] });
      });

    const waiting = meal.recipe.steps.find((step) => waitStep.test(normalizeIngredient(step)));
    if (waiting && hoursAway > 1) {
      tasks.push({ id: `wait:${meal.recipe.id}`, when: whenBefore(meal.target, now), text: `Temps de repos à anticiper : « ${waiting.length > 110 ? `${waiting.slice(0, 107)}…` : waiting} »`, forTitles: [meal.title] });
    }

    if ((meal.prepTimeMinutes ?? 0) >= 50 && hoursAway > 0 && hoursAway < 12) {
      const start = new Date(meal.target.startsAt.getTime() - (meal.prepTimeMinutes ?? 0) * 60_000);
      tasks.push({ id: `start:${meal.recipe.id}`, when: `Vers ${pad(start.getHours())}h${pad(start.getMinutes())}`, text: `Lance ${meal.title} : il faut environ ${meal.prepTimeMinutes} min.`, forTitles: [meal.title] });
    }
  });

  const sharedBy = (patterns: Array<[RegExp, string]>) => patterns
    .map(([pattern, label]) => ({ label, meals: withRecipe.filter((meal) => meal.recipe.ingredients.some((item) => pattern.test(normalizeIngredient(item.name)))) }))
    .filter((entry) => entry.meals.length >= 2);

  sharedBy(batchBases).forEach(({ label, meals: shared }) => {
    tasks.push({ id: `batch:${label}`, when: shared[0].target.label, text: `Cuis ${label} en une seule fois pour ${listJoin(shared.map((meal) => meal.title))}. Le reste se garde 3 jours au frigo.`, forTitles: shared.map((meal) => meal.title) });
  });
  const chop = sharedBy(choppable);
  if (chop.length) {
    const titles = [...new Set(chop.flatMap((entry) => entry.meals.map((meal) => meal.title)))];
    tasks.push({ id: 'chop', when: chop[0].meals[0].target.label, text: `Épluche et émince ${listJoin(chop.map((entry) => entry.label))} d’un coup pour ${listJoin(titles)}.`, forTitles: titles });
  }

  return tasks;
};

/** Ingrédients qui manquent pour les prochains repas planifiés (hors sel, poivre, huile…). */
export const missingForPlanned = (meals: MealPick[], recipes: ImportedRecipe[], foods: FoodItem[]) => {
  const items = meals.filter((meal) => meal.kind === 'planned' && meal.planItem).map((meal) => meal.planItem!);
  return calculatePlannedNeeds(items, recipes, foods)
    .filter((need) => !isStaple(need.name) && (need.availability === 'manquant' || need.availability === 'partiel'));
};
