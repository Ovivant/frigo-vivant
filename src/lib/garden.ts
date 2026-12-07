import type { AppData, GardenActivity, GardenBedId } from '../types';
import { newId } from './format';

export const gardenBeds: Array<{ id: GardenBedId; label: string; description: string; color: string }> = [
  { id: 'rythme', label: 'Rythme doux', description: 'Un repas ou une préparation validée.', color: 'bg-plum-100 text-plum-400' },
  { id: 'cuisine', label: 'Cuisine', description: 'Une recette menée à son terme.', color: 'bg-leaf-100 text-leaf-700' },
  { id: 'anti-gaspi', label: 'Sauvé du frigo', description: 'Un aliment proche de sa date utilisé.', color: 'bg-oat-100 text-clay-500' },
  { id: 'local-bio', label: 'Bon voisinage', description: 'Un achat local ou bio renseigné.', color: 'bg-orange-100 text-orange-800' },
  { id: 'plaisir', label: 'Plaisir', description: 'Une douceur cuisinée et savourée.', color: 'bg-pink-100 text-pink-700' },
];

const dayKey = (value: string) => new Date(value).toLocaleDateString('en-CA', { timeZone: 'Europe/Paris' });

export const gardenActivitiesForBed = (activities: GardenActivity[], bedId: GardenBedId, days = 28) => {
  const threshold = new Date();
  threshold.setDate(threshold.getDate() - days);
  return activities.filter((activity) => activity.bedId === bedId && new Date(activity.occurredAt) >= threshold);
};

export const gardenProgress = (activities: GardenActivity[], bedId: GardenBedId) => Math.min(4, gardenActivitiesForBed(activities, bedId).length);

export const recentRhythmDays = (activities: GardenActivity[]) => {
  const days = new Set(gardenActivitiesForBed(activities, 'rythme', 7).map((activity) => dayKey(activity.occurredAt)));
  return Array.from({ length: 7 }, (_, offset) => {
    const date = new Date();
    date.setHours(12, 0, 0, 0);
    date.setDate(date.getDate() - (6 - offset));
    return { key: date.toLocaleDateString('en-CA', { timeZone: 'Europe/Paris' }), label: new Intl.DateTimeFormat('fr-FR', { weekday: 'narrow' }).format(date), active: days.has(date.toLocaleDateString('en-CA', { timeZone: 'Europe/Paris' })) };
  });
};

export const addGardenActivity = (
  data: AppData,
  activity: Omit<GardenActivity, 'id' | 'occurredAt'> & { occurredAt?: string },
) => {
  if (!data.profile.gardenEnabled) return data;
  const occurredAt = activity.occurredAt ?? new Date().toISOString();
  const existingToday = data.gardenActivities.some((item) =>
    item.bedId === activity.bedId && item.source === activity.source && dayKey(item.occurredAt) === dayKey(occurredAt),
  );
  if (existingToday) return data;

  return {
    ...data,
    gardenActivities: [
      { ...activity, id: newId('garden'), occurredAt },
      ...data.gardenActivities,
    ].slice(0, 180),
  };
};

export const isPleasureRecipe = (tags: string[], title: string) =>
  [...tags, title].join(' ').toLocaleLowerCase('fr-FR').match(/g[aâ]teau|cr[eê]pe|galette|dessert|plaisir|tarte|cookies?/i) !== null;
