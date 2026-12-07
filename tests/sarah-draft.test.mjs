import test from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';

test('Sarah présente les quantités inconnues sans les inventer', async () => {
  const { outputFiles } = await build({ entryPoints: ['netlify/functions/sarah-draft.ts'], bundle: true, write: false, format: 'esm', platform: 'node' });
  const { default: handler } = await import(`data:text/javascript;base64,${Buffer.from(outputFiles[0].text).toString('base64')}`);
  const names = ['SUPABASE_URL', 'SUPABASE_ANON_KEY', 'SUPABASE_PUBLISHABLE_KEY', 'AI_ALLOWED_USER_ID', 'OPENROUTER_API_KEY', 'OPENROUTER_MODEL'];
  const previous = Object.fromEntries(names.map((key) => [key, process.env[key]]));
  const oldFetch = globalThis.fetch;
  try {
    Object.assign(process.env, { SUPABASE_URL: 'https://auth.invalid', SUPABASE_ANON_KEY: 'test', AI_ALLOWED_USER_ID: 'owner', OPENROUTER_API_KEY: 'test', OPENROUTER_MODEL: 'test' });
    globalThis.fetch = async (url) => String(url).includes('/auth/v1/user') ? Response.json({ id: 'owner' }) : Response.json({ choices: [{ message: { content: JSON.stringify({ items: [{ name: 'Pommes', quantity: null, unit: null }, { name: 'Riz', quantity: 2, unit: 'kg' }] }) } }] });
    const result = await handler(new Request('https://test.invalid', { method: 'POST', headers: { authorization: 'Bearer test' }, body: JSON.stringify({ kind: 'stock', text: 'pommes et deux kilos de riz' }) }));
    assert.equal(result.status, 200);
    assert.deepEqual((await result.json()).items, [{ name: 'Pommes', quantity: null, unit: '' }, { name: 'Riz', quantity: 2, unit: 'kg' }]);
  } finally {
    globalThis.fetch = oldFetch;
    for (const [key, value] of Object.entries(previous)) { if (value === undefined) delete process.env[key]; else process.env[key] = value; }
  }
});
