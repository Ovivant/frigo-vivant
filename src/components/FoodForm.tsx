import { useEffect, useMemo, useState } from 'react';
import { Calendar, ChevronDown, Save, Trash2, X } from 'lucide-react';
import type { FoodCategory, FoodDateType, FoodItem, FoodOwner, FoodStatus, GroceryStore, PurchaseSource, StorageLocation, UserProfile } from '../types';
import { defaultDateTypeFor, defaultExpirationDateFor, defaultReminderDaysFor, inferFoodCategory, isDryPantryCategory } from '../lib/foodExpiration';
import { formatDecimal, newId, parseFrenchDecimal } from '../lib/format';

const categories: FoodCategory[] = ['Fruits & légumes', 'Frais', 'Épicerie sèche', 'Condiments & essentiels', 'Protéines', 'Surgelé', 'Autre'];
const dateTypes: FoodDateType[] = ['DLC', 'DDM', 'ouverture', 'congélation'];
const statuses: FoodStatus[] = ['fermé', 'ouvert', 'entamé'];
const owners: FoodOwner[] = ['moi', 'colocataire', 'commun', 'non défini'];
const purchaseSources: { value: PurchaseSource; label: string }[] = [
  { value: 'manuel', label: 'Manuel' },
  { value: 'ticket', label: 'Ticket' },
  { value: 'import', label: 'Import rapide' },
];
const quickUnits = ['pièce', 'kg', 'litre'];

interface FoodFormProps {
  food?: FoodItem;
  profile: UserProfile;
  locations: StorageLocation[];
  stores?: GroceryStore[];
  onCancel: () => void;
  onSave: (food: FoodItem) => void;
  onDelete?: (foodId: string) => void;
}

export function FoodForm({ food, profile, locations, stores = [], onCancel, onSave, onDelete }: FoodFormProps) {
  const visibleLocations = useMemo(() => locations.filter((location) => location.visible), [locations]);
  const fallbackLocationId = visibleLocations[0]?.id ?? locations[0]?.id ?? 'frigo';
  const activeStores = useMemo(() => stores.filter((s) => s.isActive !== false), [stores]);
  const allUnits = profile.customUnits ?? ['pièce', 'kg', 'g', 'litre', 'ml', 'paquet', 'boîte', 'bouteille', 'botte', 'tranche'];
  const extraUnits = allUnits.filter((u) => !quickUnits.includes(u));
  const [showExtraUnits, setShowExtraUnits] = useState(false);
  const [categorySelectedManually, setCategorySelectedManually] = useState(Boolean(food));

  const [draft, setDraft] = useState<FoodItem>(
    food ?? {
      id: newId('food'),
      name: '',
      category: 'Fruits & légumes',
      quantity: 1,
      unit: 'pièce',
      storageLocationId: fallbackLocationId,
      expirationDate: defaultExpirationDateFor('Fruits & légumes', profile),
      dateType: 'DLC',
      addedAt: new Date().toISOString(),
      isOrganic: profile.preferences.organic,
      isLocal: profile.preferences.local,
      store: profile.favoriteStores[0] ?? '',
      status: 'fermé',
      owner: profile.defaultOwner,
      notes: '',
      isFavorite: false,
      reminderDaysBefore: defaultReminderDaysFor('Fruits & légumes'),
      purchaseSource: 'manuel',
      purchaseDate: new Date().toISOString().slice(0, 10),
    },
  );
  const [quantityText, setQuantityText] = useState(formatDecimal(draft.quantity));
  const [purchasePriceText, setPurchasePriceText] = useState(formatDecimal(draft.purchasePrice, 2));
  const [pricePerUnitText, setPricePerUnitText] = useState(formatDecimal(draft.pricePerUnit, 2));
  const [qtyPurchasedText, setQtyPurchasedText] = useState(formatDecimal(draft.quantityPurchased, 3));

  useEffect(() => {
    const originalOverflow = document.body.style.overflow;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onCancel();
    };

    document.body.style.overflow = 'hidden';
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.body.style.overflow = originalOverflow;
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [onCancel]);

  const update = <K extends keyof FoodItem>(key: K, value: FoodItem[K]) => setDraft((current) => ({ ...current, [key]: value }));

  const updateCategory = (category: FoodCategory) => {
    setDraft((current) => {
      if (current.category === category) return current;
      if (food) return { ...current, category };
      const pantryLocation = locations.find((location) => location.id === 'placards')?.id;
      return {
        ...current,
        category,
        expirationDate: defaultExpirationDateFor(category, profile),
        dateType: defaultDateTypeFor(category),
        reminderDaysBefore: defaultReminderDaysFor(category),
        storageLocationId: isDryPantryCategory(category) && pantryLocation ? pantryLocation : current.storageLocationId,
      };
    });
  };

  const todayIso = new Date().toISOString().slice(0, 10);

  const handleSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    if (!draft.name.trim()) return;
    const quantity = parseFrenchDecimal(quantityText) ?? draft.quantity;
    const purchasePrice = parseFrenchDecimal(purchasePriceText);
    const manualPricePerUnit = parseFrenchDecimal(pricePerUnitText);
    const quantityPurchased = parseFrenchDecimal(qtyPurchasedText);
    const normalizedQuantity = draft.unit === 'g' || draft.unit === 'ml' ? quantity / 1000 : quantity;
    const normalizedQtyPurchased = quantityPurchased
      ? (draft.unitPurchased === 'g' || draft.unitPurchased === 'ml' ? quantityPurchased / 1000 : quantityPurchased)
      : normalizedQuantity;
    const calculatedPricePerUnit = purchasePrice && normalizedQtyPurchased && ['kg', 'g', 'L', 'l', 'ml', 'litre'].includes(draft.unitPurchased ?? draft.unit)
      ? purchasePrice / normalizedQtyPurchased
      : undefined;
    onSave({
      ...draft,
      name: draft.name.trim(),
      quantity,
      quantityPurchased,
      purchasePrice,
      pricePerUnit: manualPricePerUnit ?? calculatedPricePerUnit,
      pricePerUnitKind: manualPricePerUnit ? 'manuel' : calculatedPricePerUnit ? 'calculé' : draft.pricePerUnitKind,
    });
  };

  return (
    <div className="bottom-sheet-overlay" onClick={onCancel}>
      <div className="bottom-sheet" role="dialog" aria-modal="true" aria-labelledby="food-form-title" onClick={(e) => e.stopPropagation()}>
        <form onSubmit={handleSubmit}>
          <div className="space-y-4 p-5 pb-0">
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="text-sm font-bold text-leaf-700">{food ? 'Modifier' : 'Ajouter'}</p>
                <h2 id="food-form-title" className="text-xl font-black text-stone-950">Aliment</h2>
              </div>
              <button type="button" className="secondary-button !min-h-10 !px-3" onClick={onCancel} aria-label="Fermer">
                <X aria-hidden className="h-5 w-5" />
              </button>
            </div>

            <label className="field-label">
              Nom
              <input className="field mt-1" value={draft.name} onChange={(event) => {
                const name = event.target.value;
                update('name', name);
                if (!food && !categorySelectedManually) updateCategory(inferFoodCategory(name));
              }} placeholder="Ex. carottes" autoFocus />
            </label>

            <div className="grid grid-cols-2 gap-3">
              <label className="field-label">
                Quantité restante
                <input className="field mt-1" type="text" inputMode="decimal" value={quantityText} onChange={(event) => setQuantityText(event.target.value)} />
              </label>
              <div className="field-label">
                Unité
                <div className="mt-1 flex gap-1">
                  {quickUnits.map((u) => (
                    <button
                      key={u}
                      type="button"
                      className={`chip !min-h-10 !px-3 !text-xs shrink-0 ${draft.unit === u ? 'chip-active' : ''}`}
                      onClick={() => update('unit', u)}
                    >
                      {u}
                    </button>
                  ))}
                  <button
                    type="button"
                    className="chip !min-h-10 !px-2 !text-xs shrink-0"
                    onClick={() => setShowExtraUnits(!showExtraUnits)}
                    aria-label="Plus d'unités"
                  >
                    <ChevronDown aria-hidden className="h-4 w-4" />
                  </button>
                </div>
                {showExtraUnits ? (
                  <div className="mt-2 flex flex-wrap gap-1">
                    {extraUnits.map((u) => (
                      <button
                        key={u}
                        type="button"
                        className={`chip !min-h-9 !px-3 !text-xs ${draft.unit === u ? 'chip-active' : ''}`}
                        onClick={() => { update('unit', u); setShowExtraUnits(false); }}
                      >
                        {u}
                      </button>
                    ))}
                  </div>
                ) : null}
                {!quickUnits.includes(draft.unit) && !extraUnits.includes(draft.unit) ? (
                  <p className="mt-1 text-xs text-stone-500">Unité actuelle : {draft.unit}</p>
                ) : null}
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <label className="field-label">
                Catégorie
                <select className="field mt-1" value={draft.category} onChange={(event) => { setCategorySelectedManually(true); updateCategory(event.target.value as FoodCategory); }}>
                  {categories.map((category) => (
                    <option key={category}>{category}</option>
                  ))}
                </select>
              </label>
              <label className="field-label">
                Lieu
                <select className="field mt-1" value={draft.storageLocationId} onChange={(event) => update('storageLocationId', event.target.value)}>
                  {locations.map((location) => (
                    <option key={location.id} value={location.id}>
                      {location.name}
                      {location.visible ? '' : ' (masqué)'}
                    </option>
                  ))}
                </select>
              </label>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <label className="field-label">
                Date limite
                <input className="field mt-1" type="date" value={draft.expirationDate} onChange={(event) => update('expirationDate', event.target.value)} />
              </label>
              <label className="field-label">
                Type de date
                <select className="field mt-1" value={draft.dateType} onChange={(event) => update('dateType', event.target.value as FoodDateType)}>
                  {dateTypes.map((dateType) => (
                    <option key={dateType}>{dateType}</option>
                  ))}
                </select>
              </label>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <label className="field-label">
                Statut
                <select className="field mt-1" value={draft.status} onChange={(event) => update('status', event.target.value as FoodStatus)}>
                  {statuses.map((status) => (
                    <option key={status}>{status}</option>
                  ))}
                </select>
              </label>
              <label className="field-label">
                Propriétaire
                <select className="field mt-1" value={draft.owner} onChange={(event) => update('owner', event.target.value as FoodOwner)}>
                  {owners.map((owner) => (
                    <option key={owner}>{owner}</option>
                  ))}
                </select>
              </label>
            </div>

            {/* Achat et prix — sans magasin */}
            <details className="rounded-[8px] border border-leaf-100 bg-oat-50 p-3">
              <summary className="cursor-pointer list-none text-sm font-black text-leaf-700 [&::-webkit-details-marker]:hidden">
                Achat et prix
              </summary>
              <div className="mt-3 space-y-3">
                <div className="grid grid-cols-2 gap-3">
                  <label className="field-label">
                    Qté achetée
                    <input className="field mt-1" type="text" inputMode="decimal" value={qtyPurchasedText} onChange={(e) => setQtyPurchasedText(e.target.value)} placeholder="Ex. 0,356" />
                  </label>
                  <div className="field-label">
                    Unité achetée
                    <div className="mt-1 flex gap-1">
                      {['kg', 'litre', 'pièce'].map((u) => (
                        <button
                          key={u}
                          type="button"
                          className={`chip !min-h-10 !px-2 !text-xs ${(draft.unitPurchased ?? draft.unit) === u ? 'chip-active' : ''}`}
                          onClick={() => update('unitPurchased', u)}
                        >
                          {u}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <label className="field-label">
                    Prix total payé
                    <input className="field mt-1" type="text" inputMode="decimal" value={purchasePriceText} onChange={(e) => setPurchasePriceText(e.target.value)} placeholder="Ex. 1,73" />
                  </label>
                  <label className="field-label">
                    Prix au kg / L
                    <input className="field mt-1" type="text" inputMode="decimal" value={pricePerUnitText} onChange={(e) => setPricePerUnitText(e.target.value)} placeholder="Ex. 4,85" />
                  </label>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div className="field-label">
                    Date d'achat
                    <div className="mt-1 grid grid-cols-[1fr_auto] gap-1">
                      <input className="field !min-h-12" type="date" value={draft.purchaseDate ?? ''} onChange={(e) => update('purchaseDate', e.target.value)} />
                      <button
                        type="button"
                        className="chip !min-h-12 !px-2 !text-xs shrink-0"
                        onClick={() => update('purchaseDate', todayIso)}
                        title="Aujourd'hui"
                      >
                        <Calendar aria-hidden className="h-4 w-4" />
                        Auj.
                      </button>
                    </div>
                  </div>
                  <label className="field-label">
                    Source
                    <select className="field mt-1" value={draft.purchaseSource ?? 'manuel'} onChange={(e) => update('purchaseSource', e.target.value as PurchaseSource)}>
                      {purchaseSources.map((s) => (
                        <option key={s.value} value={s.value}>{s.label}</option>
                      ))}
                    </select>
                  </label>
                </div>
              </div>
            </details>

            {/* Magasin d'achat — section séparée avec boutons rapides */}
            <div className="field-label">
              Magasin d'achat
              {activeStores.length ? (
                <>
                  <div className="mt-1 flex gap-1">
                    {activeStores.filter((s) => s.isFavorite).slice(0, 3).map((s) => (
                      <button
                        key={s.id}
                        type="button"
                        className={`chip !min-h-10 !px-3 !text-xs shrink-0 ${draft.storeId === s.id ? 'chip-active' : ''}`}
                        onClick={() => { update('storeId', s.id); update('store', s.shortName); }}
                      >
                        {s.shortName}
                      </button>
                    ))}
                  </div>
                  <select className="field mt-1" value={draft.storeId ?? ''} onChange={(e) => {
                    const store = activeStores.find((st) => st.id === e.target.value);
                    if (store) {
                      update('storeId', store.id);
                      update('store', store.shortName);
                    } else {
                      update('storeId', undefined);
                      update('store', '');
                    }
                  }}>
                    <option value="">Non renseigné</option>
                    {activeStores.map((s) => (
                      <option key={s.id} value={s.id}>{s.shortName}</option>
                    ))}
                  </select>
                </>
              ) : (
                <>
                  <input className="field mt-1" value={draft.store} onChange={(e) => update('store', e.target.value)} list="favorite-stores" />
                  <datalist id="favorite-stores">
                    {profile.favoriteStores.map((store) => (
                      <option key={store}>{store}</option>
                    ))}
                  </datalist>
                </>
              )}
            </div>

            <div className="grid grid-cols-2 gap-3">
              <label className="chip justify-start">
                <input type="checkbox" checked={draft.isOrganic} onChange={(event) => update('isOrganic', event.target.checked)} />
                Bio
              </label>
              <label className="chip justify-start">
                <input type="checkbox" checked={draft.isLocal} onChange={(event) => update('isLocal', event.target.checked)} />
                Local
              </label>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <label className="chip justify-start">
                <input type="checkbox" checked={Boolean(draft.isFavorite)} onChange={(event) => update('isFavorite', event.target.checked)} />
                Favori
              </label>
              <label className="field-label">
                Rappel avant date
                <select
                  className="field mt-1"
                  value={draft.reminderDaysBefore ?? 3}
                  onChange={(event) => update('reminderDaysBefore', Number(event.target.value))}
                >
                  <option value={1}>1 jour</option>
                  <option value={2}>2 jours</option>
                  <option value={3}>3 jours</option>
                  <option value={7}>7 jours</option>
                  <option value={14}>14 jours</option>
                </select>
              </label>
            </div>

            <label className="field-label">
              Notes
              <textarea className="field mt-1 min-h-20 py-3" value={draft.notes} onChange={(event) => update('notes', event.target.value)} />
            </label>
          </div>

          <div className="sticky-actions">
            <div className="grid gap-2">
              <button type="submit" className="primary-button w-full">
                <Save aria-hidden className="h-5 w-5" />
                Enregistrer
              </button>
              {food && onDelete ? (
                <button type="button" className="danger-button w-full !min-h-12" onClick={() => onDelete(food.id)}>
                  <Trash2 aria-hidden className="h-4 w-4" />
                  Supprimer de l'inventaire
                </button>
              ) : null}
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}
