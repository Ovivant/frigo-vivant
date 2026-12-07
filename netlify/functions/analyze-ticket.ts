import { authorizeAiRequest } from './lib/ai-auth';

type TicketAiItem = {
  name: string;
  quantity?: number;
  unit?: string;
  purchasePrice?: number;
  pricePerUnit?: number;
  isOrganic?: boolean;
  hasGluten?: boolean;
  category?: string;
  storageHint?: string;
  store?: string;
  rawLine?: string;
};

const env = (key: string) => {
  const runtime = (globalThis as unknown as { Netlify?: { env?: { get: (name: string) => string | undefined } } }).Netlify;
  const nodeProcess = (globalThis as unknown as { process?: { env?: Record<string, string | undefined> } }).process;
  return runtime?.env?.get(key) ?? nodeProcess?.env?.[key] ?? '';
};

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json',
    },
  });

const parseJsonArray = (content: string): TicketAiItem[] => {
  const cleaned = content.replace(/```json|```/g, '').trim();
  const match = cleaned.match(/\[[\s\S]*\]/);
  if (!match) return [];

  const parsed = JSON.parse(match[0]) as unknown;
  if (!Array.isArray(parsed)) return [];

  return parsed
    .filter((item): item is TicketAiItem => Boolean(item && typeof item === 'object' && 'name' in item))
    .map((item) => ({
      ...item,
      name: String(item.name).trim(),
      unit: item.unit ? String(item.unit).trim() : undefined,
      category: item.category ? String(item.category).trim() : undefined,
      storageHint: item.storageHint ? String(item.storageHint).trim() : undefined,
      store: item.store ? String(item.store).trim() : undefined,
      rawLine: item.rawLine ? String(item.rawLine).trim() : undefined,
    }))
    .filter((item) => item.name.length > 1);
};

const buildPrompt = (text: string) => `Tu extrais les produits d'un ticket de caisse français.

Retourne uniquement un tableau JSON valide, sans markdown, avec ces champs:
name, quantity, unit, purchasePrice, pricePerUnit, isOrganic, hasGluten, category, storageHint, store, rawLine.

Règles:
- Ne crée pas de produit si la ligne est un total, une TVA, un paiement, un numéro de ticket, une adresse ou une promotion isolée.
- quantity doit être numérique. Si inconnu: 1.
- unit: kg, g, L, ml, pièce, paquet, botte, pot, bouteille ou article.
- category parmi: Fruits & légumes, Frais, Épicerie sèche, Protéines, Surgelé, Autre.
- storageHint: frigo, placards, congelateur ou fruitier.
- isOrganic true si bio ou AB.
- hasGluten true pour blé, pain, pâtes, épeautre, brioche, farine.
- purchasePrice est le prix total payé pour la ligne.
- pricePerUnit est le prix au kg/litre si visible.

Texte OCR:
${text.slice(0, 12000)}`;

const callDeepSeek = async (text: string) => {
  const apiKey = env('DEEPSEEK_API_KEY');
  if (!apiKey) return null;

  const response = await fetch('https://api.deepseek.com/chat/completions', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      model: env('DEEPSEEK_MODEL') || 'deepseek-v4-flash',
      response_format: { type: 'json_object' },
      messages: [
        { role: 'system', content: 'Tu es un extracteur JSON strict pour tickets de caisse.' },
        { role: 'user', content: `${buildPrompt(text)}\n\nRetourne {"items":[...]}` },
      ],
      temperature: 0,
    }),
  });

  if (!response.ok) throw new Error(`DeepSeek HTTP ${response.status}`);
  const payload = await response.json() as { choices?: Array<{ message?: { content?: string } }> };
  const content = payload.choices?.[0]?.message?.content ?? '';
  const parsed = JSON.parse(content) as { items?: TicketAiItem[] };
  return Array.isArray(parsed.items) ? parsed.items : parseJsonArray(content);
};

const callOpenRouter = async (text: string) => {
  const apiKey = env('OPENROUTER_API_KEY');
  if (!apiKey) return null;

  const response = await fetch('https://openrouter.ai/api/v1/chat/completions', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
      'HTTP-Referer': env('URL') || 'https://frigo-vivant.netlify.app',
      'X-OpenRouter-Title': 'Frigo Vivant',
    },
    body: JSON.stringify({
      model: env('OPENROUTER_MODEL') || 'deepseek/deepseek-chat-v3.1:free',
      messages: [
        { role: 'system', content: 'Tu es un extracteur JSON strict pour tickets de caisse.' },
        { role: 'user', content: buildPrompt(text) },
      ],
      temperature: 0,
    }),
  });

  if (!response.ok) throw new Error(`OpenRouter HTTP ${response.status}`);
  const payload = await response.json() as { choices?: Array<{ message?: { content?: string } }> };
  return parseJsonArray(payload.choices?.[0]?.message?.content ?? '');
};

export default async (request: Request) => {
  if (request.method !== 'POST') return json({ error: 'Method not allowed' }, 405);
  const denied = await authorizeAiRequest(request);
  if (denied) return denied;

  try {
    const body = await request.json() as { text?: string };
    const text = body.text?.trim();
    if (!text) return json({ error: 'Texte OCR manquant.' }, 400);

    const provider = env('TICKET_AI_PROVIDER') || 'auto';
    let items: TicketAiItem[] | null = null;
    let lastError: unknown;
    for (const candidate of (provider === 'auto' ? ['deepseek', 'openrouter'] : [provider])) {
      try {
        items = candidate === 'deepseek' ? await callDeepSeek(text) : candidate === 'openrouter' ? await callOpenRouter(text) : null;
        if (items?.length) break;
      } catch (error) { lastError = error; }
    }
    if (!items?.length && lastError) throw lastError;

    if (!items?.length) {
      return json({
        items: [],
        provider,
        message: 'Analyse IA indisponible ou aucun produit fiable détecté. Vérifie les variables DEEPSEEK_API_KEY ou OPENROUTER_API_KEY.',
      });
    }

    return json({ items, provider, message: `${items.length} produit(s) extrait(s) par IA.` });
  } catch (error) {
    return json({ error: error instanceof Error ? error.message : 'Analyse IA impossible.' }, 500);
  }
};

