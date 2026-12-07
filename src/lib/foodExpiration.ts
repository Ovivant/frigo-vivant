import { isoInDays } from './date';
import type { FoodCategory, FoodDateType, UserProfile } from '../types';

export const fallbackExpirationDays: Record<FoodCategory, number> = {
  'Fruits & légumes': 6,
  'Frais': 7,
  'Épicerie sèche': 365,
  'Condiments & essentiels': 365,
  'Protéines': 7,
  'Surgelé': 90,
  'Autre': 14,
};

export const isDryPantryCategory = (category: FoodCategory) => category === 'Épicerie sèche' || category === 'Condiments & essentiels';

export const inferFoodCategory = (name: string): FoodCategory => {
  const value = name.toLocaleLowerCase('fr-FR');
  if (/\b(sel|huile|poivre|vinaigre|moutarde|épice|epice)\b/.test(value)) return 'Condiments & essentiels';
  if (/surgelé|surgele|glace/.test(value)) return 'Surgelé';
  if (/conserve|bocal|bo[iî]te|petit pot|polenta|spaghetti|p[âa]tes?|couscous|quinoa|taboul[eé]|semoule|farine|c[ée]r[ée]ales?|riz|grain|graine|l[eé]gumes secs?|tomates?\s+(?:pulpe|coup[ée]es|concass[ée]es|en d[eé]s)/.test(value)) return 'Épicerie sèche';
  if (/fromage|yaourt|lait|cr[eè]me/.test(value)) return 'Frais';
  if (/œuf|oeuf|k[eé]ta|pav[eé]|hach[eé]|tofu|tempeh|seitan|poulet|poisson/.test(value)) return 'Protéines';
  return 'Fruits & légumes';
};

export const defaultExpirationDaysFor = (category: FoodCategory, profile?: UserProfile) =>
  profile?.defaultExpirationDays?.[category] ?? fallbackExpirationDays[category];

export const defaultExpirationDateFor = (category: FoodCategory, profile?: UserProfile) =>
  isoInDays(defaultExpirationDaysFor(category, profile));

export const defaultDateTypeFor = (category: FoodCategory): FoodDateType =>
  isDryPantryCategory(category) ? 'DDM' : 'DLC';

export const defaultReminderDaysFor = (category: FoodCategory) =>
  isDryPantryCategory(category) ? 30 : 3;
