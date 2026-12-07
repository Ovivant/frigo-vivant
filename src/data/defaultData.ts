import type { AppData, GroceryStore, StorageLocation, UserProfile } from '../types';

const nowIso = () => new Date().toISOString();

export const defaultProfile: UserProfile = {
  id: 'profile-local',
  name: '',
  cooksPerWeek: 5,
  cookingStyle: '',
  managedMeals: ['déjeuner', 'dîner'],
  dietNotes: '',
  forbiddenFoods: [],
  allergies: [],
  limitedFoods: [],
  goals: [],
  preferences: {
    organic: false,
    local: false,
    shortSupplyChain: false,
    minimallyProcessed: false,
  },
  favoriteStores: [],
  roommateStatus: 'à définir',
  defaultOwner: 'moi',
};

export const defaultStorageLocations: StorageLocation[] = [
  {
    id: 'frigo',
    name: 'Frigo',
    visible: true,
    sortOrder: 1,
    isDefault: true,
    icon: 'fridge',
  },
  {
    id: 'placards',
    name: 'Placards',
    visible: true,
    sortOrder: 2,
    isDefault: true,
    icon: 'shelves',
  },
  {
    id: 'reserve-seche',
    name: 'Réserve sèche',
    visible: true,
    sortOrder: 3,
    isDefault: true,
    icon: 'jar',
  },
  {
    id: 'congelateur',
    name: 'Congélateur',
    visible: true,
    sortOrder: 4,
    isDefault: true,
    icon: 'snowflake',
  },
];

const slugify = (value: string) =>
  value
    .toLowerCase()
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');

/** Crée une fiche magasin vide (horaires à renseigner) à partir d'un nom saisi par la personne. */
export const createStore = (name: string): GroceryStore => ({
  id: `store-${slugify(name) || Date.now().toString(36)}`,
  name,
  shortName: name,
  openingHours: {
    monday: [],
    tuesday: [],
    wednesday: [],
    thursday: [],
    friday: [],
    saturday: [],
    sunday: [],
  },
  notes: 'Horaires à renseigner.',
});

/** Ajoute une fiche magasin pour chaque nom qui n'en a pas encore. */
export const withStoresFor = (stores: GroceryStore[], names: string[]): GroceryStore[] => {
  const known = new Set(stores.flatMap((store) => [store.name, store.shortName]).map((name) => name.toLowerCase()));
  const added = names.filter((name) => !known.has(name.toLowerCase())).map(createStore);
  return added.length ? [...stores, ...added] : stores;
};

/** Données d'un tout premier lancement : profil vierge, frigo vide, aucun magasin. */
export const createDefaultData = (): AppData => ({
  onboardingCompleted: false,
  profile: defaultProfile,
  foods: [],
  storageLocations: defaultStorageLocations,
  mealSuggestions: [],
  shoppingItems: [],
  mealPlan: [],
  consumptionHistory: [],
  stores: [],
  storePriceRecords: [],
  updatedAt: nowIso(),
});
