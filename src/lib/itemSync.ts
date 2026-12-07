// Synchronisation par élément : chaque aliment, repas, article… a sa propre ligne
// côté Supabase. On ne renvoie que ce qui a changé depuis la dernière synchro, et
// une modification faite sur un autre appareil ne disparaît pas sans raison.

/** Empreinte de la dernière version synchronisée, par identifiant. */
export type ItemBase = Record<string, string>;

export type CollectionKey = 'foods' | 'shoppingItems' | 'mealPlan' | 'consumptionHistory' | 'importedRecipes' | 'stores' | 'storePriceRecords' | 'gardenActivities';

export interface CollectionSpec {
  key: CollectionKey;
  table: string;
  column: string;
  /** Colonnes utiles en plus du contenu (dates, par exemple). */
  extra?: (item: Record<string, unknown>) => Record<string, unknown>;
}

const isoOrNow = (value: unknown) => (typeof value === 'string' && Number.isFinite(Date.parse(value)) ? new Date(value).toISOString() : new Date().toISOString());

export const SYNC_COLLECTIONS: CollectionSpec[] = [
  { key: 'foods', table: 'food_items', column: 'food' },
  { key: 'shoppingItems', table: 'shopping_items', column: 'shopping_item' },
  { key: 'mealPlan', table: 'meal_plan_items', column: 'meal_plan_item' },
  { key: 'consumptionHistory', table: 'inventory_transactions', column: 'transaction', extra: (item) => ({ happened_at: isoOrNow(item.happenedAt) }) },
  { key: 'importedRecipes', table: 'recipes', column: 'recipe' },
  { key: 'stores', table: 'grocery_stores', column: 'store' },
  {
    key: 'storePriceRecords',
    table: 'price_records',
    column: 'price_record',
    extra: (item) => ({ purchase_date: /^\d{4}-\d{2}-\d{2}/.test(String(item.purchaseDate ?? '')) ? String(item.purchaseDate).slice(0, 10) : null }),
  },
  { key: 'gardenActivities', table: 'garden_activities', column: 'garden_activity', extra: (item) => ({ occurred_at: isoOrNow(item.occurredAt) }) },
];

/** Données petites ou uniques : elles restent groupées dans une seule ligne par compte. */
export const SYNC_SINGLE_KEYS = ['profile', 'storageLocations', 'mealSuggestions', 'preferenceMemory', 'recipeBookSources', 'bookRecipes', 'purchaseHistory', 'usageStats', 'calendarEventLinks'] as const;
export type SingleKey = (typeof SYNC_SINGLE_KEYS)[number];

const sortKeys = (value: unknown): unknown => {
  if (Array.isArray(value)) return value.map(sortKeys);
  if (value && typeof value === 'object') {
    const source = value as Record<string, unknown>;
    return Object.fromEntries(Object.keys(source).sort().map((key) => [key, sortKeys(source[key])]));
  }
  return value;
};

/** Texte canonique : même résultat avant et après un aller-retour JSON (Postgres réordonne les clés). */
export const canonicalJson = (value: unknown): string => {
  const text = JSON.stringify(value ?? null);
  return JSON.stringify(sortKeys(text === undefined ? null : JSON.parse(text)));
};

/** Empreinte rapide (deux FNV-1a 32 bits) du contenu canonique. */
export const hashValue = (value: unknown): string => {
  const text = canonicalJson(value);
  let a = 0x811c9dc5;
  let b = 0x9e3779b9;
  for (let index = 0; index < text.length; index += 1) {
    const code = text.charCodeAt(index);
    a = Math.imul(a ^ code, 0x01000193);
    b = Math.imul(b ^ code, 0x85ebca6b);
    b ^= b >>> 13;
  }
  return `${(a >>> 0).toString(36)}${(b >>> 0).toString(36)}-${text.length}`;
};

export const snapshotBase = <T extends { id: string }>(items: T[]): ItemBase => Object.fromEntries(items.map((item) => [item.id, hashValue(item)]));

/** Clé de ligne côté Supabase : préfixée par le compte pour qu'aucun identifiant ne puisse entrer en collision entre deux comptes. */
export const rowKey = (userId: string, id: string) => `${userId}:${id}`;

export interface ItemMergeResult<T> {
  /** Liste locale après fusion, dans l'ordre local puis les nouveautés distantes. */
  items: T[];
  /** Éléments à écrire côté distant. */
  upserts: T[];
  /** Identifiants à supprimer côté distant. */
  deletes: string[];
  /** Empreintes à mémoriser si la fusion est appliquée. */
  base: ItemBase;
  /** Vrai si l'état local doit être remplacé (une version distante a été reprise ou supprimée). */
  pulled: boolean;
}

/**
 * Fusion à trois voies. `base` est la dernière version commune. Quand les deux
 * côtés ont changé le même élément, la version de ce téléphone gagne : c'est la
 * seule règle sûre sans horodatage par élément, et elle ne perd que cet élément.
 */
export function mergeItems<T extends { id: string }>(local: T[], remote: T[], base: ItemBase): ItemMergeResult<T> {
  const localById = new Map(local.map((item) => [item.id, item]));
  const remoteById = new Map(remote.map((item) => [item.id, item]));
  const ids = new Set([...local.map((item) => item.id), ...remote.map((item) => item.id)]);
  const items: T[] = [];
  const upserts: T[] = [];
  const deletes: string[] = [];
  const nextBase: ItemBase = {};
  let pulled = false;

  for (const id of ids) {
    const mine = localById.get(id);
    const theirs = remoteById.get(id);
    const known = base[id] ?? null;
    const mineHash = mine === undefined ? null : hashValue(mine);
    const theirsHash = theirs === undefined ? null : hashValue(theirs);

    if (mine && theirs) {
      if (mineHash === theirsHash) {
        items.push(mine);
        nextBase[id] = mineHash as string;
      } else if (known !== null && theirsHash === known) {
        upserts.push(mine);
        items.push(mine);
        nextBase[id] = mineHash as string;
      } else if (known !== null && mineHash === known) {
        items.push(theirs);
        nextBase[id] = theirsHash as string;
        pulled = true;
      } else {
        upserts.push(mine);
        items.push(mine);
        nextBase[id] = mineHash as string;
      }
    } else if (mine) {
      if (known === null || mineHash !== known) {
        // Nouvel élément ici, ou modifié ici pendant que l'autre appareil le supprimait : on le garde.
        upserts.push(mine);
        items.push(mine);
        nextBase[id] = mineHash as string;
      } else {
        // Supprimé sur l'autre appareil, sans modification ici.
        pulled = true;
      }
    } else if (theirs) {
      if (known === null || theirsHash !== known) {
        // Nouvel élément distant, ou modifié à distance pendant que ce téléphone le supprimait : on le reprend.
        items.push(theirs);
        nextBase[id] = theirsHash as string;
        pulled = true;
      } else {
        // Supprimé ici, inchangé à distance.
        deletes.push(id);
      }
    }
  }

  return { items, upserts, deletes, base: nextBase, pulled };
}

export type SingleItem = { id: SingleKey; value: unknown };

export const singleItems = (source: Partial<Record<SingleKey, unknown>>): SingleItem[] =>
  SYNC_SINGLE_KEYS.filter((key) => source[key] !== undefined).map((key) => ({ id: key, value: source[key] }));
