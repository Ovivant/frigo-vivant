import type { FoodItem, HealthCue, UserProfile } from '../types';
import { getUrgencyLevel } from './date';

const normalize = (value: string) =>
  value
    .toLowerCase()
    .replace(/œ/g, 'oe')
    .replace(/æ/g, 'ae')
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '');

const includesTerm = (value: string, term: string) => {
  const normalizedTerm = normalize(term).trim();
  return normalizedTerm.length > 0 && normalize(value).includes(normalizedTerm);
};

const GLUTEN_TERMS = ['gluten', 'blé', 'pain', 'pâtes', 'épeautre', 'seigle', 'orge', 'brioche'];
const LACTOSE_TERMS = ['lactose', 'lait', 'yaourt', 'fromage', 'crème', 'beurre'];

const findTerm = (value: string, terms: string[] = []) => terms.find((term) => includesTerm(value, term));

/** Allergies et aliments interdits : tout ce que les suggestions doivent écarter. */
const excludedTerms = (profile: UserProfile) => [...(profile.allergies ?? []), ...profile.forbiddenFoods];

export const isBlockedFoodName = (name: string, profile: UserProfile) => Boolean(findTerm(name, excludedTerms(profile)));

const isLimited = (profile: UserProfile, keyword: string) => profile.limitedFoods.some((food) => includesTerm(food, keyword));

/** Repères liés au profil (allergies, interdits, aliments à limiter), ou null si rien ne s'applique. */
const profileCue = (text: string, profile: UserProfile): HealthCue | null => {
  const allergy = findTerm(text, profile.allergies);
  if (allergy) return `Allergie : contient ${allergy}`;

  const forbidden = findTerm(text, profile.forbiddenFoods);
  if (forbidden) return `Non adapté : contient ${forbidden}`;

  if (isLimited(profile, 'gluten') && findTerm(text, GLUTEN_TERMS)) return 'Attention : contient beaucoup de gluten';
  if (isLimited(profile, 'lactose') && findTerm(text, LACTOSE_TERMS)) return 'Attention : contient beaucoup de lactose';

  const limited = findTerm(
    text,
    profile.limitedFoods.filter((food) => !includesTerm(food, 'gluten') && !includesTerm(food, 'lactose')),
  );
  if (limited) return `À limiter : ${limited}`;

  return null;
};

export const isWarningCue = (cue: string) =>
  cue.startsWith('Attention') || cue.startsWith('Non adapté') || cue.startsWith('Allergie') || cue.startsWith('À limiter');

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
