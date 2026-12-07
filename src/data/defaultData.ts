import type { AppData, BookRecipe, GroceryStore, RecipeBookSource, StorageLocation, UserProfile } from '../types';
import { createDefaultPreferenceMemory } from '../lib/behavior';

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
  customUnits: ['pièce', 'kg', 'g', 'litre', 'ml', 'paquet', 'boîte', 'bouteille', 'botte', 'tranche'],
  defaultExpirationDays: {
    'Fruits & légumes': 6,
    'Frais': 7,
    'Épicerie sèche': 365,
    'Protéines': 7,
    'Surgelé': 90,
    'Autre': 14,
    'Fromage': 10,
    'Oeufs': 21,
    'Pain': 4,
    'Poisson': 2,
    'Restes cuisinés': 3,
  },
  microphoneScope: 'repas',
  microphoneScopeConfigured: false,
  basilVoice: { provider: 'elevenlabs', rate: 0.92, pitch: 1.02 },
  kitchenEquipment: [
    { id: 'four', label: 'Four', category: 'cuisson', enabled: true },
    { id: 'plaques', label: 'Plaques de cuisson', category: 'cuisson', enabled: true, favorite: true },
  ],
  mealWindows: [
    { id: 'petit-déjeuner', label: 'Petit-déjeuner', start: '07:30', end: '09:30', enabled: true, durationMinutes: 25 },
    { id: 'déjeuner', label: 'Déjeuner', start: '12:00', end: '14:00', enabled: true, durationMinutes: 35 },
    { id: 'collation', label: 'Collation', start: '16:00', end: '17:30', enabled: false, durationMinutes: 20 },
    { id: 'dîner', label: 'Dîner', start: '19:00', end: '21:30', enabled: true, durationMinutes: 40 },
  ],
  minimumMealGapMinutes: 120,
  gardenEnabled: true,
  calendar: {
    connectionState: 'à connecter',
    readEventTitles: true,
  },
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
  { id: 'cellier', name: 'Cellier', visible: true, sortOrder: 5, isDefault: true, icon: 'jar' },
  { id: 'cave', name: 'Cave', visible: true, sortOrder: 6, isDefault: true, icon: 'jar' },
  { id: 'garage', name: 'Garage', visible: true, sortOrder: 7, isDefault: true, icon: 'box' },
  { id: 'cagibi', name: 'Cagibi', visible: true, sortOrder: 8, isDefault: true, icon: 'box' },
  { id: 'garde-manger', name: 'Garde-manger', visible: true, sortOrder: 9, isDefault: true, icon: 'shelves' },
];

/** Aucun magasin par défaut : chacun ajoute les siens. */
export const defaultStores: GroceryStore[] = [];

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
  isFavorite: true,
  isActive: true,
  openingHours: { monday: [], tuesday: [], wednesday: [], thursday: [], friday: [], saturday: [], sunday: [] },
  notes: 'Horaires à renseigner.',
});

/** Ajoute une fiche magasin pour chaque nom qui n'en a pas encore. */
export const withStoresFor = (stores: GroceryStore[], names: string[]): GroceryStore[] => {
  const known = new Set(stores.flatMap((store) => [store.name, store.shortName]).map((name) => name.toLowerCase()));
  const added = names.filter((name) => !known.has(name.toLowerCase())).map(createStore);
  return added.length ? [...stores, ...added] : stores;
};

const defaultRecipeBookSources = (): RecipeBookSource[] => [
  {
    id: 'source-notebooklm-cuisine',
    title: 'Bibliothèque recettes NotebookLM',
    notebookLmUrl: 'https://notebooklm.google.com/',
    notes: 'Colle ici le lien partagé de ton notebook cuisine quand il est prêt.',
    enabled: true,
    addedAt: nowIso(),
  },
];

const defaultBookRecipes = (): BookRecipe[] => [
  {
    id: 'book-recipe-legumes-rotis',
    sourceId: 'source-notebooklm-cuisine',
    title: 'Légumes rôtis, œuf et sauce citronnée',
    ingredients: ['légumes', 'œufs', 'citron', 'huile d\'olive'],
    tags: ['équilibré', 'anti-routine', 'végétal'],
    prepTimeMinutes: 30,
    notes: 'Exemple de recette de livre à remplacer par tes propres recettes.',
    addedAt: nowIso(),
  },
];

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
  preferenceMemory: createDefaultPreferenceMemory(),
  recipeBookSources: defaultRecipeBookSources(),
  bookRecipes: defaultBookRecipes(),
  importedRecipes: [],
  stores: defaultStores,
  storePriceRecords: [],
  purchaseHistory: [],
  gardenActivities: [],
  usageStats: { appSessions: 0, surpriseRecipeIds: [] },
  calendarEventLinks: [],
  updatedAt: nowIso(),
});
