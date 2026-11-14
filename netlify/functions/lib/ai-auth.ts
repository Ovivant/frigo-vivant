const env = (name: string) => {
  const netlify = (globalThis as unknown as { Netlify?: { env?: { get: (key: string) => string | undefined } } }).Netlify;
  return netlify?.env?.get(name) ?? process.env[name] ?? '';
};

export const authorizeAiRequest = async (request: Request): Promise<Response | null> => {
  const url = env('SUPABASE_URL');
  const key = env('SUPABASE_PUBLISHABLE_KEY') || env('SUPABASE_ANON_KEY');
  const owner = env('AI_ALLOWED_USER_ID');
  const json = (error: string, status: number) => new Response(JSON.stringify({ error }), { status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
  if (!url || !key || !owner) return json('Accès IA non configuré côté serveur.', 503);
  const authorization = request.headers.get('authorization');
  if (!authorization?.startsWith('Bearer ')) return json('Connecte-toi pour utiliser l’IA.', 401);
  try {
    const response = await fetch(`${url}/auth/v1/user`, { headers: { apikey: key, Authorization: authorization }, signal: AbortSignal.timeout(10000) });
    if (!response.ok) return json('Session expirée ou invalide.', 401);
    const user = await response.json() as { id?: string };
    if (user.id !== owner) return json('Accès IA non autorisé pour ce compte.', 403);
    return null;
  } catch { return json('Vérification de session indisponible.', 503); }
};
