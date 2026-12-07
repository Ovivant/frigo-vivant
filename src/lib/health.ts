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
/** Allergies et aliments interdits : tout ce que les suggestions doivent écarter. */
const excludedTerms = (profile: UserProfile) => [...(profile.allergies ?? []), ...profile.forbiddenFoods];

export const isBlockedFoodName = (name: string, profile: UserProfile) =>
  excludedTerms(profile).some((food) => matchesDiet(name, food));

export const recipeDiet = (recipe: ImportedRecipe, profile: UserProfile) => {
  const text = [recipe.title, ...recipe.ingredients.map((item) => item.name), ...recipe.steps, recipe.notes ?? '', ...(recipe.dietaryHints ?? [])].join(' ');
  return {
    blocked: excludedTerms(profile).filter((item) => matchesDiet(text, item)),
    warnings: profile.limitedFoods.filter((item) => matchesDiet(text, item)),
  };
};

/** Repères liés au profil (allergies, interdits, aliments à limiter), ou null si rien ne s'applique. */
const profileCue = (text: string, profile: UserProfile): HealthCue | null => {
  const allergy = (profile.allergies ?? []).find((item) => matchesDiet(text, item));
  if (allergy) return `Allergie : contient ${allergy}`;
  const forbidden = profile.forbiddenFoods.find((item) => matchesDiet(text, item));
  if (forbidden) return `Non adapté : contient ${forbidden}`;
  const limited = profile.limitedFoods.find((item) => matchesDiet(text, item));
  if (limited && dietaryText(limited) === 'gluten') return 'Attention : contient beaucoup de gluten';
  if (limited && dietaryText(limited) === 'lactose') return 'Attention : contient beaucoup de lactose';
  if (limited) return `À limiter : ${limited}`;
  return null;
};

export const isWarningCue = (cue: string) =>
  cue.startsWith('Attention') || cue.startsWith('Non adapté') || cue.startsWith('Allergie') || cue.startsWith('À limiter');

/** Phrase courte qui résume ce que les suggestions évitent, d'après le profil. */
export const describeProfileFilters = (profile: UserProfile) => {
  const excluded = excludedTerms(profile);
  const parts: string[] = [];
  if (excluded.length) parts.push(`évitent ${excluded.join(', ')}`);
  if (profile.limitedFoods.length) parts.push(`restent douces sur ${profile.limitedFoods.join(', ')}`);
  return parts.length
    ? `Les idées priorisent les dates proches, ${parts.join(' et ')}.`
    : 'Les idées priorisent les dates proches. Indique tes allergies et interdits dans Profil pour les écarter.';
};

export const isRecipeReady = (recipe: ImportedRecipe, profile: UserProfile) =>
  !recipe.extractionIncomplete && recipe.ingredients.length > 0 && recipe.steps.length > 0 && !recipeDiet(recipe, profile).blocked.length;

export const foodHealthCue = (food: FoodItem, profile: UserProfile): HealthCue => {
  const cue = profileCue(food.name, profile);
  if (cue) return cue;
  if (getUrgencyLevel(food.expirationDate) !== 'green') return 'Utilise un aliment à consommer vite';
  if (food.category === 'Fruits & légumes') return 'Bonne base végétale';
  if (food.category !== 'Protéines') return 'Pense à ajouter une protéine';
  return 'Repas simple et équilibré';
};

export const mealHealthCue = (foods: FoodItem[], missingIngredients: string[], profile: UserProfile): HealthCue => {
  const names = [...foods.map((food) => food.name), ...missingIngredients].join(' ');

  const cue = profileCue(names, profile);
  if (cue) return cue;

  if (foods.some((food) => getUrgencyLevel(food.expirationDate) !== 'green')) {
    return 'Utilise un aliment à consommer vite';
  }

  if (!foods.some((food) => food.category === 'Protéines') && !missingIngredients.some((item) => includesTerm(item, 'pois chiches'))) {
    return 'Pense à ajouter une protéine';
  }

  if (foods.some((food) => food.category === 'Fruits & légumes')) return 'Bonne base végétale';

  return 'Repas simple et équilibré';
};
