import { authenticatedUser, callbackUrl, createState, json, requiredGoogleConfig } from './google-calendar-shared';

export default async (request: Request) => {
  if (request.method !== 'POST') return json({ error: 'Method not allowed' }, 405);
  const config = requiredGoogleConfig();
  if (!config) return json({ error: 'Google Agenda doit encore être configuré sur Netlify.' }, 503);
  const user = await authenticatedUser(request, config);
  if (!user) return json({ error: 'Session Supabase invalide. Reconnecte-toi puis réessaie.' }, 401);

  const origin = new URL(request.url).origin;
  const state = createState({ userId: user.id, returnTo: origin, expiresAt: Date.now() + 10 * 60_000 }, config.stateSecret);
  const authorization = new URL('https://accounts.google.com/o/oauth2/v2/auth');
  authorization.search = new URLSearchParams({
    client_id: config.clientId,
    redirect_uri: callbackUrl(request),
    response_type: 'code',
    access_type: 'offline',
    prompt: 'consent',
    include_granted_scopes: 'true',
    scope: 'https://www.googleapis.com/auth/calendar.events https://www.googleapis.com/auth/calendar.calendarlist.readonly',
    state,
  }).toString();
  return json({ authorizationUrl: authorization.toString() });
};
