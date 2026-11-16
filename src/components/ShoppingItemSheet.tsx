import { Trash2, X } from 'lucide-react';
import { useState } from 'react';
import type { FoodCategory, ShoppingItem, StorePriceRecord } from '../types';
import { formatCurrency, formatDecimal, parseFrenchDecimal } from '../lib/format';
import { priceOptionsFor } from '../lib/shoppingRun';

type Patch = Partial<Pick<ShoppingItem, 'name' | 'quantity' | 'unit' | 'category'>>;

interface Draft {
  name: string;
  quantity: string;
  unit: string;
  category: FoodCategory;
}

interface ShoppingItemSheetProps {
  items: ShoppingItem[];
  categories: FoodCategory[];
  storePriceRecords: StorePriceRecord[];
  onSave: (id: string, patch: Patch) => void;
  onDelete: (ids: string[]) => void;
  onClose: () => void;
}

const draftFrom = (item: ShoppingItem): Draft => ({
  name: item.name,
  quantity: formatDecimal(item.quantity) || String(item.quantity),
  unit: item.unit,
  category: item.category,
});

/** Détail des articles d'une ligne : quantités, rayon, et prix connus par magasin pour comparer. */
export function ShoppingItemSheet({ items, categories, storePriceRecords, onSave, onDelete, onClose }: ShoppingItemSheetProps) {
  const [drafts, setDrafts] = useState<Record<string, Draft>>(() => Object.fromEntries(items.map((item) => [item.id, draftFrom(item)])));

  if (!items.length) return null;

  const update = (id: string, patch: Partial<Draft>) => setDrafts((current) => ({ ...current, [id]: { ...current[id], ...patch } }));

  const save = () => {
    items.forEach((item) => {
      const draft = drafts[item.id];
      if (!draft) return;
      const name = draft.name.trim();
      if (!name) return;
      const quantity = parseFrenchDecimal(draft.quantity);
      const patch: Patch = {
        name,
        quantity: quantity && quantity > 0 ? quantity : item.quantity,
        unit: draft.unit.trim(),
        category: draft.category,
      };
      const changed = patch.name !== item.name || patch.quantity !== item.quantity || patch.unit !== item.unit || patch.category !== item.category;
      if (changed) onSave(item.id, patch);
    });
    onClose();
  };

  const names = [...new Set(items.map((item) => item.name))];
  const priceBlocks = names.map((name) => ({ name, options: priceOptionsFor(name, storePriceRecords) }));
  const enteredPrices = items.filter((item) => typeof item.price === 'number');

  return (
    <div className="fixed inset-0 z-50 flex items-end bg-stone-900/40" role="dialog" aria-modal="true" aria-label="Détail de l'article" onClick={onClose}>
      <div className="mx-auto max-h-[90dvh] w-full max-w-md overflow-y-auto rounded-t-[8px] bg-oat-50 p-4 pb-[calc(env(safe-area-inset-bottom)+1rem)]" onClick={(event) => event.stopPropagation()}>
        <div className="mb-3 flex items-center justify-between gap-3">
          <h3 className="text-xl font-black text-stone-950">{names.length === 1 ? names[0] : `${names.length} articles`}</h3>
          <button type="button" className="icon-button !h-10 !w-10 !border-stone-200 !text-stone-500" onClick={onClose} aria-label="Fermer"><X aria-hidden className="h-5 w-5" /></button>
        </div>

        <div className="space-y-3">
          {items.map((item) => {
            const draft = drafts[item.id] ?? draftFrom(item);
            return (
              <div key={item.id} className="app-panel grid gap-2 p-3">
                <input className="field" value={draft.name} onChange={(event) => update(item.id, { name: event.target.value })} aria-label="Nom de l'article" />
                <div className="grid grid-cols-2 gap-2">
                  <input className="field" inputMode="decimal" value={draft.quantity} onChange={(event) => update(item.id, { quantity: event.target.value })} aria-label="Quantité" />
                  <input className="field" value={draft.unit} onChange={(event) => update(item.id, { unit: event.target.value })} aria-label="Unité" placeholder="g, pièce…" />
                </div>
                <div className="flex items-center gap-2">
                  <select className="field min-w-0 flex-1" value={draft.category} onChange={(event) => update(item.id, { category: event.target.value as FoodCategory })} aria-label="Rayon">
                    {categories.map((category) => <option key={category} value={category}>{category}</option>)}
                  </select>
                  {items.length > 1 ? (
                    <button type="button" className="icon-button !h-14 !w-14 shrink-0 !border-stone-200 !text-clay-500" onClick={() => onDelete([item.id])} aria-label={`Retirer ${item.name}`}>
                      <Trash2 aria-hidden className="h-5 w-5" />
                    </button>
                  ) : null}
                </div>
              </div>
            );
          })}
        </div>

        <div className="mt-4 space-y-3">
          <p className="text-sm font-black uppercase tracking-[0.12em] text-clay-500">Prix connus</p>
          {enteredPrices.length ? (
            <p className="text-sm text-stone-700">Prix saisi : {enteredPrices.map((item) => formatCurrency(item.price)).join(', ')}</p>
          ) : null}
          {priceBlocks.map((block) => (
            <div key={block.name}>
              {names.length > 1 ? <p className="text-sm font-bold text-stone-800">{block.name}</p> : null}
              {block.options.length ? (
                <ul className="mt-1 space-y-1">
                  {block.options.map((option, index) => (
                    <li key={option.store} className="flex items-center justify-between gap-3 rounded-[8px] bg-white px-3 py-2 text-sm">
                      <span className="min-w-0 truncate font-bold text-stone-900">
                        {option.store}
                        {index === 0 && block.options.length > 1 ? <span className="ml-2 rounded-[8px] bg-leaf-100 px-2 py-0.5 text-xs text-leaf-700">le moins cher</span> : null}
                      </span>
                      <span className="shrink-0 text-stone-700">
                        {formatCurrency(option.pricePerUnit)} / {option.unit}
                        <span className="ml-2 text-xs text-stone-500">{new Date(option.date).toLocaleDateString('fr-FR')}</span>
                      </span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="mt-1 text-sm text-stone-500">Aucun prix connu pour le moment.</p>
              )}
            </div>
          ))}
        </div>

        <div className="mt-5 grid grid-cols-3 gap-2">
          <button type="button" className="secondary-button !px-2 !text-clay-500" onClick={() => { onDelete(items.map((item) => item.id)); onClose(); }}>Supprimer</button>
          <button type="button" className="secondary-button !px-2" onClick={onClose}>Annuler</button>
          <button type="button" className="primary-button !px-2" onClick={save}>Enregistrer</button>
        </div>
      </div>
    </div>
  );
}
