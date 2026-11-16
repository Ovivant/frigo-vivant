import test from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';

const load = async (entry) => {
  const { outputFiles } = await build({ entryPoints: [entry], bundle: true, write: false, platform: 'node', format: 'esm' });
  return import(`data:text/javascript;base64,${Buffer.from(outputFiles[0].text).toString('base64')}`);
};
const { buildShoppingRun, ingredientKey, priceOptionsFor } = await load('src/lib/shoppingRun.ts');

const item = (overrides) => ({
  id: overrides.id ?? `id-${Math.random()}`,
  name: 'Article',
  category: 'Fruits & légumes',
  quantity: 1,
  unit: 'pièce',
  priority: 'moyenne',
  suggestedStore: '',
  organicRecommended: false,
  reason: '',
  purchased: false,
  createdAt: '2026-11-16T00:00:00.000Z',
  ...overrides,
});

const categories = ['Fruits & légumes', 'Frais', 'Épicerie sèche'];

test('carottes et carotte ont la même clé de regroupement', () => {
  assert.equal(ingredientKey('Carottes'), ingredientKey('carotte'));
  assert.equal(ingredientKey('Poireaux'), ingredientKey('poireau'));
  assert.equal(ingredientKey('Choux'), ingredientKey('chou'));
  assert.equal(ingredientKey('Crème fraîche'), ingredientKey('creme fraiche'));
});

test('les doublons deviennent une seule ligne avec quantités additionnées par unité', () => {
  const sections = buildShoppingRun([
    item({ id: 'a', name: 'Carottes', quantity: 500, unit: 'g' }),
    item({ id: 'b', name: 'carotte', quantity: 300, unit: 'g' }),
    item({ id: 'c', name: 'Carotte', quantity: 2, unit: 'pièce' }),
  ], categories);
  assert.equal(sections.length, 1);
  assert.equal(sections[0].lines.length, 1);
  const line = sections[0].lines[0];
  assert.deepEqual(line.ids.sort(), ['a', 'b', 'c']);
  assert.match(line.quantityLabel, /800 g/);
  assert.match(line.quantityLabel, /2 pièce/);
  assert.equal(line.name, 'carotte');
});

test('les ingrédients d un même rayon sont classés pour que les proches se suivent', () => {
  const sections = buildShoppingRun([
    item({ id: '1', name: 'Crème liquide', category: 'Frais' }),
    item({ id: '2', name: 'Beurre', category: 'Frais' }),
    item({ id: '3', name: 'Crème fraîche', category: 'Frais' }),
    item({ id: '4', name: 'Courgettes', category: 'Fruits & légumes' }),
  ], categories);
  const frais = sections.find((section) => section.category === 'Frais');
  assert.deepEqual(frais.lines.map((line) => line.name), ['Beurre', 'Crème fraîche', 'Crème liquide']);
});

test('les articles cochés passent dans la section finale et ne sont plus dans leur rayon', () => {
  const sections = buildShoppingRun([
    item({ id: 'x', name: 'Poireaux', purchased: true }),
    item({ id: 'y', name: 'Oignons' }),
  ], categories);
  assert.equal(sections[0].category, 'Fruits & légumes');
  assert.deepEqual(sections[0].lines.map((line) => line.name), ['Oignons']);
  assert.equal(sections[1].category, 'Dans le panier');
  assert.equal(sections[1].lines[0].purchased, true);
});

test('une ligne fusionnée n est cochée que si tous ses articles le sont', () => {
  const sections = buildShoppingRun([
    item({ id: 'p', name: 'Poireau', purchased: true }),
    item({ id: 'q', name: 'poireaux', purchased: false }),
  ], categories);
  assert.equal(sections[0].category, 'Fruits & légumes');
  assert.equal(sections[0].lines[0].purchased, false);
});

test('les prix connus sont listés par magasin, le moins cher en premier, dernier relevé gardé', () => {
  const record = (overrides) => ({
    id: Math.random().toString(),
    productName: 'Poireaux',
    store: 'Carrefour',
    price: 2,
    quantity: 1,
    unit: 'kg',
    pricePerUnit: 2,
    purchaseDate: '2026-10-01',
    isOrganic: false,
    isLocal: false,
    source: 'ticket',
    ...overrides,
  });
  const options = priceOptionsFor('poireau', [
    record({ store: 'Carrefour', pricePerUnit: 2.5, purchaseDate: '2026-09-01' }),
    record({ store: 'Carrefour', pricePerUnit: 3, purchaseDate: '2026-10-05' }),
    record({ store: 'Lidl', pricePerUnit: 1.8, purchaseDate: '2026-10-02' }),
    record({ store: 'Biocoop', productName: 'Carottes', pricePerUnit: 0.5 }),
  ]);
  assert.deepEqual(options.map((option) => [option.store, option.pricePerUnit]), [['Lidl', 1.8], ['Carrefour', 3]]);
});
