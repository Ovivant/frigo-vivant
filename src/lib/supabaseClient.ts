import { createClient, type Session, type SupabaseClient } from '@supabase/supabase-js';

let client: SupabaseClient | null | undefined;

const config = () => ({
  url: import.meta.env?.VITE_SUPABASE_URL?.trim(),
  key: (import.meta.env?.VITE_SUPABASE_PUBLISHABLE_KEY || import.meta.env?.VITE_SUPABASE_ANON_KEY)?.trim(),
});

export const getSupabaseClient = () => {
  if (client !== undefined) return client;
  const { url, key } = config();
  if (!url || !key) {
    client = null;
    return client;
  }
  client = createClient(url, key, {
    auth: {
      persistSession: true,
      autoRefreshToken: true,
      detectSessionInUrl: true,
    },
  });
  return client;
};

export const isSupabaseConfigured = () => Boolean(getSupabaseClient());

export const getCurrentSession = async (): Promise<Session | null> => {
  const supabase = getSupabaseClient();
  if (!supabase) return null;
  const { data, error } = await supabase.auth.getSession();
  return error ? null : data.session;
};

export const signInWithGoogle = async () => {
  const supabase = getSupabaseClient();
  if (!supabase) throw new Error('Supabase n’est pas encore configuré pour ce déploiement.');
  const { error } = await supabase.auth.signInWithOAuth({
    provider: 'google',
    options: {
      redirectTo: `${window.location.origin}${window.location.pathname}`,
    },
  });
  if (error) throw error;
};

/** Connexion sans mot de passe : un lien est envoyé par e-mail. */
export const signInWithEmailLink = async (email: string) => {
  const supabase = getSupabaseClient();
  if (!supabase) throw new Error('Supabase n’est pas encore configuré pour ce déploiement.');
  const { error } = await supabase.auth.signInWithOtp({
    email,
    options: { emailRedirectTo: `${window.location.origin}${window.location.pathname}`, shouldCreateUser: true },
  });
  if (error) throw error;
};

/** Connexion avec mot de passe : pas de lien à ouvrir, donc pas de changement d'application sur iPhone. */
export const signInWithPassword = async (email: string, password: string) => {
  const supabase = getSupabaseClient();
  if (!supabase) throw new Error('Supabase n’est pas encore configuré pour ce déploiement.');
  const { error } = await supabase.auth.signInWithPassword({ email, password });
  if (error) throw error;
};

export const setAccountPassword = async (password: string) => {
  const supabase = getSupabaseClient();
  if (!supabase) throw new Error('Supabase n’est pas encore configuré pour ce déploiement.');
  const { error } = await supabase.auth.updateUser({ password });
  if (error) throw error;
};

/** Changement d'adresse : Supabase envoie un lien de confirmation à la nouvelle adresse, le changement ne prend effet qu'après ce clic. */
export const setAccountEmail = async (email: string) => {
  const supabase = getSupabaseClient();
  if (!supabase) throw new Error('Supabase n’est pas encore configuré pour ce déploiement.');
  const { error } = await supabase.auth.updateUser({ email }, { emailRedirectTo: `${window.location.origin}${window.location.pathname}` });
  if (error) throw error;
};

export const signOut = async () => {
  const supabase = getSupabaseClient();
  if (!supabase) return;
  const { error } = await supabase.auth.signOut();
  if (error) throw error;
};
