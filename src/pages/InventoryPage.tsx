import { Check, ClipboardList, ListChecks, MoveRight, Plus, RotateCcw, Search, Sparkles, Trash2, Zap, LayoutGrid, List, Package, Apple, Snowflake, CookingPot, Milk, Wheat } from 'lucide-react';
import { useCallback, useMemo, useState } from 'react';
import { EmptyState } from '../components/EmptyState';
import { FoodCard } from '../components/FoodCard';
import { FoodForm } from '../components/FoodForm';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { Toast } from '../components/Toast';
import type { ConsumptionHistoryItem, FoodItem, GroceryStore, InventorySort, StorageLocation, UserProfile } from '../types';
import { daysUntil, sortByExpiration } from '../lib/date';

type InventoryFilter = 'Tous' | 'À manger vite' | 'Frigo' | 'Placards' | 'Bio' | 'Ouverts' | 'Favoris' | 'Rappels';

const filters: InventoryFilter[] = ['Tous', 'À manger vite', 'Frigo', 'Placards', 'Bio', 'Ouverts', 'Favoris', 'Rappels'];
const sortOptions: Array<{ id: InventorySort; label: string }> = [
  { id: 'intelligent', label: 'Tri intelligent' },
  { id: 'date', label: 'Date' },
  { id: 'nom', label: 'Nom' },
  { id: 'favoris', label: 'Favoris' },
  { id: 'ajout récent', label: 'Ajout récent' },
];
const quickSuggestions = ['Œufs', 'Pommes', 'Tofu', 'Courgettes', 'Riz complet', 'Lentilles'];

interface InventoryPageProps {
  profile: UserProfile;
  foods: FoodItem[];
  locations: StorageLocation[];
  stores: GroceryStore[];
  onSaveFood: (food: FoodItem) => void;
  onDeleteFood: (foodId: string) => void;
  onConsume: (foodId: string) => void;
  onFreeze: (foodId: string) => void;
  onDiscard: (foodId: string) => void;
  onMoveFood: (foodId: string, locationId: string) => void;
  onDuplicateFood: (food: FoodItem) => void;
  onToggleFavorite: (foodId: string) => void;
  onAdjustQuantity: (foodId: string, delta: number) => void;
  onQuickAddFood: (name: string) => void;
  onManualScan: (rawText: string) => void;
  onReactivateLocation: (locationId: string) => void;
  onClearHistory: () => void;
  consumptionHistory: ConsumptionHistoryItem[];
}

export function InventoryPage({
  profile,
  foods,
  locations,
  stores,
  onSaveFood,
  onDeleteFood,
  onConsume,
  onFreeze,
  onDiscard,
  onMoveFood,
  onDuplicateFood,
  onToggleFavorite,
  onAdjustQuantity,
  onQuickAddFood,
  onManualScan,
  onReactivateLocation,
  onClearHistory,
  consumptionHistory,
}: InventoryPageProps) {
  const [query, setQuery] = useState('');
  const [display, setDisplay] = useState<'list' | 'grid'>('list');
  const [filter, setFilter] = useState<InventoryFilter>('Tous');
  const [sort, setSort] = useState<InventorySort>('intelligent');
  const [editingFood, setEditingFood] = useState<FoodItem | undefined>();
  const [isFoodFormOpen, setIsFoodFormOpen] = useState(false);
  const [isAddMenuOpen, setIsAddMenuOpen] = useState(false);
  const [clearHistoryConfirm, setClearHistoryConfirm] = useState(false);
  const [quickName, setQuickName] = useState('');
  const [scanText, setScanText] = useState('');
  const [deleteConfirmId, setDeleteConfirmId] = useState<string | null>(null);
  const [isBulkEditing, setIsBulkEditing] = useState(false);
  const [selectedFoodIds, setSelectedFoodIds] = useState<Set<string>>(new Set());
  const [bulkDestinationId, setBulkDestinationId] = useState('');
  const [isBulkDeleteConfirmOpen, setIsBulkDeleteConfirmOpen] = useState(false);
  const [toast, setToast] = useState('');

  const showToast = useCallback((msg: string) => setToast(msg), []);

  const locationById = useMemo(() => new Map(locations.map((location) => [location.id, location])), [locations]);
  const hiddenLocations = locations.filter((location) => !location.visible);

  const reminderFoods = useMemo(
    () => sortByExpiration(foods).filter((food) => daysUntil(food.expirationDate) <= (food.reminderDaysBefore ?? 3)),
    [foods],
  );

  const filteredFoods = useMemo(() => {
    const sortedFoods = [...foods].sort((a, b) => {
      if (sort === 'nom') return a.name.localeCompare(b.name, 'fr');
      if (sort === 'favoris') return Number(Boolean(b.isFavorite)) - Number(Boolean(a.isFavorite)) || daysUntil(a.expirationDate) - daysUntil(b.expirationDate);
      if (sort === 'ajout récent') return new Date(b.addedAt).getTime() - new Date(a.addedAt).getTime();

      const urgencySort = daysUntil(a.expirationDate) - daysUntil(b.expirationDate);
      if (sort === 'date') return urgencySort;
      return (
        Number(Boolean(b.isFavorite)) - Number(Boolean(a.isFavorite)) ||
        urgencySort ||
        Number(a.status === 'fermé') - Number(b.status === 'fermé')
      );
    });

    return sortedFoods.filter((food) => {
      const matchesSearch = [food.name, food.category, food.store, food.notes].join(' ').toLowerCase().includes(query.toLowerCase());
      const location = locationById.get(food.storageLocationId);
      const matchesFilter =
        filter === 'Tous' ||
        (filter === 'À manger vite' && daysUntil(food.expirationDate) <= 7) ||
        (filter === 'Frigo' && location?.name.toLowerCase().includes('frigo')) ||
        (filter === 'Placards' && location?.name.toLowerCase().includes('placard')) ||
        (filter === 'Bio' && food.isOrganic) ||
        (filter === 'Ouverts' && food.status !== 'fermé') ||
        (filter === 'Favoris' && food.isFavorite) ||
        (filter === 'Rappels' && daysUntil(food.expirationDate) <= (food.reminderDaysBefore ?? 3));

      return matchesSearch && matchesFilter;
    });
  }, [filter, foods, locationById, query, sort]);

  const groupedFoods = useMemo(() => {
    return [...locations]
      .sort((a, b) => a.sortOrder - b.sortOrder)
      .map((location) => ({
        location,
        foods: filteredFoods.filter((food) => food.storageLocationId === location.id),
      }))
      .filter((group) => group.location.visible || group.foods.length > 0);
  }, [filteredFoods, locations]);

  const deleteTarget = deleteConfirmId ? foods.find((f) => f.id === deleteConfirmId) : null;

  const openAddFood = () => {
    setEditingFood(undefined);
    setIsFoodFormOpen(true);
    setIsAddMenuOpen(false);
  };

  const toggleBulkEditing = () => {
    setIsBulkEditing((active) => !active);
    setSelectedFoodIds(new Set());
    setBulkDestinationId('');
  };
  const toggleFoodSelection = (foodId: string) => {
    setSelectedFoodIds((current) => {
      const next = new Set(current);
      if (next.has(foodId)) next.delete(foodId);
      else next.add(foodId);
      return next;
    });
  };
  const selectVisibleFoods = () => setSelectedFoodIds(new Set(filteredFoods.map((food) => food.id)));
  const moveSelectedFoods = () => {
    if (!bulkDestinationId || !selectedFoodIds.size) return;
    selectedFoodIds.forEach((foodId) => onMoveFood(foodId, bulkDestinationId));
    showToast(`${selectedFoodIds.size} produit${selectedFoodIds.size > 1 ? 's' : ''} déplacé${selectedFoodIds.size > 1 ? 's' : ''}`);
    setSelectedFoodIds(new Set());
  };

  return (
    <>
      <section className="app-panel p-4">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 className="text-2xl font-black text-stone-950">Inventaire</h2>
            <p className="mt-1 text-sm leading-6 text-stone-600">{foods.length} aliment{foods.length > 1 ? 's' : ''}. Ajout rapide juste ici.</p>
          </div>
          <div className="flex shrink-0 gap-2">
            <button type="button" className={`secondary-button !min-h-12 !px-3 ${isBulkEditing ? '!border-leaf-600 !bg-leaf-100' : ''}`} onClick={toggleBulkEditing} aria-pressed={isBulkEditing}>
              <ListChecks aria-hidden className="h-5 w-5" />
              {isBulkEditing ? 'Terminer' : 'Modifier'}
            </button>
            <button
              type="button"
              className="secondary-button !min-h-12 !px-3"
              onClick={() => setIsAddMenuOpen((open) => !open)}
              aria-expanded={isAddMenuOpen}
              aria-label="Ajouter"
            >
              <Plus aria-hidden className="h-5 w-5" />
            </button>
          </div>
        </div>

        <form
          className="mt-4 grid gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            if (!quickName.trim()) return;
            onQuickAddFood(quickName.trim());
            showToast(`${quickName.trim()} ajouté au frais`);
            setQuickName('');
          }}
        >
          <label className="field-label">
            Ajout ultra rapide
            <div className="mt-1 grid grid-cols-[1fr_3.5rem] gap-2">
              <input className="field" value={quickName} onChange={(event) => setQuickName(event.target.value)} placeholder="Ex. tomates, tofu, riz..." />
              <button type="submit" className="primary-button !px-0" aria-label="Ajouter rapidement">
                <Zap aria-hidden className="h-5 w-5" />
              </button>
            </div>
          </label>
          <div className="flex gap-2 overflow-x-auto pb-1">
            {quickSuggestions.map((name) => (
              <button key={name} type="button" className="chip shrink-0" onClick={() => { onQuickAddFood(name); showToast(`${name} ajouté`); }}>
                {name}
              </button>
            ))}
          </div>
        </form>

        {isAddMenuOpen ? (
          <div className="mt-4 grid gap-2 rounded-[8px] border border-leaf-100 bg-oat-50 p-3">
            <form
              className="grid gap-2 rounded-[8px] border border-leaf-100 bg-white p-3"
              onSubmit={(event) => {
                event.preventDefault();
                if (!scanText.trim()) return;
                onManualScan(scanText);
                setScanText('');
                setIsAddMenuOpen(false);
                showToast('Produits importés depuis le scan');
              }}
            >
              <label className="field-label">
                Scan manuel simplifié
                <textarea
                  className="field mt-1 min-h-24 py-3"
                  value={scanText}
                  onChange={(event) => setScanText(event.target.value)}
                  placeholder={'Une ligne par aliment\nEx. tomates 4 frigo 2026-05-15'}
                />
              </label>
              <button type="submit" className="secondary-button justify-start">
                <ClipboardList aria-hidden className="h-5 w-5" />
                Ajouter les lignes
              </button>
            </form>

            <button type="button" className="secondary-button justify-start" onClick={openAddFood}>
              <Plus aria-hidden className="h-5 w-5" />
              Ajouter un aliment
            </button>
            {hiddenLocations.length ? (
              <div className="grid gap-2">
                {hiddenLocations.map((location) => (
                  <button key={location.id} type="button" className="secondary-button justify-start" onClick={() => onReactivateLocation(location.id)}>
                    <RotateCcw aria-hidden className="h-5 w-5" />
                    Réactiver {location.name}
                  </button>
                ))}
              </div>
            ) : null}
          </div>
        ) : null}
      </section>

      {isBulkEditing ? (
        <section className="app-panel space-y-3 p-4">
          <div className="flex items-center justify-between gap-3">
            <p className="text-sm font-black text-stone-950">{selectedFoodIds.size} sélectionné{selectedFoodIds.size > 1 ? 's' : ''}</p>
            <button type="button" className="text-sm font-bold text-leaf-700" onClick={selectVisibleFoods}>Tout sélectionner</button>
          </div>
          <div className="grid grid-cols-[1fr_auto] gap-2">
            <select className="field !min-h-12" value={bulkDestinationId} onChange={(event) => setBulkDestinationId(event.target.value)} aria-label="Déplacer les produits sélectionnés">
              <option value="">Déplacer vers…</option>
              {locations.filter((location) => location.visible).map((location) => <option key={location.id} value={location.id}>{location.name}</option>)}
            </select>
            <button type="button" className="secondary-button !min-h-12 !px-4" onClick={moveSelectedFoods} disabled={!bulkDestinationId || !selectedFoodIds.size} aria-label="Déplacer la sélection"><MoveRight aria-hidden className="h-5 w-5" /></button>
          </div>
          <button type="button" className="danger-button w-full" onClick={() => setIsBulkDeleteConfirmOpen(true)} disabled={!selectedFoodIds.size}><Trash2 aria-hidden className="h-5 w-5" />Supprimer la sélection</button>
        </section>
      ) : null}

      {isFoodFormOpen ? (
        <FoodForm
          food={editingFood}
          profile={profile}
          locations={locations}
          stores={stores}
          onCancel={() => { setIsFoodFormOpen(false); setEditingFood(undefined); }}
          onSave={(food) => {
            onSaveFood(food);
            setIsFoodFormOpen(false);
            setEditingFood(undefined);
            showToast(editingFood ? 'Produit mis à jour' : 'Produit ajouté');
          }}
          onDelete={(foodId) => {
            setIsFoodFormOpen(false);
            setEditingFood(undefined);
            setDeleteConfirmId(foodId);
          }}
        />
      ) : null}

      {deleteTarget ? (
        <ConfirmDialog
          title="Supprimer ce produit ?"
          message={`Supprimer « ${deleteTarget.name} » de l'inventaire ? Cette action est définitive. Ce n'est ni "consommé" ni "jeté", c'est un retrait (erreur de saisie, doublon…).`}
          confirmLabel="Supprimer"
          destructive
          onCancel={() => setDeleteConfirmId(null)}
          onConfirm={() => {
            onDeleteFood(deleteTarget.id);
            setDeleteConfirmId(null);
            showToast(`${deleteTarget.name} supprimé`);
          }}
        />
      ) : null}

      {isBulkDeleteConfirmOpen ? (
        <ConfirmDialog
          title={`Supprimer ${selectedFoodIds.size} produit${selectedFoodIds.size > 1 ? 's' : ''} ?`}
          message="Les produits sélectionnés seront retirés de l’inventaire. Cette action ne les marque ni comme consommés ni comme jetés."
          confirmLabel="Supprimer"
          destructive
          onCancel={() => setIsBulkDeleteConfirmOpen(false)}
          onConfirm={() => {
            selectedFoodIds.forEach((foodId) => onDeleteFood(foodId));
            setSelectedFoodIds(new Set());
            setIsBulkDeleteConfirmOpen(false);
            showToast('Sélection supprimée');
          }}
        />
      ) : null}

      {toast ? <Toast message={toast} onDone={() => setToast('')} /> : null}

      <section className="space-y-3">
        {reminderFoods.length ? (
          <div className="app-panel border-orange-200 bg-orange-50/80 p-3">
            <div className="flex items-center gap-2 text-orange-800">
              <Sparkles aria-hidden className="h-4 w-4" />
              <p className="text-sm font-black">
                {reminderFoods.length} rappel{reminderFoods.length > 1 ? 's' : ''} péremption
              </p>
            </div>
            <p className="mt-1 text-sm text-orange-800">
              {reminderFoods.slice(0, 3).map((food) => food.name).join(', ')}
              {reminderFoods.length > 3 ? '…' : ''}
            </p>
          </div>
        ) : null}

        <label className="relative block">
          <Search aria-hidden className="pointer-events-none absolute left-3 top-1/2 h-5 w-5 -translate-y-1/2 text-stone-400" />
          <input className="field pl-10" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Rechercher un aliment" />
        </label>

        <div className="grid grid-cols-2 gap-2" role="group" aria-label="Affichage du stock">
          <button type="button" className={`secondary-button ${display === 'list' ? '!border-leaf-600 !bg-leaf-100' : ''}`} aria-pressed={display === 'list'} onClick={() => setDisplay('list')}><List className="h-5 w-5" /> Liste</button>
          <button type="button" className={`secondary-button ${display === 'grid' ? '!border-leaf-600 !bg-leaf-100' : ''}`} aria-pressed={display === 'grid'} onClick={() => setDisplay('grid')}><LayoutGrid className="h-5 w-5" /> Vue illustrée</button>
        </div>

        <div className="flex gap-2 overflow-x-auto pb-1">
          {filters.map((item) => (
            <button key={item} type="button" className={`chip shrink-0 ${filter === item ? 'chip-active' : ''}`} onClick={() => setFilter(item)}>
              {item}
            </button>
          ))}
        </div>

        <select className="field" value={sort} onChange={(event) => setSort(event.target.value as InventorySort)} aria-label="Tri de l'inventaire">
          {sortOptions.map((option) => (
            <option key={option.id} value={option.id}>
              {option.label}
            </option>
          ))}
        </select>
      </section>

      {filteredFoods.length ? (
        groupedFoods.map((group) =>
          group.foods.length ? (
            <section key={group.location.id} className="space-y-3">
              <h3 className="px-1 text-sm font-black uppercase tracking-[0.12em] text-clay-500">
                {group.location.name}
                {group.location.visible ? '' : ' · masqué'}
              </h3>
              {display === 'grid' ? <div className="grid grid-cols-2 gap-2">{group.foods.map((food) => {
                const Icon = food.category === 'Fruits & légumes' ? Apple : food.category === 'Surgelé' ? Snowflake : food.category === 'Frais' ? Milk : food.category === 'Épicerie sèche' ? Wheat : food.category === 'Condiments & essentiels' ? CookingPot : Package;
                return <button type="button" key={food.id} className="secondary-button !h-auto min-h-24 flex-col !items-start !justify-start gap-1 text-left" aria-pressed={isBulkEditing ? selectedFoodIds.has(food.id) : undefined} onClick={() => { if (isBulkEditing) toggleFoodSelection(food.id); else { setEditingFood(food); setIsFoodFormOpen(true); } }}><Icon className="h-6 w-6" /><span className="break-words">{isBulkEditing && selectedFoodIds.has(food.id) ? '✓ ' : ''}{food.name}</span><span className="text-xs font-normal">{food.quantity} {food.unit}</span></button>;
              })}</div> : group.foods.map((food) => (
                <FoodCard
                  key={food.id}
                  food={food}
                  profile={profile}
                  locations={locations}
                  onSaveFood={onSaveFood}
                  onEdit={(item) => {
                    setEditingFood(item);
                    setIsFoodFormOpen(true);
                  }}
                  onConsume={(id) => {
                    onConsume(id);
                    showToast('Produit consommé');
                  }}
                  onFreeze={(id) => {
                    onFreeze(id);
                    showToast('Produit congelé');
                  }}
                  onDiscard={(id) => {
                    onDiscard(id);
                    showToast('Produit jeté');
                  }}
                  onDelete={(id) => setDeleteConfirmId(id)}
                  onSwipeDelete={(id) => {
                    const foodName = foods.find((food) => food.id === id)?.name ?? 'Produit';
                    onDeleteFood(id);
                    showToast(`${foodName} supprimé`);
                  }}
                  onMove={onMoveFood}
                  onDuplicate={onDuplicateFood}
                  onToggleFavorite={onToggleFavorite}
                  onAdjustQuantity={onAdjustQuantity}
                  selectionMode={isBulkEditing}
                  selected={selectedFoodIds.has(food.id)}
                  onToggleSelection={toggleFoodSelection}
                />
              ))}
            </section>
          ) : null,
        )
      ) : (
        <EmptyState title="Aucun aliment trouvé">Essaie un autre filtre ou ajoute un aliment avec le bouton +.</EmptyState>
      )}

      {consumptionHistory.length ? (
        <section className="app-panel p-4">
          <div className="flex items-start justify-between gap-3">
            <h3 className="text-lg font-black text-stone-950">Historique récent</h3>
            <button
              type="button"
              className="secondary-button !min-h-10 !px-3 !text-xs !border-red-200 !text-red-600"
              onClick={() => setClearHistoryConfirm(true)}
            >
              <Trash2 aria-hidden className="h-4 w-4" />
              Vider
            </button>
          </div>
          <div className="mt-3 space-y-2">
            {consumptionHistory.slice(0, 5).map((item) => (
              <p key={item.id} className="rounded-[8px] border border-leaf-100 bg-white px-3 py-2 text-sm text-stone-700">
                <span className="font-black">{item.foodName}</span> · {item.action} · {new Date(item.happenedAt).toLocaleDateString('fr-FR')}
              </p>
            ))}
          </div>
        </section>
      ) : null}

      {clearHistoryConfirm ? (
        <ConfirmDialog
          title="Vider l'historique récent ?"
          message="L'inventaire ne sera pas modifié. Seul l'historique des dernières actions (consommé, jeté, cuisiné) sera effacé."
          confirmLabel="Vider"
          destructive
          onCancel={() => setClearHistoryConfirm(false)}
          onConfirm={() => {
            onClearHistory();
            setClearHistoryConfirm(false);
            showToast('Historique vidé');
          }}
        />
      ) : null}
    </>
  );
}
