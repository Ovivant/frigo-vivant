import { getCurrentSession } from './supabaseClient';

export type SarahDraftKind = 'stock' | 'courses';
export interface SarahDraftItem { name: string; quantity: number | null; unit: string }

export async function prepareSarahDraft(text: string, kind: SarahDraftKind): Promise<SarahDraftItem[]> {
  const session = await getCurrentSession();
  if (!session?.access_token) throw new Error('Connecte-toi à ton compte pour utiliser l’IA.');
  const response = await fetch('/.netlify/functions/sarah-draft', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session.access_token}` }, body: JSON.stringify({ text, kind }) });
  const body = await response.json() as { items?: SarahDraftItem[]; error?: string };
  if (!response.ok) throw new Error(body.error || 'Préparation impossible.');
  return body.items ?? [];
}

export async function askSarahAi(question: string, context: string, history: { role: 'user' | 'assistant'; content: string }[]) {
  const session = await getCurrentSession();
  if (!session?.access_token) throw new Error('Connecte-toi à ton compte pour utiliser l’IA.');
  const response = await fetch('/.netlify/functions/sarah-chat', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session.access_token}` }, body: JSON.stringify({ question, context, history }) });
  const body = await response.json() as { answer?: string; error?: string };
  if (!response.ok || !body.answer) throw new Error(body.error || 'Sarah ne peut pas répondre.');
  return body.answer;
}

export class SarahUnavailableError extends Error {}

/** Sarah avec outils : renvoie une réponse et des actions à appliquer. Lève SarahUnavailableError si l'IA n'est pas accessible. */
export async function askSarahAgent(message: string, context: string, history: { role: 'user' | 'assistant'; content: string }[]) {
  const session = await getCurrentSession();
  if (!session?.access_token) throw new SarahUnavailableError('Connecte-toi pour que Sarah utilise l’IA.');
  let response: Response;
  try {
    response = await fetch('/.netlify/functions/sarah-agent', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session.access_token}` },
      body: JSON.stringify({ message, context, history, now: new Date().toLocaleString('fr-FR', { dateStyle: 'full', timeStyle: 'short' }) }),
    });
  } catch {
    throw new SarahUnavailableError('Pas de connexion : Sarah répond sans IA.');
  }
  const body = await response.json().catch(() => ({})) as { reply?: string; actions?: unknown; error?: string };
  if (!response.ok) throw new SarahUnavailableError(body.error || 'IA indisponible.');
  return { reply: body.reply ?? '', actions: body.actions };
}
