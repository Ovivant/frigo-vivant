import type { AppData } from '../types';

const DEFAULT_SUPABASE_URL = 'https://pdpqrbrkxfmzeysjlpob.supabase.co';
const DEFAULT_SUPABASE_ANON_KEY =
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InBkcHFyYnJreGZtemV5c2pscG9iIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NzkzOTQxMjIsImV4cCI6MjA5NDk3MDEyMn0.E1TBjGDVJ9epastnXPBGwn8jqLUgYIINuDyZJeOWVfE';

const SUPABASE_URL = import.meta.env.VITE_SUPABASE_URL || DEFAULT_SUPABASE_URL;
const SUPABASE_ANON_KEY = import.meta.env.VITE_SUPABASE_ANON_KEY || DEFAULT_SUPABASE_ANON_KEY;
const TABLE_NAME = 'frigo_vivant_app_data';
const ROW_ID = 'goulven-local-v1';

interface RemoteAppDataRow {
  id: string;
  data: AppData;
  updated_at: string;
}

const endpoint = `${SUPABASE_URL}/rest/v1/${TABLE_NAME}`;

const headers = {
  apikey: SUPABASE_ANON_KEY,
  Authorization: `Bearer ${SUPABASE_ANON_KEY}`,
  'Content-Type': 'application/json',
};

export const isRemoteSyncEnabled = () => Boolean(SUPABASE_URL && SUPABASE_ANON_KEY);

const isUsableRemoteAppData = (data: Partial<AppData> | null | undefined): data is AppData =>
  Boolean(
    data?.profile?.id &&
      Array.isArray(data.foods) &&
      Array.isArray(data.storageLocations) &&
      Array.isArray(data.shoppingItems) &&
      Array.isArray(data.mealPlan) &&
      Array.isArray(data.consumptionHistory) &&
      data.preferenceMemory &&
      Array.isArray(data.recipeBookSources) &&
      Array.isArray(data.bookRecipes) &&
      Array.isArray(data.stores) &&
      Array.isArray(data.storePriceRecords) &&
      data.updatedAt,
  );

export const loadRemoteAppData = async (): Promise<AppData | null> => {
  if (!isRemoteSyncEnabled()) return null;

  const response = await fetch(`${endpoint}?id=eq.${ROW_ID}&select=id,data,updated_at&limit=1`, {
    headers,
  });

  if (!response.ok) return null;

  const rows = (await response.json()) as RemoteAppDataRow[];
  const data = rows[0]?.data;
  return isUsableRemoteAppData(data) ? data : null;
};

export const saveRemoteAppData = async (data: AppData): Promise<boolean> => {
  if (!isRemoteSyncEnabled()) return false;

  const response = await fetch(endpoint, {
    method: 'POST',
    headers: {
      ...headers,
      Prefer: 'resolution=merge-duplicates',
    },
    body: JSON.stringify({
      id: ROW_ID,
      data,
      updated_at: data.updatedAt,
    }),
  });

  return response.ok;
};
