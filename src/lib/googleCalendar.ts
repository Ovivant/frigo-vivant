import type { CalendarEventLink, MealPlanItem, ShoppingItem, UserProfile } from '../types';
import { getCurrentSession } from './supabaseClient';

interface CalendarSyncResult {
  links: CalendarEventLink[];
  message: string;
}

export interface CalendarBusySlot {
  start: string;
  end: string;
}

type CalendarEventInput = {
  localId: string;
  kind: 'meal' | 'prep' | 'shopping';
  title: string;
  start: string;
  end: string;
  description: string;
};

const callCalendarFunction = async <T>(path: string, body?: unknown): Promise<T> => {
  const session = await getCurrentSession();
  if (!session) throw new Error('Connecte ton compte avant de synchroniser Google Agenda.');
  const response = await fetch(`/.netlify/functions/${path}`, {
    method: body ? 'POST' : 'GET',
    headers: body ? { Authorization: `Bearer ${session.access_token}`, 'Content-Type': 'application/json' } : { Authorization: `Bearer ${session.access_token}` },
    body: body ? JSON.stringify(body) : undefined,
  });
  const payload = await response.json().catch(() => ({})) as T & { error?: string };
  if (!response.ok) throw new Error(payload.error || 'Google Agenda est indisponible.');
  return payload;
};

export const beginGoogleCalendarConnection = async () => {
  const payload = await callCalendarFunction<{ authorizationUrl: string }>('google-calendar-connect', {});
  window.location.assign(payload.authorizationUrl);
};

const recipePrepMinutes = (item: MealPlanItem) => item.recipeId ? 30 : 20;

export const createCalendarEvents = (mealPlan: MealPlanItem[], shoppingItems: ShoppingItem[], profile: UserProfile, existingLinks: CalendarEventLink[]) => {
  const activeMeals = mealPlan.filter((item) => !item.cookedAt && item.scheduledStart && item.scheduledEnd);
  const events: CalendarEventInput[] = activeMeals.flatMap((item) => {
    const start = new Date(item.scheduledStart!);
    const prepStart = new Date(start.getTime() - recipePrepMinutes(item) * 60_000);
    const prepEnd = new Date(start);
    return [
      {
        localId: `prep-${item.id}`,
        kind: 'prep' as const,
        title: `Sarah · préparer ${item.title}`,
        start: prepStart.toISOString(),
        end: prepEnd.toISOString(),
        description: 'Temps de préparation proposé par Sarah. Modifiable dans Google Agenda.',
      },
      {
        localId: item.id,
        kind: 'meal' as const,
        title: `Sarah · ${item.title}`,
        start: item.scheduledStart!,
        end: item.scheduledEnd!,
        description: `${item.mealType} planifié par Sarah. Tu peux déplacer ou renommer cet événement librement.`,
      },
    ];
  });
  const nextShopping = shoppingItems.filter((item) => !item.purchased).slice(0, 12);
  if (nextShopping.length) {
    const firstMeal = activeMeals[0];
    const base = firstMeal?.scheduledStart ? new Date(firstMeal.scheduledStart) : new Date();
    base.setDate(base.getDate() - 1);
    base.setHours(17, 30, 0, 0);
    events.push({
      localId: 'shopping-current',
      kind: 'shopping' as const,
      title: 'Sarah · courses à prévoir',
      start: base.toISOString(),
      end: new Date(base.getTime() + 45 * 60_000).toISOString(),
      description: `${nextShopping.map((item) => item.name).join(', ')}. Liste complète dans Sarah.`,
    });
  }
  return { events, calendarId: profile.calendar?.calendarId || 'primary', existingLinks };
};

export const syncGoogleCalendar = async (mealPlan: MealPlanItem[], shoppingItems: ShoppingItem[], profile: UserProfile, existingLinks: CalendarEventLink[]) => {
  const result = await callCalendarFunction<CalendarSyncResult>('google-calendar', {
    action: 'sync',
    ...createCalendarEvents(mealPlan, shoppingItems, profile, existingLinks),
  });
  return result;
};

export const reconcileGoogleCalendar = async (existingLinks: CalendarEventLink[]) => callCalendarFunction<{ links: CalendarEventLink[]; message: string }>('google-calendar', { action: 'reconcile', existingLinks });

// Event titles are used only during this request; they never enter local or Supabase data.
export const getGoogleCalendarAvailability = async (timeMin: string, timeMax: string) =>
  callCalendarFunction<{ busy: CalendarBusySlot[] }>('google-calendar', { action: 'availability', timeMin, timeMax });

export interface CalendarAgendaEvent {
  id: string;
  title: string;
  start: string;
  end: string;
  allDay: boolean;
  isSarah: boolean;
  htmlLink?: string;
  location?: string;
}

/** Lit les rendez-vous à venir de l'agenda Google. Lecture seule, rien n'est enregistré. */
export const getGoogleCalendarAgenda = async (days = 14) =>
  callCalendarFunction<{ events: CalendarAgendaEvent[]; calendarId: string }>('google-calendar', {
    action: 'agenda',
    timeMin: new Date().toISOString(),
    timeMax: new Date(Date.now() + days * 86_400_000).toISOString(),
  });
