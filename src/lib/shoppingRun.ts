import type { FoodCategory, ShoppingItem, StorePriceRecord } from '../types';
import { formatDecimal } from './format';

const singularWord = (word: string) => {
  if (word.length > 4 && word.endsWith('eaux')) return `${word.slice(0, -4)}eau`;
  if (word.length > 3 && word.endsWith('x')) return word.slice(0, -1);
  if (word.length > 3 && word.endsWith('s')) return word.slice(0, -1);
  return word;
};

/** Clé de regroupement : sans accents, sans casse, au singulier. « Carottes » et « carotte » donnent la même clé. */
export const ingredientKey = (name: string) =>
  name
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9 ]/g, ' ')
    .split(' ')
    .filter(Boolean)
    .map(singularWord)
    .join(' ');

export interface ShoppingRunLine {
  key: string;
  name: string;
  ids: string[];
  quantityLabel: string;
  purchased: boolean;
}

export interface ShoppingRunSection {
  category: FoodCategory | 'Dans le panier';
  lines: ShoppingRunLine[];
}

const quantityLabelFor = (items: ShoppingItem[]) => {
  const byUnit = new Map<string, number>();
  for (const item of items) {
    const unit = item.unit.trim();
    byUnit.set(unit, (byUnit.get(unit) ?? 0) + (Number.isFinite(item.quantity) ? item.quantity : 0));
  }
  return [...byUnit.entries()]
    .map(([unit, total]) => [formatDecimal(total), unit].filter(Boolean).join(' '))
    .join(' + ');
};

const displayNameFor = (items: ShoppingItem[]) =>
  items.reduce((shortest, item) => (item.name.trim().length < shortest.length ? item.name.trim() : shortest), items[0].name.trim());

/**
 * Regroupe les articles pour la vue « en course » :
 * - les doublons (même ingrédient écrit différemment) ne forment qu'une ligne, quantités additionnées par unité ;
 * - les lignes sont classées par rayon, puis par nom, pour que les ingrédients proches se suivent ;
 * - les articles déjà dans le panier passent dans une section finale.
 */
export const buildShoppingRun = (items: ShoppingItem[], categories: FoodCategory[]): ShoppingRunSection[] => {
  const groups = new Map<string, ShoppingItem[]>();
  for (const item of items) {
    const key = `${item.category}|${ingredientKey(item.name)}`;
    groups.set(key, [...(groups.get(key) ?? []), item]);
  }

  const lines = [...groups.entries()].map(([groupKey, groupItems]) => {
    const [category] = groupKey.split('|') as [FoodCategory];
    const key = ingredientKey(groupItems[0].name);
    return {
      category,
      line: {
        key,
        name: displayNameFor(groupItems),
        ids: groupItems.map((item) => item.id),
        quantityLabel: quantityLabelFor(groupItems),
        purchased: groupItems.every((item) => item.purchased),
      } satisfies ShoppingRunLine,
    };
  });

  const sections: ShoppingRunSection[] = [];
  for (const category of categories) {
    const open = lines
      .filter((entry) => entry.category === category && !entry.line.purchased)
      .map((entry) => entry.line)
      .sort((a, b) => a.key.localeCompare(b.key, 'fr'));
    if (open.length) sections.push({ category, lines: open });
  }

  const done = lines
    .filter((entry) => entry.line.purchased)
    .map((entry) => entry.line)
    .sort((a, b) => a.name.localeCompare(b.name, 'fr'));
  if (done.length) sections.push({ category: 'Dans le panier', lines: done });

  return sections;
};

export interface StorePriceOption {
  store: string;
  pricePerUnit: number;
  unit: string;
  date: string;
}

/** Dernier prix connu dans chaque magasin pour un ingrédient, du moins cher au plus cher. */
export const priceOptionsFor = (name: string, records: StorePriceRecord[]): StorePriceOption[] => {
  const key = ingredientKey(name);
  const latest = new Map<string, StorePriceOption>();
  for (const record of records) {
    const matches = ingredientKey(record.productName) === key || (record.normalizedProductName ? ingredientKey(record.normalizedProductName) === key : false);
    if (!matches || !Number.isFinite(record.pricePerUnit)) continue;
    const current = latest.get(record.store);
    if (!current || record.purchaseDate > current.date) {
      latest.set(record.store, { store: record.store, pricePerUnit: record.pricePerUnit, unit: record.unit || 'unité', date: record.purchaseDate });
    }
  }
  return [...latest.values()].sort((a, b) => a.pricePerUnit - b.pricePerUnit);
};
