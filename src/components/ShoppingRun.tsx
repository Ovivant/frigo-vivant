import { useMemo } from 'react';
import type { FoodCategory, ShoppingItem } from '../types';
import { buildShoppingRun } from '../lib/shoppingRun';

interface ShoppingRunProps {
  items: ShoppingItem[];
  categories: FoodCategory[];
  onSetPurchased: (ids: string[], purchased: boolean) => void;
}

/** Vue « en course » : une ligne par ingrédient, cases à cocher, sans détail superflu. */
export function ShoppingRun({ items, categories, onSetPurchased }: ShoppingRunProps) {
  const sections = useMemo(() => buildShoppingRun(items, categories), [items, categories]);

  if (!sections.length) return null;

  return (
    <div className="space-y-4">
      {sections.map((section) => (
        <section key={section.category} className="app-panel overflow-hidden p-0">
          <h3 className="border-b border-leaf-100 bg-leaf-50 px-4 py-2 text-xs font-black uppercase tracking-[0.12em] text-leaf-700">{section.category}</h3>
          <ul>
            {section.lines.map((line) => (
              <li key={line.key} className="border-b border-stone-100 last:border-b-0">
                <label className="flex min-h-14 cursor-pointer items-center gap-4 px-4 py-3 active:bg-oat-50">
                  <input
                    type="checkbox"
                    className="h-6 w-6 shrink-0 accent-leaf-700"
                    checked={line.purchased}
                    onChange={(event) => onSetPurchased(line.ids, event.target.checked)}
                  />
                  <span className={`min-w-0 flex-1 text-lg font-bold ${line.purchased ? 'text-stone-400 line-through' : 'text-stone-950'}`}>{line.name}</span>
                  <span className={`shrink-0 text-sm font-semibold ${line.purchased ? 'text-stone-400' : 'text-stone-500'}`}>{line.quantityLabel}</span>
                </label>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}
