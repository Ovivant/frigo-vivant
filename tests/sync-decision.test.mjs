import test from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';

const { outputFiles } = await build({ entryPoints: ['src/lib/syncDecision.ts'], bundle: true, write: false, platform: 'node', format: 'esm' });
const { decideSync } = await import(`data:text/javascript;base64,${Buffer.from(outputFiles[0].text).toString('base64')}`);
const base = { userId: 'u1', localRevision: 'local-1', remoteRevision: 'remote-1' };

test('première installation charge le cloud, première sauvegarde crée une entrée', () => {
  assert.equal(decideSync('demo', 'remote-1', false, 'u1', null), 'load');
  assert.equal(decideSync('local-1', null, true, 'u1', null), 'create');
});
test('première rencontre de deux copies indépendantes ne les écrase pas', () => {
  assert.equal(decideSync('local-1', 'remote-1', true, 'u1', null), 'conflict');
  assert.equal(decideSync('local-1', 'remote-1', true, 'u2', base), 'conflict');
});
test('les changements simultanés ou hors ligne sont distingués', () => {
  assert.equal(decideSync('local-1', 'remote-1', true, 'u1', base), 'unchanged');
  assert.equal(decideSync('local-2', 'remote-1', true, 'u1', base), 'upload');
  assert.equal(decideSync('local-1', 'remote-2', true, 'u1', base), 'load');
  assert.equal(decideSync('local-2', 'remote-2', true, 'u1', base), 'conflict');
});

test('une sauvegarde distante disparue ne doit pas être recréée automatiquement', () => {
  assert.equal(decideSync('local-2', null, true, 'u1', base), 'conflict');
});
