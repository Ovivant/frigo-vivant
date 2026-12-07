import test from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';

const { outputFiles } = await build({ entryPoints: ['src/lib/itemSync.ts'], bundle: true, write: false, platform: 'node', format: 'esm' });
const { mergeItems, hashValue, snapshotBase, canonicalJson } = await import(`data:text/javascript;base64,${Buffer.from(outputFiles[0].text).toString('base64')}`);

const food = (id, quantity) => ({ id, name: `Aliment ${id}`, quantity });

test('sans modification, rien à envoyer ni à reprendre', () => {
  const items = [food('a', 1), food('b', 2)];
  const result = mergeItems(items, items.map((item) => ({ ...item })), snapshotBase(items));
  assert.deepEqual(result.upserts, []);
  assert.deepEqual(result.deletes, []);
  assert.equal(result.pulled, false);
});

test('modification locale seule : seul cet élément est envoyé', () => {
  const base = snapshotBase([food('a', 1), food('b', 2)]);
  const result = mergeItems([food('a', 5), food('b', 2)], [food('a', 1), food('b', 2)], base);
  assert.deepEqual(result.upserts.map((item) => item.id), ['a']);
  assert.equal(result.pulled, false);
});

test('modification distante seule : on reprend la version distante', () => {
  const base = snapshotBase([food('a', 1)]);
  const result = mergeItems([food('a', 1)], [food('a', 7)], base);
  assert.deepEqual(result.items, [food('a', 7)]);
  assert.deepEqual(result.upserts, []);
  assert.equal(result.pulled, true);
});

test('modifications simultanées du même élément : la version de ce téléphone gagne, les autres éléments sont intacts', () => {
  const base = snapshotBase([food('a', 1), food('b', 1)]);
  const result = mergeItems([food('a', 3), food('b', 1)], [food('a', 9), food('b', 4)], base);
  assert.deepEqual(result.items, [food('a', 3), food('b', 4)]);
  assert.deepEqual(result.upserts.map((item) => item.id), ['a']);
  assert.equal(result.pulled, true);
});

test('nouveaux éléments des deux côtés : chacun est conservé', () => {
  const result = mergeItems([food('local', 1)], [food('distant', 2)], {});
  assert.deepEqual(result.items.map((item) => item.id), ['local', 'distant']);
  assert.deepEqual(result.upserts.map((item) => item.id), ['local']);
  assert.equal(result.pulled, true);
});

test('supprimé à distance, pas modifié ici : on le retire ici', () => {
  const base = snapshotBase([food('a', 1), food('b', 1)]);
  const result = mergeItems([food('a', 1), food('b', 1)], [food('a', 1)], base);
  assert.deepEqual(result.items.map((item) => item.id), ['a']);
  assert.equal(result.pulled, true);
});

test('supprimé ici, pas modifié à distance : on le supprime à distance', () => {
  const base = snapshotBase([food('a', 1), food('b', 1)]);
  const result = mergeItems([food('a', 1)], [food('a', 1), food('b', 1)], base);
  assert.deepEqual(result.deletes, ['b']);
  assert.deepEqual(result.items.map((item) => item.id), ['a']);
});

test('supprimé ici pendant qu’il était modifié à distance : la modification distante survit', () => {
  const base = snapshotBase([food('a', 1)]);
  const result = mergeItems([], [food('a', 8)], base);
  assert.deepEqual(result.items, [food('a', 8)]);
  assert.deepEqual(result.deletes, []);
});

test('modifié ici pendant qu’il était supprimé à distance : on le garde', () => {
  const base = snapshotBase([food('a', 1)]);
  const result = mergeItems([food('a', 4)], [], base);
  assert.deepEqual(result.items, [food('a', 4)]);
  assert.deepEqual(result.upserts.map((item) => item.id), ['a']);
});

test('une deuxième fusion avec la base obtenue ne renvoie rien : la synchro converge', () => {
  const first = mergeItems([food('a', 3)], [food('a', 1), food('c', 2)], snapshotBase([food('a', 1)]));
  const second = mergeItems(first.items, [food('a', 3), food('c', 2)], first.base);
  assert.deepEqual(second.upserts, []);
  assert.deepEqual(second.deletes, []);
  assert.equal(second.pulled, false);
});

test('l’empreinte ne dépend ni de l’ordre des clés ni des champs absents', () => {
  assert.equal(hashValue({ a: 1, b: { c: 2, d: 3 } }), hashValue({ b: { d: 3, c: 2 }, a: 1 }));
  assert.equal(hashValue({ a: 1, skipped: undefined }), hashValue({ a: 1 }));
  assert.notEqual(hashValue({ a: 1 }), hashValue({ a: 2 }));
  assert.equal(canonicalJson({ z: 1, a: [{ y: 2, x: 1 }] }), '{"a":[{"x":1,"y":2}],"z":1}');
});
