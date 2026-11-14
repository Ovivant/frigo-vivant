import test from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';

test('les deux fonctions IA refusent les requêtes anonymes et les autres comptes', async () => {
  const envNames = ['SUPABASE_URL', 'SUPABASE_ANON_KEY', 'SUPABASE_PUBLISHABLE_KEY', 'AI_ALLOWED_USER_ID'];
  const previous = Object.fromEntries(envNames.map((key) => [key, process.env[key]]));
  const fetchOriginal = globalThis.fetch;
  try {
    Object.assign(process.env, { SUPABASE_URL: 'https://auth.invalid', SUPABASE_ANON_KEY: 'public', AI_ALLOWED_USER_ID: 'owner' });
    delete process.env.SUPABASE_PUBLISHABLE_KEY;
    let providerCalls = 0;
    globalThis.fetch = async (url) => { if (String(url).includes('/auth/v1/user')) return Response.json({ id: 'other' }); providerCalls++; throw new Error('provider called'); };
    for (const file of ['netlify/functions/analyze-ticket.ts', 'netlify/functions/normalize-recipe.ts', 'netlify/functions/sarah-draft.ts', 'netlify/functions/basil-voice.ts']) {
      const result = await build({ entryPoints: [file], bundle: true, write: false, format: 'esm', platform: 'node' });
      const { default: handler } = await import(`data:text/javascript;base64,${Buffer.from(result.outputFiles[0].text).toString('base64')}`);
      assert.equal((await handler(new Request('https://test.invalid', { method: 'POST', body: '{}' }))).status, 401);
      assert.equal((await handler(new Request('https://test.invalid', { method: 'POST', headers: { authorization: 'Bearer token' }, body: '{}' }))).status, 403);
    }
    assert.equal(providerCalls, 0);
  } finally {
    globalThis.fetch = fetchOriginal;
    for (const [key, value] of Object.entries(previous)) { if (value === undefined) delete process.env[key]; else process.env[key] = value; }
  }
});
