import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import ts from 'typescript';
import { build } from 'esbuild';

async function load(path) {
  const source = await readFile(new URL(path, import.meta.url), 'utf8');
  const { outputText } = ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext } });
  return import(`data:text/javascript;base64,${Buffer.from(outputText).toString('base64')}`);
}
const { mergeRecipeLibrary, isCompleteRecipe } = await load('../src/lib/recipeLibrary.ts');
const { parseRecipeText, recipeTextChunks } = await load('../src/lib/recipeText.ts');
const recipe = (id, extra = {}) => ({ id, title: 'Soupe de carottes', ingredients: [{ name: 'carottes', quantity: 500, unit: 'g' }, { name: 'eau', quantity: 1, unit: 'l' }, { name: 'sel' }], steps: ['Couper les carottes en morceaux.', 'Cuire les carottes dans l’eau puis mixer.'], tags: [], addedAt: '2026-01-01', ...extra });

test('copies doubles et triples ignorées, sources conservées, identifiant préservé', () => {
  const original = recipe('original', { sourceTitle: 'Livre A' });
  const result = mergeRecipeLibrary([original], [recipe('b', { sourceTitle: 'Livre B' }), recipe('c', { sourceTitle: 'Livre C', title: '  SOUPE DE CAROTTES  ' })]);
  assert.equal(result.recipes.length, 1);
  assert.equal(result.duplicates, 2);
  assert.equal(result.recipes[0].id, 'original');
  assert.equal(result.recipes[0].sources.length, 3);
});
test('quantités et conseils différents deviennent des variantes fidèles', () => {
  const original = recipe('a');
  const variant = recipe('b', { ingredients: original.ingredients.map((i) => ({ ...i, quantity: i.name === 'carottes' ? 600 : i.quantity })), notes: 'Servir avec du persil.' });
  const result = mergeRecipeLibrary([original], [variant]);
  assert.equal(result.variants, 1);
  assert.equal(result.recipes[1].parentRecipeId, 'a');
  assert.equal(result.recipes[1].ingredients[0].quantity, 600);
  const again = mergeRecipeLibrary(result.recipes, [recipe('c', { ...variant, id: 'c' })]);
  assert.equal(again.recipes.length, 2);
});
test('titre seul ne regroupe pas deux plats distincts', () => {
  const result = mergeRecipeLibrary([recipe('a')], [recipe('b', { ingredients: [{ name: 'chocolat' }], steps: ['Faire fondre au bain marie.'] })]);
  assert.equal(result.variants, 0);
  assert.equal(result.added, 1);
});
test('modifier une recette conserve sa relation et ne la supprime pas', () => {
  const result = mergeRecipeLibrary([recipe('a'), recipe('b', { parentRecipeId: 'a' })], [recipe('b', { parentRecipeId: 'a', notes: 'Conseil modifié' })]);
  assert.equal(result.recipes.length, 2);
  assert.equal(result.recipes[1].parentRecipeId, 'a');
});
test('texte collé contenant trois recettes, fractions et noms sans quantités', () => {
  const text = ['Crêpes', 'Soupe', 'Galettes'].map((name) => `${name}\nIngrédients\n½ l de lait\n200 g de farine\nsel\nPréparation\n1. Mélanger tous les ingrédients.\n2. Cuire.`).join('\n\n');
  const recipes = parseRecipeText(text);
  assert.deepEqual(recipes.map((r) => r.title), ['Crêpes', 'Soupe', 'Galettes']);
  assert.equal(recipes[0].ingredients[0].quantity, .5);
  assert.equal(recipes[0].ingredients[2].quantity, undefined);
  assert.ok(recipes.every(isCompleteRecipe));
  assert.equal(parseRecipeText('Table des matières\nCrêpes\nSoupe').length, 0);
});
test('pas de troncature du livre et respect de la borne des portions', () => {
  const text = 'Recette longue\n' + 'Une ligne de préparation longue.\n'.repeat(3500) + 'FIN DU LIVRE';
  const chunks = recipeTextChunks(text);
  assert.ok(chunks.length > 1);
  assert.ok(chunks.every((chunk) => chunk.length <= 16000));
  assert.ok(chunks.at(-1).endsWith('FIN DU LIVRE'));
  let covered = chunks[0];
  for (const chunk of chunks.slice(1)) covered += chunk.slice(4000);
  assert.equal(covered, text);
});
test('fiches vides et tronquées exclues des recettes utilisables', () => {
  assert.equal(isCompleteRecipe(recipe('a', { steps: [] })), false);
  assert.equal(isCompleteRecipe(recipe('a', { extractionIncomplete: true })), false);
});
test('endpoint normalisation renvoie plusieurs recettes et refuse les portions trop longues', async () => {
  const built = await build({ entryPoints: ['netlify/functions/normalize-recipe.ts'], bundle: true, write: false, platform: 'node', format: 'esm' });
  const { default: handler } = await import(`data:text/javascript;base64,${Buffer.from(built.outputFiles[0].text).toString('base64')}`);
  const previous = globalThis.fetch;
  const key = process.env.DEEPSEEK_API_KEY;
  const authEnv = Object.fromEntries(['SUPABASE_URL', 'SUPABASE_ANON_KEY', 'AI_ALLOWED_USER_ID'].map((name) => [name, process.env[name]]));
  Object.assign(process.env, { SUPABASE_URL: 'https://auth.invalid', SUPABASE_ANON_KEY: 'test', AI_ALLOWED_USER_ID: 'owner' });
  process.env.DEEPSEEK_API_KEY = 'test-only';
  globalThis.fetch = async (url) => String(url).includes('/auth/v1/user') ? Response.json({ id: 'owner' }) : Response.json({ choices: [{ message: { content: JSON.stringify({ recipes: [recipe('a'), recipe('b')] }) } }] });
  try {
    assert.equal((await handler(new Request('https://test.invalid', { method: 'POST', body: '{}' }))).status, 401);
    const result = await handler(new Request('https://test.invalid', { method: 'POST', headers: { authorization: 'Bearer session' }, body: JSON.stringify({ text: 'Un livre de recettes' }) }));
    assert.equal(result.status, 200);
    assert.equal((await result.json()).recipes.length, 2);
    const tooLong = await handler(new Request('https://test.invalid', { method: 'POST', headers: { authorization: 'Bearer session' }, body: JSON.stringify({ text: 'x'.repeat(19000) }) }));
    assert.equal(tooLong.status, 413);
  } finally { globalThis.fetch = previous; if (key === undefined) delete process.env.DEEPSEEK_API_KEY; else process.env.DEEPSEEK_API_KEY = key; for (const [name, value] of Object.entries(authEnv)) { if (value === undefined) delete process.env[name]; else process.env[name] = value; } }
});
test('adresses réseau privées et redirections privées interdites', async () => {
  const { isPublicAddress, default: handler } = await load('../netlify/functions/import-recipe-source.ts');
  for (const ip of ['127.0.0.1', '10.0.0.1', '192.168.1.2', '169.254.169.254', '::1', '::ffff:127.0.0.1']) assert.equal(isPublicAddress(ip), false);
  assert.equal(isPublicAddress('8.8.8.8'), true);
  const previous = globalThis.fetch;
  globalThis.fetch = async () => new Response(null, { status: 302, headers: { location: 'http://127.0.0.1/admin' } });
  try {
    const result = await handler(new Request('https://test.invalid', { method: 'POST', body: JSON.stringify({ url: 'https://8.8.8.8/recipe' }) }));
    assert.equal(result.status, 400);
  } finally { globalThis.fetch = previous; }
});
