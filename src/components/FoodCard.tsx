import { Check, Copy, Edit3, Minus, MoveRight, Plus, Snowflake, Star, Trash2, X } from 'lucide-react';
import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import type { FoodItem, FoodOwner, FoodStatus, StorageLocation, UserProfile } from '../types';
import { daysUntil, getUrgencyLabel, getUrgencyLevel, urgencyClasses } from '../lib/date';
import { foodHealthCue } from '../lib/health';
import { formatCurrency, formatQuantity } from '../lib/format';
import { StatusPill } from './StatusPill';

const statusEmojis: Record<FoodStatus, string> = { 'fermé': '📦', 'ouvert': '📂', 'entamé': '🍽️' };
const ownerLabels: FoodOwner[] = ['moi', 'colocataire', 'commun'];

interface FoodCardProps {
  food: FoodItem;
  profile: UserProfile;
  locations: StorageLocation[];
  onEdit: (food: FoodItem) => void;
  onSaveFood: (food: FoodItem) => void;
  onConsume: (foodId: string) => void;
  onFreeze: (foodId: string) => void;
  onDiscard: (foodId: string) => void;
  onDelete: (foodId: string) => void;
  onSwipeDelete: (foodId: string) => void;
  onMove: (foodId: string, locationId: string) => void;
  onDuplicate: (food: FoodItem) => void;
  onToggleFavorite: (foodId: string) => void;
  onAdjustQuantity: (foodId: string, delta: number) => void;
  selectionMode?: boolean;
  selected?: boolean;
  onToggleSelection?: (foodId: string) => void;
}

export function FoodCard({
  food,
  profile,
  locations,
  onEdit,
  onSaveFood,
  onConsume,
  onFreeze,
  onDiscard,
  onDelete,
  onSwipeDelete,
  onMove,
  onDuplicate,
  onToggleFavorite,
  onAdjustQuantity,
  selectionMode = false,
  selected = false,
  onToggleSelection,
}: FoodCardProps) {
  const [swipeOffset, setSwipeOffset] = useState(0);
  const [isDeleteRevealed, setIsDeleteRevealed] = useState(false);
  const swipeStartRef = useRef<{ x: number; baseOffset: number } | null>(null);
  const swipeOffsetRef = useRef(0);
  const didSwipeRef = useRef(false);
  const location = locations.find((item) => item.id === food.storageLocationId);
  const urgency = getUrgencyLevel(food.expirationDate);
  const cue = foodHealthCue(food, profile);
  const priceUnit = food.unit === 'L' || food.unit === 'ml' || food.unit === 'litre' ? 'L' : 'kg';
  const days = daysUntil(food.expirationDate);
  const urgencyLabel = getUrgencyLabel(food.expirationDate);

  // Summary for details button
  const detailsParts: string[] = [];
  if (food.purchasePrice) detailsParts.push(formatCurrency(food.purchasePrice));
  detailsParts.push(`${food.dateType} ${food.expirationDate}`);

  const displayedOffset = swipeStartRef.current ? swipeOffset : (isDeleteRevealed ? 104 : 0);

  useEffect(() => {
    if (!selectionMode) return;
    swipeStartRef.current = null;
    swipeOffsetRef.current = 0;
    setSwipeOffset(0);
    setIsDeleteRevealed(false);
  }, [selectionMode]);

  const startSwipe = (event: ReactPointerEvent<HTMLElement>) => {
    if (selectionMode || !event.isPrimary || (event.target as HTMLElement).closest('button, input, select, summary')) return;
    swipeStartRef.current = { x: event.clientX, baseOffset: isDeleteRevealed ? 104 : 0 };
    didSwipeRef.current = false;
    event.currentTarget.setPointerCapture(event.pointerId);
  };
  const moveSwipe = (event: ReactPointerEvent<HTMLElement>) => {
    const start = swipeStartRef.current;
    if (!start) return;
    const nextOffset = Math.max(0, Math.min(104, start.baseOffset + start.x - event.clientX));
    if (Math.abs(nextOffset - start.baseOffset) > 8) didSwipeRef.current = true;
    swipeOffsetRef.current = nextOffset;
    setSwipeOffset(nextOffset);
  };
  const endSwipe = () => {
    if (!swipeStartRef.current) return;
    const shouldReveal = swipeOffsetRef.current >= 44;
    swipeStartRef.current = null;
    swipeOffsetRef.current = 0;
    setSwipeOffset(0);
    setIsDeleteRevealed(shouldReveal);
  };
  const suppressClickAfterSwipe = (event: React.MouseEvent<HTMLElement>) => {
    if (!didSwipeRef.current) return;
    event.preventDefault();
    event.stopPropagation();
    didSwipeRef.current = false;
  };

  return (
    <div className="relative overflow-hidden rounded-[8px]" onPointerDown={startSwipe} onPointerMove={moveSwipe} onPointerUp={endSwipe} onPointerCancel={endSwipe} onClickCapture={suppressClickAfterSwipe} style={{ touchAction: 'pan-y' }}>
      <div className="absolute inset-y-0 right-0 flex w-[104px] items-stretch bg-red-600">
        <button type="button" className="flex w-full flex-col items-center justify-center gap-1 text-sm font-black text-white" onClick={() => onSwipeDelete(food.id)} aria-label={`Supprimer ${food.name}`}>
          <Trash2 aria-hidden className="h-5 w-5" />
          Supprimer
        </button>
      </div>
      <article className={`app-panel relative overflow-hidden transition-transform duration-200 ${selected ? 'ring-2 ring-leaf-500' : ''}`} style={{ transform: `translateX(-${displayedOffset}px)` }}>
      <div className={`border-b px-4 py-3 ${urgencyClasses[urgency]}`}>
        <div className="flex items-start justify-between gap-3">
          <div className="flex min-w-0 items-start gap-2">
            {selectionMode ? <button type="button" className={`mt-0.5 grid h-7 w-7 shrink-0 place-items-center rounded-[6px] border ${selected ? 'border-leaf-600 bg-leaf-600 text-white' : 'border-leaf-300 bg-white text-transparent'}`} onClick={() => onToggleSelection?.(food.id)} aria-pressed={selected} aria-label={`${selected ? 'Désélectionner' : 'Sélectionner'} ${food.name}`}><Check aria-hidden className="h-4 w-4" /></button> : null}
            <div className="min-w-0">
            <h3 className="break-words text-lg font-black leading-tight text-stone-950">{food.name}</h3>
            {/* Compact: catégorie · lieu · badge jours */}
            <p className="mt-1 flex items-center gap-1 text-xs font-semibold text-stone-600">
              <span>{food.category} · {location?.name ?? 'Non défini'}</span>
              <span className={`ml-1 inline-flex items-center rounded-full px-2 py-0.5 text-[10px] font-black leading-none ${
                urgency === 'red' ? 'bg-red-100 text-red-700' :
                urgency === 'orange' ? 'bg-orange-100 text-orange-700' :
                urgency === 'yellow' ? 'bg-amber-100 text-amber-700' :
                'bg-leaf-100 text-leaf-700'
              }`}>{urgencyLabel}</span>
            </p>
            </div>
          </div>
          <button
            type="button"
            className={`grid h-10 w-10 shrink-0 place-items-center rounded-[8px] bg-white/80 ${food.isFavorite ? 'text-clay-500' : 'text-stone-400'}`}
            onClick={() => onToggleFavorite(food.id)}
            aria-label={food.isFavorite ? 'Retirer des favoris' : 'Ajouter aux favoris'}
            title={food.isFavorite ? 'Retirer des favoris' : 'Ajouter aux favoris'}
          >
            <Star aria-hidden className="h-5 w-5" fill={food.isFavorite ? 'currentColor' : 'none'} />
          </button>
        </div>
      </div>

      <div className="space-y-3 px-4 py-3">
        <div className="flex flex-wrap gap-2">
          {food.isOrganic ? <StatusPill cue="Bio" /> : null}
          {food.isLocal ? <StatusPill cue="Local" /> : null}
          <StatusPill cue={cue} tone={cue.startsWith('Attention') || cue.startsWith('Non adapté') ? 'warning' : 'health'} />
        </div>

        {/* Quantité — seul endroit où elle apparaît */}
        <div className="grid grid-cols-[3.25rem_1fr_3.25rem] items-center gap-2 rounded-[8px] border border-leaf-100 bg-oat-50 p-2">
          <button type="button" className="secondary-button !min-h-12 !px-0" onClick={() => onAdjustQuantity(food.id, -1)} aria-label="Diminuer la quantité">
            <Minus aria-hidden className="h-5 w-5" />
          </button>
          <p className="min-w-0 text-center text-base font-black text-stone-800">
            {formatQuantity(food.quantity, food.unit)}
          </p>
          <button type="button" className="secondary-button !min-h-12 !px-0" onClick={() => onAdjustQuantity(food.id, 1)} aria-label="Augmenter la quantité">
            <Plus aria-hidden className="h-5 w-5" />
          </button>
        </div>

        <div className="grid grid-cols-[1fr_auto] gap-2">
          <button type="button" className="primary-button" onClick={() => onConsume(food.id)}>
            <Check aria-hidden className="h-5 w-5" />
            Consommé
          </button>
          <button type="button" className="secondary-button !px-4" onClick={() => onDuplicate(food)} aria-label="Dupliquer">
            <Copy aria-hidden className="h-5 w-5" />
          </button>
        </div>

        <details className="rounded-[8px] border border-leaf-100 bg-white">
          <summary className="flex min-h-12 cursor-pointer list-none items-center justify-between gap-3 px-3 text-sm font-black text-leaf-700 [&::-webkit-details-marker]:hidden">
            Détails
            <span className="text-xs font-semibold text-stone-500">{detailsParts.join(' · ')}</span>
          </summary>

          <div className="space-y-3 border-t border-leaf-100 p-3">
            {/* Statut — boutons inline */}
            <div>
              <p className="mb-1 text-xs font-bold text-stone-800">Statut</p>
              <div className="flex gap-1">
                {(['fermé', 'ouvert', 'entamé'] as FoodStatus[]).map((s) => (
                  <button
                    key={s}
                    type="button"
                    className={`rounded-full px-2.5 py-1 text-[11px] font-bold transition-colors ${food.status === s ? 'bg-leaf-600 text-white' : 'bg-stone-100 text-stone-600'}`}
                    onClick={() => onSaveFood({ ...food, status: s })}
                  >
                    {statusEmojis[s]} {s}
                  </button>
                ))}
              </div>
            </div>
            {/* Propriétaire — boutons inline */}
            <div>
              <p className="mb-1 text-xs font-bold text-stone-800">Propriétaire</p>
              <div className="flex gap-1">
                {ownerLabels.map((o) => (
                  <button
                    key={o}
                    type="button"
                    className={`rounded-full px-2.5 py-1 text-[11px] font-bold transition-colors ${food.owner === o ? 'bg-leaf-600 text-white' : 'bg-stone-100 text-stone-600'}`}
                    onClick={() => onSaveFood({ ...food, owner: o })}
                  >
                    {o}
                  </button>
                ))}
              </div>
            </div>

            <p className="text-sm leading-6 text-stone-600">
              {food.store ? `Acheté chez ${food.store}` : 'Magasin non renseigné'}
              {food.purchasePrice ? ` · ${formatCurrency(food.purchasePrice)}` : ''}
              {food.pricePerUnit ? ` · ${formatCurrency(food.pricePerUnit)}/${priceUnit}${food.pricePerUnitKind === 'calculé' ? ' calculé' : ''}` : ''}
              {food.quantityPurchased ? ` · Acheté : ${food.quantityPurchased} ${food.unitPurchased ?? food.unit}` : ''}
              {food.notes ? ` · ${food.notes}` : ''}
            </p>

            <div className="grid grid-cols-2 gap-2">
              <button type="button" className="secondary-button !min-h-12 !text-sm" onClick={() => onEdit(food)}>
                <Edit3 aria-hidden className="h-4 w-4" />
                Modifier
              </button>
              <button type="button" className="secondary-button !min-h-12 !text-sm" onClick={() => onFreeze(food.id)}>
                <Snowflake aria-hidden className="h-4 w-4" />
                Congeler
              </button>
              <button type="button" className="danger-button !min-h-12" onClick={() => onDiscard(food.id)}>
                <Trash2 aria-hidden className="h-4 w-4" />
                Jeter
              </button>
              <button type="button" className="secondary-button !min-h-12 !text-sm !border-red-200 !text-red-600" onClick={() => onDelete(food.id)}>
                <X aria-hidden className="h-4 w-4" />
                Supprimer
              </button>
            </div>

            <label className="field-label flex items-center gap-2">
              <MoveRight aria-hidden className="h-4 w-4" />
              Déplacer
              <select className="field mt-1" value={food.storageLocationId} onChange={(event) => onMove(food.id, event.target.value)}>
                {locations.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.name}
                    {item.visible ? '' : ' (masqué)'}
                  </option>
                ))}
              </select>
            </label>
          </div>
        </details>
      </div>
      </article>
    </div>
  );
}
