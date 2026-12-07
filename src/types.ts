export type AppView = 'home' | 'inventory' | 'meals' | 'recipes' | 'shopping' | 'profile';

export type FoodCategory =
  | 'Fruits & légumes'
  | 'Frais'
  | 'Épicerie sèche'
  | 'Condiments & essentiels'
  | 'Protéines'
  | 'Surgelé'
  | 'Autre';

export type FoodDateType = 'DLC' | 'DDM' | 'ouverture' | 'congélation';
export type FoodStatus = 'fermé' | 'ouvert' | 'entamé';
export type FoodOwner = 'moi' | 'colocataire' | 'commun' | 'non défini';
export type ShoppingPriority = 'haute' | 'moyenne' | 'douce';
export type StorageIcon = 'fridge' | 'shelves' | 'jar' | 'snowflake' | 'box';
export type InventorySort = 'intelligent' | 'date' | 'nom' | 'favoris' | 'ajout récent';
export type ConsumptionAction = 'consommé' | 'jeté' | 'cuisiné';
export type Weekday = 'monday' | 'tuesday' | 'wednesday' | 'thursday' | 'friday' | 'saturday' | 'sunday';
export type MealFeedback = 'aimé' | 'bof' | 'pas aimé';
export type MicrophoneScope = 'repas' | 'application';
export type MealSlotId = 'petit-déjeuner' | 'déjeuner' | 'collation' | 'dîner';
export type GardenBedId = 'rythme' | 'cuisine' | 'anti-gaspi' | 'local-bio' | 'plaisir';
export type CalendarConnectionState = 'non-configuré' | 'à connecter' | 'connecté' | 'erreur';
export type BasilVoiceProvider = 'appareil' | 'elevenlabs';

export interface BasilVoicePreferences {
  provider?: BasilVoiceProvider;
  voiceURI?: string;
  elevenLabsVoiceId?: string;
  rate: number;
  pitch: number;
}

export interface KitchenEquipment {
  id: string;
  label: string;
  category: 'cuisson' | 'préparation' | 'autre';
  enabled: boolean;
  favorite?: boolean;
}

export interface MealWindow {
  id: MealSlotId;
  label: string;
  start: string;
  end: string;
  enabled: boolean;
  durationMinutes: number;
}

export interface CalendarPreferences {
  connectionState: CalendarConnectionState;
  calendarId?: string;
  calendarName?: string;
  readEventTitles: boolean;
  lastSyncedAt?: string;
  lastError?: string;
}

export interface GardenActivity {
  id: string;
  bedId: GardenBedId;
  title: string;
  source: 'repas' | 'stock' | 'courses' | 'planning';
  occurredAt: string;
}

export interface UsageStats {
  appSessions: number;
  lastSessionAt?: string;
  surpriseRecipeIds: string[];
}

export interface CalendarEventLink {
  id: string;
  localId: string;
  kind: 'meal' | 'prep' | 'shopping';
  providerEventId: string;
  calendarId: string;
  updatedAt: string;
  status: 'lié' | 'détaché';
}

export interface OpeningTimeRange {
  open: string;
  close: string;
}

export interface GroceryStore {
  id: string;
  name: string;
  shortName: string;
  enseigne?: string;
  address?: string;
  phone?: string;
  email?: string;
  website?: string;
  appUrl?: string;
  openingHours: Record<Weekday, OpeningTimeRange[]>;
  notes?: string;
  isFavorite?: boolean;
  isActive?: boolean;
  aliases?: string[];
}

export type PurchaseSource = 'manuel' | 'ticket' | 'import';

export interface ImportedRecipe {
  id: string;
  parentRecipeId?: string;
  extractionIncomplete?: boolean;
  preparationAdapted?: boolean;
  dietaryHints?: string[];
  variantSummary?: string;
  sources?: Array<{ title?: string; url?: string; locator?: string }>;
  title: string;
  ingredients: { name: string; quantity?: number; unit?: string }[];
  steps: string[];
  prepTimeMinutes?: number;
  tags: string[];
  notes?: string;
  baseServings?: number;
  isFavorite?: boolean;
  image?: string;
  requiredEquipment?: string[];
  optionalEquipment?: string[];
  sourceUrl?: string;
  sourceFormat?: 'manuel' | 'web' | 'pdf' | 'epub' | 'texte';
  sourceTitle?: string;
  addedAt: string;
}

export type HealthCue =
  | 'Repas simple et équilibré'
  | 'Bonne base végétale'
  | 'Pense à ajouter une protéine'
  | 'Utilise un aliment à consommer vite'
  | 'Attention : contient beaucoup de gluten'
  | 'Attention : contient beaucoup de lactose'
  | `À limiter : ${string}`
  | `Non adapté : ${string}`
  | `Allergie : ${string}`;

export interface DefaultExpirationDays {
  'Fruits & légumes': number;
  'Frais': number;
  'Épicerie sèche': number;
  'Protéines': number;
  'Surgelé': number;
  'Autre': number;
  'Fromage'?: number;
  'Oeufs'?: number;
  'Pain'?: number;
  'Poisson'?: number;
  'Restes cuisinés'?: number;
}

export interface PurchaseHistoryEntry {
  id: string;
  date: string;
  storeId?: string;
  storeName: string;
  items: {
    name: string;
    quantity: number;
    unit: string;
    price?: number;
  }[];
  totalPaid?: number;
  ticketText?: string;
  ticketFingerprint?: string;
  createdAt: string;
}

export interface UserProfile {
  id: string;
  name: string;
  cooksPerWeek: number;
  cookingStyle: string;
  managedMeals: string[];
  dietNotes: string;
  forbiddenFoods: string[];
  allergies: string[];
  limitedFoods: string[];
  goals: string[];
  preferences: {
    organic: boolean;
    local: boolean;
    shortSupplyChain: boolean;
    minimallyProcessed: boolean;
  };
  favoriteStores: string[];
  roommateStatus: 'à définir' | 'seul' | 'partagé';
  defaultOwner: FoodOwner;
  customUnits?: string[];
  defaultExpirationDays?: DefaultExpirationDays;
  microphoneScope?: MicrophoneScope;
  microphoneScopeConfigured?: boolean;
  basilVoice?: BasilVoicePreferences;
  kitchenEquipment?: KitchenEquipment[];
  mealWindows?: MealWindow[];
  minimumMealGapMinutes?: number;
  location?: {
    label: string;
    latitude: number;
    longitude: number;
    timeZone: string;
  };
  gardenEnabled?: boolean;
  calendar?: CalendarPreferences;
}

export interface StorageLocation {
  id: string;
  name: string;
  visible: boolean;
  sortOrder: number;
  isDefault: boolean;
  icon: StorageIcon;
}

export interface FoodItem {
  id: string;
  name: string;
  category: FoodCategory;
  quantity: number;
  unit: string;
  storageLocationId: string;
  expirationDate: string;
  dateType: FoodDateType;
  addedAt: string;
  isOrganic: boolean;
  isLocal: boolean;
  store: string;
  storeId?: string;
  status: FoodStatus;
  owner: FoodOwner;
  purchasePrice?: number;
  pricePerUnit?: number;
  pricePerUnitKind?: 'ticket' | 'calculé' | 'manuel';
  quantityPurchased?: number;
  unitPurchased?: string;
  purchaseDate?: string;
  purchaseSource?: PurchaseSource;
  notes: string;
  isFavorite?: boolean;
  reminderDaysBefore?: number;
}

export interface ConsumptionHistoryItem {
  id: string;
  foodName: string;
  category: FoodCategory;
  quantity: number;
  unit: string;
  action: ConsumptionAction;
  owner: FoodOwner;
  happenedAt: string;
  reason?: string;
}

export interface MealSuggestion {
  id: string;
  title: string;
  type: 'Repas express' | 'Repas équilibré' | 'Repas anti-gaspi';
  prepTimeMinutes: number;
  foodItemIds: string[];
  foodsUsed: string[];
  missingIngredients: string[];
  healthCue: HealthCue;
  reason: string;
  steps?: string[];
  planItemId?: string;
  recipeId?: string;
  inspiration?: string;
  balanceCue?: string;
  noveltyCue?: string;
}

export interface PreferenceMemory {
  likedIngredients: Record<string, number>;
  dislikedIngredients: Record<string, number>;
  likedMealStyles: Record<string, number>;
  dislikedMealStyles: Record<string, number>;
  recentlyCookedTitles: string[];
  lastFeedbackAt?: string;
}

export interface RecipeBookSource {
  id: string;
  title: string;
  author?: string;
  notebookLmUrl?: string;
  notes: string;
  enabled: boolean;
  addedAt: string;
}

export interface BookRecipe {
  id: string;
  sourceId?: string;
  title: string;
  ingredients: string[];
  tags: string[];
  prepTimeMinutes?: number;
  notes: string;
  addedAt: string;
}

export interface ShoppingItem {
  id: string;
  name: string;
  category: FoodCategory;
  quantity: number;
  unit: string;
  priority: ShoppingPriority;
  suggestedStore: string;
  organicRecommended: boolean;
  reason: string;
  source?: 'manuel' | 'recette' | 'suggestion';
  recipeIds?: string[];
  price?: number;
  purchased: boolean;
  createdAt: string;
}

export interface MealPlanItem {
  id: string;
  mealType: MealSlotId;
  title: string;
  plannedFor: string;
  foodItemIds: string[];
  notes: string;
  recipeId?: string;
  servings?: number;
  source?: 'recette' | 'suggestion';
  cookedAt?: string;
  scheduledStart?: string;
  scheduledEnd?: string;
}

export interface StorePriceRecord {
  id: string;
  productName: string;
  normalizedProductName?: string;
  storeId?: string;
  store: string;
  price: number;
  quantity: number;
  unit: string;
  pricePerUnit: number;
  pricePerLiter?: number;
  purchaseDate: string;
  isOrganic: boolean;
  isLocal: boolean;
  source: 'manuel' | 'ticket' | 'import' | 'futur-connecteur';
  confidence?: 'haute' | 'moyenne' | 'basse';
}

export interface AppData {
  /** false tant que l'écran d'accueil du premier lancement n'a pas été validé. */
  onboardingCompleted: boolean;
  profile: UserProfile;
  foods: FoodItem[];
  storageLocations: StorageLocation[];
  mealSuggestions: MealSuggestion[];
  shoppingItems: ShoppingItem[];
  mealPlan: MealPlanItem[];
  consumptionHistory: ConsumptionHistoryItem[];
  preferenceMemory: PreferenceMemory;
  recipeBookSources: RecipeBookSource[];
  bookRecipes: BookRecipe[];
  importedRecipes: ImportedRecipe[];
  stores: GroceryStore[];
  storePriceRecords: StorePriceRecord[];
  purchaseHistory: PurchaseHistoryEntry[];
  gardenActivities: GardenActivity[];
  usageStats: UsageStats;
  calendarEventLinks: CalendarEventLink[];
  updatedAt: string;
}
