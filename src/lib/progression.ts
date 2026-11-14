import type { AppData } from '../types';

const SESSION_GAP_MS = 30 * 60_000;
const XP_PER_LEVEL = 120;

const levelNames = ['Graine curieuse', 'Jeune pousse', 'Cuistot complice', 'Jardinier gourmand', 'Maître du frigo'];

export interface AppProgress {
  level: number;
  levelName: string;
  xp: number;
  levelXp: number;
  nextLevelXp: number;
  progressPercent: number;
  appSessions: number;
  completedMeals: number;
  surpriseDiscoveries: number;
}

export const trackAppSession = (data: AppData, now = new Date()) => {
  const previous = data.usageStats.lastSessionAt ? new Date(data.usageStats.lastSessionAt).getTime() : 0;
  if (previous && now.getTime() - previous < SESSION_GAP_MS) return data;
  return {
    ...data,
    usageStats: {
      ...data.usageStats,
      appSessions: data.usageStats.appSessions + 1,
      lastSessionAt: now.toISOString(),
    },
  };
};

export const appProgress = (data: Pick<AppData, 'usageStats' | 'gardenActivities' | 'mealPlan'>): AppProgress => {
  const completedMeals = data.mealPlan.filter((item) => Boolean(item.cookedAt)).length;
  const surpriseDiscoveries = data.usageStats.surpriseRecipeIds.length;
  const gardenXp = data.gardenActivities.reduce((total, activity) => {
    if (activity.bedId === 'cuisine') return total + 20;
    if (activity.bedId === 'anti-gaspi') return total + 15;
    if (activity.bedId === 'plaisir') return total + 12;
    return total + 8;
  }, 0);
  const xp = data.usageStats.appSessions * 4 + completedMeals * 18 + surpriseDiscoveries * 10 + gardenXp;
  const level = Math.floor(xp / XP_PER_LEVEL) + 1;
  const levelXp = xp % XP_PER_LEVEL;
  return {
    level,
    levelName: levelNames[Math.min(level - 1, levelNames.length - 1)],
    xp,
    levelXp,
    nextLevelXp: XP_PER_LEVEL,
    progressPercent: Math.round((levelXp / XP_PER_LEVEL) * 100),
    appSessions: data.usageStats.appSessions,
    completedMeals,
    surpriseDiscoveries,
  };
};
