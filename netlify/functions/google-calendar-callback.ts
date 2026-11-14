import { callbackUrl, createState, encrypt, fetchConnection, json, readState, requiredGoogleConfig, saveConnection } from './google-calendar-shared';

const redirect = (url: string) => new Response(null, { status: 302, headers: { Location: url } });

export default async (request: Request) => {
  const config = requiredGoogleConfig();
  if (!config) return json({ error: 'Google Agenda doit encore être configuré sur Netlify.' }, 503);
  const url = new URL(request.url);
  const state = readState(url.searchParams.get('state'), config.stateSecret);
  if (!state) return json({ error: 'La demande de connexion Agenda a expiré. Relance-la depuis Sarah.' }, 400);
  if (url.searchParams.get('error')) return redirect(`${state.returnTo}/?calendar=error&detail=${encodeURIComponent('Tu as refusé l’accès à Google Agenda.')}`);
  const code = url.searchParams.get('code');
  if (!code) return redirect(`${state.returnTo}/?calendar=error&detail=${encodeURIComponent('Google n’a pas transmis le code de connexion.')}`);

  try {
    const tokenResponse = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        code,
        client_id: config.clientId,
        client_secret: config.clientSecret,
        redirect_uri: callbackUrl(request),
        grant_type: 'authorization_code',
      }),
    });
    if (!tokenResponse.ok) throw new Error('Google a refusé l’échange sécurisé.');
    const tokens = await tokenResponse.json() as { refresh_token?: string };
    let refreshToken = tokens.refresh_token;
    if (!refreshToken) {
      const existing = await fetchConnection(state.userId, config);
      if (existing) refreshToken = undefined;
      if (!existing) throw new Error('Google n’a pas fourni de jeton durable. Réessaie en acceptant les autorisations.')
      await saveConnection({ ...existing, calendar_id: existing.calendar_id || 'primary' }, config);
    } else {
      await saveConnection({ user_id: state.userId, calendar_id: 'primary', encrypted_refresh_token: encrypt(refreshToken, config.tokenKey) }, config);
    }
    return redirect(`${state.returnTo}/?calendar=connected`);
  } catch (error) {
    const message = error instanceof Error ? error.message : 'La connexion Google Agenda a échoué.';
    return redirect(`${state.returnTo}/?calendar=error&detail=${encodeURIComponent(message)}`);
  }
};
