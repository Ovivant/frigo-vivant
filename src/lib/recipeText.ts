import type { ImportedRecipe } from '../types';

export function parseRecipeText(text: string): ImportedRecipe[] {
  const lines = text.split('\n').map((line) => line.trim()).filter((line) => line && !/^\[(Page|Chapitre) \d+\]$/.test(line));
  const recipes: ImportedRecipe[] = [];
  let title = '', ingredients: ImportedRecipe['ingredients'] = [], steps: string[] = [];
  let section = '';
  const flush = () => {
    if (title && ingredients.length && steps.length) recipes.push({ id: '', title, ingredients, steps, tags: [], addedAt: '' });
    ingredients = []; steps = []; section = '';
  };
  let previous = '';
  for (const [index, raw] of lines.entries()) {
    const line = raw.replace(/^#+\s*/, '');
    if (/^ingr[ée]dients?\s*:?$/i.test(line)) {
      if (ingredients.length && steps.length) { flush(); title = previous; }
      else if (!title) title = previous;
      section = 'ingredients';
    } else if (/^(pr[ée]paration|[ée]tapes?|instructions?)\s*:?$/i.test(line)) section = 'steps';
    else if (section === 'ingredients') {
      const content = line.replace(/^[-*•]\s*/, '');
      const match = content.match(/^(\d+(?:[,.]\d+)?|½|¼|¾)\s*(kg|g|ml|cl|l|cs|cc|cuillères?|gousses?|pièces?)?\s+(?:de\s+|d['’])?(.+)$/i);
      ingredients.push(match ? { name: match[3], quantity: ({ '½': .5, '¼': .25, '¾': .75 }[match[1]] ?? Number(match[1].replace(',', '.'))), unit: match[2] } : { name: content });
    } else if (section === 'steps') {
      // A heading immediately before the next ingredient section belongs to the next recipe.
      if (!/^\d+[.)]|^[-*•]/.test(line) && /^ingr[ée]dients?\s*:?$/i.test((lines[index + 1] ?? '').replace(/^#+\s*/, ''))) { flush(); title = line; }
      else steps.push(line.replace(/^(?:\d+[.)]|[-*•])\s*/, ''));
    }
    previous = line;
  }
  flush();
  return recipes;
}

export function recipeTextChunks(text: string, limit = 16000): string[] {
  // Prefer recipe starts over arbitrary character boundaries.
  const starts = [...text.matchAll(/(?:^|\n)([^\n]+)\n\s*(?:#+\s*)?Ingr[ée]dients?\s*:?\s*\n/gi)].map((match) => match.index!);
  if (starts.length > 1) {
    const sections = [text.slice(0, starts[0]), ...starts.map((start, index) => text.slice(start, starts[index + 1] ?? text.length))].filter((part) => part.trim());
    const grouped: string[] = [];
    let group = '';
    for (const section of sections) {
      if (section.length > limit) {
        if (group) { grouped.push(group); group = ''; }
        grouped.push(...recipeTextChunks(section, limit));
      } else if ((group + section).length > limit) { grouped.push(group); group = section; }
      else group += section;
    }
    if (group) grouped.push(group);
    return grouped;
  }
  const chunks: string[] = [];
  let cursor = 0;
  while (cursor < text.length) {
    let end = Math.min(cursor + limit, text.length);
    if (end < text.length) {
      const boundary = text.lastIndexOf('\n', end);
      if (boundary > cursor + limit / 2) end = boundary;
    }
    chunks.push(text.slice(cursor, end));
    if (end === text.length) break;
    // Overlap preserves recipes spanning a batch boundary; library merge removes copies.
    cursor = Math.max(cursor + 1, end - 4000);
  }
  return chunks;
}
