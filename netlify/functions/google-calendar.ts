import { authenticatedUser, googleAccessToken, googleJson, json, requiredGoogleConfig } from './google-calendar-shared';

type EventInput = {
  localId: string;
  kind: 'meal' | 'prep' | 'shopping';
  title: string;
  start: string;
  end: string;
  description: string;
};

type EventLink = {
  id: string;
  localId: string;
  kind: 'meal' | 'prep' | 'shopping';
  providerEventId: string;
  calendarId: string;
  updatedAt: string;
  status: 'lié' | 'détaché';
};

const calendarUrl = (calendarId: string, suffix: string) => `https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(calendarId)}/${suffix}`;

export default async (request: Request) => {
  if (request.method !== 'POST') return json({ error: 'Method not allowed' }, 405);
  const config = requiredGoogleConfig();
  if (!config) return json({ error: 'Google Agenda doit encore être configuré sur Netlify.' }, 503);
  const user = await authenticatedUser(request, config);
  if (!user) return json({ error: 'Session Supabase invalide. Reconnecte-toi puis réessaie.' }, 401);

  try {
    const body = await request.json() as { action?: 'sync' | 'reconcile' | 'availability' | 'agenda'; calendarId?: string; events?: EventInput[]; existingLinks?: EventLink[]; timeMin?: string; timeMax?: string };
    const connection = await googleAccessToken(user.id, config);
    const calendarId = body.calendarId || connection.calendarId || 'primary';

    // Lecture seule : liste des rendez-vous à venir, Sarah inclus.
    // Les titres ne servent qu'à l'affichage et ne sont jamais enregistrés.
    if (body.action === 'agenda') {
      const params = new URLSearchParams({
        singleEvents: 'true',
        orderBy: 'startTime',
        timeMin: body.timeMin || new Date().toISOString(),
        timeMax: body.timeMax || new Date(Date.now() + 14 * 86_400_000).toISOString(),
        maxResults: '100',
      });
      const payload = await googleJson<{ items?: Array<{
        id: string;
        summary?: string;
        start?: { dateTime?: string; date?: string };
        end?: { dateTime?: string; date?: string };
        htmlLink?: string;
        location?: string;
        extendedProperties?: { private?: Record<string, string> };
      }> }>(`${calendarUrl(calendarId, 'events')}?${params}`, connection.accessToken);
      return json({
        events: (payload.items ?? []).map((item) => ({
          id: item.id,
          title: item.summary || 'Sans titre',
          start: item.start?.dateTime || item.start?.date || '',
          end: item.end?.dateTime || item.end?.date || '',
          allDay: Boolean(item.start?.date && !item.start?.dateTime),
          isSarah: item.extendedProperties?.private?.frigoVivant === 'true',
          htmlLink: item.htmlLink,
          location: item.location,
        })),
        calendarId,
      });
    }

    if (body.action === 'availability') {
      const params = new URLSearchParams({
        singleEvents: 'true',
        orderBy: 'startTime',
        timeMin: body.timeMin || new Date().toISOString(),
        timeMax: body.timeMax || new Date(Date.now() + 31 * 86_400_000).toISOString(),
      });
      const payload = await googleJson<{ items?: Array<{ id: string; summary?: string; start?: { dateTime?: string; date?: string }; end?: { dateTime?: string; date?: string } }> }>(`${calendarUrl(calendarId, 'events')}?${params}`, connection.accessToken);
      return json({ busy: (payload.items ?? []).map((item) => ({ id: item.id, title: item.summary || 'Indisponible', start: item.start?.dateTime || item.start?.date, end: item.end?.dateTime || item.end?.date })) });
    }

    if (body.action === 'reconcile') {
      const payload = await googleJson<{ items?: Array<{ id: string; updated?: string; extendedProperties?: { private?: Record<string, string> } }> }>(`${calendarUrl(calendarId, 'events')}?${new URLSearchParams({ privateExtendedProperty: 'frigoVivant=true', singleEvents: 'true', showDeleted: 'false', maxResults: '2500' })}`, connection.accessToken);
      const remote = new Map((payload.items ?? []).map((item) => [item.extendedProperties?.private?.frigoVivantLocalId, item]));
      const links = (body.existingLinks ?? []).map((link) => {
        const event = remote.get(link.localId);
        return event
          ? { ...link, providerEventId: event.id, updatedAt: event.updated || new Date().toISOString(), status: 'lié' as const }
          : { ...link, status: 'détaché' as const, updatedAt: new Date().toISOString() };
      });
      return json({ links, message: 'Agenda Google : événements Sarah vérifiés.' });
    }

    if (body.action !== 'sync' || !Array.isArray(body.events)) return json({ error: 'Action Agenda invalide.' }, 400);
    const existing = new Map((body.existingLinks ?? []).map((link) => [link.localId, link]));
    const links: EventLink[] = [];
    for (const event of body.events) {
      const link = existing.get(event.localId);
      if (link?.status === 'détaché') {
        links.push(link);
        continue;
      }
      const eventBody = {
        summary: event.title,
        description: event.description,
        start: { dateTime: event.start, timeZone: 'Europe/Paris' },
        end: { dateTime: event.end, timeZone: 'Europe/Paris' },
        extendedProperties: { private: { frigoVivant: 'true', frigoVivantLocalId: event.localId, frigoVivantKind: event.kind } },
      };
      const payload = await googleJson<{ id: string; updated?: string }>(
        link?.providerEventId ? calendarUrl(calendarId, `events/${encodeURIComponent(link.providerEventId)}`) : calendarUrl(calendarId, 'events'),
        connection.accessToken,
        { method: link?.providerEventId ? 'PATCH' : 'POST', body: JSON.stringify(eventBody) },
      );
      links.push({
        id: link?.id || `calendar-${event.localId}`,
        localId: event.localId,
        kind: event.kind,
        providerEventId: payload.id,
        calendarId,
        updatedAt: payload.updated || new Date().toISOString(),
        status: 'lié',
      });
    }
    return json({ links, message: `${links.filter((link) => link.status === 'lié').length} événement(s) Sarah synchronisé(s).` });
  } catch (error) {
    return json({ error: error instanceof Error ? error.message : 'Synchronisation Agenda impossible.' }, 500);
  }
};
