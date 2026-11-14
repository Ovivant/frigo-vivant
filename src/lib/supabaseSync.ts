import type { AppData } from '../types';
import { normalizeAppData } from './storage';
import { getCurrentSession, getSupabaseClient, isSupabaseConfigured } from './supabaseClient';

const TABLE_NAME = 'frigo_vivant_user_data';

interface RemoteAppDataRow {
  data: Partial<AppData>;
  updated_at: string;
}

export const isRemoteSyncEnabled = isSupabaseConfigured;

export const loadRemoteAppData = async (expectedUserId?: string): Promise<AppData | null> => {
  const supabase = getSupabaseClient();
  const session = await getCurrentSession();
  if (!supabase || !session) throw new Error('Connexion Supabase requise.');
  if (expectedUserId && session.user.id !== expectedUserId) throw new Error('Le compte connecté a changé.');
  const { data, error } = await supabase
    .from(TABLE_NAME)
    .select('data,updated_at')
    .eq('user_id', session.user.id)
    .maybeSingle<RemoteAppDataRow>();
  if (error) throw new Error('Lecture Supabase impossible : vérifie la connexion et les droits.');
  if (!data?.data) return null;
  return normalizeAppData({ ...data.data, updatedAt: data.updated_at });
};

export const saveRemoteAppData = async (data: AppData, expectedRevision: string | null, expectedUserId: string): Promise<{ ok: boolean; revision?: string; conflict?: boolean }> => {
  const supabase = getSupabaseClient();
  const session = await getCurrentSession();
  if (!supabase || !session) throw new Error('Connexion Supabase requise.');
  if (session.user.id !== expectedUserId) throw new Error('Le compte connecté a changé.');
  const now = Math.max(Date.now(), expectedRevision ? Date.parse(expectedRevision) + 1 : 0);
  const revision = new Date(now).toISOString();
  const table = supabase.from(TABLE_NAME);
  const result = expectedRevision === null
    ? await table.insert({ user_id: session.user.id, data: normalizeAppData(data), updated_at: revision }).select('updated_at').maybeSingle()
    : await table.update({ data: normalizeAppData(data), updated_at: revision }).eq('user_id', session.user.id).eq('updated_at', expectedRevision).select('updated_at').maybeSingle();
  if (result.error?.code === '23505') return { ok: false, conflict: true };
  if (result.error) throw new Error('Sauvegarde Supabase impossible : vérifie la connexion et les droits.');
  if (!result.data) return { ok: false, conflict: true };
  return { ok: true, revision: result.data.updated_at as string };
};
