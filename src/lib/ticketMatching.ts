import type { ShoppingItem } from '../types';
import type { ParsedTicketItem } from './ticketParser';

export type TicketMatches = Record<string, string>;

const normalize = (value: string) => value.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();

// Suggest only unambiguous exact names. Broader substitutions require a person.
export const suggestTicketMatches = (ticket: ParsedTicketItem[], shopping: ShoppingItem[]): TicketMatches => {
  const matches: TicketMatches = {};
  const used = new Set<string>();
  for (const line of ticket) {
    const candidates = shopping.filter((item) => !item.purchased && !used.has(item.id) && normalize(item.name) === normalize(line.name));
    if (candidates.length === 1) {
      matches[line.id] = candidates[0].id;
      used.add(candidates[0].id);
    }
  }
  return matches;
};

export const quantityCoversShopping = (line: ParsedTicketItem, item: ShoppingItem): boolean => {
  const units: Record<string, [string, number]> = { kg: ['mass', 1000], g: ['mass', 1], l: ['volume', 1000], cl: ['volume', 10], ml: ['volume', 1], piece: ['piece', 1], pieces: ['piece', 1] };
  const from = units[normalize(line.unit)] ?? [normalize(line.unit), 1];
  const to = units[normalize(item.unit)] ?? [normalize(item.unit), 1];
  return Boolean(from[0]) && from[0] === to[0] && Number.isFinite(line.quantity) && Number.isFinite(item.quantity) && line.quantity * from[1] >= item.quantity * to[1];
};

export const applyTicketMatches = (shopping: ShoppingItem[], ticket: ParsedTicketItem[], matches: TicketMatches): ShoppingItem[] => {
  const matched = new Set(Object.entries(matches).filter(([lineId, shoppingId]) => {
    const line = ticket.find((entry) => entry.id === lineId);
    const item = shopping.find((entry) => entry.id === shoppingId);
    return line && item && quantityCoversShopping(line, item);
  }).map(([, shoppingId]) => shoppingId));
  return shopping.filter((item) => !matched.has(item.id));
};
