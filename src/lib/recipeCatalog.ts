import catalog from '../data/recipeCatalog.json';
import { recipeCompletions } from '../data/recipeCompletions';
import type { ImportedRecipe } from '../types';

const ingredientFromText = (line: string): ImportedRecipe['ingredients'][number] => {
  const match = line.match(/^(\d+(?:[.,]\d+)?|½)\s+(?:(kg|g|l|cl|ml|c\. à soupe|c\. à café)\s+)?(?:de\s+|d['’])?(.+)$/i);
  if (!match) return { name: line };
  return { quantity: match[1] === '½' ? 0.5 : Number(match[1].replace(',', '.')), unit: match[2] ?? 'pièce', name: match[3] };
};

const recipes = (catalog as ImportedRecipe[]).map((recipe): ImportedRecipe => {
  const completion = recipeCompletions[recipe.id];
  if (!completion) return recipe;
  return {
    ...recipe,
    title: completion.title ?? recipe.title,
    ingredients: completion.ingredients?.map(ingredientFromText) ?? recipe.ingredients,
    steps: completion.steps,
    baseServings: completion.servings ?? recipe.baseServings,
    tags: [...new Set([completion.category ?? 'plat', ...recipe.tags.filter((tag) => !['plat', 'entrée', 'base', 'sauce'].includes(tag))])],
    extractionIncomplete: false,
    preparationAdapted: true,
    requiredEquipment: completion.oven ? [...new Set([...(recipe.requiredEquipment ?? []), 'four'])] : recipe.requiredEquipment,
    ...(completion.ingredients ? { dietaryHints: [], notes: undefined, prepTimeMinutes: undefined } : {}),
    sources: [...(recipe.sources ?? []), ...(completion.reference ? [completion.reference] : [])],
  };
}).sort((a, b) => Number(Boolean(b.preparationAdapted && b.tags.includes('plat'))) - Number(Boolean(a.preparationAdapted && a.tags.includes('plat'))));
const byId = new Map(recipes.map((recipe) => [recipe.id, recipe]));

export const allRecipes = (personal: ImportedRecipe[]) => {
  const overrides = new Set(personal.map((recipe) => recipe.id));
  return [...personal, ...recipes.filter((recipe) => !overrides.has(recipe.id))];
};

export const findRecipe = (personal: ImportedRecipe[], id: string | undefined) =>
  id ? personal.find((recipe) => recipe.id === id) ?? byId.get(id) : undefined;
