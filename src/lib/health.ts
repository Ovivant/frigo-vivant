import type { FoodItem, HealthCue, ImportedRecipe, UserProfile } from '../types';
import { getUrgencyLevel } from './date';

const normalize = (value: string) =>
  value
    .toLowerCase()
    .replace(/œ/g, 'oe')
    .replace(/æ/g, 'ae')
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '');

const includesTerm = (value: string, term: string) => normalize(value).includes(normalize(term));

const dairyTerms = ['lait', 'laitages', 'creme', 'beurre', 'fromage', 'yaourt', 'lactoserum', 'mascarpone', 'ricotta', 'mozzarella', 'feta', 'halloumi', 'parmesan', 'emmental', 'gruyere', 'faisselle', 'comte', 'beaufort', 'roquefort'];
const dietaryAliases: Record<string, string[]> = {
  gluten: ['gluten', 'ble', 'epeautre', 'seigle', 'orge', 'avoine', 'pain', 'pates', 'farine', 'chapelure', 'semoule', 'brioche', 'pate feuilletee', 'pate brisee', 'pate sablee', 'pate a pizza', 'genoise', 'speculoos', 'langue de chat', 'lasagnes', 'cannellonis'],
  lactose: ['lactose', ...dairyTerms],
  lait: dairyTerms,
  oeuf: ['oeuf', 'oeufs', 'mayonnaise'],
  arachide: ['arachide', 'arachides', 'cacahuete', 'cacahuetes'],
};
const dietaryText = (value: string) => normalize(value).replace(/[^a-z0-9]+/g, ' ').trim();
const matchesDiet = (name: string, restriction: string) => {
  const key = dietaryText(restriction);
  if (!key) return false;
  const words = dietaryText(name);
  const text = ['lactose', 'lait'].includes(key) ? words.replace(/\b(?:lait|creme|beurre|yaourt) (?:de |d )?(?:coco|soja|riz|amande|avoine|cacahuete)s?\b/g, '') : words;
  return (dietaryAliases[key] ?? [key]).some((term) => {
    const escaped = term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    return new RegExp(`(?:^| )${escaped}s?(?: |$)`).test(text);
  });
};
export const isBlockedFoodName = (name: string, profile: UserProfile) =>
  profile.forbiddenFoods.some((food) => matchesDiet(name, food));

export const recipeDiet = (recipe: ImportedRecipe, profile: UserProfile) => {
  const text = [recipe.title, ...recipe.ingredients.map((item) => item.name), ...recipe.steps, recipe.notes ?? '', ...(recipe.dietaryHints ?? [])].join(' ');
  return {
    blocked: profile.forbiddenFoods.filter((item) => matchesDiet(text, item)),
    warnings: profile.limitedFoods.filter((item) => matchesDiet(text, item)),
  };
};

export const isRecipeReady = (recipe: ImportedRecipe, profile: UserProfile) =>
  !recipe.extractionIncomplete && recipe.ingredients.length > 0 && recipe.steps.length > 0 && !recipeDiet(recipe, profile).blocked.length;

export const foodHealthCue = (food: FoodItem, profile: UserProfile): HealthCue => {
  if (includesTerm(food.name, 'avoine')) return 'Non adapté : contient de l’avoine';
  if (includesTerm(food.name, 'bœuf') || includesTerm(food.name, 'boeuf')) {
    return 'Non adapté : contient du bœuf';
  }
  if (includesTerm(food.name, 'jambon')) return 'Non adapté : contient du jambon';
  if (includesTerm(food.name, 'gluten') || includesTerm(food.name, 'pain') || includesTerm(food.name, 'pâtes')) {
    return 'Attention : contient beaucoup de gluten';
  }
  if (includesTerm(food.name, 'lait') || includesTerm(food.name, 'yaourt') || includesTerm(food.name, 'fromage')) {
    return 'Attention : contient beaucoup de lactose';
  }
  if (getUrgencyLevel(food.expirationDate) !== 'green') return 'Utilise un aliment à consommer vite';
  if (food.category === 'Fruits & légumes') return 'Bonne base végétale';
  if (food.category !== 'Protéines') return 'Pense à ajouter une protéine';
  return 'Repas simple et équilibré';
};

export const mealHealthCue = (foods: FoodItem[], missingIngredients: string[], profile: UserProfile): HealthCue => {
  const names = [...foods.map((food) => food.name), ...missingIngredients].join(' ');

  if (isBlockedFoodName(names, profile)) {
    const blocked = profile.forbiddenFoods.find((food) => includesTerm(names, food)) ?? '';
    if (includesTerm(blocked, 'avoine')) return 'Non adapté : contient de l’avoine';
    if (includesTerm(blocked, 'bœuf') || includesTerm(blocked, 'boeuf')) return 'Non adapté : contient du bœuf';
    if (includesTerm(blocked, 'jambon')) return 'Non adapté : contient du jambon';
  }

  if (includesTerm(names, 'gluten') || includesTerm(names, 'pain') || includesTerm(names, 'pâtes')) {
    return 'Attention : contient beaucoup de gluten';
  }

  if (includesTerm(names, 'lait') || includesTerm(names, 'yaourt') || includesTerm(names, 'fromage') || includesTerm(names, 'crème')) {
    return 'Attention : contient beaucoup de lactose';
  }

  if (foods.some((food) => getUrgencyLevel(food.expirationDate) !== 'green')) {
    return 'Utilise un aliment à consommer vite';
  }

  if (!foods.some((food) => food.category === 'Protéines') && !missingIngredients.some((item) => includesTerm(item, 'pois chiches'))) {
    return 'Pense à ajouter une protéine';
  }

  if (foods.some((food) => food.category === 'Fruits & légumes')) return 'Bonne base végétale';

  return 'Repas simple et équilibré';
};
