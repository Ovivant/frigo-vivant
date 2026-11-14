import SunCalc from 'suncalc';
import type { MealPlanItem, MealSlotId, MealWindow, UserProfile } from '../types';

const defaultWindows: MealWindow[] = [
  { id: 'petit-déjeuner', label: 'Petit-déjeuner', start: '07:30', end: '09:30', enabled: true, durationMinutes: 25 },
  { id: 'déjeuner', label: 'Déjeuner', start: '12:00', end: '14:00', enabled: true, durationMinutes: 35 },
  { id: 'collation', label: 'Collation', start: '16:00', end: '17:30', enabled: false, durationMinutes: 20 },
  { id: 'dîner', label: 'Dîner', start: '19:00', end: '21:30', enabled: true, durationMinutes: 40 },
];

export const profileMealWindows = (profile: UserProfile) => profile.mealWindows?.length ? profile.mealWindows : defaultWindows;

const minutes = (value: string) => {
  const [hours, mins] = value.split(':').map(Number);
  return hours * 60 + mins;
};

const time = (value: number) => `${String(Math.floor(value / 60) % 24).padStart(2, '0')}:${String(value % 60).padStart(2, '0')}`;

const localDate = (date: string, value: string) => new Date(`${date}T${value}:00`);

export const solarNudgeMinutes = (date: string, profile: UserProfile) => {
  const location = profile.location ?? { latitude: 44.4018, longitude: 4.1307 };
  const { sunset } = SunCalc.getTimes(new Date(`${date}T12:00:00`), location.latitude, location.longitude);
  const sunsetMinutes = sunset.getHours() * 60 + sunset.getMinutes();
  const referenceSunset = 19 * 60 + 30;
  return Math.max(-30, Math.min(30, Math.round((sunsetMinutes - referenceSunset) / 6)));
};

export const defaultSlotStart = (date: string, slot: MealSlotId, profile: UserProfile) => {
  const window = profileMealWindows(profile).find((item) => item.id === slot) ?? defaultWindows.find((item) => item.id === slot)!;
  const midpoint = Math.round((minutes(window.start) + minutes(window.end)) / 2);
  const adjusted = slot === 'dîner' ? midpoint + solarNudgeMinutes(date, profile) : midpoint;
  return time(Math.max(minutes(window.start), Math.min(minutes(window.end), adjusted)));
};

export const plannedTimes = (date: string, slot: MealSlotId, profile: UserProfile) => {
  const window = profileMealWindows(profile).find((item) => item.id === slot) ?? defaultWindows.find((item) => item.id === slot)!;
  const start = localDate(date, defaultSlotStart(date, slot, profile));
  const end = new Date(start.getTime() + window.durationMinutes * 60_000);
  return { start: start.toISOString(), end: end.toISOString() };
};

export const schedulePlanItem = (item: MealPlanItem, profile: UserProfile): MealPlanItem => {
  if (item.scheduledStart && item.scheduledEnd) return item;
  const times = plannedTimes(item.plannedFor, item.mealType, profile);
  return { ...item, scheduledStart: times.start, scheduledEnd: times.end };
};

export const formatMealWindow = (profile: UserProfile, slot: MealSlotId) => {
  const window = profileMealWindows(profile).find((item) => item.id === slot) ?? defaultWindows.find((item) => item.id === slot)!;
  return `${window.start}–${window.end}`;
};

export const hasComfortableGap = (candidateStart: string, existing: MealPlanItem[], profile: UserProfile) => {
  const candidate = new Date(candidateStart).getTime();
  const gap = (profile.minimumMealGapMinutes ?? 120) * 60_000;
  return existing.every((item) => !item.scheduledStart || Math.abs(candidate - new Date(item.scheduledStart).getTime()) >= gap);
};
