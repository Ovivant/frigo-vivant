import type { ImportedRecipe, UserProfile } from '../types';
import { isRecipeReady, recipeDiet } from './health';

const generic = new Set('avec dans pour puis sans recette sel poivre huile olive eau frais fraiche soupe cafe environ cuisson'.split(' '));
const terms = (text: string) => new Set(
  text.toLowerCase().replace(/œ/g, 'oe').normalize('NFD').replace(/\p{Diacritic}/gu, '')
    .split(/[^a-z]+/).map((word) => word.replace(/s$/, ''))
    .filter((word) => word.length >= 3 && !generic.has(word)),
);
const common = (a: Set<string>, b: Set<string>) => [...a].filter((word) => b.has(word)).length;
const familyId = (recipe: ImportedRecipe) => recipe.parentRecipeId ?? recipe.id;
const ingredientTerms = (recipe: ImportedRecipe) => terms(recipe.ingredients.map((item) => item.name).join(' '));

export const relatedRecipes = (current: ImportedRecipe, candidates: ImportedRecipe[], profile: UserProfile, limit = 4) => {
  const title = terms(current.title);
  const ingredients = ingredientTerms(current);
  return candidates
    .filter((recipe) => recipe.id !== current.id && isRecipeReady(recipe, profile) &&
      (!current.tags?.includes('plat') || !recipe.preparationAdapted || recipe.tags.includes('plat')) &&
      (recipe.requiredEquipment ?? []).every((id) => profile.kitchenEquipment?.some((item) => item.id === id && item.enabled)))
    .flatMap((recipe) => {
      const variant = familyId(recipe) === familyId(current);
      const titleOverlap = common(title, terms(recipe.title));
      const otherIngredients = ingredientTerms(recipe);
      const overlap = common(ingredients, otherIngredients);
      if (!variant && !titleOverlap && overlap < 2) return [];
      const warnings = recipeDiet(recipe, profile).warnings;
      const score = (variant ? 20 : 0) + 3 * titleOverlap + 5 * overlap / Math.max(1, ingredients.size, otherIngredients.size) - warnings.length;
      return [{ recipe, variant, warnings, score }];
    })
    .sort((a, b) => b.score - a.score || a.recipe.title.localeCompare(b.recipe.title, 'fr'))
    .slice(0, limit);
};
