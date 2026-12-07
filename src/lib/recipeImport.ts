import { strFromU8, unzipSync } from 'fflate';
import { newId } from './format';
import { recognizeTicketImage } from './ocr';
import { isCompleteRecipe } from './recipeLibrary';
import { parseRecipeText, recipeTextChunks } from './recipeText';
import type { ImportedRecipe } from '../types';
import { getCurrentSession } from './supabaseClient';

export interface RecipeDocument { text: string; title: string; format: ImportedRecipe['sourceFormat']; url?: string }
export interface RecipeImportJob { id: string; document: RecipeDocument; next: number; failures: number[]; incomplete: ImportedRecipe[]; extracted?: ImportedRecipe[]; added: string[]; status: string }
export const htmlRecipeText = (html: string) => {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  doc.querySelectorAll('script,style,nav,svg').forEach((node) => node.remove());
  doc.querySelectorAll('p,div,li,h1,h2,h3,h4,br,section,article').forEach((node) => node.append('\n'));
  return doc.body.textContent ?? '';
};
export async function readRecipeFile(file: File, progress: (message: string) => void): Promise<RecipeDocument> {
  if (file.size > 25 * 1024 * 1024) throw new Error('Le fichier dépasse 25 Mo. Sépare le livre en plusieurs fichiers.');
  const name = file.name.toLowerCase();
  let text = '';
  let format: ImportedRecipe['sourceFormat'] = 'texte';
  if (name.endsWith('.pdf')) {
    format = 'pdf';
    const pdfjs = await import('pdfjs-dist');
    pdfjs.GlobalWorkerOptions.workerSrc = new URL('pdfjs-dist/build/pdf.worker.min.mjs', import.meta.url).href;
    const pdf = await pdfjs.getDocument({ data: await file.arrayBuffer(), isEvalSupported: false }).promise;
    try {
      for (let number = 1; number <= pdf.numPages; number++) {
        progress(`Lecture page ${number}/${pdf.numPages}`);
        const page = await pdf.getPage(number);
        const content = await page.getTextContent();
        let pageText = content.items.map((item) => 'str' in item ? item.str + (item.hasEOL ? '\n' : ' ') : '').join('');
        if (pageText.trim().length < 40) {
          progress(`Reconnaissance du texte page ${number}/${pdf.numPages}`);
          const viewport = page.getViewport({ scale: 1.7 });
          const canvas = document.createElement('canvas');
          canvas.width = viewport.width; canvas.height = viewport.height;
          await page.render({ canvasContext: canvas.getContext('2d')!, viewport }).promise;
          const blob = await new Promise<Blob>((resolve, reject) => canvas.toBlob((result) => result ? resolve(result) : reject(new Error('Page illisible.')), 'image/png'));
          pageText = await recognizeTicketImage(new File([blob], 'page.png', { type: 'image/png' }));
          canvas.width = 0; canvas.height = 0;
        }
        text += `\n[Page ${number}]\n${pageText}\n`;
        page.cleanup();
      }
    } finally { await pdf.destroy(); }
  } else if (name.endsWith('.epub')) {
    format = 'epub';
    let expandedSize = 0;
    const files = unzipSync(new Uint8Array(await file.arrayBuffer()), { filter: (entry) => {
      if (entry.originalSize > 25 * 1024 * 1024) throw new Error('Chapitre EPUB trop volumineux.');
      expandedSize += entry.originalSize;
      if (expandedSize > 80 * 1024 * 1024) throw new Error('EPUB décompressé trop volumineux.');
      return /\.(xml|opf|html|xhtml|htm)$/i.test(entry.name);
    } });
    const container = files['META-INF/container.xml'];
    if (!container) throw new Error('EPUB invalide ou protégé. Exporte une version sans DRM.');
    const parser = new DOMParser();
    const root = parser.parseFromString(strFromU8(container), 'application/xml').getElementsByTagName('rootfile')[0]?.getAttribute('full-path');
    if (!root || !files[root]) throw new Error('Sommaire EPUB introuvable.');
    const opf = parser.parseFromString(strFromU8(files[root]), 'application/xml');
    const manifest = new Map(Array.from(opf.getElementsByTagName('item')).map((item) => [item.getAttribute('id'), item.getAttribute('href')]));
    let total = 0;
    for (const [index, ref] of Array.from(opf.getElementsByTagName('itemref')).entries()) {
      const href = manifest.get(ref.getAttribute('idref'));
      if (!href) continue;
      const path = decodeURIComponent(new URL(href, `https://epub.invalid/${root}`).pathname.slice(1));
      const bytes = files[path];
      if (!bytes) throw new Error(`Chapitre manquant : ${path}`);
      total += bytes.length;
      if (total > 80 * 1024 * 1024) throw new Error('EPUB décompressé trop volumineux.');
      text += `\n[Chapitre ${index + 1}]\n${htmlRecipeText(strFromU8(bytes))}\n`;
    }
  } else if (/\.(txt|md|html?)$/.test(name)) {
    text = await file.text();
    if (/\.html?$/.test(name)) text = htmlRecipeText(text);
  } else throw new Error('Formats acceptés : PDF, EPUB sans DRM, TXT, MD, HTML.');
  if (!text.trim()) throw new Error('Aucun texte lisible trouvé.');
  return { text, title: file.name, format };
}

export async function readRecipeUrl(url: string): Promise<RecipeDocument> {
  if (/notebooklm\.google|notebook\.google/.test(url)) throw new Error('Ce lien ouvre un notebook, pas ses recettes. Colle son contenu ou importe son export PDF/TXT.');
  const response = await fetch('/.netlify/functions/import-recipe-source', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ url }) });
  const payload = await response.json();
  if (!response.ok) throw new Error(payload.error || 'Lecture du lien impossible.');
  if (payload.file) return readRecipeFile(new File([Uint8Array.from(atob(payload.file), (char) => char.charCodeAt(0))], payload.filename), () => {} ).then((doc) => ({ ...doc, url }));
  return { text: payload.text, title: payload.title || url, format: 'web', url };
}

export async function extractRecipeBatch(document: RecipeDocument, index: number) {
  const text = recipeTextChunks(document.text)[index];
  if (text === undefined) throw new Error('Portion introuvable.');
  let recipes: ImportedRecipe[];
  let warning = '';
  try {
    const session = await getCurrentSession();
    if (!session?.access_token) throw new Error('Connexion requise pour l’analyse IA.');
    const response = await fetch('/.netlify/functions/normalize-recipe', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session.access_token}` }, body: JSON.stringify({ text }) , signal: AbortSignal.timeout(50000) });
    const payload = await response.json();
    if (!response.ok || !Array.isArray(payload.recipes)) throw new Error(payload.error || 'Réponse IA invalide.');
    recipes = payload.recipes;
  } catch (error) {
    recipes = parseRecipeText(text);
    if (!recipes.length) throw new Error(error instanceof Error ? error.message : 'Extraction impossible.');
    warning = 'Lecture locale utilisée ; la traduction IA reste indisponible. Cette portion peut être relancée.';
  }
  const mapped = recipes.map((recipe) => ({ ...recipe, id: newId('recipe'), tags: recipe.tags ?? [], sourceFormat: document.format, sourceTitle: document.title, sourceUrl: document.url, sources: [{ title: document.title, url: document.url, locator: recipe.sourceTitle || `Portion ${index + 1}` }], addedAt: new Date().toISOString() }));
    return { recipes: mapped.filter(isCompleteRecipe), incomplete: mapped.filter((recipe) => !isCompleteRecipe(recipe)), warning };
}
