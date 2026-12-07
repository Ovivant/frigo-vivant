import type { FoodCategory, GroceryStore } from '../types';
import { isoInDays } from './date';
import { defaultExpirationDaysFor, inferFoodCategory, isDryPantryCategory } from './foodExpiration';
import { parseFrenchDecimal } from './format';

export interface ParsedTicketItem {
  id: string;
  rawLine: string;
  name: string;
  category: FoodCategory;
  quantity: number;
  unit: string;
  purchasePrice?: number;
  pricePerUnit?: number;
  pricePerUnitKind?: 'ticket' | 'calculé';
  isOrganic: boolean;
  hasGluten: boolean;
  storageHint: string;
  store: string;
  storeId?: string;
  expirationDate: string;
  dateType: 'DLC' | 'DDM';
  notes: string;
}

const containsGluten = (value: string) => /blé|ble|épeautre|epeautre|pâtes|pates|pain|brioche/i.test(value);

const inferStorage = (value: string, category: FoodCategory) => {
  const lower = value.toLowerCase();
  if (lower.includes('placard')) return 'placards';
  if (lower.includes('congel')) return 'congelateur';
  if (lower.includes('fruitier')) return 'fruitier';
  if (/conserve|bocal|boîte|boite/.test(lower)) return 'placards';
  if (/tofu|fromage|yaourt|lait|crème/.test(lower)) return 'frigo';
  if (category === 'Fruits & légumes') return 'frigo';
  if (category === 'Épicerie sèche') return 'placards';
  return 'frigo';
};

/** Enseignes courantes reconnues sur un ticket, en plus des magasins enregistrés par la personne. */
const COMMON_STORES: Array<[RegExp, string]> = [
  [/biocoop/i, 'Biocoop'],
  [/super\s*u\b/i, 'Super U'],
  [/lidl/i, 'Lidl'],
  [/carrefour/i, 'Carrefour'],
  [/leclerc/i, 'Leclerc'],
  [/intermarch[ée]/i, 'Intermarché'],
  [/auchan/i, 'Auchan'],
  [/march[ée]/i, 'Marché'],
];

/** Match store by aliases or known keywords, return { store, storeId } */
export const matchStoreFromText = (text: string, stores: GroceryStore[], fallbackName = ''): { store: string; storeId?: string } => {
  const upper = text.toUpperCase();
  for (const s of stores) {
    for (const alias of s.aliases ?? []) {
      if (upper.includes(alias.toUpperCase())) return { store: s.shortName, storeId: s.id };
    }
    if (upper.includes(s.shortName.toUpperCase())) return { store: s.shortName, storeId: s.id };
    if (upper.includes(s.name.toUpperCase())) return { store: s.shortName, storeId: s.id };
  }
  // Enseignes courantes, en plus des magasins de la personne
  for (const [pattern, name] of COMMON_STORES) if (pattern.test(text)) return { store: name };
  return { store: fallbackName };
};

/** All store/price keywords to strip from product name */
export const storeKeywords = /\bbiocoop\b|\bsuper\s*u\b|\blidl\b|\bcarrefour\b|\bleclerc\b|\bintermarch[ée]\b|\bauchan\b|\bmarché\b|\bmarche\b/gi;

const escapeRegExp = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Retire du texte les noms et alias des magasins enregistrés par la personne. */
export const stripStoreNames = (text: string, stores: GroceryStore[] = []) =>
  stores
    .flatMap((store) => [store.name, store.shortName, ...(store.aliases ?? [])])
    .filter((name) => name && name.trim().length > 1)
    .sort((a, b) => b.length - a.length)
    .reduce((value, name) => value.replace(new RegExp(`(?<![\\p{L}\\p{N}])${escapeRegExp(name.trim())}(?![\\p{L}\\p{N}])`, 'giu'), ''), text);

const cleanProductName = (line: string, stores: GroceryStore[] = []) =>
  stripStoreNames(line, stores)
    // dates
    .replace(/\d{4}-\d{2}-\d{2}/g, '')
    .replace(/\b(?:DLC|DDM)\s*\d+\s*j\b/gi, '')
    // price patterns: "prix 2,68" "prixkg 6,35" "prixlitre 4,20" "prixL 4,20"
    .replace(/\bprix(?:kg|litre|l)?\s*\d+(?:[,.]\d+)?\b/gi, '')
    // currency patterns: "2,68€" "2.68€" "6,35€/kg" "4,20€/l" "4,20€/litre"
    .replace(/\d+(?:[,.]\d+)?\s*€(?:\s*\/\s*(?:kg|l|litre))?\b/gi, '')
    // quantity with unit
    .replace(/\b\d+(?:[,.]\d+)?\s*(kg|g|l|ml)\b/gi, '')
    // store keywords
    .replace(storeKeywords, '')
    // storage/bio keywords
    .replace(/\b(bio|ab|frigo|placard|placards|fruitier|congelateur|congélateur)\b/gi, '')
    .replace(/\s+/g, ' ')
    .trim();

const receiptMetadata = /^(?:total|sous[- ]?total|montant|tva|paiement|r[èe]glement|carte|cb\b|visa|mastercard|esp[èe]ces|rendu|ticket|facture|date|heure|merci|remise|fid[ée]lit[ée]|[ée]conomie|autorisation|terminal|caiss(?:ier|e)|articles?|num[ée]ro|nombre\s+de\s+lignes|n[°o]|code|qt[eé]|tare)\b/i;

const isLikelyProductLine = (line: string, stores: GroceryStore[] = []) => {
  if (line.length < 3 || receiptMetadata.test(line)) return false;

  const candidate = cleanProductName(line, stores);
  if (!/[a-zà-ÿ]{2,}/i.test(candidate)) return false;

  // A standalone shop name or date is useful context, not an inventory item.
  if (/^\d{1,2}[/-]\d{1,2}[/-]\d{2,4}$/.test(candidate)) return false;
  return true;
};

const parseStructuredReceipt = (rawText: string, fallbackStore: string, stores: GroceryStore[]): ParsedTicketItem[] | null => {
  const lines = rawText.split('\n').map((line) => line.trim());
  const productPattern = /^(\d{1,3})\s+(.+?)\s+\*?\s*(\d+[,.]\d{2})\s*(?:\(\d{2}\))?\s*$/;
  const candidates = lines.filter((line) => productPattern.test(line));
  if (candidates.length < 2) return null;
  const parsed: ParsedTicketItem[] = [];
  const storeMatch = matchStoreFromText(rawText, stores, fallbackStore);
  let lastProductLineIndex = -2;
  for (const [lineIndex, line] of lines.entries()) {
    const weight = line.match(/^qt[eé]\s*:\s*(\d+[,.]\d+)\s*(kg|g|l|ml)\s*x\s*(\d+[,.]\d+)\s*(?:eur|€)\s*\/\s*(?:kg|l)/i);
    if (weight && parsed.length && lineIndex === lastProductLineIndex + 1) {
      const last = parsed[parsed.length - 1];
      last.quantity = parseFrenchDecimal(weight[1]) ?? last.quantity;
      last.unit = weight[2].toLowerCase();
      last.pricePerUnit = parseFrenchDecimal(weight[3]);
      last.pricePerUnitKind = 'ticket';
      last.rawLine += `\n${line}`;
      continue;
    }
    const match = line.match(productPattern);
    if (!match || receiptMetadata.test(match[2]) || !/[a-zà-ÿ]{2,}/i.test(match[2])) continue;
    const name = match[2].replace(/^BL\./i, '').replace(/\s*\*\s*$/, '').trim();
    if (!name) continue;
    lastProductLineIndex = lineIndex;
    const category = inferFoodCategory(name);
    parsed.push({
      id: `ticket-${Date.now()}-${parsed.length}`, rawLine: line, name, category,
      quantity: Number(match[1]), unit: 'pièce', purchasePrice: parseFrenchDecimal(match[3]),
      isOrganic: /\b(bio|ab)\b/i.test(name), hasGluten: containsGluten(name),
      storageHint: inferStorage(name, category), ...storeMatch,
      expirationDate: isoInDays(defaultExpirationDaysFor(category)), dateType: isDryPantryCategory(category) ? 'DDM' : 'DLC',
      notes: 'Import ticket. Date estimée à vérifier.',
    });
  }
  return parsed;
};

export const parseTicketText = (rawText: string, fallbackStore = '', stores: GroceryStore[] = []): ParsedTicketItem[] =>
  parseStructuredReceipt(rawText, fallbackStore, stores) ?? rawText
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => isLikelyProductLine(line, stores))
    .map((line, index) => {
      const date = line.match(/\d{4}-\d{2}-\d{2}/)?.[0];
      const relativeDateDays = Number(line.match(/\b(?:DLC|DDM)\s*(\d+)\s*j\b/i)?.[1]);
      const kg = parseFrenchDecimal(line.match(/\b(\d+(?:[,.]\d+)?)\s*kg\b/i)?.[1]);
      const grams = parseFrenchDecimal(line.match(/\b(\d+(?:[,.]\d+)?)\s*g\b/i)?.[1]);
      const liters = parseFrenchDecimal(line.match(/\b(\d+(?:[,.]\d+)?)\s*(?:l|litre)\b/i)?.[1]);
      const ml = parseFrenchDecimal(line.match(/\b(\d+(?:[,.]\d+)?)\s*ml\b/i)?.[1]);
      const quantityMatch = parseFrenchDecimal(line.match(/(?:^|\s)(\d+(?:[,.]\d+)?)(?:\s|$)/)?.[1]);

      // Price patterns: "prix 2,68" or "2,68€"
      const purchasePrice =
        parseFrenchDecimal(line.match(/\bprix\s+(\d+(?:[,.]\d+)?)\b/i)?.[1]) ??
        parseFrenchDecimal(line.match(/(\d+(?:[,.]\d+)?)\s*€(?!\s*\/)/)?.[1]);

      // Unit price: "prixkg 6,35" or "6,35€/kg" or "prixlitre 4,20" or "4,20€/l"
      const ticketPricePerUnit =
        parseFrenchDecimal(line.match(/\bprix(?:kg|litre|l)\s+(\d+(?:[,.]\d+)?)\b/i)?.[1]) ??
        parseFrenchDecimal(line.match(/(\d+(?:[,.]\d+)?)\s*€\s*\/\s*(?:kg|l|litre)\b/i)?.[1]);

      const category = inferFoodCategory(line);
      const quantity = kg ?? grams ?? liters ?? ml ?? quantityMatch ?? 1;
      const unit = kg ? 'kg' : grams ? 'g' : liters ? 'L' : ml ? 'ml' : 'pièce';
      const quantityForUnitPrice = unit === 'g' ? quantity / 1000 : unit === 'ml' ? quantity / 1000 : quantity;
      const calculatedPricePerUnit = purchasePrice && quantityForUnitPrice ? purchasePrice / quantityForUnitPrice : undefined;
      const hasGluten = containsGluten(line);

      const storeMatch = matchStoreFromText(line, stores, fallbackStore);

      return {
        id: `ticket-${Date.now()}-${index}`,
        rawLine: line,
        name: cleanProductName(line, stores) || line,
        category,
        quantity,
        unit,
        purchasePrice,
        pricePerUnit: ticketPricePerUnit ?? calculatedPricePerUnit,
        pricePerUnitKind: ticketPricePerUnit ? 'ticket' : calculatedPricePerUnit ? 'calculé' : undefined,
        isOrganic: /\b(bio|ab)\b/i.test(line),
        hasGluten,
        storageHint: inferStorage(line, category),
        store: storeMatch.store,
        storeId: storeMatch.storeId,
        expirationDate: date ?? (Number.isFinite(relativeDateDays) ? isoInDays(relativeDateDays) : isoInDays(category === 'Épicerie sèche' ? 365 : 6)),
        dateType: /DDM/i.test(line) || category === 'Épicerie sèche' ? 'DDM' : 'DLC',
        notes: hasGluten ? 'Gluten à limiter.' : 'Import ticket.',
      };
    });
