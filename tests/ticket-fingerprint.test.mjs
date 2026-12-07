import test from 'node:test';
import assert from 'node:assert/strict';
import { webcrypto } from 'node:crypto';
import { build } from 'esbuild';

const { outputFiles } = await build({ entryPoints: ['src/lib/ticketFingerprint.ts'], bundle: true, write: false, format: 'esm', platform: 'node' });
const { ticketFileFingerprint, ticketAlreadyImported } = await import(`data:text/javascript;base64,${Buffer.from(outputFiles[0].text).toString('base64')}`);

test('empreinte stable, photo différente non bloquée, historique ancien compatible', async () => {
  if (!globalThis.crypto) Object.defineProperty(globalThis, 'crypto', { value: webcrypto, configurable: true });
  const one = await ticketFileFingerprint(new Blob(['photo 1']));
  const same = await ticketFileFingerprint(new Blob(['photo 1']));
  const another = await ticketFileFingerprint(new Blob(['photo 2']));
  assert.equal(one, same);
  assert.equal(one.length, 64);
  const history = [{ ticketFingerprint: one }, {}];
  assert.equal(ticketAlreadyImported(same, history), true);
  assert.equal(ticketAlreadyImported(another, history), false);
  assert.equal(ticketAlreadyImported(undefined, history), false);
});
