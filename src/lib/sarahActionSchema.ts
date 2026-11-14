import type { MealSlotId } from '../types';

// Format des actions de Sarah, partagé entre l'app et la fonction serveur.
// Aucune dépendance : la fonction Netlify l'importe telle quelle.

export interface SarahItem { name: string; quantity?: number | null; unit?: string }
export type SarahAction =
  | { type: 'add_stock'; items: SarahItem[] }
  | { type: 'consume_stock'; items: SarahItem[] }
  | { type: 'add_shopping'; items: SarahItem[] }
  | { type: 'mark_purchased'; names: string[] }
  | { type: 'plan_meal'; recipe: string; date: string; slot: MealSlotId }
  | { type: 'cancel_meal'; date: string; slot: MealSlotId };

const slots: MealSlotId[] = ['petit-déjeuner', 'déjeuner', 'collation', 'dîner'];
const isoDate = /^\d{4}-\d{2}-\d{2}$/;
const cleanText = (value: unknown, max = 120) => typeof value === 'string' ? value.replace(/\s+/g, ' ').trim().slice(0, max) : '';
const cleanItems = (value: unknown): SarahItem[] => Array.isArray(value)
  ? value.slice(0, 30).map((item) => {
    const record = (item && typeof item === 'object' ? item : {}) as Record<string, unknown>;
    const quantity = typeof record.quantity === 'number' && Number.isFinite(record.quantity) && record.quantity > 0 && record.quantity < 100000 ? record.quantity : null;
    return { name: cleanText(record.name), quantity, unit: cleanText(record.unit, 30) };
  }).filter((item) => item.name)
  : [];

/** Valide des actions venant de l'IA (donnée non fiable) : tout ce qui est mal formé est écarté. */
export const sanitizeActions = (raw: unknown): SarahAction[] => {
  if (!Array.isArray(raw)) return [];
  return raw.slice(0, 12).flatMap((entry): SarahAction[] => {
    const action = (entry && typeof entry === 'object' ? entry : {}) as Record<string, unknown>;
    switch (action.type) {
      case 'add_stock':
      case 'consume_stock':
      case 'add_shopping': {
        const items = cleanItems(action.items);
        return items.length ? [{ type: action.type, items }] : [];
      }
      case 'mark_purchased': {
        const names = Array.isArray(action.names) ? action.names.map((name) => cleanText(name)).filter(Boolean).slice(0, 30) : [];
        return names.length ? [{ type: 'mark_purchased', names }] : [];
      }
      case 'plan_meal': {
        const recipe = cleanText(action.recipe);
        const slot = slots.includes(action.slot as MealSlotId) ? action.slot as MealSlotId : null;
        const date = typeof action.date === 'string' && isoDate.test(action.date) ? action.date : '';
        return recipe && slot && date ? [{ type: 'plan_meal', recipe, date, slot }] : [];
      }
      case 'cancel_meal': {
        const slot = slots.includes(action.slot as MealSlotId) ? action.slot as MealSlotId : null;
        const date = typeof action.date === 'string' && isoDate.test(action.date) ? action.date : '';
        return slot && date ? [{ type: 'cancel_meal', date, slot }] : [];
      }
      default:
        return [];
    }
  });
};
