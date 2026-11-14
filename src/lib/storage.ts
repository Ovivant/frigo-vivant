import { createDefaultData } from '../data/defaultData';
import { createDefaultPreferenceMemory } from './behavior';
import { defaultExpirationDateFor, defaultReminderDaysFor, inferFoodCategory } from './foodExpiration';
import type { AppData, FoodItem, UserProfile } from '../types';

const STORAGE_KEY = 'frigo-vivant:v1';
const BACKUP_STORAGE_KEY = 'frigo-vivant:v1:backup';
const SESSION_FALLBACK_KEY = 'frigo-vivant:v1:session';

export const normalizeAppData = (parsed: Partial<AppData>): AppData => {
  const defaults = createDefaultData();
  const source: Partial<AppData> = parsed && typeof parsed === 'object' ? parsed : {};
  const valueOrDefault = <T>(value: unknown, fallback: T) => (value === undefined ? fallback : value as T);
  const arrayOrDefault = <T>(value: unknown, fallback: T[]) => (Array.isArray(value) ? value as T[] : fallback);

  const rawProfile = source.profile && typeof source.profile === 'object' ? source.profile as Partial<UserProfile> : {};
  const rawExpirationDefaults = rawProfile.defaultExpirationDays ?? {};
  // 120 days was the old built-in pantry estimate. Upgrade that legacy default to one year.
  const defaultExpirationDays = {
    ...defaults.profile.defaultExpirationDays,
    ...rawExpirationDefaults,
    'Épicerie sèche': rawExpirationDefaults['Épicerie sèche'] === 120 ? 365 : rawExpirationDefaults['Épicerie sèche'] ?? defaults.profile.defaultExpirationDays?.['Épicerie sèche'],
  };
  const profile = { ...defaults.profile, ...rawProfile, defaultExpirationDays };
  const favoriteStores = Array.isArray(rawProfile.favoriteStores)
    ? rawProfile.favoriteStores.map((store) => store === 'Biocoop' ? 'Biocoop LouBio' : store)
    : defaults.profile.favoriteStores;
  const storedStores = arrayOrDefault(source.stores, defaults.stores);
  const storedLocations = arrayOrDefault(source.storageLocations, defaults.storageLocations);
  const storageLocations = [
    ...storedLocations,
    ...defaults.storageLocations.filter((location) => !storedLocations.some((stored) => stored.id === location.id)),
  ];
  const stores = storedStores.length
    ? storedStores.map((store) => {
        if (store.id !== 'store-biocoop') return store;
        const official = defaults.stores.find((item) => item.id === 'store-biocoop');
        if (!official) return store;
        const storedHours = store.openingHours ?? official.openingHours;
        const hasOpeningHours = Object.values(storedHours).some((ranges) => ranges.length > 0);
        return {
          ...official,
          ...store,
          name: official.name,
          shortName: official.shortName,
          address: store.address || official.address,
          phone: store.phone || official.phone,
          website: store.website || official.website,
          aliases: Array.from(new Set([...(official.aliases ?? []), ...(store.aliases ?? [])])),
          openingHours: hasOpeningHours ? storedHours : official.openingHours,
          notes: store.notes && !store.notes.includes('Horaires à renseigner') ? store.notes : official.notes,
        };
      })
    : defaults.stores;
  const foods = arrayOrDefault(source.foods, defaults.foods).map((food): FoodItem => {
    const shouldBePantryFood = food.category === 'Épicerie sèche' || inferFoodCategory(food.name) === 'Épicerie sèche';
    if (!shouldBePantryFood) return food;
    const addedAt = new Date(`${food.addedAt.slice(0, 10)}T12:00:00`);
    const expiration = new Date(`${food.expirationDate}T12:00:00`);
    const initialDays = Math.round((expiration.getTime() - addedAt.getTime()) / 86_400_000);
    // Only repair the former short automatic estimate, never a user-entered long DDM.
    if (initialDays < 4 || initialDays > 7) return food;
    return {
      ...food,
      category: 'Épicerie sèche',
      storageLocationId: food.storageLocationId === 'frigo' ? 'placards' : food.storageLocationId,
      dateType: 'DDM',
      expirationDate: defaultExpirationDateFor('Épicerie sèche', profile),
      reminderDaysBefore: defaultReminderDaysFor('Épicerie sèche'),
    };
  });

  return {
    ...defaults,
    ...source,
    profile: { ...profile, favoriteStores },
    storageLocations: storageLocations.length ? storageLocations : defaults.storageLocations,
    foods,
    shoppingItems: arrayOrDefault(source.shoppingItems, defaults.shoppingItems),
    mealSuggestions: arrayOrDefault(source.mealSuggestions, []),
    mealPlan: arrayOrDefault(source.mealPlan, []),
    consumptionHistory: arrayOrDefault(source.consumptionHistory, []),
    preferenceMemory: valueOrDefault(source.preferenceMemory, createDefaultPreferenceMemory()),
    recipeBookSources: arrayOrDefault(source.recipeBookSources, defaults.recipeBookSources),
    bookRecipes: arrayOrDefault(source.bookRecipes, defaults.bookRecipes),
    importedRecipes: arrayOrDefault(source.importedRecipes, []),
    stores,
    storePriceRecords: arrayOrDefault(source.storePriceRecords, []),
    purchaseHistory: arrayOrDefault(source.purchaseHistory, []),
    gardenActivities: arrayOrDefault(source.gardenActivities, []),
    usageStats: source.usageStats && typeof source.usageStats === 'object'
      ? {
          appSessions: Math.max(0, Number(source.usageStats.appSessions) || 0),
          lastSessionAt: source.usageStats.lastSessionAt,
          surpriseRecipeIds: arrayOrDefault(source.usageStats.surpriseRecipeIds, []),
        }
      : defaults.usageStats,
    calendarEventLinks: arrayOrDefault(source.calendarEventLinks, []),
    updatedAt: typeof source.updatedAt === 'string' ? source.updatedAt : defaults.updatedAt,
  };
};

const parseStoredData = (raw: string | null): AppData | null => {
  if (!raw) return null;

  try {
    return normalizeAppData(JSON.parse(raw) as Partial<AppData>);
  } catch {
    return null;
  }
};

export const loadAppData = (): AppData => {
  if (typeof window === 'undefined') return createDefaultData();

  const readStorage = (storage: Storage, key: string) => {
    try {
      return parseStoredData(storage.getItem(key));
    } catch {
      return null;
    }
  };

  const primary = readStorage(window.localStorage, STORAGE_KEY);
  const backup = readStorage(window.localStorage, BACKUP_STORAGE_KEY);
  const sessionFallback = readStorage(window.sessionStorage, SESSION_FALLBACK_KEY);

  const candidates = [primary, backup, sessionFallback].filter(Boolean) as AppData[];
  if (candidates.length) return candidates.sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime())[0];

  return createDefaultData();
};

export const persistAppData = (nextData: AppData): AppData => {
  if (typeof window === 'undefined') return nextData;

  const payload = JSON.stringify(nextData);
  try {
    window.localStorage.setItem(STORAGE_KEY, payload);
    window.localStorage.setItem(BACKUP_STORAGE_KEY, payload);
  } catch {
    try {
      window.sessionStorage.setItem(SESSION_FALLBACK_KEY, payload);
    } catch {
      // Safari can also reject session storage in private contexts. The in-memory React state remains usable.
    }
  }

  return nextData;
};

export const saveAppData = (data: AppData): AppData => {
  const previous = Date.parse(data.updatedAt);
  return persistAppData({ ...data, updatedAt: new Date(Math.max(Date.now(), Number.isFinite(previous) ? previous + 1 : 0)).toISOString() });
};

export const hasLocalAppData = () => {
  try { return Boolean(window.localStorage.getItem(STORAGE_KEY) || window.localStorage.getItem(BACKUP_STORAGE_KEY) || window.sessionStorage.getItem(SESSION_FALLBACK_KEY)); }
  catch { return false; }
};

export const preserveRecoverySnapshot = (data: AppData): boolean => {
  try {
    window.localStorage.setItem(`frigo-vivant:recovery:${Date.now()}`, JSON.stringify(data));
    return true;
  } catch { return false; }
};

export const latestRecoverySnapshot = (): AppData | null => {
  try {
    const keys = Object.keys(window.localStorage).filter((key) => key.startsWith('frigo-vivant:recovery:')).sort().reverse();
    return keys.length ? normalizeAppData(JSON.parse(window.localStorage.getItem(keys[0]) || 'null')) : null;
  } catch { return null; }
};

export const exportAppData = (data: AppData) => {
  const payload = JSON.stringify({ ...data, updatedAt: new Date().toISOString() }, null, 2);
  const blob = new Blob([payload], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = `frigo-vivant-export-${new Date().toISOString().slice(0, 10)}.json`;
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(url);
};

export const parseImportedAppData = async (file: File): Promise<AppData> => {
  const raw = await file.text();
  const parsed = JSON.parse(raw) as AppData;

  if (!parsed.profile || !Array.isArray(parsed.foods) || !Array.isArray(parsed.storageLocations)) {
    throw new Error('Le fichier ne ressemble pas à une sauvegarde Frigo Vivant.');
  }

  return {
    ...normalizeAppData(parsed),
    updatedAt: new Date().toISOString(),
  };
};
