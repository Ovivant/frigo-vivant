import test from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';

const { outputFiles } = await build({ entryPoints: ['src/lib/ticketMatching.ts'], bundle: true, write: false, format: 'esm', platform: 'node' });
const { suggestTicketMatches, applyTicketMatches, quantityCoversShopping } = await import(`data:text/javascript;base64,${Buffer.from(outputFiles[0].text).toString('base64')}`);
const line = { id: 't1', name: 'Oignon', quantity: 500, unit: 'g' };
const shopping = [{ id: 's1', name: 'oignon', quantity: 0.5, unit: 'kg', purchased: false }, { id: 's2', name: 'riz', quantity: 1, unit: 'kg', purchased: false }];

test('rapprochement exact uniquement et achat validé si quantité suffisante', () => {
  const matches = suggestTicketMatches([line], shopping);
  assert.deepEqual(matches, { t1: 's1' });
  assert.equal(quantityCoversShopping(line, shopping[0]), true);
  assert.deepEqual(applyTicketMatches(shopping, [line], matches).map((item) => item.id), ['s2']);
});

test('quantité partielle et unités incompatibles ne cochent pas la liste', () => {
  assert.equal(applyTicketMatches(shopping, [{ ...line, quantity: 400 }], { t1: 's1' })[0].purchased, false);
  assert.equal(applyTicketMatches(shopping, [{ ...line, unit: 'pièce' }], { t1: 's1' })[0].purchased, false);
  assert.equal(applyTicketMatches(shopping, [], { t1: 's1' })[0].purchased, false);
});

test('noms ambigus et substitutions ne sont pas proposés automatiquement', () => {
  assert.deepEqual(suggestTicketMatches([line], [...shopping, { ...shopping[0], id: 's3' }]), {});
  assert.deepEqual(suggestTicketMatches([{ ...line, name: 'oignon rouge' }], shopping), {});
});
