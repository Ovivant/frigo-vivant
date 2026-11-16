import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react';
import { Layout } from './components/Layout';
import { ConfirmDialog } from './components/ConfirmDialog';
import { CookingSession, type CookingConsumption } from './components/CookingSession';
import { HomePage } from './pages/HomePage';
import { createDefaultData } from './data/defaultData';
import { updateMemoryFromMeal } from './lib/behavior';
import { daysUntil, isoInDays } from './lib/date';
import { defaultExpirationDaysFor, inferFoodCategory } from './lib/foodExpiration';
import { applyTicketMatches, type TicketMatches } from './lib/ticketMatching';
import { applySarahActions, type SarahAction, type SarahItem } from './lib/sarahActions';
import type { MealPick } from './lib/nextMeal';
import type { AppliedSarahActions } from './components/SarahChatSheet';
import { newId } from './lib/format';
import { mergeRecipeLibrary } from './lib/recipeLibrary';
import { allRecipes, findRecipe } from './lib/recipeCatalog';
import { isBlockedFoodName, isRecipeReady, recipeDiet } from './lib/health';
import { addGardenActivity, isPleasureRecipe } from './lib/garden';
import { createMonthPlanDraft, mealTitleForFood, type MonthPlanDraft } from './lib/monthPlanner';
import { appProgress, trackAppSession } from './lib/progression';
import { generateMealSuggestions } from './lib/meals';
import { schedulePlanItem } from './lib/mealRhythm';
import { recipeSuggestionFromPlan, rebuildRecipeShopping } from './lib/recipePlanning';
import { exportAppData, hasLocalAppData, latestRecoverySnapshot, loadAppData, parseImportedAppData, persistAppData, preserveRecoverySnapshot, saveAppData } from './lib/storage';
import { loadRemoteAppData, saveRemoteAppData } from './lib/supabaseSync';
import { decideSync, readSyncBaseline, writeSyncBaseline } from './lib/syncDecision';
import { beginGoogleCalendarConnection, getGoogleCalendarAvailability, reconcileGoogleCalendar, syncGoogleCalendar } from './lib/googleCalendar';
import { getCurrentSession, getSupabaseClient, isSupabaseConfigured, setAccountPassword, signInWithEmailLink, signInWithGoogle, signInWithPassword, signOut } from './lib/supabaseClient';
import { matchStoreFromText, parseTicketText, type ParsedTicketItem } from './lib/ticketParser';
import type {
  AppData,
  AppView,
  BookRecipe,
  ConsumptionAction,
  ConsumptionHistoryItem,
  FoodCategory,
  FoodItem,
  GroceryStore,
  ImportedRecipe,
  MealPlanItem,
  MealSlotId,
  OpeningTimeRange,
  MealSuggestion,
  PurchaseHistoryEntry,
  RecipeBookSource,
  ShoppingItem,
  StorageIcon,
  StorePriceRecord,
  UserProfile,
  Weekday,
} from './types';

// Les écrans secondaires sont chargés à la demande : l'accueil s'ouvre plus vite.
const InventoryPage = lazy(() => import('./pages/InventoryPage').then((module) => ({ default: module.InventoryPage })));
const MealsPage = lazy(() => import('./pages/MealsPage').then((module) => ({ default: module.MealsPage })));
const RecipesPage = lazy(() => import('./pages/RecipesPage').then((module) => ({ default: module.RecipesPage })));
const ProfilePage = lazy(() => import('./pages/ProfilePage').then((module) => ({ default: module.ProfilePage })));
const ShoppingPage = lazy(() => import('./pages/ShoppingPage').then((module) => ({ default: module.ShoppingPage })));
const MonthPlanSheet = lazy(() => import('./components/MonthPlanSheet').then((module) => ({ default: module.MonthPlanSheet })));

const unitFromCategory = (category: FoodCategory) => {
  if (category === 'Fruits & légumes') return 'pièce';
  if (category === 'Épicerie sèche') return 'paquet';
  if (category === 'Protéines') return 'portion';
  return 'article';
};

function App() {
  const [activeView, setActiveView] = useState<AppView>('home');
  const [sarahRecipeDraft, setSarahRecipeDraft] = useState('');
  const [data, setData] = useState<AppData>(() => trackAppSession(loadAppData()));
  const dataRef = useRef(data);
  dataRef.current = data;
  const hadLocalData = useRef(hasLocalAppData());
  const [remoteSyncReady, setRemoteSyncReady] = useState(false);
  const [remoteSyncStatus, setRemoteSyncStatus] = useState('Supabase : initialisation');
  const lastSyncedRevisionRef = useRef<string | null>(null);
  const remoteRevisionRef = useRef<string | null>(null);
  const syncAllowedRef = useRef(false);
  const syncQueueRef = useRef<Promise<void>>(Promise.resolve());
  const [authUserId, setAuthUserId] = useState<string | null>(null);
  const [isResetConfirmOpen, setIsResetConfirmOpen] = useState(false);
  const [cookingSuggestion, setCookingSuggestion] = useState<MealSuggestion | null>(null);
  const [pendingCookingSuggestion, setPendingCookingSuggestion] = useState<MealSuggestion | null>(null);
  const [authEmail, setAuthEmail] = useState<string | null>(null);
  const [calendarSyncStatus, setCalendarSyncStatus] = useState('Agenda Google : à connecter');
  const [monthPlanDraft, setMonthPlanDraft] = useState<MonthPlanDraft | null>(null);
  const [isPublishingMonth, setIsPublishingMonth] = useState(false);

  useEffect(() => {
    let cancelled = false;
    const supabase = getSupabaseClient();
    if (!supabase) {
      setRemoteSyncStatus('Supabase : à configurer');
      setRemoteSyncReady(true);
      return undefined;
    }

    const hydrate = async () => {
      const session = await getCurrentSession();
      if (cancelled) return;
      setAuthEmail(session?.user.email ?? null);
      setAuthUserId(session?.user.id ?? null);
      if (!session) {
        syncAllowedRef.current = false;
        setRemoteSyncStatus('Supabase : connexion Google requise');
        setRemoteSyncReady(true);
        return;
      }
      const remoteData = await loadRemoteAppData(session.user.id);
      if (cancelled) return;
      const current = dataRef.current;
      const decision = decideSync(current.updatedAt, remoteData?.updatedAt ?? null, hadLocalData.current, session.user.id, readSyncBaseline());
      remoteRevisionRef.current = remoteData?.updatedAt ?? null;
      if (decision === 'conflict') {
        syncAllowedRef.current = false;
        setRemoteSyncStatus('Supabase : conflit entre les données locales et distantes. Exporte tes données avant toute restauration.');
      } else if (decision === 'load' && remoteData) {
        syncAllowedRef.current = true;
        dataRef.current = remoteData;
        setData(persistAppData(remoteData));
        hadLocalData.current = true;
        lastSyncedRevisionRef.current = remoteData.updatedAt;
        writeSyncBaseline({ userId: session.user.id, localRevision: remoteData.updatedAt, remoteRevision: remoteData.updatedAt });
        setRemoteSyncStatus('Supabase : données distantes chargées');
      } else {
        syncAllowedRef.current = true;
        lastSyncedRevisionRef.current = decision === 'unchanged' ? current.updatedAt : null;
        setRemoteSyncStatus('Supabase : prêt');
      }
      setRemoteSyncReady(true);
    };
    void hydrate().catch(() => {
      if (!cancelled) {
        syncAllowedRef.current = false;
        setRemoteSyncStatus('Supabase : lecture impossible, sauvegarde en ligne suspendue.');
        setRemoteSyncReady(true);
      }
    });
    const { data: listener } = supabase.auth.onAuthStateChange((event, session) => {
      if (cancelled) return;
      setAuthEmail(session?.user.email ?? null);
      if (!session) { syncAllowedRef.current = false; setAuthUserId(null); setRemoteSyncStatus('Supabase : connexion Google requise'); }
      if (session && event === 'SIGNED_IN') { syncAllowedRef.current = false; setRemoteSyncReady(false); window.setTimeout(() => void hydrate().catch(() => { if (!cancelled) { syncAllowedRef.current = false; setRemoteSyncStatus('Supabase : lecture impossible, sauvegarde en ligne suspendue.'); setRemoteSyncReady(true); } }), 0); }
    });
    return () => {
      cancelled = true;
      listener.subscription.unsubscribe();
    };
  }, []);

  useEffect(() => {
    if (!remoteSyncReady || !authUserId || !isSupabaseConfigured() || !syncAllowedRef.current) return undefined;
    const revision = data.updatedAt;

    const timeout = window.setTimeout(() => {
      if (lastSyncedRevisionRef.current === revision) return;
      setRemoteSyncStatus('Supabase : synchronisation...');
      syncQueueRef.current = syncQueueRef.current.then(async () => {
        if (!syncAllowedRef.current || lastSyncedRevisionRef.current === revision) return;
        const result = await saveRemoteAppData(data, remoteRevisionRef.current, authUserId);
        if (!result.ok || !result.revision) { syncAllowedRef.current = false; setRemoteSyncStatus('Supabase : conflit détecté. Tes données locales sont conservées ; exporte-les avant restauration.'); return; }
        remoteRevisionRef.current = result.revision;
        lastSyncedRevisionRef.current = revision;
        hadLocalData.current = true;
        writeSyncBaseline({ userId: authUserId, localRevision: revision, remoteRevision: result.revision });
        setRemoteSyncStatus('Supabase : sauvegardé');
      }).catch(() => { syncAllowedRef.current = false; setRemoteSyncStatus('Supabase : sauvegarde impossible ; données locales conservées.'); });
    }, 900);

    return () => window.clearTimeout(timeout);
  }, [data, remoteSyncReady, authUserId]);

  useEffect(() => {
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.register('/sw.js').catch(() => undefined);
    }
  }, []);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const calendar = params.get('calendar');
    if (!calendar) return;
    if (calendar === 'connected') {
      updateData((current) => ({
        ...current,
        profile: { ...current.profile, calendar: { ...current.profile.calendar!, connectionState: 'connecté', lastError: undefined } },
      }));
      setCalendarSyncStatus('Agenda Google : connecté. Tu peux maintenant synchroniser les événements Sarah.');
    } else if (calendar === 'error') {
      const detail = params.get('detail') || 'La connexion Google Agenda n’a pas abouti.';
      setCalendarSyncStatus(detail);
    }
    window.history.replaceState({}, '', window.location.pathname);
  }, []);

  // Précharge les écrans secondaires une fois l'accueil affiché, pour qu'ils
  // soient en cache et disponibles hors ligne.
  useEffect(() => {
    const timer = window.setTimeout(() => {
      void import('./pages/InventoryPage');
      void import('./pages/MealsPage');
      void import('./pages/RecipesPage');
      void import('./pages/ShoppingPage');
      void import('./pages/ProfilePage');
      void import('./components/MonthPlanSheet');
    }, 2500);
    return () => window.clearTimeout(timer);
  }, []);

  const shoppingCount = useMemo(() => data.shoppingItems.filter((item) => !item.purchased).length, [data.shoppingItems]);
  const progress = useMemo(() => appProgress(data), [data]);
  const recipeLibrary = useMemo(() => allRecipes(data.importedRecipes), [data.importedRecipes]);
  const monthPlanOptions = useMemo(() => [
    ...recipeLibrary.filter((recipe) => isRecipeReady(recipe, data.profile)).map((recipe) => ({
      title: [recipe.title, ...recipeDiet(recipe, data.profile).warnings.map((term) => `à limiter : ${term}`)].join(' · '), recipeId: recipe.id,
    })),
    ...data.mealSuggestions.filter((item) => !isBlockedFoodName([...item.foodsUsed, ...item.missingIngredients].join(' '), data.profile)).map((suggestion) => ({ title: suggestion.title, recipeId: suggestion.recipeId, foodItemIds: suggestion.foodItemIds })),
    ...data.foods.filter((food) => !isBlockedFoodName(food.name, data.profile)).slice(0, 8).map((food) => ({ title: mealTitleForFood(food.name), foodItemIds: [food.id] })),
  ], [recipeLibrary, data.mealSuggestions, data.foods, data.profile]);
  const expiringFood = useMemo(() => [...data.foods]
    .filter((food) => food.quantity > 0 && daysUntil(food.expirationDate) <= 3)
    .sort((a, b) => a.expirationDate.localeCompare(b.expirationDate))[0], [data.foods]);

  const updateData = (recipe: (current: AppData) => AppData) => {
    hadLocalData.current = true;
    setData((current) => {
      const next = saveAppData(recipe(current));
      dataRef.current = next;
      return next;
    });
  };

  const saveFood = (food: FoodItem) => {
    updateData((current) => {
      const existingFood = current.foods.find((item) => item.id === food.id);
      const hasPrice = Number.isFinite(food.purchasePrice) || Number.isFinite(food.pricePerUnit);
      const purchaseChanged = !existingFood ||
        existingFood.purchasePrice !== food.purchasePrice ||
        existingFood.pricePerUnit !== food.pricePerUnit ||
        existingFood.quantityPurchased !== food.quantityPurchased ||
        existingFood.unitPurchased !== food.unitPurchased ||
        existingFood.purchaseDate !== food.purchaseDate ||
        existingFood.storeId !== food.storeId ||
        existingFood.store !== food.store;
      const priceRecords: StorePriceRecord[] = [];
      if (hasPrice && purchaseChanged) {
        priceRecords.push({
          id: newId('price'),
          productName: food.name,
          normalizedProductName: food.name.toLowerCase().trim(),
          storeId: food.storeId,
          store: food.store,
          price: food.purchasePrice ?? 0,
          quantity: food.quantityPurchased ?? food.quantity,
          unit: food.unitPurchased ?? food.unit,
          pricePerUnit: food.pricePerUnit ?? 0,
          purchaseDate: food.purchaseDate ?? new Date().toISOString().slice(0, 10),
          isOrganic: food.isOrganic,
          isLocal: food.isLocal,
          source: food.purchaseSource ?? 'manuel',
          confidence: 'haute',
        });
      }
      const foods = existingFood ? current.foods.map((item) => (item.id === food.id ? food : item)) : [food, ...current.foods];
      const next = {
        ...current,
        foods,
        storePriceRecords: priceRecords.length ? [...priceRecords, ...current.storePriceRecords] : current.storePriceRecords,
        shoppingItems: rebuildRecipeShopping(current.shoppingItems, current.mealPlan, current.importedRecipes, foods, current.profile),
      };
      return !existingFood && (food.isOrganic || food.isLocal)
        ? addGardenActivity(next, { bedId: 'local-bio', title: `${food.name} rejoint le jardin`, source: 'courses' })
        : next;
    });
  };

  const deleteFood = (foodId: string) => {
    updateData((current) => {
      const foods = current.foods.filter((item) => item.id !== foodId);
      return { ...current, foods, shoppingItems: rebuildRecipeShopping(current.shoppingItems, current.mealPlan, current.importedRecipes, foods, current.profile) };
    });
  };

  const recordFoodAction = (foodId: string, action: ConsumptionAction, reason?: string) => {
    updateData((current) => {
      const food = current.foods.find((item) => item.id === foodId);
      if (!food) return current;

      const historyItem: ConsumptionHistoryItem = {
        id: newId('history'),
        foodName: food.name,
        category: food.category,
        quantity: food.quantity,
        unit: food.unit,
        action,
        owner: food.owner,
        happenedAt: new Date().toISOString(),
        reason,
      };

      let next = {
        ...current,
        foods: current.foods.filter((item) => item.id !== foodId),
        consumptionHistory: [historyItem, ...current.consumptionHistory].slice(0, 80),
        shoppingItems: rebuildRecipeShopping(
          current.shoppingItems,
          current.mealPlan,
          current.importedRecipes,
          current.foods.filter((item) => item.id !== foodId),
          current.profile,
        ),
      };
      if (action === 'consommé') {
        next = addGardenActivity(next, { bedId: 'rythme', title: `Repas avec ${food.name}`, source: 'stock' });
        if (daysUntil(food.expirationDate) <= 3) next = addGardenActivity(next, { bedId: 'anti-gaspi', title: `${food.name} a été utilisé à temps`, source: 'stock' });
      }
      return next;
    });
  };

  const duplicateFood = (food: FoodItem) => {
    saveFood({
      ...food,
      id: newId('food'),
      addedAt: new Date().toISOString(),
      expirationDate: isoInDays(defaultExpirationDaysFor(food.category, data.profile)),
      dateType: food.category === 'Épicerie sèche' ? 'DDM' : 'DLC',
      purchasePrice: undefined,
      pricePerUnit: undefined,
      pricePerUnitKind: undefined,
      quantityPurchased: undefined,
      unitPurchased: undefined,
      purchaseDate: new Date().toISOString().slice(0, 10),
      purchaseSource: 'manuel',
      notes: food.notes ? `${food.notes} Copié depuis un favori ou un achat récent.` : 'Copié depuis un aliment existant.',
    });
  };

  const toggleFavorite = (foodId: string) => {
    updateData((current) => ({
      ...current,
      foods: current.foods.map((food) => (food.id === foodId ? { ...food, isFavorite: !food.isFavorite } : food)),
    }));
  };

  const adjustQuantity = (foodId: string, delta: number) => {
    updateData((current) => {
      const foods = current.foods.map((food) =>
        food.id === foodId ? { ...food, quantity: Math.max(0, Math.round((food.quantity + delta) * 10) / 10) } : food,
      );
      return { ...current, foods, shoppingItems: rebuildRecipeShopping(current.shoppingItems, current.mealPlan, current.importedRecipes, foods, current.profile) };
    });
  };

  const createQuickFood = (rawName: string): FoodItem => {
    // Detect store from quick add text
    const storeMatch = matchStoreFromText(rawName, data.stores, data.profile.favoriteStores[0] ?? '');

    // Parse price patterns before cleaning name
    const purchasePrice =
      rawName.match(/\bprix\s+(\d+(?:[,.]\d+)?)\b/i)?.[1] ??
      rawName.match(/(\d+(?:[,.]\d+)?)\s*€(?!\s*\/)/)?.[1];
    const pricePerUnit =
      rawName.match(/\bprix(?:kg|litre|l)\s+(\d+(?:[,.]\d+)?)\b/i)?.[1] ??
      rawName.match(/(\d+(?:[,.]\d+)?)\s*€\s*\/\s*(?:kg|l|litre)\b/i)?.[1];
    const kgMatch = rawName.match(/\b(\d+(?:[,.]\d+)?)\s*kg\b/i);
    const parsedQty = kgMatch ? Number(kgMatch[1].replace(',', '.')) : undefined;

    // Clean name: remove store keywords, price patterns, quantities
    const cleanedName = rawName
      .replace(/\bprix(?:kg|litre|l)?\s+\d+(?:[,.]\d+)?\b/gi, '')
      .replace(/\d+(?:[,.]\d+)?\s*€(?:\s*\/\s*(?:kg|l|litre))?\b/gi, '')
      .replace(/\b\d+(?:[,.]\d+)?\s*(?:kg|g|l|ml)\b/gi, '')
      .replace(/\b(?:aux\s+fermes\s+des\s+)?magasina\b/gi, '')
      .replace(/\bmagasinb\b|\bbiocoop\b/gi, '')
      .replace(/\bsuper\s*u\b|\blidl\b|\bfourche\b|\bla\s+fourche\b/gi, '')
      .replace(/\bmarché\b|\bmarche\b/gi, '')
      .replace(/\s+/g, ' ')
      .trim();

    const name = cleanedName || rawName;
    const category = inferFoodCategory(name);
    const storage = data.storageLocations.find((location) => location.id === (category === 'Épicerie sèche' ? 'placards' : 'frigo')) ?? data.storageLocations[0];

    return {
      id: newId('food'),
      name,
      category,
      quantity: parsedQty ?? 1,
      unit: parsedQty ? 'kg' : unitFromCategory(category),
      storageLocationId: storage?.id ?? 'frigo',
      expirationDate: isoInDays(defaultExpirationDaysFor(category, data.profile)),
      dateType: category === 'Épicerie sèche' ? 'DDM' : 'DLC',
      addedAt: new Date().toISOString(),
      isOrganic: /\b(bio|ab)\b/i.test(rawName) || data.profile.preferences.organic,
      isLocal: data.profile.preferences.local,
      store: storeMatch.store,
      storeId: storeMatch.storeId,
      status: 'fermé',
      owner: data.profile.defaultOwner,
      purchasePrice: purchasePrice ? Number(purchasePrice.replace(',', '.')) : undefined,
      pricePerUnit: pricePerUnit ? Number(pricePerUnit.replace(',', '.')) : undefined,
      pricePerUnitKind: pricePerUnit ? 'manuel' : undefined,
      notes: 'Ajout rapide.',
      isFavorite: false,
      reminderDaysBefore: category === 'Épicerie sèche' ? 10 : 3,
      purchaseSource: 'manuel',
      purchaseDate: new Date().toISOString().slice(0, 10),
    };
  };

  const addQuickFood = (name: string) => {
    saveFood(createQuickFood(name));
  };

  const foodFromSarah = (item: SarahItem): FoodItem => {
    const food = createQuickFood(item.name);
    return {
      ...food,
      quantity: item.quantity ?? food.quantity,
      unit: item.unit || (item.quantity ? 'pièce' : food.unit),
      notes: 'Ajouté avec Sarah. Date et rangement estimés.',
    };
  };

  /** Applique ce que Sarah a compris, et renvoie de quoi l'annuler d'un geste. */
  const applySarah = (actions: SarahAction[]): AppliedSarahActions => {
    const before = dataRef.current;
    const result = applySarahActions(before, actions, { recipes: recipeLibrary, makeFood: foodFromSarah });
    updateData(() => result.data);
    return {
      summary: result.summary,
      undo: () => updateData((current) => ({
        ...current,
        foods: before.foods,
        shoppingItems: before.shoppingItems,
        mealPlan: before.mealPlan,
        consumptionHistory: before.consumptionHistory,
      })),
    };
  };

  const addFoodsFromManualScan = (rawText: string) => {
    importTicketItems(parseTicketText(rawText, data.profile.favoriteStores[0] ?? '', data.stores));
  };

  const importTicketItems = (items: ParsedTicketItem[], matches: TicketMatches = {}, fingerprint?: string) => {
    const foods = items.map((item) => {
      const location =
        data.storageLocations.find((storage) => storage.id === item.storageHint) ??
        data.storageLocations.find((storage) => storage.name.toLowerCase().includes(item.storageHint)) ??
        data.storageLocations.find((storage) => storage.id === 'frigo') ??
        data.storageLocations[0];
      const food = createQuickFood(item.name);

      return {
        ...food,
        category: item.category,
        quantity: item.quantity,
        unit: item.unit,
        storageLocationId: location?.id ?? food.storageLocationId,
        expirationDate: item.expirationDate,
        dateType: item.dateType,
        isOrganic: item.isOrganic,
        store: item.store,
        storeId: item.storeId ?? food.storeId,
        purchasePrice: item.purchasePrice,
        pricePerUnit: item.pricePerUnit,
        pricePerUnitKind: item.pricePerUnitKind,
        purchaseSource: 'ticket' as const,
        purchaseDate: new Date().toISOString().slice(0, 10),
        quantityPurchased: item.quantity,
        unitPurchased: item.unit,
        notes: item.notes,
      };
    });

    updateData((current) => {
      if (fingerprint && current.purchaseHistory.some((entry) => entry.ticketFingerprint === fingerprint)) return current;
      const priceRecords: StorePriceRecord[] = foods
        .filter((food) => typeof food.purchasePrice === 'number' || typeof food.pricePerUnit === 'number')
        .map((food) => ({
          id: newId('price'),
          productName: food.name,
          normalizedProductName: food.name.toLowerCase().trim(),
          store: food.store,
          storeId: food.storeId,
          price: food.purchasePrice ?? 0,
          quantity: food.quantity,
          unit: food.unit,
          pricePerUnit: food.pricePerUnit ?? (food.purchasePrice && food.quantity ? food.purchasePrice / food.quantity : 0),
          purchaseDate: new Date().toISOString().slice(0, 10),
          isOrganic: food.isOrganic,
          isLocal: food.isLocal,
          source: 'ticket' as const,
          confidence: 'moyenne' as const,
        }));

      const storeName = foods[0]?.store ?? current.profile.favoriteStores[0] ?? '';
      const store = current.stores.find((entry) => entry.shortName === storeName);
      const totalPaid = foods.reduce((sum, food) => sum + (food.purchasePrice ?? 0), 0);
      const historyEntry: PurchaseHistoryEntry = {
        id: newId('purchase'),
        date: new Date().toISOString().slice(0, 10),
        storeId: store?.id,
        storeName,
        items: foods.map((food) => ({
          name: food.name,
          quantity: food.quantity,
          unit: food.unit,
          price: food.purchasePrice,
        })),
        totalPaid: totalPaid || undefined,
        ticketText: items.map((item) => item.rawLine).join('\n'),
        ticketFingerprint: fingerprint,
        createdAt: new Date().toISOString(),
      };

      const nextFoods = [...foods, ...current.foods];
      let next = {
        ...current,
        foods: nextFoods,
        storePriceRecords: [...priceRecords, ...current.storePriceRecords],
        purchaseHistory: [historyEntry, ...current.purchaseHistory].slice(0, 50),
        shoppingItems: rebuildRecipeShopping(applyTicketMatches(current.shoppingItems, items, matches), current.mealPlan, current.importedRecipes, nextFoods, current.profile),
      };
      if (foods.some((food) => food.isOrganic || food.isLocal)) {
        next = addGardenActivity(next, { bedId: 'local-bio', title: 'Des produits choisis avec attention', source: 'courses' });
      }
      return next;
    });
  };

  const updateStoreHours = (storeId: string, day: Weekday, ranges: OpeningTimeRange[]) => {
    updateData((current) => ({
      ...current,
      stores: current.stores.map((store) =>
        store.id === storeId
          ? { ...store, openingHours: { ...store.openingHours, [day]: ranges } }
          : store,
      ),
    }));
  };

  const saveStore = (store: GroceryStore) => {
    updateData((current) => {
      const exists = current.stores.some((s) => s.id === store.id);
      return {
        ...current,
        stores: exists ? current.stores.map((s) => (s.id === store.id ? store : s)) : [...current.stores, store],
      };
    });
  };

  const deleteStore = (storeId: string) => {
    updateData((current) => ({
      ...current,
      stores: current.stores.filter((s) => s.id !== storeId),
    }));
  };

  const updateShoppingItemStore = (itemId: string, storeName: string) => {
    updateData((current) => ({
      ...current,
      shoppingItems: current.shoppingItems.map((item) =>
        item.id === itemId ? { ...item, suggestedStore: storeName } : item,
      ),
    }));
  };

  // Un article issu d'une recette devient manuel une fois modifié : sinon la prochaine reconstruction de la liste écraserait la modification.
  const updateShoppingItem = (itemId: string, patch: Partial<Pick<ShoppingItem, 'name' | 'quantity' | 'unit' | 'category'>>) => {
    updateData((current) => ({
      ...current,
      shoppingItems: current.shoppingItems.map((item) =>
        item.id === itemId ? { ...item, ...patch, source: item.source === 'recette' ? 'manuel' : item.source } : item,
      ),
    }));
  };

  const removeShoppingItems = (itemIds: string[]) => {
    updateData((current) => ({
      ...current,
      shoppingItems: current.shoppingItems.filter((item) => !itemIds.includes(item.id)),
    }));
  };

  const freezeFood = (foodId: string) => {
    updateData((current) => {
      const freezer = current.storageLocations.find((location) => location.id === 'congelateur') ?? current.storageLocations.find((location) => /cong/i.test(location.name));
      if (!freezer) return current;

      return {
        ...current,
        storageLocations: current.storageLocations.map((location) => (location.id === freezer.id ? { ...location, visible: true } : location)),
        foods: current.foods.map((food) =>
          food.id === foodId
            ? {
                ...food,
                storageLocationId: freezer.id,
                dateType: 'congélation',
                expirationDate: isoInDays(90),
                status: 'fermé',
                notes: food.notes ? `${food.notes} Congelé aujourd'hui.` : 'Congelé aujourd\'hui.',
              }
            : food,
        ),
      };
    });
  };

  const moveFood = (foodId: string, locationId: string) => {
    updateData((current) => ({
      ...current,
      foods: current.foods.map((food) => (food.id === foodId ? { ...food, storageLocationId: locationId } : food)),
    }));
  };

  const addLocation = (name: string, icon: StorageIcon = 'box') => {
    updateData((current) => ({
      ...current,
      storageLocations: [
        ...current.storageLocations,
        {
          id: newId('storage'),
          name,
          visible: true,
          sortOrder: Math.max(0, ...current.storageLocations.map((location) => location.sortOrder)) + 1,
          isDefault: false,
          icon,
        },
      ],
    }));
  };

  const setLocationVisible = (id: string, visible: boolean) => {
    updateData((current) => ({
      ...current,
      storageLocations: current.storageLocations.map((location) => (location.id === id ? { ...location, visible } : location)),
    }));
  };

  const renameLocation = (id: string, name: string) => {
    updateData((current) => ({
      ...current,
      storageLocations: current.storageLocations.map((location) => (location.id === id ? { ...location, name } : location)),
    }));
  };

  const moveLocation = (id: string, direction: 'up' | 'down') => {
    updateData((current) => {
      const sorted = [...current.storageLocations].sort((a, b) => a.sortOrder - b.sortOrder);
      const index = sorted.findIndex((location) => location.id === id);
      const targetIndex = direction === 'up' ? index - 1 : index + 1;
      if (index < 0 || targetIndex < 0 || targetIndex >= sorted.length) return current;

      const currentLocation = sorted[index];
      const targetLocation = sorted[targetIndex];

      return {
        ...current,
        storageLocations: current.storageLocations.map((location) => {
          if (location.id === currentLocation.id) return { ...location, sortOrder: targetLocation.sortOrder };
          if (location.id === targetLocation.id) return { ...location, sortOrder: currentLocation.sortOrder };
          return location;
        }),
      };
    });
  };

  const generateSuggestions = () => {
    updateData((current) => ({
      ...current,
      mealSuggestions: generateMealSuggestions(
        current.foods,
        current.profile,
        current.shoppingItems,
        current.preferenceMemory,
        current.bookRecipes,
      ),
    }));
  };

  const addMissingToShopping = (suggestion: MealSuggestion) => {
    updateData((current) => {
      const inventoryNames = new Set(current.foods.map((food) => food.name.toLowerCase()));
      const shoppingNames = new Set(current.shoppingItems.map((item) => item.name.toLowerCase()));

      const newItems: ShoppingItem[] = suggestion.missingIngredients
        .filter((name) => !inventoryNames.has(name.toLowerCase()) && !shoppingNames.has(name.toLowerCase()))
        .map((name) => {
          const category = inferFoodCategory(name);
          return {
            id: newId('shop'),
            name,
            category,
            quantity: 1,
            unit: unitFromCategory(category),
            priority: 'moyenne',
            suggestedStore: current.profile.favoriteStores[0] ?? '',
            organicRecommended: current.profile.preferences.organic,
            reason: `Manquant pour ${suggestion.title}.`,
            purchased: false,
            createdAt: new Date().toISOString(),
          };
        });

      return { ...current, shoppingItems: [...current.shoppingItems, ...newItems] };
    });
    setActiveView('shopping');
  };

  const openCookingSession = (suggestion: MealSuggestion) => {
    const recipe = findRecipe(data.importedRecipes, suggestion.recipeId);
    if ((recipe && !isRecipeReady(recipe, data.profile)) || isBlockedFoodName([...suggestion.foodsUsed, ...suggestion.missingIngredients].join(' '), data.profile)) return;
    setCookingSuggestion(suggestion);
  };

  const completeCookingSession = (suggestion: MealSuggestion, consumptions: CookingConsumption[]) => {
    const quantitiesByFoodId = new Map(consumptions.map((item) => [item.foodId, item.quantity]));
    const happenedAt = new Date().toISOString();

    updateData((current) => {
      const history: ConsumptionHistoryItem[] = [];
      const consumedFoodIds: string[] = [];
      const foods = current.foods.reduce<FoodItem[]>((remainingFoods, food) => {
        const requestedQuantity = quantitiesByFoodId.get(food.id) ?? 0;
        const consumedQuantity = Math.max(0, Math.min(food.quantity, requestedQuantity));
        if (!consumedQuantity) {
          remainingFoods.push(food);
          return remainingFoods;
        }

        history.push({
          id: newId('history'),
          foodName: food.name,
          category: food.category,
          quantity: Math.round(consumedQuantity * 1000) / 1000,
          unit: food.unit,
          action: 'cuisiné',
          owner: food.owner,
          happenedAt,
          reason: suggestion.title,
        });
        consumedFoodIds.push(food.id);

        const quantityLeft = Math.round((food.quantity - consumedQuantity) * 1000) / 1000;
        if (quantityLeft > 0) remainingFoods.push({ ...food, quantity: quantityLeft, status: 'entamé' });
        return remainingFoods;
      }, []);

      const mealPlan = suggestion.planItemId
        ? current.mealPlan.map((item) => item.id === suggestion.planItemId ? { ...item, cookedAt: happenedAt } : item)
        : [
            {
              id: newId('meal'),
              mealType: 'dîner' as const,
              title: suggestion.title,
              plannedFor: happenedAt.slice(0, 10),
              foodItemIds: consumedFoodIds,
              notes: suggestion.reason,
              recipeId: suggestion.recipeId,
              source: 'suggestion' as const,
              cookedAt: happenedAt,
            },
            ...current.mealPlan,
          ];

      let next = {
        ...current,
        foods,
        mealSuggestions: current.mealSuggestions.filter((item) => item.id !== suggestion.id),
        consumptionHistory: [...history, ...current.consumptionHistory].slice(0, 80),
        preferenceMemory: updateMemoryFromMeal(current.preferenceMemory, suggestion, 'aimé'),
        mealPlan,
        shoppingItems: rebuildRecipeShopping(current.shoppingItems, mealPlan, current.importedRecipes, foods, current.profile),
      };
      next = addGardenActivity(next, { bedId: 'cuisine', title: `${suggestion.title} est prêt`, source: 'repas', occurredAt: happenedAt });
      next = addGardenActivity(next, { bedId: 'rythme', title: 'Un rendez-vous avec toi', source: 'repas', occurredAt: happenedAt });
      if (current.foods.some((food) => quantitiesByFoodId.has(food.id) && daysUntil(food.expirationDate) <= 3)) {
        next = addGardenActivity(next, { bedId: 'anti-gaspi', title: 'Des ingrédients utilisés à temps', source: 'repas', occurredAt: happenedAt });
      }
      const recipe = findRecipe(current.importedRecipes, suggestion.recipeId);
      if (isPleasureRecipe(recipe?.tags ?? [], suggestion.title)) {
        next = addGardenActivity(next, { bedId: 'plaisir', title: `Place au plaisir : ${suggestion.title}`, source: 'repas', occurredAt: happenedAt });
      }
      return next;
    });
    setCookingSuggestion(null);
    setActiveView('home');
  };

  const dislikeMeal = (suggestionId: string) => {
    updateData((current) => ({
      ...current,
      mealSuggestions: current.mealSuggestions.filter((suggestion) => suggestion.id !== suggestionId),
    }));
  };

  const recordMealFeedback = (suggestion: MealSuggestion, feedback: 'aimé' | 'bof' | 'pas aimé') => {
    updateData((current) => ({
      ...current,
      preferenceMemory: updateMemoryFromMeal(current.preferenceMemory, suggestion, feedback),
    }));
  };

  const addRecipeSource = (source: Omit<RecipeBookSource, 'id' | 'addedAt' | 'enabled'>) => {
    updateData((current) => ({
      ...current,
      recipeBookSources: [
        {
          id: newId('recipe-source'),
          title: source.title,
          author: source.author,
          notebookLmUrl: source.notebookLmUrl,
          notes: source.notes,
          enabled: true,
          addedAt: new Date().toISOString(),
        },
        ...current.recipeBookSources,
      ],
    }));
  };

  const addBookRecipe = (recipe: Omit<BookRecipe, 'id' | 'addedAt'>) => {
    updateData((current) => ({
      ...current,
      bookRecipes: [
        {
          id: newId('book-recipe'),
          ...recipe,
          addedAt: new Date().toISOString(),
        },
        ...current.bookRecipes,
      ],
    }));
  };

  const importRecipes = (recipes: ImportedRecipe[]) => {
    updateData((current) => ({
      ...current,
      importedRecipes: mergeRecipeLibrary(current.importedRecipes ?? [], recipes).recipes,
    }));
  };

  const addRecipe = (recipe: ImportedRecipe) => {
    updateData((current) => {
      const existing = findRecipe(current.importedRecipes, recipe.id);
      const importedRecipes = existing
        ? [recipe, ...current.importedRecipes.filter((item) => item.id !== recipe.id)]
        : mergeRecipeLibrary(current.importedRecipes, [recipe]).recipes;
      return { ...current, importedRecipes, shoppingItems: rebuildRecipeShopping(current.shoppingItems, current.mealPlan, importedRecipes, current.foods, current.profile) };
    });
  };

  const discoverSurpriseRecipe = (recipeId: string) => {
    updateData((current) => current.usageStats.surpriseRecipeIds.includes(recipeId) ? current : ({
      ...current,
      usageStats: {
        ...current.usageStats,
        surpriseRecipeIds: [recipeId, ...current.usageStats.surpriseRecipeIds],
      },
    }));
  };

  const toggleRecipeFavorite = (recipeId: string) => {
    updateData((current) => {
      const recipe = findRecipe(current.importedRecipes, recipeId);
      return recipe ? { ...current, importedRecipes: [{ ...recipe, isFavorite: !recipe.isFavorite }, ...current.importedRecipes.filter((item) => item.id !== recipeId)] } : current;
    });
  };

  const planRecipe = (recipe: ImportedRecipe, plannedFor: string, servings: number) => {
    if (!isRecipeReady(recipe, data.profile)) return;
    updateData((current) => {
      const plannedItem = schedulePlanItem({
          id: newId('meal'),
          mealType: 'dîner' as const,
          title: recipe.title,
          plannedFor,
          foodItemIds: [],
          notes: 'Ajouté depuis la bibliothèque de recettes.',
          recipeId: recipe.id,
          servings,
          source: 'recette' as const,
        }, current.profile);
      const mealPlan = [
        plannedItem,
        ...current.mealPlan,
      ];
      let next = {
        ...current,
        mealPlan,
        shoppingItems: rebuildRecipeShopping(current.shoppingItems, mealPlan, current.importedRecipes, current.foods, current.profile),
      };
      return next;
    });
    setActiveView('meals');
  };

  // Déplacer un repas change sa date, son moment, et ses horaires : on recalcule les créneaux
  // pour que la synchronisation Google Agenda puisse mettre l'événement à jour.
  const rescheduleMeal = (planItemId: string, patch: { plannedFor?: string; mealType?: MealSlotId }) => {
    updateData((current) => ({
      ...current,
      mealPlan: current.mealPlan.map((item) => item.id === planItemId
        ? schedulePlanItem({ ...item, ...patch, scheduledStart: undefined, scheduledEnd: undefined }, current.profile)
        : item),
    }));
  };

  const removePlannedRecipe = (planItemId: string) => {
    updateData((current) => {
      const mealPlan = current.mealPlan.filter((item) => item.id !== planItemId);
      return {
        ...current,
        mealPlan,
        shoppingItems: rebuildRecipeShopping(current.shoppingItems, mealPlan, current.importedRecipes, current.foods, current.profile),
      };
    });
  };

  const updatePlannedRecipeServings = (planItemId: string, delta: number) => {
    updateData((current) => {
      const mealPlan = current.mealPlan.map((item) => item.id === planItemId
        ? { ...item, servings: Math.max(1, (item.servings ?? 1) + delta) }
        : item,
      );
      return {
        ...current,
        mealPlan,
        shoppingItems: rebuildRecipeShopping(current.shoppingItems, mealPlan, current.importedRecipes, current.foods, current.profile),
      };
    });
  };

  const cookPick = (pick: MealPick) => {
    if (pick.planItem) { cookPlannedRecipe(pick.planItem); return; }
    if (!pick.recipe) return;
    const preview: MealPlanItem = { id: 'now', mealType: pick.target.slot, title: pick.recipe.title, plannedFor: pick.target.date, foodItemIds: [], notes: '', recipeId: pick.recipe.id, servings: pick.recipe.baseServings, source: 'recette' };
    openCookingSession({ ...recipeSuggestionFromPlan(preview, pick.recipe, data.foods), id: `recipe-now-${pick.recipe.id}`, planItemId: undefined, reason: pick.reason });
  };

  const planPicks = (picks: MealPick[]) => {
    updateData((current) => {
      const added = picks
        .filter((pick) => pick.recipe && isRecipeReady(pick.recipe, current.profile))
        .map((pick) => schedulePlanItem({
          id: newId('meal'), mealType: pick.target.slot, title: pick.recipe!.title, plannedFor: pick.target.date, foodItemIds: [],
          notes: 'Prévu depuis l’accueil.', recipeId: pick.recipe!.id, servings: pick.recipe!.baseServings, source: 'recette',
        }, current.profile));
      const taken = new Set(added.map((item) => `${item.plannedFor}:${item.mealType}`));
      const mealPlan = [...added, ...current.mealPlan.filter((item) => item.cookedAt || !taken.has(`${item.plannedFor}:${item.mealType}`))];
      return { ...current, mealPlan, shoppingItems: rebuildRecipeShopping(current.shoppingItems, mealPlan, current.importedRecipes, current.foods, current.profile) };
    });
  };

  const cookPlannedRecipe = (planItem: MealPlanItem) => {
    const recipe = findRecipe(data.importedRecipes, planItem.recipeId);
    if (!recipe) return;
    openCookingSession(recipeSuggestionFromPlan(planItem, recipe, data.foods));
  };

  const toggleShoppingPurchased = (id: string) => {
    updateData((current) => ({
      ...current,
      shoppingItems: current.shoppingItems.map((item) => (item.id === id ? { ...item, purchased: !item.purchased } : item)),
    }));
  };

  const addManualShoppingItem = (name: string, category: FoodCategory) => {
    updateData((current) => {
      const normalizedName = name.trim();
      if (!normalizedName) return current;
      const inventoryNames = new Set(current.foods.map((food) => food.name.toLowerCase()));
      const shoppingNames = new Set(current.shoppingItems.map((item) => item.name.toLowerCase()));
      if (inventoryNames.has(normalizedName.toLowerCase()) || shoppingNames.has(normalizedName.toLowerCase())) return current;

      return {
        ...current,
        shoppingItems: [
          ...current.shoppingItems,
          {
            id: newId('shop'),
            name: normalizedName,
            category,
            quantity: 1,
            unit: unitFromCategory(category),
            priority: 'douce',
            suggestedStore: current.profile.favoriteStores[0] ?? '',
            organicRecommended: current.profile.preferences.organic,
            reason: 'Ajout manuel.',
            purchased: false,
            createdAt: new Date().toISOString(),
          },
        ],
      };
    });
  };

  const addPurchasedToInventory = () => {
    updateData((current) => {
      const fridge = current.storageLocations.find((location) => location.id === 'frigo') ?? current.storageLocations[0];
      const cupboard = current.storageLocations.find((location) => location.id === 'placards') ?? fridge;
      const purchased = current.shoppingItems.filter((item) => item.purchased);
      const newFoods: FoodItem[] = purchased.map((item) => {
          const location = item.category === 'Épicerie sèche' ? cupboard : fridge;
          const store = current.stores.find((entry) => entry.shortName === item.suggestedStore);
          const unitIsWeighted = ['kg', 'g', 'l', 'L', 'litre', 'ml'].includes(item.unit);
          const normalizedQuantity = item.unit === 'g' || item.unit === 'ml' ? item.quantity / 1000 : item.quantity;
          const calculatedPricePerUnit = item.price && normalizedQuantity && unitIsWeighted ? item.price / normalizedQuantity : undefined;
          return {
            id: newId('food'),
            name: item.name,
            category: item.category,
            quantity: item.quantity,
            unit: item.unit,
            storageLocationId: location.id,
            expirationDate: isoInDays(defaultExpirationDaysFor(item.category, current.profile)),
            dateType: item.category === 'Épicerie sèche' ? 'DDM' : 'DLC',
            addedAt: new Date().toISOString(),
            isOrganic: item.organicRecommended,
            isLocal: current.profile.preferences.local,
            store: item.suggestedStore,
            storeId: store?.id,
            status: 'fermé',
            owner: current.profile.defaultOwner,
            purchasePrice: item.price,
            pricePerUnit: calculatedPricePerUnit,
            pricePerUnitKind: calculatedPricePerUnit ? 'calculé' : undefined,
            quantityPurchased: item.quantity,
            unitPurchased: item.unit,
            purchaseSource: 'manuel',
            purchaseDate: new Date().toISOString().slice(0, 10),
            notes: item.reason,
          };
        });

      const priceRecords: StorePriceRecord[] = newFoods
        .filter((food) => Number.isFinite(food.purchasePrice) || Number.isFinite(food.pricePerUnit))
        .map((food) => ({
          id: newId('price'),
          productName: food.name,
          normalizedProductName: food.name.toLowerCase().trim(),
          store: food.store,
          storeId: food.storeId,
          price: food.purchasePrice ?? 0,
          quantity: food.quantityPurchased ?? food.quantity,
          unit: food.unitPurchased ?? food.unit,
          pricePerUnit: food.pricePerUnit ?? 0,
          purchaseDate: food.purchaseDate ?? new Date().toISOString().slice(0, 10),
          isOrganic: food.isOrganic,
          isLocal: food.isLocal,
          source: 'manuel',
          confidence: 'haute',
        }));

      // Create purchase history entry
      const storeName = purchased[0]?.suggestedStore ?? current.profile.favoriteStores[0] ?? '';
      const storeObj = current.stores.find((s) => s.shortName === storeName);
      const totalPaid = purchased.reduce((sum, item) => sum + (item.price ?? 0), 0);
      const historyEntry: PurchaseHistoryEntry = {
        id: newId('purchase'),
        date: new Date().toISOString().slice(0, 10),
        storeId: storeObj?.id,
        storeName,
        items: purchased.map((item) => ({ name: item.name, quantity: item.quantity, unit: item.unit, price: item.price })),
        totalPaid: totalPaid || undefined,
        createdAt: new Date().toISOString(),
      };

      const foods = [...newFoods, ...current.foods];
      const remainingShoppingItems = current.shoppingItems.filter((item) => !item.purchased);
      let next = {
        ...current,
        foods,
        shoppingItems: rebuildRecipeShopping(remainingShoppingItems, current.mealPlan, current.importedRecipes, foods, current.profile),
        storePriceRecords: [...priceRecords, ...current.storePriceRecords],
        purchaseHistory: [historyEntry, ...(current.purchaseHistory ?? [])].slice(0, 50),
      };
      if (newFoods.some((food) => food.isOrganic || food.isLocal)) {
        next = addGardenActivity(next, { bedId: 'local-bio', title: 'Des produits choisis avec attention', source: 'courses' });
      }
      return next;
    });
    setActiveView('inventory');
  };

  const clearHistory = () => {
    updateData((current) => ({ ...current, consumptionHistory: [] }));
  };

  const reusePurchaseList = (entry: PurchaseHistoryEntry) => {
    updateData((current) => {
      const existingNames = new Set(current.shoppingItems.map((i) => i.name.toLowerCase()));
      const newItems: ShoppingItem[] = entry.items
        .filter((i) => !existingNames.has(i.name.toLowerCase()))
        .map((i) => ({
          id: newId('shop'),
          name: i.name,
          category: inferFoodCategory(i.name),
          quantity: i.quantity,
          unit: i.unit,
          priority: 'moyenne',
          suggestedStore: entry.storeName,
          organicRecommended: current.profile.preferences.organic,
          reason: 'Rechargé depuis historique.',
          price: i.price,
          purchased: false,
          createdAt: new Date().toISOString(),
        }));
      return { ...current, shoppingItems: [...current.shoppingItems, ...newItems] };
    });
  };

  const updateProfile = (profile: UserProfile) => {
    updateData((current) => ({
      ...current,
      profile,
      shoppingItems: rebuildRecipeShopping(current.shoppingItems, current.mealPlan, current.importedRecipes, current.foods, profile),
    }));
  };

  const changeView = (view: AppView) => {
    setCookingSuggestion(null);
    setPendingCookingSuggestion(null);
    setActiveView(view);
  };

  const importData = async (file: File) => {
    const imported = await parseImportedAppData(file);
    const next = saveAppData(imported);
    hadLocalData.current = true;
    dataRef.current = next;
    setData(next);
  };

  const resetDemoData = () => {
    const next = saveAppData(createDefaultData());
    hadLocalData.current = true;
    dataRef.current = next;
    setData(next);
  };

  const syncNow = async () => {
    setRemoteSyncStatus('Supabase : synchronisation...');
    try {
      await syncQueueRef.current;
      const session = await getCurrentSession();
      if (!session) { setRemoteSyncStatus('Supabase : connexion Google requise'); return; }
      const remote = await loadRemoteAppData(session.user.id);
      const current = dataRef.current;
      const decision = decideSync(current.updatedAt, remote?.updatedAt ?? null, hadLocalData.current, session.user.id, readSyncBaseline());
      remoteRevisionRef.current = remote?.updatedAt ?? null;
      if (decision === 'conflict') { syncAllowedRef.current = false; setRemoteSyncStatus('Supabase : conflit entre les données locales et distantes. Exporte tes données avant toute restauration.'); return; }
      if (decision === 'load' && remote) {
        dataRef.current = remote;
        setData(persistAppData(remote));
        hadLocalData.current = true;
        lastSyncedRevisionRef.current = remote.updatedAt;
        writeSyncBaseline({ userId: session.user.id, localRevision: remote.updatedAt, remoteRevision: remote.updatedAt });
      } else if (decision === 'create' || decision === 'upload') {
        const result = await saveRemoteAppData(current, remoteRevisionRef.current, session.user.id);
        if (!result.ok || !result.revision) { syncAllowedRef.current = false; setRemoteSyncStatus('Supabase : conflit détecté. Tes données locales sont conservées.'); return; }
        remoteRevisionRef.current = result.revision;
        lastSyncedRevisionRef.current = current.updatedAt;
        hadLocalData.current = true;
        writeSyncBaseline({ userId: session.user.id, localRevision: current.updatedAt, remoteRevision: result.revision });
      }
      syncAllowedRef.current = true;
      setRemoteSyncStatus('Supabase : sauvegardé');
    } catch { syncAllowedRef.current = false; setRemoteSyncStatus('Supabase : synchronisation impossible ; données locales conservées.'); }
  };

  const restoreRemote = async () => {
    syncAllowedRef.current = false;
    setRemoteSyncStatus('Supabase : lecture de la sauvegarde...');
    try {
      await syncQueueRef.current;
      const session = await getCurrentSession();
      if (!session) { setRemoteSyncStatus('Supabase : connexion Google requise'); return; }
      const remote = await loadRemoteAppData(session.user.id);
      if (!remote) { setRemoteSyncStatus('Supabase : aucune sauvegarde distante à restaurer.'); return; }
      if (!preserveRecoverySnapshot(dataRef.current)) { setRemoteSyncStatus('Supabase : restauration annulée, impossible de protéger une copie locale. Exporte tes données et libère de l’espace.'); return; }
      dataRef.current = remote;
      setData(persistAppData(remote));
      remoteRevisionRef.current = remote.updatedAt;
      lastSyncedRevisionRef.current = remote.updatedAt;
      hadLocalData.current = true;
      writeSyncBaseline({ userId: session.user.id, localRevision: remote.updatedAt, remoteRevision: remote.updatedAt });
      syncAllowedRef.current = true;
      setRemoteSyncStatus('Supabase : sauvegarde restaurée ; copie locale précédente conservée.');
    } catch { setRemoteSyncStatus('Supabase : restauration impossible ; données locales conservées.'); }
  };

  const keepLocal = async () => {
    syncAllowedRef.current = false;
    setRemoteSyncStatus('Supabase : vérification avant sauvegarde...');
    try {
      await syncQueueRef.current;
      const session = await getCurrentSession();
      if (!session) { setRemoteSyncStatus('Supabase : connexion Google requise'); return; }
      const remote = await loadRemoteAppData(session.user.id);
      if (remote && !preserveRecoverySnapshot(remote)) { setRemoteSyncStatus('Supabase : sauvegarde annulée, impossible de conserver la version distante sur cet appareil.'); return; }
      const current = dataRef.current;
      const result = await saveRemoteAppData(current, remote?.updatedAt ?? null, session.user.id);
      if (!result.ok || !result.revision) { setRemoteSyncStatus('Supabase : les données distantes ont changé. Vérifie-les avant de réessayer.'); return; }
      remoteRevisionRef.current = result.revision;
      lastSyncedRevisionRef.current = current.updatedAt;
      hadLocalData.current = true;
      writeSyncBaseline({ userId: session.user.id, localRevision: current.updatedAt, remoteRevision: result.revision });
      syncAllowedRef.current = true;
      setRemoteSyncStatus('Supabase : données de cet appareil sauvegardées ; ancienne version distante conservée localement.');
    } catch { setRemoteSyncStatus('Supabase : sauvegarde impossible ; les données sont conservées.'); }
  };

  const connectGoogle = async () => {
    try {
      await signInWithGoogle();
    } catch (error) {
      setRemoteSyncStatus(error instanceof Error ? `Supabase : ${error.message}` : 'Supabase : connexion impossible');
    }
  };

  const connectWithEmail = async (email: string) => {
    try {
      await signInWithEmailLink(email);
      setRemoteSyncStatus(`Lien de connexion envoyé à ${email}. Ouvre-le sur cet appareil.`);
      return true;
    } catch (error) {
      setRemoteSyncStatus(error instanceof Error ? `Connexion : ${error.message}` : 'Connexion impossible.');
      return false;
    }
  };

  const connectWithPassword = async (email: string, password: string) => {
    try {
      await signInWithPassword(email, password);
      setRemoteSyncStatus('Connexion réussie.');
      return true;
    } catch (error) {
      setRemoteSyncStatus(error instanceof Error && /invalid login/i.test(error.message) ? 'Connexion : e-mail ou mot de passe incorrect.' : error instanceof Error ? `Connexion : ${error.message}` : 'Connexion impossible.');
      return false;
    }
  };

  const savePassword = async (password: string) => {
    try {
      await setAccountPassword(password);
      setRemoteSyncStatus('Connexion : mot de passe enregistré. Tu peux le remplir la prochaine fois.');
      return true;
    } catch (error) {
      setRemoteSyncStatus(error instanceof Error ? `Connexion : ${error.message}` : 'Connexion : mot de passe non enregistré.');
      return false;
    }
  };

  const disconnectGoogle = async () => {
    try {
      await signOut();
      setAuthEmail(null);
      setRemoteSyncStatus('Supabase : connexion Google requise');
      setCalendarSyncStatus('Agenda Google : déconnecté de l’application');
    } catch (error) {
      setCalendarSyncStatus(error instanceof Error ? error.message : 'Déconnexion impossible.');
    }
  };

  const connectCalendar = async () => {
    setCalendarSyncStatus('Agenda Google : ouverture de la connexion sécurisée...');
    try {
      await beginGoogleCalendarConnection();
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Connexion Agenda impossible.';
      setCalendarSyncStatus(message);
      updateData((current) => ({ ...current, profile: { ...current.profile, calendar: { ...current.profile.calendar!, connectionState: 'erreur', lastError: message } } }));
    }
  };

  const syncCalendar = async (snapshot = data) => {
    if (snapshot.profile.calendar?.connectionState !== 'connecté') {
      setCalendarSyncStatus('Connecte d’abord Google Agenda dans le profil.');
      return;
    }
    setCalendarSyncStatus('Agenda Google : synchronisation des événements Sarah...');
    try {
      const reconciled = await reconcileGoogleCalendar(snapshot.calendarEventLinks);
      const result = await syncGoogleCalendar(snapshot.mealPlan, snapshot.shoppingItems, snapshot.profile, reconciled.links.length ? reconciled.links : snapshot.calendarEventLinks);
      updateData((current) => ({
        ...current,
        calendarEventLinks: result.links,
        profile: { ...current.profile, calendar: { ...current.profile.calendar!, connectionState: 'connecté', lastSyncedAt: new Date().toISOString() } },
      }));
      setCalendarSyncStatus(result.message || 'Agenda Google : événements Sarah à jour.');
    } catch (error) {
      setCalendarSyncStatus(error instanceof Error ? error.message : 'Synchronisation Agenda impossible.');
    }
  };

  const createMonthPlan = async () => {
    const monthStart = new Date();
    const monthEnd = new Date(monthStart);
    monthEnd.setDate(monthEnd.getDate() + 28);
    let busySlots: { start: string; end: string }[] = [];

    if (data.profile.calendar?.connectionState === 'connecté') {
      try {
        const availability = await getGoogleCalendarAvailability(monthStart.toISOString(), monthEnd.toISOString());
        busySlots = availability.busy;
        setCalendarSyncStatus('Agenda Google : créneaux occupés pris en compte pour le brouillon.');
      } catch (error) {
        setCalendarSyncStatus(error instanceof Error ? error.message : 'Agenda Google indisponible : brouillon créé sans les créneaux occupés.');
      }
    }

    setMonthPlanDraft(createMonthPlanDraft(data, monthStart, busySlots));
  };

  const publishMonthPlan = async () => {
    if (!monthPlanDraft) return;
    setIsPublishingMonth(true);
    const keys = new Set(data.mealPlan.map((item) => `${item.plannedFor}:${item.recipeId ?? item.title}`));
    const additions = monthPlanDraft.items.filter((item) => {
      const recipe = findRecipe(data.importedRecipes, item.recipeId);
      return (!item.recipeId || (recipe && isRecipeReady(recipe, data.profile))) &&
        !isBlockedFoodName(data.foods.filter((food) => item.foodItemIds.includes(food.id)).map((food) => food.name).join(' '), data.profile) &&
        !keys.has(`${item.plannedFor}:${item.recipeId ?? item.title}`);
    });
    const nextData = saveAppData({
      ...data,
      mealPlan: [...additions, ...data.mealPlan],
      shoppingItems: rebuildRecipeShopping(data.shoppingItems, [...additions, ...data.mealPlan], data.importedRecipes, data.foods, data.profile),
    });
    setData(nextData);
    setMonthPlanDraft(null);
    setActiveView('meals');
    if (nextData.profile.calendar?.connectionState === 'connecté') await syncCalendar(nextData);
    setIsPublishingMonth(false);
  };

  return (
    <>
    <Layout activeView={activeView} onChangeView={changeView} shoppingCount={shoppingCount} onOpenProfile={() => changeView('profile')} expiringFood={expiringFood} progress={progress}>
      <Suspense fallback={<p className="p-6 text-center text-sm text-stone-500">Chargement…</p>}>
      {activeView === 'home' ? (
        <HomePage
          profile={data.profile}
          foods={data.foods}
          storageLocations={data.storageLocations}
          mealPlan={data.mealPlan}
          recipes={recipeLibrary}
          shoppingItems={data.shoppingItems}
          preferenceMemory={data.preferenceMemory}
          onGoInventory={() => changeView('inventory')}
          onGoMeals={() => changeView('meals')}
          onGoShopping={() => changeView('shopping')}
          onCreateMonthPlan={createMonthPlan}
          onCook={cookPick}
          onPlanPicks={planPicks}
          onApplySarahActions={applySarah}
          onDraftSarahRecipe={(text) => { setSarahRecipeDraft(text); changeView('recipes'); }}
        />
      ) : null}

      {activeView === 'inventory' ? (
        <InventoryPage
          profile={data.profile}
          foods={data.foods}
          locations={data.storageLocations}
          stores={data.stores}
          onSaveFood={saveFood}
          onDeleteFood={deleteFood}
          onConsume={(foodId) => recordFoodAction(foodId, 'consommé')}
          onFreeze={freezeFood}
          onDiscard={(foodId) => recordFoodAction(foodId, 'jeté')}
          onMoveFood={moveFood}
          onDuplicateFood={duplicateFood}
          onToggleFavorite={toggleFavorite}
          onAdjustQuantity={adjustQuantity}
          onQuickAddFood={addQuickFood}
          onManualScan={addFoodsFromManualScan}
          onReactivateLocation={(locationId) => setLocationVisible(locationId, true)}
          onClearHistory={clearHistory}
          consumptionHistory={data.consumptionHistory}
        />
      ) : null}

      {activeView === 'meals' ? (
        <MealsPage
          suggestions={data.mealSuggestions}
          preferenceMemory={data.preferenceMemory}
          recipeBookSources={data.recipeBookSources}
          bookRecipes={data.bookRecipes}
          importedRecipes={recipeLibrary}
          profile={data.profile}
          mealPlan={data.mealPlan}
          onGenerate={generateSuggestions}
          onCook={openCookingSession}
          onAddMissing={addMissingToShopping}
          onDislike={dislikeMeal}
          onFeedback={recordMealFeedback}
          onAddRecipeSource={addRecipeSource}
          onAddBookRecipe={addBookRecipe}
          onImportRecipes={importRecipes}
          onGoRecipes={() => changeView('recipes')}
          onCookPlannedRecipe={cookPlannedRecipe}
          onRemovePlannedRecipe={removePlannedRecipe}
          onUpdatePlannedRecipeServings={updatePlannedRecipeServings}
          onRescheduleMeal={rescheduleMeal}
          calendarConnected={data.profile.calendar?.connectionState === 'connecté'}
          onConnectCalendar={connectCalendar}
        />
      ) : null}

      {activeView === 'recipes' ? (
        <RecipesPage
          initialDraft={sarahRecipeDraft}
          onConsumeInitialDraft={() => setSarahRecipeDraft('')}
          recipes={recipeLibrary}
          recipeBookSources={data.recipeBookSources}
          foods={data.foods}
          profile={data.profile}
          mealPlan={data.mealPlan}
          discoveredRecipeIds={data.usageStats.surpriseRecipeIds}
          onAddRecipe={addRecipe}
          onImportRecipes={importRecipes}
          onAddRecipeSource={addRecipeSource}
          onDiscoverRecipe={discoverSurpriseRecipe}
          onPlanRecipe={planRecipe}
          onToggleFavorite={toggleRecipeFavorite}
        />
      ) : null}

      {activeView === 'shopping' ? (
        <ShoppingPage
          profile={data.profile}
          foods={data.foods}
          locations={data.storageLocations}
          items={data.shoppingItems}
          stores={data.stores}
          storePriceRecords={data.storePriceRecords}
          onTogglePurchased={toggleShoppingPurchased}
          onAddManualItem={addManualShoppingItem}
          onAddPurchasedToInventory={addPurchasedToInventory}
          onUpdateStoreHours={updateStoreHours}
          onImportTicketItems={importTicketItems}
          onUpdateShoppingItemStore={updateShoppingItemStore}
          onUpdateShoppingItem={updateShoppingItem}
          onRemoveShoppingItems={removeShoppingItems}
          purchaseHistory={data.purchaseHistory ?? []}
          onReusePurchaseList={reusePurchaseList}
        />
      ) : null}

      {activeView === 'profile' ? (
        <>
          <ProfilePage
            profile={data.profile}
            locations={data.storageLocations}
            stores={data.stores}
            onUpdateProfile={updateProfile}
            onRenameLocation={renameLocation}
            onAddLocation={addLocation}
            onToggleLocationVisible={setLocationVisible}
            onMoveLocation={moveLocation}
            onSaveStore={saveStore}
            onDeleteStore={deleteStore}
            onExport={() => exportAppData(data)}
            onImport={importData}
            remoteSyncStatus={remoteSyncStatus}
            lastUpdatedAt={data.updatedAt}
            onSyncNow={syncNow}
            onRestoreRemote={restoreRemote}
            onKeepLocal={keepLocal}
            onExportRecovery={() => { const snapshot = latestRecoverySnapshot(); if (snapshot) exportAppData(snapshot); else setRemoteSyncStatus('Supabase : aucune copie de sécurité disponible sur cet appareil.'); }}
            authEmail={authEmail}
            onSignInGoogle={connectGoogle}
            onSignInEmail={connectWithEmail}
            onSignInPassword={connectWithPassword}
            onSetPassword={savePassword}
            onSignOut={disconnectGoogle}
            onConnectCalendar={connectCalendar}
            onSyncCalendar={syncCalendar}
            calendarSyncStatus={calendarSyncStatus}
          />
          <button type="button" className="secondary-button w-full" onClick={() => setIsResetConfirmOpen(true)}>
            Réinitialiser les données d'exemple
          </button>
          {isResetConfirmOpen ? (
            <ConfirmDialog
              title="Réinitialiser l’application ?"
              message="Tes aliments, courses, historiques et préférences actuels seront remplacés par les données d’exemple. Exporte d’abord tes données si tu veux les conserver."
              confirmLabel="Réinitialiser"
              destructive
              onCancel={() => setIsResetConfirmOpen(false)}
              onConfirm={() => {
                resetDemoData();
                setIsResetConfirmOpen(false);
              }}
            />
          ) : null}
        </>
      ) : null}
      </Suspense>
    </Layout>
    {monthPlanDraft ? <Suspense fallback={null}><MonthPlanSheet draft={monthPlanDraft} options={monthPlanOptions} onChange={setMonthPlanDraft} onClose={() => setMonthPlanDraft(null)} onConfirm={() => void publishMonthPlan()} isPublishing={isPublishingMonth} /></Suspense> : null}

    {pendingCookingSuggestion ? (
      <div className="fixed inset-0 z-[70] flex items-end bg-black/40 p-4 sm:items-center" onClick={() => setPendingCookingSuggestion(null)}>
        <section className="w-full max-w-md rounded-[8px] bg-white p-5 shadow-xl" role="dialog" aria-modal="true" aria-labelledby="microphone-scope-title" onClick={(event) => event.stopPropagation()}>
          <p className="text-sm font-bold text-leaf-700">Sarah</p>
          <h2 id="microphone-scope-title" className="mt-1 text-xl font-black text-stone-950">Où Sarah peut-elle écouter ?</h2>
          <p className="mt-2 text-sm leading-6 text-stone-600">Le micro reste coupé jusqu’à ce que tu appuies sur Parler. Tu pourras modifier ce choix dans ton profil.</p>
          <div className="mt-5 grid gap-3">
            <button
              type="button"
              className="primary-button w-full justify-start !px-4 text-left"
              onClick={() => {
                updateData((current) => ({ ...current, profile: { ...current.profile, microphoneScope: 'repas', microphoneScopeConfigured: true } }));
                setCookingSuggestion(pendingCookingSuggestion);
                setPendingCookingSuggestion(null);
              }}
            >
              Seulement pendant les repas
            </button>
            <button
              type="button"
              className="secondary-button w-full justify-start !px-4 text-left"
              onClick={() => {
                updateData((current) => ({ ...current, profile: { ...current.profile, microphoneScope: 'application', microphoneScopeConfigured: true } }));
                setCookingSuggestion(pendingCookingSuggestion);
                setPendingCookingSuggestion(null);
              }}
            >
              Dans toute l’application
            </button>
            <button type="button" className="secondary-button w-full" onClick={() => setPendingCookingSuggestion(null)}>Pas maintenant</button>
          </div>
        </section>
      </div>
    ) : null}

    {cookingSuggestion ? (
      <CookingSession
        suggestion={cookingSuggestion}
        recipe={findRecipe(data.importedRecipes, cookingSuggestion.recipeId)}
        servings={data.mealPlan.find((item) => item.id === cookingSuggestion.planItemId)?.servings}
        foods={data.foods}
        voice={data.profile.basilVoice}
        onClose={() => setCookingSuggestion(null)}
        onComplete={(consumptions) => completeCookingSession(cookingSuggestion, consumptions)}
      />
    ) : null}
    </>
  );
}

export default App;
