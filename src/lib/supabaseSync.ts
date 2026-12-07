import type { AppData } from '../types';
import { normalizeAppData } from './storage';
import { getSupabaseClient, isSupabaseConfigured } from './supabaseClient';
import { SYNC_COLLECTIONS, SYNC_SINGLE_KEYS, mergeItems, rowKey, singleItems, snapshotBase, type CollectionKey, type CollectionSpec, type ItemBase, type SingleKey } from './itemSync';

// Une ligne par élément dans les tables dédiées, et une seule ligne par compte
// (frigo_vivant_user_data) pour les réglages. Le schéma est dans supabase-schema.sql.
const USER_ROW_TABLE = 'frigo_vivant_user_data';
const SINGLES_VERSION = 2;
const PAGE_SIZE = 1000;
const WRITE_CHUNK = 400;
const STATE_KEY = 'frigo-vivant:cloud-state:v2';

type Item = { id: string } & Record<string, unknown>;

/** Empreintes de la dernière synchro réussie pour ce compte. */
export interface CloudState {
  userId: string;
  collections: Partial<Record<CollectionKey, ItemBase>>;
  singles: ItemBase;
}

export interface RemoteSnapshot {
  /** Vrai si le compte a déjà des données distantes, dans une table ou dans la ligne des réglages. */
  hasRows: boolean;
  singlesRowExists: boolean;
  /** Ligne écrite par l'ancienne version (document complet) : à convertir au prochain envoi. */
  legacy: boolean;
  collections: Partial<Record<CollectionKey, Item[]>>;
  singles: Partial<Record<SingleKey, unknown>>;
}

export interface CloudSyncResult {
  data: AppData;
  /** Vrai si la version locale doit être remplacée par `data`. */
  changed: boolean;
  state: CloudState;
  pushed: number;
  removed: number;
}

export const isRemoteSyncEnabled = isSupabaseConfigured;

export const readCloudState = (): CloudState | null => {
  try {
    const value = JSON.parse(window.localStorage.getItem(STATE_KEY) || 'null') as CloudState | null;
    return value && typeof value.userId === 'string' && value.collections && value.singles ? value : null;
  } catch {
    return null;
  }
};

export const writeCloudState = (state: CloudState) => {
  try {
    window.localStorage.setItem(STATE_KEY, JSON.stringify(state));
  } catch {
    // Sans cette mémoire, la prochaine synchro recalcule tout : elle reste sûre, mais plus lente.
  }
};

const requireClient = () => {
  const supabase = getSupabaseClient();
  if (!supabase) throw new Error('Connexion Supabase requise.');
  return supabase;
};

const isItem = (value: unknown): value is Item => Boolean(value) && typeof value === 'object' && typeof (value as { id?: unknown }).id === 'string';

const chunks = <T,>(list: T[], size: number) => {
  const out: T[][] = [];
  for (let index = 0; index < list.length; index += size) out.push(list.slice(index, index + size));
  return out;
};

const fetchTableRows = async (spec: CollectionSpec, userId: string): Promise<Record<string, unknown>[]> => {
  const supabase = requireClient();
  const rows: Record<string, unknown>[] = [];
  for (let from = 0; ; from += PAGE_SIZE) {
    const { data, error } = await supabase
      .from(spec.table)
      .select(`id,${spec.column}`)
      .eq('user_id', userId)
      .order('id')
      .range(from, from + PAGE_SIZE - 1);
    if (error) throw new Error(`Lecture ${spec.table} impossible : vérifie la connexion et les droits.`);
    const page = (data ?? []) as unknown as Record<string, unknown>[];
    rows.push(...page);
    if (page.length < PAGE_SIZE) break;
  }
  return rows;
};

/** Lit tout le compte : une requête paginée par table, plus la ligne des réglages. */
export const fetchRemoteSnapshot = async (userId: string): Promise<RemoteSnapshot> => {
  const supabase = requireClient();
  const { data: row, error } = await supabase
    .from(USER_ROW_TABLE)
    .select('data')
    .eq('user_id', userId)
    .maybeSingle<{ data: Record<string, unknown> | null }>();
  if (error) throw new Error('Lecture Supabase impossible : vérifie la connexion et les droits.');

  const content = row?.data ?? null;
  const singlesRowExists = Boolean(content);
  const isCurrentFormat = Boolean(content) && content?.version === SINGLES_VERSION && typeof content.values === 'object';
  const legacy = Boolean(content) && !isCurrentFormat;
  const values = ((isCurrentFormat ? content?.values : content) ?? {}) as Record<string, unknown>;

  const singles: Partial<Record<SingleKey, unknown>> = {};
  for (const key of SYNC_SINGLE_KEYS) if (values[key] !== undefined) singles[key] = values[key];

  let hasRows = singlesRowExists;
  const collections: Partial<Record<CollectionKey, Item[]>> = {};
  for (const spec of SYNC_COLLECTIONS) {
    const rows = await fetchTableRows(spec, userId);
    hasRows ||= rows.length > 0;
    let items = rows.map((entry) => entry[spec.column]).filter(isItem);
    // Ancienne version : les éléments étaient dans le document complet, tant que la table est vide.
    if (!items.length && legacy && Array.isArray(values[spec.key])) items = (values[spec.key] as unknown[]).filter(isItem);
    collections[spec.key] = items;
  }

  return { hasRows, singlesRowExists, legacy, collections, singles };
};

const writeCollection = async (spec: CollectionSpec, userId: string, upserts: Item[], deletes: string[]) => {
  const supabase = requireClient();
  for (const batch of chunks(upserts, WRITE_CHUNK)) {
    const rows = batch.map((item) => ({
      id: rowKey(userId, item.id),
      user_id: userId,
      [spec.column]: item,
      ...(spec.extra?.(item) ?? {}),
    }));
    const { error } = await supabase.from(spec.table).upsert(rows, { onConflict: 'id' });
    if (error) throw new Error(`Sauvegarde ${spec.table} impossible : vérifie la connexion et les droits.`);
  }
  for (const batch of chunks(deletes.map((id) => rowKey(userId, id)), WRITE_CHUNK)) {
    const { error } = await supabase.from(spec.table).delete().eq('user_id', userId).in('id', batch);
    if (error) throw new Error(`Suppression ${spec.table} impossible : vérifie la connexion et les droits.`);
  }
};

const writeSingles = async (userId: string, values: Record<string, unknown>) => {
  const supabase = requireClient();
  const { error } = await supabase
    .from(USER_ROW_TABLE)
    .upsert({ user_id: userId, data: { version: SINGLES_VERSION, values }, updated_at: new Date().toISOString() }, { onConflict: 'user_id' });
  if (error) throw new Error('Sauvegarde des réglages impossible : vérifie la connexion et les droits.');
};

/**
 * Synchronisation normale : fusion à trois voies avec la dernière synchro, puis envoi
 * des seuls éléments modifiés. Les résultats ne sont appliqués qu'en cas de succès.
 */
export const syncAppData = async (local: AppData, userId: string, remote?: RemoteSnapshot): Promise<CloudSyncResult> => {
  const snapshot = remote ?? await fetchRemoteSnapshot(userId);
  const previous = readCloudState();
  const base: CloudState = previous && previous.userId === userId ? previous : { userId, collections: {}, singles: {} };

  let pushed = 0;
  let removed = 0;
  let changed = false;
  const nextCollections: CloudState['collections'] = {};
  const merged: Record<string, unknown> = {};

  for (const spec of SYNC_COLLECTIONS) {
    const localItems = ((local[spec.key] as unknown[]) ?? []).filter(isItem);
    const result = mergeItems(localItems, snapshot.collections[spec.key] ?? [], base.collections[spec.key] ?? {});
    await writeCollection(spec, userId, result.upserts, result.deletes);
    pushed += result.upserts.length;
    removed += result.deletes.length;
    changed ||= result.pulled;
    nextCollections[spec.key] = result.base;
    merged[spec.key] = result.items;
  }

  const localSingles = singleItems(local as unknown as Partial<Record<SingleKey, unknown>>);
  const singlesResult = mergeItems(localSingles, singleItems(snapshot.singles), base.singles);
  changed ||= singlesResult.pulled;
  const values = Object.fromEntries(singlesResult.items.map((item) => [item.id, item.value]));
  if (singlesResult.upserts.length || snapshot.legacy || !snapshot.singlesRowExists) {
    await writeSingles(userId, values);
    pushed += singlesResult.upserts.length;
  }
  for (const [key, value] of Object.entries(values)) merged[key] = value;

  const data = normalizeAppData({ ...local, ...merged } as Partial<AppData>);
  return {
    data,
    changed,
    state: { userId, collections: nextCollections, singles: singlesResult.base },
    pushed,
    removed,
  };
};

/** « Envoyer ce téléphone » : le compte distant prend exactement l'état local. */
export const pushEverything = async (local: AppData, userId: string, remote: RemoteSnapshot): Promise<CloudState> => {
  const collections: CloudState['collections'] = {};
  for (const spec of SYNC_COLLECTIONS) {
    const items = ((local[spec.key] as unknown[]) ?? []).filter(isItem);
    const keep = new Set(items.map((item) => item.id));
    const stale = (remote.collections[spec.key] ?? []).map((item) => item.id).filter((id) => !keep.has(id));
    await writeCollection(spec, userId, items, stale);
    collections[spec.key] = snapshotBase(items);
  }
  const localSingles = singleItems(local as unknown as Partial<Record<SingleKey, unknown>>);
  await writeSingles(userId, Object.fromEntries(localSingles.map((item) => [item.id, item.value])));
  return { userId, collections, singles: snapshotBase(localSingles) };
};

/** « Charger le compte » : la version distante remplace celle de ce téléphone. */
export const pullEverything = (remote: RemoteSnapshot, userId: string): { data: AppData; state: CloudState } => {
  const data = normalizeAppData({ ...remote.singles, ...remote.collections } as unknown as Partial<AppData>);
  // Empreintes calculées sur la version brute distante : la normalisation locale est ensuite envoyée une fois, sans boucle.
  const collections: CloudState['collections'] = {};
  for (const spec of SYNC_COLLECTIONS) collections[spec.key] = snapshotBase(remote.collections[spec.key] ?? []);
  return { data, state: { userId, collections, singles: snapshotBase(singleItems(remote.singles)) } };
};
