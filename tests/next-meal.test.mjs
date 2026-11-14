import test from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';

const load = async (entry) => {
  const { outputFiles } = await build({ entryPoints: [entry], bundle: true, write: false, platform: 'node', format: 'esm', loader: { '.json': 'json' } });
  return import(`data:text/javascript;base64,${Buffer.from(outputFiles[0].text).toString('base64')}`);
};
const { upcomingSlots, upcomingMeals, rankRecipesForSlot, prepAheadTasks, missingForPlanned, localIsoDate } = await load('src/lib/nextMeal.ts');
const { defaultProfile, defaultStorageLocations } = await load('src/data/defaultData.ts');

const memory = { likedIngredients: {}, dislikedIngredients: {}, likedMealStyles: {}, dislikedMealStyles: {}, recentlyCookedTitles: [] };
const profile = { ...defaultProfile, forbiddenFoods: [], limitedFoods: [] };
const inDays = (now, days) => { const d = new Date(now); d.setDate(d.getDate() + days); return localIsoDate(d); };
const food = (id, name, quantity, unit, extra = {}) => ({ id, name, quantity, unit, category: 'Autre', storageLocationId: 'frigo', expirationDate: '2099-01-01', dateType: 'DLC', addedAt: '', isOrganic: false, isLocal: false, store: '', status: 'fermé', owner: 'moi', notes: '', ...extra });
const recipe = (id, title, ingredients, steps = ['Cuire.'], tags = ['plat'], extra = {}) => ({ id, title, ingredients, steps, tags, addedAt: '', baseServings: 2, ...extra });

const curry = recipe('r-curry', 'Curry de pois chiches', [{ name: 'pois chiches secs', quantity: 200, unit: 'g' }, { name: 'riz', quantity: 150, unit: 'g' }, { name: 'oignon', quantity: 1, unit: 'pièce' }, { name: 'sel' }]);
const poulet = recipe('r-poulet', 'Poulet au riz', [{ name: 'poulet', quantity: 300, unit: 'g' }, { name: 'riz', quantity: 150, unit: 'g' }, { name: 'oignon', quantity: 1, unit: 'pièce' }], ['Faire mariner le poulet 2 h au frais.', 'Cuire.']);
const tarte = recipe('r-tarte', 'Tarte aux pommes', [{ name: 'pommes', quantity: 4, unit: 'pièce' }], ['Cuire.'], ['dessert']);

test('à 15 h, le prochain repas est « Ce soir », puis demain midi et demain soir', () => {
  const now = new Date(2026, 10, 14, 15, 0);
  const slots = upcomingSlots(profile, now, 3);
  assert.deepEqual(slots.map((slot) => slot.label), ['Ce soir', 'Demain midi', 'Demain soir']);
  assert.equal(slots[0].slot, 'dîner');
});

test('tard le soir, le dîner du jour est passé', () => {
  const now = new Date(2026, 10, 14, 23, 0);
  assert.equal(upcomingSlots(profile, now, 1)[0].label, 'Demain midi');
});

test('un repas planifié passe avant toute suggestion', () => {
  const now = new Date(2026, 10, 14, 15, 0);
  const plan = [{ id: 'm1', mealType: 'dîner', title: 'Poulet au riz', plannedFor: localIsoDate(now), foodItemIds: [], notes: '', recipeId: 'r-poulet', servings: 2 }];
  const meals = upcomingMeals({ recipes: [curry, poulet, tarte], foods: [], profile, memory, now, mealPlan: plan }, 3);
  assert.equal(meals[0].kind, 'planned');
  assert.equal(meals[0].title, 'Poulet au riz');
  assert.ok(meals.slice(1).every((meal) => meal.recipe?.id !== 'r-poulet'), 'pas de doublon');
});

test('la suggestion préfère ce qui est en stock et ce qui expire, jamais un dessert pour le dîner', () => {
  const now = new Date(2026, 10, 14, 15, 0);
  const foods = [food('f1', 'Poulet', 400, 'g', { expirationDate: inDays(now, 1) }), food('f2', 'Riz', 1, 'kg'), food('f3', 'Oignon', 3, 'pièce')];
  const [target] = upcomingSlots(profile, now, 1);
  const ranked = rankRecipesForSlot(target, { recipes: [curry, poulet, tarte], foods, profile, memory, now });
  assert.equal(ranked[0].title, 'Poulet au riz');
  assert.match(ranked[0].reason, /utiliser vite : poulet/);
  assert.ok(!ranked.some((pick) => pick.title === 'Tarte aux pommes'));
});

test('les tâches d’avance couvrent trempage, décongélation, marinade et base commune', () => {
  const now = new Date(2026, 10, 14, 15, 0);
  const plan = [
    { id: 'm1', mealType: 'dîner', title: 'Curry de pois chiches', plannedFor: localIsoDate(now), foodItemIds: [], notes: '', recipeId: 'r-curry' },
    { id: 'm2', mealType: 'déjeuner', title: 'Poulet au riz', plannedFor: inDays(now, 1), foodItemIds: [], notes: '', recipeId: 'r-poulet' },
  ];
  const foods = [food('f1', 'Poulet', 400, 'g', { storageLocationId: 'congelateur', dateType: 'congélation' })];
  const meals = upcomingMeals({ recipes: [curry, poulet], foods, profile, memory, now, mealPlan: plan }, 2);
  const tasks = prepAheadTasks(meals, foods, defaultStorageLocations, now);
  const text = tasks.map((task) => task.text).join('\n');
  assert.match(text, /tremper pois chiches/);
  assert.match(text, /Sors poulet du congélateur/);
  assert.match(text, /mariner/);
  assert.match(text, /Cuis le riz en une seule fois/);
  assert.match(text, /émince l’oignon/);
});

test('les courses utiles ne listent que le manquant des repas prévus, sans le sel', () => {
  const now = new Date(2026, 10, 14, 15, 0);
  const plan = [{ id: 'm1', mealType: 'dîner', title: 'Curry de pois chiches', plannedFor: localIsoDate(now), foodItemIds: [], notes: '', recipeId: 'r-curry' }];
  const foods = [food('f2', 'Riz', 1, 'kg')];
  const meals = upcomingMeals({ recipes: [curry], foods, profile, memory, now, mealPlan: plan }, 1);
  const names = missingForPlanned(meals, [curry], foods).map((need) => need.name);
  assert.deepEqual(names.sort(), ['oignon', 'pois chiches secs']);
});
