import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';

type CalendarConnection = {
  user_id: string;
  calendar_id: string;
  encrypted_refresh_token: string;
};

const env = (key: string) => {
  const nodeProcess = globalThis as unknown as { process?: { env?: Record<string, string | undefined> } };
  return nodeProcess.process?.env?.[key] ?? '';
};

export const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
  status,
  headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
});

export const requiredGoogleConfig = () => {
  const clientId = env('GOOGLE_CALENDAR_CLIENT_ID');
  const clientSecret = env('GOOGLE_CALENDAR_CLIENT_SECRET');
  const stateSecret = env('GOOGLE_CALENDAR_STATE_SECRET');
  const tokenKey = env('GOOGLE_CALENDAR_TOKEN_KEY');
  const supabaseUrl = env('SUPABASE_URL');
  const supabaseServiceKey = env('SUPABASE_SERVICE_ROLE_KEY');
  const supabasePublishableKey = env('SUPABASE_PUBLISHABLE_KEY') || env('SUPABASE_ANON_KEY');
  if (!clientId || !clientSecret || !stateSecret || !tokenKey || !supabaseUrl || !supabaseServiceKey || !supabasePublishableKey) return null;
  return { clientId, clientSecret, stateSecret, tokenKey, supabaseUrl, supabaseServiceKey, supabasePublishableKey };
};

export const callbackUrl = (request: Request) => env('GOOGLE_CALENDAR_REDIRECT_URI') || `${new URL(request.url).origin}/.netlify/functions/google-calendar-callback`;

export const authenticatedUser = async (request: Request, config: NonNullable<ReturnType<typeof requiredGoogleConfig>>) => {
  const authorization = request.headers.get('authorization');
  if (!authorization?.startsWith('Bearer ')) return null;
  const response = await fetch(`${config.supabaseUrl}/auth/v1/user`, {
    headers: { apikey: config.supabasePublishableKey, Authorization: authorization },
  });
  if (!response.ok) return null;
  return response.json() as Promise<{ id: string; email?: string }>;
};

const keyFrom = (secret: string) => createHash('sha256').update(secret).digest();

export const encrypt = (value: string, secret: string) => {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', keyFrom(secret), iv);
  const payload = Buffer.concat([cipher.update(value, 'utf8'), cipher.final()]);
  return `${iv.toString('base64url')}.${cipher.getAuthTag().toString('base64url')}.${payload.toString('base64url')}`;
};

export const decrypt = (value: string, secret: string) => {
  const [ivPart, tagPart, payloadPart] = value.split('.');
  if (!ivPart || !tagPart || !payloadPart) throw new Error('Jeton Google chiffré invalide.');
  const decipher = createDecipheriv('aes-256-gcm', keyFrom(secret), Buffer.from(ivPart, 'base64url'));
  decipher.setAuthTag(Buffer.from(tagPart, 'base64url'));
  return Buffer.concat([decipher.update(Buffer.from(payloadPart, 'base64url')), decipher.final()]).toString('utf8');
};

type ConnectionState = { userId: string; returnTo: string; expiresAt: number };

export const createState = (state: ConnectionState, secret: string) => {
  const payload = Buffer.from(JSON.stringify(state)).toString('base64url');
  const signature = createHmac('sha256', secret).update(payload).digest('base64url');
  return `${payload}.${signature}`;
};

export const readState = (value: string | null, secret: string): ConnectionState | null => {
  if (!value) return null;
  const [payload, signature] = value.split('.');
  if (!payload || !signature) return null;
  const expected = createHmac('sha256', secret).update(payload).digest('base64url');
  const expectedBuffer = Buffer.from(expected);
  const receivedBuffer = Buffer.from(signature);
  if (expectedBuffer.length !== receivedBuffer.length || !timingSafeEqual(expectedBuffer, receivedBuffer)) return null;
  try {
    const parsed = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as ConnectionState;
    return parsed.expiresAt > Date.now() && parsed.userId && parsed.returnTo ? parsed : null;
  } catch {
    return null;
  }
};

const serviceHeaders = (config: NonNullable<ReturnType<typeof requiredGoogleConfig>>) => ({
  apikey: config.supabaseServiceKey,
  Authorization: `Bearer ${config.supabaseServiceKey}`,
  'Content-Type': 'application/json',
});

export const fetchConnection = async (userId: string, config: NonNullable<ReturnType<typeof requiredGoogleConfig>>) => {
  const response = await fetch(`${config.supabaseUrl}/rest/v1/calendar_connections?user_id=eq.${encodeURIComponent(userId)}&select=user_id,calendar_id,encrypted_refresh_token&limit=1`, { headers: serviceHeaders(config) });
  if (!response.ok) throw new Error('Connexion Agenda introuvable.');
  const rows = await response.json() as CalendarConnection[];
  return rows[0] ?? null;
};

export const saveConnection = async (connection: CalendarConnection, config: NonNullable<ReturnType<typeof requiredGoogleConfig>>) => {
  const response = await fetch(`${config.supabaseUrl}/rest/v1/calendar_connections?on_conflict=user_id`, {
    method: 'POST',
    headers: { ...serviceHeaders(config), Prefer: 'resolution=merge-duplicates,return=minimal' },
    body: JSON.stringify({ ...connection, updated_at: new Date().toISOString() }),
  });
  if (!response.ok) throw new Error('La connexion Agenda n’a pas pu être enregistrée.');
};

export const googleAccessToken = async (userId: string, config: NonNullable<ReturnType<typeof requiredGoogleConfig>>) => {
  const connection = await fetchConnection(userId, config);
  if (!connection) throw new Error('Connecte Google Agenda dans le profil avant de synchroniser.');
  const refreshToken = decrypt(connection.encrypted_refresh_token, config.tokenKey);
  const response = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: config.clientId,
      client_secret: config.clientSecret,
      refresh_token: refreshToken,
      grant_type: 'refresh_token',
    }),
  });
  if (!response.ok) throw new Error('Google Agenda demande une nouvelle connexion.');
  const payload = await response.json() as { access_token?: string };
  if (!payload.access_token) throw new Error('Google Agenda n’a pas fourni de jeton utilisable.');
  return { accessToken: payload.access_token, calendarId: connection.calendar_id || 'primary' };
};

export const googleJson = async <T>(url: string, accessToken: string, init?: RequestInit): Promise<T> => {
  const response = await fetch(url, {
    ...init,
    headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json', ...(init?.headers ?? {}) },
  });
  const payload = await response.json().catch(() => null) as T & { error?: { message?: string } };
  if (!response.ok) throw new Error(payload?.error?.message || 'Google Agenda a refusé la demande.');
  return payload;
};
