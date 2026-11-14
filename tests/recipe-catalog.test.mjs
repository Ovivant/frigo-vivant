import test from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';

const { outputFiles } = await build({
  stdin: { contents: `
    export { allRecipes, findRecipe } from './src/lib/recipeCatalog';
    export { recipeDiet, isRecipeReady } from './src/lib/health';
    export { rebuildRecipeShopping } from './src/lib/recipePlanning';
    export { recipeCompletions } from './src/data/recipeCompletions';
    export { relatedRecipes } from './src/lib/relatedRecipes';
  `, resolveDir: process.cwd() },
  bundle: true, write: false, format: 'esm', platform: 'node',
});
const { allRecipes, findRecipe, recipeDiet, isRecipeReady, rebuildRecipeShopping, recipeCompletions, relatedRecipes } =
  await import(`data:text/javascript;base64,${Buffer.from(outputFiles[0].text).toString('base64')}`);
const profile = { forbiddenFoods: ['avoine', 'bœuf', 'jambon'], limitedFoods: ['gluten', 'lactose'], favoriteStores: [], preferences: { organic: false } };
const dish = { id: 'test', title: 'Soupe', ingredients: [{ name: 'lentilles' }], steps: ['Faire cuire.'] };

test('522 fiches distinctes avec sources, ingrédients et étapes', () => {
  const recipes = allRecipes([]);
  assert.equal(recipes.length, 522);
  assert.equal(new Set(recipes.map((r) => r.id)).size, 522);
  assert.ok(recipes.every((r) => r.sources?.[0]?.title));
  assert.ok(recipes.some((r) => r.notes));
  assert.deepEqual(recipes.filter((r) =>
    r.extractionIncomplete || !r.ingredients.length || r.ingredients.some((i) => !i.name.trim()) ||
    !r.steps.length || r.steps.some((step) => !step.trim()),
  ).map((r) => r.id), []);
  assert.ok(recipes.filter((r) => isRecipeReady(r, profile)).length > 100);
});

test('les 137 fiches reprises sont complètes et reliées aux fiches existantes', () => {
  assert.equal(Object.keys(recipeCompletions).length, 137);
  const completed = allRecipes([]).filter((r) => r.preparationAdapted);
  assert.equal(completed.length, 137);
  assert.ok(completed.filter((r) => r.tags.includes('plat')).length >= 50);
  assert.ok(completed.every((r) => r.ingredients.length && r.steps.length >= 3 && !r.extractionIncomplete && r.sources.length));
  const chicken = findRecipe([], 'fv-c7015a38f4e7e3');
  assert.equal(chicken.baseServings, 4);
  assert.ok(isRecipeReady(chicken, profile));
  assert.ok(chicken.ingredients.some((i) => i.name.includes('poulet') && i.quantity === 4));
  assert.ok(chicken.steps.some((s) => s.includes('74 °C')));
});

test('les préparations de base complétées ne sont pas des plats principaux', () => {
  for (const id of ['fv-3b2167822c194e', 'fv-43335da8ed031a', 'fv-bae6c426b684f1', 'fv-e6a4923d2fc4e4', 'fv-22c8f888b05388']) {
    const recipe = findRecipe([], id);
    assert.deepEqual(recipe.tags, ['base']);
    assert.ok(recipe.steps.length >= 3);
  }
  assert.deepEqual(findRecipe([], 'fv-aff7412107f3c6').tags, ['sauce']);
  assert.deepEqual(findRecipe([], 'fv-b1d6a5663df6b5').tags, ['boisson']);
  assert.deepEqual(findRecipe([], 'fv-6d82932a8d0dbc').tags, ['dessert']);
  assert.deepEqual(recipeDiet(findRecipe([], 'fv-6d82932a8d0dbc'), profile).warnings, ['gluten', 'lactose']);
  assert.deepEqual(recipeDiet({ ...dish, ingredients: [{ name: 'halloumi' }] }, profile).warnings, ['lactose']);
});

test('les recettes proches privilégient les variantes et écartent les fiches non adaptées', () => {
  const current = { ...dish, title: 'Curry de lentilles' };
  const candidates = [
    current,
    { ...current, id: 'variant', parentRecipeId: current.id, title: 'Dhal doux' },
    { ...current, id: 'similar', title: 'Curry de lentilles au beurre' },
    { ...current, id: 'blocked', notes: 'Avec du jambon' },
    { ...current, id: 'incomplete', extractionIncomplete: true },
    { ...current, id: 'oven', requiredEquipment: ['four'] },
    { ...current, id: 'unrelated', title: 'Salade verte', ingredients: [{ name: 'laitue' }] },
  ];
  const found = relatedRecipes(current, candidates, profile);
  assert.deepEqual(found.map((item) => item.recipe.id), ['variant', 'similar']);
  assert.deepEqual(found[1].warnings, ['lactose']);
});

test('les modifications personnelles remplacent la fiche catalogue sans doublon', () => {
  const first = allRecipes([])[0];
  const modified = { ...first, title: 'Ma version' };
  assert.equal(allRecipes([modified]).length, 522);
  assert.equal(findRecipe([modified], first.id).title, 'Ma version');
  assert.notEqual(findRecipe([], first.id).title, 'Ma version');
});

test('restrictions dans ingrédients, étapes, astuces et indices source', () => {
  assert.deepEqual(recipeDiet({ ...dish, notes: 'Servir avec du jambon' }, profile).blocked, ['jambon']);
  assert.deepEqual(recipeDiet({ ...dish, steps: ['Ajouter le bœuf.'] }, profile).blocked, ['bœuf']);
  assert.deepEqual(recipeDiet({ ...dish, dietaryHints: ['avoine'] }, profile).blocked, ['avoine']);
  assert.deepEqual(recipeDiet({ ...dish, ingredients: [{ name: 'lait de coco' }, { name: 'farine de blé' }] }, profile).warnings, ['gluten']);
  assert.deepEqual(recipeDiet({ ...dish, ingredients: [{ name: 'crème fraîche' }] }, profile).warnings, ['lactose']);
  assert.equal(isRecipeReady({ ...dish, extractionIncomplete: true }, profile), false);
  assert.equal(isRecipeReady({ ...dish, notes: 'Ajouter des flocons d’avoine.' }, profile), false);
});

test('les courses calculées retrouvent un plat catalogue et excluent les fiches bloquées', () => {
  const recipe = allRecipes([]).find((r) => isRecipeReady(r, profile));
  const plan = [{ recipeId: recipe.id, servings: 1 }];
  assert.ok(rebuildRecipeShopping([], plan, [], [], profile).length > 0);
  assert.equal(rebuildRecipeShopping([], plan, [{ ...recipe, notes: 'Ajouter du jambon.' }], [], profile).length, 0);
});
