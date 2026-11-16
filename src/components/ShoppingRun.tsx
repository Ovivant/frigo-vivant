import { useMemo } from 'react';
import type { FoodCategory, ShoppingItem } from '../types';
import { buildShoppingRun } from '../lib/shoppingRun';
import { SwipeRow } from './SwipeRow';

interface ShoppingRunProps {
  items: ShoppingItem[];
  categories: FoodCategory[];
  onSetPurchased: (ids: string[], purchased: boolean) => void;
  onOpen: (ids: string[]) => void;
  onDelete: (ids: string[]) => void;
}

/** Vue « en course » : une ligne par ingrédient, cases à cocher, quantités. Toucher le nom ouvre le détail. */
export function ShoppingRun({ items, categories, onSetPurchased, onOpen, onDelete }: ShoppingRunProps) {
  const sections = useMemo(() => buildShoppingRun(items, categories), [items, categories]);

  if (!sections.length) return null;

  return (
    <div className="space-y-4">
      {sections.map((section) => (
        <section key={section.category}>
          <h3 className="px-1 pb-2 text-xs font-black uppercase tracking-[0.12em] text-clay-500">{section.category}</h3>
          <div className="space-y-2">
            {section.lines.map((line) => (
              <SwipeRow key={line.key} onSwipeLeft={() => onDelete(line.ids)} onSwipeRight={() => onOpen(line.ids)}>
                <div className="flex min-h-14 items-center gap-3 rounded-[8px] border border-leaf-100 bg-white px-3 py-3">
                  <input
                    type="checkbox"
                    className="h-7 w-7 shrink-0 accent-leaf-700"
                    checked={line.purchased}
                    onChange={(event) => onSetPurchased(line.ids, event.target.checked)}
                    aria-label={`Acheté : ${line.name}`}
                  />
                  <button type="button" className="flex min-w-0 flex-1 items-center justify-between gap-3 text-left" onClick={() => onOpen(line.ids)}>
                    <span className={`min-w-0 truncate text-lg font-bold ${line.purchased ? 'text-stone-400 line-through' : 'text-stone-950'}`}>{line.name}</span>
                    <span className={`shrink-0 text-sm font-semibold ${line.purchased ? 'text-stone-400' : 'text-stone-600'}`}>{line.quantityLabel}</span>
                  </button>
                </div>
              </SwipeRow>
            ))}
          </div>
        </section>
      ))}
    </div>
  );
}
