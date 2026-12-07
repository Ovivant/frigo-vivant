import { execFileSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';

const archive = process.argv[2];
if (!archive) throw new Error('Indiquer le chemin du ZIP de la bibliothèque.');
const raw = execFileSync('unzip', ['-p', archive, '*/bibliotheque_frigo_vivant_complete.jsonl'], { encoding: 'utf8', maxBuffer: 4_000_000 });
const clean = (value) => String(value ?? '').replace(/\u0000/g, '').replace(/\s+/g, ' ').trim();
const rows = raw.trim().split('\n').map((line) => JSON.parse(line));
const catalog = rows.map((row) => {
  const ingredients = (row.ingredients ?? []).map((item) => {
    const text = clean(item.texte);
    const match = text.match(/^(\d+(?:[.,]\d+)?)\s*(kg|g|ml|cl|l|litres?)\s+(?:de\s+|d['’])?(.+)$/i);
    return match ? { name: match[3], quantity: Number(match[1].replace(',', '.')), unit: match[2] } : { name: text };
  }).filter((item) => item.name);
  const steps = (row.etapes ?? []).map(clean).filter(Boolean);
  const tips = (row.variantes_source ?? []).map(clean).filter(Boolean);
  return {
    id: row.id,
    title: clean(row.titre),
    ingredients,
    steps,
    tags: [clean(row.categorie)].filter(Boolean),
    notes: tips.join('\n\n') || undefined,
    baseServings: Number.isInteger(row.portions) && row.portions > 0 ? row.portions : undefined,
    prepTimeMinutes: Number.isFinite(row.temps_preparation_min) ? row.temps_preparation_min : undefined,
    extractionIncomplete: !ingredients.length || !steps.length || ['incomplet_source', 'a_verifier'].includes(row.qualite_extraction),
    dietaryHints: row.alertes_ingredients_potentielles ?? [],
    sourceFormat: 'pdf',
    sourceTitle: clean(row.source?.ouvrage),
    sources: [{ title: clean(row.source?.ouvrage), locator: clean(row.source?.localisation) }],
    addedAt: '2026-11-11T00:00:00.000Z',
  };
});
if (catalog.length !== 522 || new Set(catalog.map((row) => row.id)).size !== catalog.length || catalog.some((row) => !row.id || !row.title)) throw new Error('Catalogue invalide.');
writeFileSync(new URL('../src/data/recipeCatalog.json', import.meta.url), JSON.stringify(catalog));
