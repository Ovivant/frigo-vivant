import type { ImportedRecipe } from '../types';

const normalized = (value: unknown) => String(value ?? '').normalize('NFKC').toLowerCase().replace(/\s+/g, ' ').trim();
export const recipeFingerprint = (recipe: ImportedRecipe) => JSON.stringify({
  title: normalized(recipe.title),
  ingredients: recipe.ingredients.map((item) => [normalized(item.name), item.quantity ?? null, normalized(item.unit)]).sort(),
  steps: recipe.steps.map(normalized), notes: normalized(recipe.notes),
  servings: recipe.baseServings ?? null, duration: recipe.prepTimeMinutes ?? null,
  equipment: [...(recipe.requiredEquipment ?? [])].map(normalized).sort(),
  optionalEquipment: [...(recipe.optionalEquipment ?? [])].map(normalized).sort(),
});
export const isCompleteRecipe = (recipe: ImportedRecipe) => Boolean(!recipe.extractionIncomplete && recipe.title?.trim() && recipe.ingredients?.some((item) => item.name?.trim()) && recipe.steps?.some((step) => step.trim()));
const words = (value: string) => new Set(normalized(value).replace(/[^\p{L}\p{N} ]/gu, ' ').split(' ').filter((word) => word.length > 2));
const overlap = (a: Set<string>, b: Set<string>) => [...a].filter((word) => b.has(word)).length / Math.max(a.size, b.size, 1);
const related = (a: ImportedRecipe, b: ImportedRecipe) => {
  const ingredients = overlap(new Set(a.ingredients.map((i) => normalized(i.name))), new Set(b.ingredients.map((i) => normalized(i.name))));
  return overlap(words(a.title), words(b.title)) >= 0.75 && ingredients >= 0.65 && overlap(words(a.steps.join(' ')), words(b.steps.join(' '))) >= 0.65;
};
export function mergeRecipeLibrary(existing: ImportedRecipe[], incoming: ImportedRecipe[]) {
  const recipes = [...existing];
  let added = 0, variants = 0, duplicates = 0;
  for (const recipe of incoming) {
    if (existing.some((item) => item.id === recipe.id)) {
      const position = recipes.findIndex((item) => item.id === recipe.id);
      recipes[position] = { ...recipe, parentRecipeId: recipe.parentRecipeId ?? recipes[position].parentRecipeId };
      continue;
    }
    const sources = recipe.sources ?? [{ title: recipe.sourceTitle, url: recipe.sourceUrl }];
    const exact = recipes.findIndex((item) => recipeFingerprint(item) === recipeFingerprint(recipe));
    if (exact >= 0) {
      const current = recipes[exact];
      recipes[exact] = { ...current, sources: [...new Map([...(current.sources ?? [{ title: current.sourceTitle, url: current.sourceUrl }]), ...sources].map((source) => [JSON.stringify(source), source])).values()] };
      duplicates++;
      continue;
    }
    const parent = recipes.find((item) => related(item, recipe));
    const parentRecipeId = parent ? (parent.parentRecipeId ?? parent.id) : recipe.parentRecipeId;
    const variantSummary = parent ? [
      JSON.stringify(parent.ingredients) !== JSON.stringify(recipe.ingredients) ? 'Ingrédients ou quantités différents' : '',
      parent.steps.join('\n') !== recipe.steps.join('\n') ? 'Préparation différente' : '',
      parent.notes !== recipe.notes ? 'Conseils différents' : '',
      parent.prepTimeMinutes !== recipe.prepTimeMinutes ? 'Durée différente' : '',
    ].filter(Boolean).join(' · ') || 'Autre version de la recette' : recipe.variantSummary;
    recipes.push({ ...recipe, sources, parentRecipeId, variantSummary });
    if (parentRecipeId) variants++; else added++;
  }
  return { recipes, added, variants, duplicates };
}
