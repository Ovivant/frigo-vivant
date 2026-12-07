import test from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';

const load = async (entry) => {
  const { outputFiles } = await build({ entryPoints: [entry], bundle: true, write: false, platform: 'node', format: 'esm' });
  return import(`data:text/javascript;base64,${Buffer.from(outputFiles[0].text).toString('base64')}`);
};

const { createDefaultData } = await load('src/data/defaultData.ts');
const { foodHealthCue, isBlockedFoodName, describeProfileFilters, isWarningCue } = await load('src/lib/health.ts');

test('un premier lancement ne contient aucune donnée personnelle', () => {
  const data = createDefaultData();
  assert.equal(data.onboardingCompleted, false);
  assert.equal(data.profile.name, '');
  assert.deepEqual(data.profile.forbiddenFoods, []);
  assert.deepEqual(data.profile.allergies, []);
  assert.deepEqual(data.profile.limitedFoods, []);
  assert.deepEqual(data.profile.favoriteStores, []);
  assert.equal(data.profile.location, undefined);
  assert.deepEqual(data.stores, []);
  assert.deepEqual(data.foods, []);
  assert.deepEqual(data.shoppingItems, []);
});

test('les repères santé viennent du profil, pas de règles codées en dur', () => {
  const profile = createDefaultData().profile;
  const food = { name: 'Jambon blanc', category: 'Protéines', expirationDate: '2999-01-01' };
  assert.equal(isWarningCue(foodHealthCue(food, profile)), false);
  const withRules = { ...profile, forbiddenFoods: ['jambon'], allergies: ['arachide'] };
  assert.equal(foodHealthCue(food, withRules), 'Non adapté : contient jambon');
  assert.equal(foodHealthCue({ ...food, name: 'Beurre de cacahuète' }, withRules), 'Allergie : contient arachide');
  assert.ok(isBlockedFoodName('Cacahuètes grillées', withRules));
  assert.match(describeProfileFilters(withRules), /arachide, jambon/);
});
