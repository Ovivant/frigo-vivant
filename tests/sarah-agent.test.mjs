import test from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';

const { outputFiles } = await build({ entryPoints: ['netlify/functions/sarah-agent.ts'], bundle: true, write: false, format: 'esm', platform: 'node' });
const { default: handler } = await import(`data:text/javascript;base64,${Buffer.from(outputFiles[0].text).toString('base64')}`);
const names = ['SUPABASE_URL', 'SUPABASE_ANON_KEY', 'SUPABASE_PUBLISHABLE_KEY', 'AI_ALLOWED_USER_ID', 'OPENROUTER_API_KEY', 'OPENROUTER_MODEL'];

const withEnv = async (fakeAi, run) => {
  const previous = Object.fromEntries(names.map((key) => [key, process.env[key]]));
  const oldFetch = globalThis.fetch;
  const sent = [];
  try {
    Object.assign(process.env, { SUPABASE_URL: 'https://auth.invalid', SUPABASE_ANON_KEY: 'test', AI_ALLOWED_USER_ID: 'owner', OPENROUTER_API_KEY: 'test', OPENROUTER_MODEL: 'test' });
    globalThis.fetch = async (url, init) => {
      if (String(url).includes('/auth/v1/user')) return Response.json({ id: 'owner' });
      sent.push(JSON.parse(init.body));
      return Response.json(fakeAi);
    };
    await run(sent);
  } finally {
    globalThis.fetch = oldFetch;
    for (const [key, value] of Object.entries(previous)) { if (value === undefined) delete process.env[key]; else process.env[key] = value; }
  }
};
const ask = (message) => handler(new Request('https://test.invalid', { method: 'POST', headers: { authorization: 'Bearer test' }, body: JSON.stringify({ message, context: 'Stock : riz 1 kg', history: [] }) }));

test('Sarah renvoie les actions validées de l’outil « agir »', async () => {
  const args = JSON.stringify({ actions: [{ type: 'add_stock', items: [{ name: 'poireaux', quantity: 2 }] }, { type: 'format_disk' }] });
  await withEnv({ choices: [{ message: { content: null, tool_calls: [{ function: { name: 'agir', arguments: args } }] } }] }, async (sent) => {
    const result = await ask('j’ai acheté 2 poireaux');
    assert.equal(result.status, 200);
    assert.deepEqual((await result.json()).actions, [{ type: 'add_stock', items: [{ name: 'poireaux', quantity: 2, unit: '' }] }]);
    assert.equal(sent[0].tools[0].function.name, 'agir');
  });
});

test('Sarah répond simplement à une question', async () => {
  await withEnv({ choices: [{ message: { content: 'Tu as du riz.' } }] }, async () => {
    const body = await (await ask('qu’ai-je ?')).json();
    assert.deepEqual(body, { reply: 'Tu as du riz.', actions: [] });
  });
});

test('sans connexion, refus 401', async () => {
  const result = await handler(new Request('https://test.invalid', { method: 'POST', body: '{}' }));
  assert.ok([401, 503].includes(result.status));
});
