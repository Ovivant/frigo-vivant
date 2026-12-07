import type { MealPlanItem, MealSlotId, UserProfile } from '../types';
import { localIsoDate } from './nextMeal';
import { plannedTimes, profileMealWindows } from './mealRhythm';

export type MealDateState = 'passé' | "aujourd'hui" | 'à venir';

const startOfDay = (date: Date) => new Date(date.getFullYear(), date.getMonth(), date.getDate());

export const mealDateState = (plannedFor: string, now: Date): MealDateState => {
  const day = new Date(`${plannedFor}T12:00:00`);
  if (Number.isNaN(day.getTime())) return 'à venir';
  const diff = Math.round((startOfDay(day).getTime() - startOfDay(now).getTime()) / 86_400_000);
  if (diff < 0) return 'passé';
  if (diff === 0) return "aujourd'hui";
  return 'à venir';
};

/** Nombre de jours entre aujourd'hui et la date du repas. Négatif si la date est passée. */
export const daysFromToday = (plannedFor: string, now: Date) => {
  const day = new Date(`${plannedFor}T12:00:00`);
  if (Number.isNaN(day.getTime())) return 0;
  return Math.round((startOfDay(day).getTime() - startOfDay(now).getTime()) / 86_400_000);
};

const minutesOf = (value: string) => {
  const [hours, mins] = value.split(':').map(Number);
  return hours * 60 + (mins || 0);
};

export interface BusySlot {
  start: string;
  end: string;
}

interface FreeSlotInput {
  mealPlan: MealPlanItem[];
  profile: UserProfile;
  now: Date;
  ignoreId: string;
  slot: MealSlotId;
  /** Créneaux occupés venus de Google Agenda, si l'agenda est connecté. */
  busy?: BusySlot[];
  horizonDays?: number;
}

const overlaps = (start: number, end: number, slotStart: number, slotEnd: number) => start < slotEnd && end > slotStart;

/**
 * Prochain créneau libre pour un repas donné :
 * - jamais dans le passé (le créneau du jour doit encore être ouvert) ;
 * - jamais sur un créneau déjà pris par un autre repas planifié du même type ;
 * - évite les rendez-vous Google Agenda qui chevauchent le créneau du repas.
 */
export const nextFreeMealDate = ({ mealPlan, profile, now, ignoreId, slot, busy = [], horizonDays = 21 }: FreeSlotInput): string | null => {
  const window = profileMealWindows(profile).find((entry) => entry.id === slot);
  const taken = new Set(mealPlan.filter((item) => !item.cookedAt && item.id !== ignoreId && item.mealType === slot).map((item) => item.plannedFor));
  const busyRanges = busy
    .map((entry) => ({ start: new Date(entry.start).getTime(), end: new Date(entry.end).getTime() }))
    .filter((entry) => Number.isFinite(entry.start) && Number.isFinite(entry.end));

  for (let offset = 0; offset <= horizonDays; offset++) {
    const day = new Date(startOfDay(now));
    day.setDate(day.getDate() + offset);
    const date = localIsoDate(day);
    if (taken.has(date)) continue;

    const times = plannedTimes(date, slot, profile);
    const slotStart = new Date(times.start).getTime();
    const slotEnd = new Date(times.end).getTime();
    if (offset === 0 && window && minutesOf(window.end) * 60_000 + startOfDay(now).getTime() <= now.getTime()) continue;
    if (offset === 0 && slotEnd <= now.getTime()) continue;
    if (busyRanges.some((range) => overlaps(range.start, range.end, slotStart, slotEnd))) continue;
    return date;
  }
  return null;
};

/** Date lisible : « demain », « dans 3 jours », « lundi 24 novembre ». */
export const describeMealDate = (plannedFor: string, now: Date) => {
  const diff = daysFromToday(plannedFor, now);
  if (diff === 0) return "aujourd'hui";
  if (diff === 1) return 'demain';
  if (diff === -1) return 'hier';
  if (diff < -1) return `il y a ${Math.abs(diff)} jours`;
  if (diff <= 6) return `dans ${diff} jours`;
  return new Intl.DateTimeFormat('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' }).format(new Date(`${plannedFor}T12:00:00`));
};
