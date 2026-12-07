import test from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';

const load = async (entry) => {
  const { outputFiles } = await build({ entryPoints: [entry], bundle: true, write: false, platform: 'node', format: 'esm', loader: { '.json': 'json' } });
  return import(`data:text/javascript;base64,${Buffer.from(outputFiles[0].text).toString('base64')}`);
};
const { parseSarahCommand, applySarahActions, sanitizeActions, bestRecipeMatch } = await load('src/lib/sarahActions.ts');
const { createDefaultData } = await load('src/data/defaultData.ts');

const now = new Date(2026, 10, 14, 15, 0); // samedi 14 novembre 2026
const makeFood = (item) => ({ id: `f-${item.name}`, name: item.name, quantity: item.quantity ?? 1, unit: item.unit || 'pièce', category: 'Autre', storageLocationId: 'frigo', expirationDate: '2099-01-01', dateType: 'DLC', addedAt: '', isOrganic: false, isLocal: false, store: '', status: 'fermé', owner: 'moi', notes: '' });
const base = () => ({ ...createDefaultData(), foods: [], shoppingItems: [], mealPlan: [], importedRecipes: [] });

test('« j’ai acheté 2 poireaux et du comté » ajoute au stock', () => {
  assert.deepEqual(parseSarahCommand('J’ai acheté 2 poireaux et du comté', now), [
    { type: 'add_stock', items: [{ name: 'poireaux', quantity: 2, unit: '' }, { name: 'comté', quantity: null, unit: '' }] },
  ]);
});

test('quantités en mots et unités', () => {
  assert.deepEqual(parseSarahCommand('j’ai pris deux kilos de pommes de terre, 500 g de riz', now)[0].items, [
    { name: 'pommes de terre', quantity: 2, unit: 'kg' }, { name: 'riz', quantity: 500, unit: 'g' },
  ]);
});

test('courses, consommation et « il n’y a plus »', () => {
  assert.deepEqual(parseSarahCommand('Ajoute du lait et des œufs aux courses', now), [{ type: 'add_shopping', items: [{ name: 'lait', quantity: null, unit: '' }, { name: 'œufs', quantity: null, unit: '' }] }]);
  assert.equal(parseSarahCommand('j’ai fini les yaourts', now)[0].type, 'consume_stock');
  assert.deepEqual(parseSarahCommand('il n’y a plus de beurre', now).map((action) => action.type), ['consume_stock', 'add_shopping']);
  assert.equal(parseSarahCommand("il n'y a plus de lait", now)[0].items[0].name, 'lait', 'un nom qui commence par « la » reste entier');
  assert.equal(parseSarahCommand('j’ai acheté de la laitue et l’ail', now)[0].items.map((item) => item.name).join(','), 'laitue,ail');
});

test('planifier et annuler un repas', () => {
  assert.deepEqual(parseSarahCommand('Prévois un curry de lentilles demain soir', now), [{ type: 'plan_meal', recipe: 'curry de lentilles', date: '2026-11-15', slot: 'dîner' }]);
  assert.deepEqual(parseSarahCommand('annule le dîner de ce soir', now), [{ type: 'cancel_meal', date: '2026-11-14', slot: 'dîner' }]);
  assert.equal(parseSarahCommand('prévois des pâtes lundi midi', now)[0].date, '2026-11-16');
});

test('une question n’est pas une commande', () => {
  assert.equal(parseSarahCommand('Que dois-je préparer ce soir ?', now), null);
});

test('appliquer : stock, consommation partielle, courses cochées, planning', () => {
  let data = { ...base(), shoppingItems: [{ id: 's1', name: 'Poireaux', category: 'Fruits & légumes', quantity: 2, unit: 'pièce', priority: 'moyenne', suggestedStore: '', organicRecommended: false, reason: '', purchased: false, createdAt: '' }] };
  const recipes = [{ id: 'r1', title: 'Curry de lentilles corail', ingredients: [{ name: 'lentilles corail', quantity: 200, unit: 'g' }], steps: ['Cuire.'], tags: ['plat'], addedAt: '' }];
  data = { ...data, importedRecipes: recipes };
  let result = applySarahActions(data, [{ type: 'add_stock', items: [{ name: 'poireaux', quantity: 2 }, { name: 'riz', quantity: 1, unit: 'kg' }] }], { recipes, makeFood, now });
  assert.equal(result.data.foods.length, 2);
  assert.equal(result.data.shoppingItems.find((item) => item.id === 's1').purchased, true, 'acheté = coché');
  result = applySarahActions(result.data, [{ type: 'consume_stock', items: [{ name: 'riz', quantity: 300, unit: 'g' }] }], { recipes, makeFood, now });
  assert.equal(result.data.foods.find((food) => food.name === 'riz').quantity, 0.7);
  assert.match(result.summary, /reste 0.7 kg/);
  result = applySarahActions(result.data, [{ type: 'plan_meal', recipe: 'curry de lentilles', date: '2026-11-15', slot: 'dîner' }], { recipes, makeFood, now });
  assert.equal(result.data.mealPlan[0].recipeId, 'r1');
  assert.match(result.summary, /Prévu demain soir : Curry de lentilles corail/);
  assert.ok(result.data.shoppingItems.some((item) => item.source === 'recette' && /lentilles/.test(item.name)), 'les courses suivent le planning');
});

test('les actions de l’IA sont filtrées', () => {
  assert.deepEqual(sanitizeActions([
    { type: 'drop_database' },
    { type: 'add_stock', items: [{ name: ' Pommes ', quantity: -3 }, { name: '' }] },
    { type: 'plan_meal', recipe: 'Soupe', date: 'demain', slot: 'dîner' },
  ]), [{ type: 'add_stock', items: [{ name: 'Pommes', quantity: null, unit: '' }] }]);
});

test('correspondance de recette tolérante mais pas hasardeuse', () => {
  const recipes = [{ title: 'Velouté de châtaignes' }, { title: 'Curry de pois chiches' }];
  assert.equal(bestRecipeMatch('curry pois chiches', recipes)?.title, 'Curry de pois chiches');
  assert.equal(bestRecipeMatch('lasagnes', recipes), undefined);
});
