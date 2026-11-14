import test from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';

const { outputFiles } = await build({ entryPoints: ['src/lib/cookingVoice.ts'], bundle: true, write: false, platform: 'node', format: 'esm' });
const { stepDurationMinutes, parseCookingCommand, defaultConsumptions, ingredientAnswer } = await import(`data:text/javascript;base64,${Buffer.from(outputFiles[0].text).toString('base64')}`);

test('durées lues dans les étapes', () => {
  assert.equal(stepDurationMinutes('Laisser cuire 10 minutes à feu doux.'), 10);
  assert.equal(stepDurationMinutes('Enfourner pour 1 h 30.'), 90);
  assert.equal(stepDurationMinutes('Cuire 8 à 10 min.'), 10);
  assert.equal(stepDurationMinutes('Laisser reposer vingt minutes'), 20);
  assert.equal(stepDurationMinutes('Mélanger.'), null);
});

test('commandes mains libres', () => {
  assert.deepEqual(parseCookingCommand('Suivant'), { type: 'next' });
  assert.deepEqual(parseCookingCommand("c'est fait"), { type: 'next' });
  assert.deepEqual(parseCookingCommand('reviens en arrière'), { type: 'previous' });
  assert.deepEqual(parseCookingCommand('répète'), { type: 'repeat' });
  assert.deepEqual(parseCookingCommand('étape 3'), { type: 'goto', step: 3 });
  assert.deepEqual(parseCookingCommand('lance un minuteur de 12 minutes'), { type: 'timer', minutes: 12 });
  assert.deepEqual(parseCookingCommand('minuteur'), { type: 'timer', minutes: null });
  assert.deepEqual(parseCookingCommand('combien de temps reste-t-il au minuteur'), { type: 'timer_left' });
  assert.deepEqual(parseCookingCommand('combien de farine ?'), { type: 'how_much', ingredient: 'farine' });
  assert.deepEqual(parseCookingCommand("combien d'huile il faut"), { type: 'how_much', ingredient: 'huile' });
  assert.equal(parseCookingCommand('je me demande si mon chat a faim'), null);
});

test('quantités consommées pré-remplies et ajustées aux portions', () => {
  const recipe = { id: 'r', title: 'Riz', baseServings: 2, ingredients: [{ name: 'riz', quantity: 150, unit: 'g' }, { name: 'oignon', quantity: 1, unit: 'pièce' }], steps: [], tags: [], addedAt: '' };
  const foods = [{ id: 'f1', name: 'Riz basmati', quantity: 1, unit: 'kg' }, { id: 'f2', name: 'Oignon', quantity: 3, unit: 'pièce' }];
  assert.deepEqual(defaultConsumptions(recipe, 4, foods), { f1: 0.3, f2: 2 });
  assert.equal(ingredientAnswer('riz', recipe, 4), '300 g de riz.');
});
