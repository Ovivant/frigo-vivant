import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, symlink } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { build } from 'esbuild';
import { JSDOM } from 'jsdom';
import { indexedDB } from 'fake-indexeddb';
import { zipSync, strToU8 } from 'fflate';

const dir = await mkdtemp(new URL('../node_modules/.recipe-tests-', import.meta.url));
await symlink(new URL('../node_modules/pdfjs-dist', import.meta.url), `${dir}/pdfjs-dist`);
await build({ entryPoints: ['src/lib/recipeImport.ts', 'src/lib/recipeImportJobs.ts'], outdir: dir, bundle: true, packages: 'external', platform: 'node', format: 'esm', logLevel: 'silent' });
const { readRecipeFile, extractRecipeBatch } = await import(pathToFileURL(`${dir}/recipeImport.js`));
const { saveRecipeImportJob, loadRecipeImportJob } = await import(pathToFileURL(`${dir}/recipeImportJobs.js`));
const dom = new JSDOM();
globalThis.DOMParser = dom.window.DOMParser;
globalThis.indexedDB = indexedDB;
after(async () => { dom.window.close(); await rm(dir, { recursive: true, force: true }); });
const chapter = (title) => `<html><body><h1>${title}</h1><h2>Ingrédients</h2><p>200 g de farine</p><h2>Préparation</h2><p>1. Mélanger la farine avec de l’eau.</p><p>2. Cuire.</p></body></html>`;
test('EPUB : ordre du spine, pas ordre des noms de fichiers', async () => {
  const bytes = zipSync(Object.fromEntries(Object.entries({
    'META-INF/container.xml': '<container><rootfiles><rootfile full-path="OEBPS/book.opf"/></rootfiles></container>',
    'OEBPS/book.opf': '<package><manifest><item id="a" href="a.xhtml"/><item id="z" href="z.xhtml"/></manifest><spine><itemref idref="z"/><itemref idref="a"/></spine></package>',
    'OEBPS/a.xhtml': chapter('Deuxième recette'),
    'OEBPS/z.xhtml': chapter('Première recette'),
  }).map(([name, value]) => [name, strToU8(value)])));
  const doc = await readRecipeFile(new File([bytes], 'livre.epub'), () => {});
  assert.ok(doc.text.indexOf('Première recette') < doc.text.indexOf('Deuxième recette'));
  assert.ok(doc.text.includes('[Chapitre 2]'));
});
test('fichier HTML et refus des formats invalides / limite de taille', async () => {
  const doc = await readRecipeFile(new File([chapter('Galettes')], 'livre.html'), () => {});
  assert.ok(doc.text.includes('Galettes\n'));
  await assert.rejects(readRecipeFile(new File(['bad'], 'photo.exe'), () => {}), /Formats acceptés/);
  await assert.rejects(readRecipeFile(new File(['bad'], 'livre.epub'), () => {}));
  await assert.rejects(readRecipeFile({ size: 26 * 1024 * 1024 }, () => {}), /25 Mo/);
});
test('PDF texte : lecture de toutes les pages avec PDF.js', async () => {
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R 5 0 R] /Count 2 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 600 800] /Resources << /Font << /F1 7 0 R >> >> /Contents 4 0 R >>',
    '',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 600 800] /Resources << /Font << /F1 7 0 R >> >> /Contents 6 0 R >>',
    '',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
  ];
  for (const [index, title] of [[3, 'Premiere recette de cuisine avec des ingredients'], [5, 'Deuxieme recette de cuisine avec la preparation']]) {
    const stream = `BT /F1 12 Tf 50 700 Td (${title}) Tj ET`;
    objects[index] = `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`;
  }
  let pdf = '%PDF-1.4\n';
  const offsets = [0];
  objects.forEach((object, index) => { offsets.push(pdf.length); pdf += `${index + 1} 0 obj\n${object}\nendobj\n`; });
  const xref = pdf.length;
  pdf += `xref\n0 8\n0000000000 65535 f \n${offsets.slice(1).map((offset) => `${String(offset).padStart(10, '0')} 00000 n \n`).join('')}trailer\n<< /Size 8 /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`;
  const doc = await readRecipeFile(new File([pdf], 'recettes.pdf'), () => {});
  assert.ok(doc.text.includes('[Page 1]'));
  assert.ok(doc.text.includes('[Page 2]'));
  assert.ok(doc.text.includes('Deuxieme recette'));
});
test('reprise IndexedDB : document, checkpoint et recettes récupérables', async () => {
  const job = { id: 'j', document: { title: 'Livre', text: 'Un document long', format: 'texte' }, next: 2, failures: [1], incomplete: [], added: ['Soupe'], status: 'Interrompu' };
  await saveRecipeImportJob('profile-test', job);
  assert.deepEqual(await loadRecipeImportJob('profile-test'), job);
  assert.equal(await loadRecipeImportJob('autre-profile'), undefined);
});
test('erreur IA : parseur local explicite, jamais de fausse recette vide', async () => {
  const previous = globalThis.fetch;
  globalThis.fetch = async () => { throw new Error('Hors ligne'); };
  try {
    const doc = { title: 'Texte', format: 'texte', text: 'Galettes\nIngrédients\n200 g de farine\nPréparation\n1. Mélanger.\n2. Cuire.' };
    const result = await extractRecipeBatch(doc, 0);
    assert.equal(result.recipes.length, 1);
    assert.ok(result.warning);
    await assert.rejects(extractRecipeBatch({ ...doc, text: 'Aucune recette dans ce texte' }, 0), /Connexion requise|Hors ligne/);
  } finally { globalThis.fetch = previous; }
});
