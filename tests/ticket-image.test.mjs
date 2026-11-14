import test from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';

const { outputFiles } = await build({ entryPoints: ['netlify/functions/analyze-ticket-image.ts'], bundle: true, write: false, format: 'esm', platform: 'node' });
const { default: handler } = await import(`data:text/javascript;base64,${Buffer.from(outputFiles[0].text).toString('base64')}`);
const vars = ['SUPABASE_URL', 'SUPABASE_ANON_KEY', 'AI_ALLOWED_USER_ID', 'OPENROUTER_API_KEY', 'OPENROUTER_VISION_MODEL'];

test('fonction photo fermée sans configuration ni session, et refuse un autre utilisateur', async () => {
  const original = Object.fromEntries(vars.map((key) => [key, process.env[key]]));
  const oldFetch = globalThis.fetch;
  try {
    vars.forEach((key) => { delete process.env[key]; });
    const req = () => new Request('https://example.com', { method: 'POST', body: '{}' });
    assert.equal((await handler(req())).status, 503);
    Object.assign(process.env, { SUPABASE_URL: 'https://test.example', SUPABASE_ANON_KEY: 'anon', AI_ALLOWED_USER_ID: 'owner', OPENROUTER_API_KEY: 'secret', OPENROUTER_VISION_MODEL: 'model' });
    assert.equal((await handler(req())).status, 401);
    globalThis.fetch = async () => new Response(JSON.stringify({ id: 'other' }), { status: 200 });
    assert.equal((await handler(new Request('https://example.com', { method: 'POST', headers: { authorization: 'Bearer token' }, body: '{}' }))).status, 403);
    let calls = 0;
    globalThis.fetch = async () => {
      calls += 1;
      return calls === 1 ? new Response(JSON.stringify({ id: 'owner' })) : new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify({ items: [{ name: 'Riz', quantity: 2, unit: 'kg' }, { name: 42 }] }) } }] }));
    };
    const valid = await handler(new Request('https://example.com', { method: 'POST', headers: { authorization: 'Bearer token' }, body: JSON.stringify({ image: 'data:image/jpeg;base64,YQ==' }) }));
    assert.equal(valid.status, 200);
    assert.equal((await valid.json()).items.length, 1);
    assert.equal(calls, 2);
    calls = 0;
    globalThis.fetch = async () => {
      calls += 1;
      return calls === 1 ? Response.json({ id: 'owner' }) : Response.json({ choices: [{ message: { content: JSON.stringify({ text: 'Soupe\nIngrédients\n[illisible]' }) } }] });
    };
    const recipe = await handler(new Request('https://example.com', { method: 'POST', headers: { authorization: 'Bearer token' }, body: JSON.stringify({ image: 'data:image/jpeg;base64,YQ==', kind: 'recipe' }) }));
    assert.equal(recipe.status, 200);
    assert.match((await recipe.json()).text, /\[illisible\]/);
  } finally {
    globalThis.fetch = oldFetch;
    for (const [key, value] of Object.entries(original)) { if (value === undefined) delete process.env[key]; else process.env[key] = value; }
  }
});
