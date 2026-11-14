import { lookup } from 'node:dns/promises';
import { isIP } from 'node:net';
import { Buffer } from 'node:buffer';

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
export function isPublicAddress(address: string) {
  if (isIP(address) === 4) {
    const [a, b] = address.split('.').map(Number);
    return !(a === 0 || a === 10 || a === 127 || a >= 224 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127) || (a === 198 && (b === 18 || b === 19)));
  }
  // Only globally routable IPv6 unicast; mapped IPv4 and local ranges fail closed.
  return isIP(address) === 6 && /^[23][0-9a-f]{3}:/i.test(address) && !/^2001:db8:/i.test(address);
}
async function validateUrl(value: string) {
  const url = new URL(value);
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || (url.port && !['80', '443'].includes(url.port))) throw new Error('Lien public HTTP/HTTPS requis.');
  const host = url.hostname.replace(/^\[|\]$/g, '');
  const addresses = isIP(host) ? [{ address: host }] : await lookup(host, { all: true });
  if (!addresses.length || addresses.some(({ address }) => !isPublicAddress(address))) throw new Error('Adresse privée ou locale interdite.');
  return url;
}
const htmlToText = (html: string) => html.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>|<svg[\s\S]*?<\/svg>/gi, ' ').replace(/<br\s*\/?\s*>|<\/(p|div|li|h[1-6]|section|article)>/gi, '\n').replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;/g, "'");
export default async (request: Request) => {
  if (request.method !== 'POST') return json({ error: 'Method not allowed' }, 405);
  try {
    const body = await request.json() as { url?: string };
    let url = await validateUrl(body.url ?? '');
    const signal = AbortSignal.timeout(18000);
    let response: Response | undefined;
    for (let hop = 0; hop < 5; hop++) {
      response = await fetch(url, { redirect: 'manual', signal, headers: { 'User-Agent': 'Sarah Recipe Import/2.0' } });
      if (response.status >= 300 && response.status < 400) {
        const location = response.headers.get('location');
        await response.body?.cancel();
        if (!location) throw new Error('Redirection sans destination.');
        url = await validateUrl(new URL(location, url).href);
        response = undefined;
      } else break;
    }
    if (!response?.ok) throw new Error(`Source inaccessible (${response?.status ?? 'trop de redirections'}).`);
    const type = response.headers.get('content-type') ?? '';
    const filename = url.pathname.toLowerCase();
    const binary = type.includes('pdf') || filename.endsWith('.pdf') ? 'pdf' : type.includes('epub') || filename.endsWith('.epub') ? 'epub' : '';
    if (!binary && !/text|html/.test(type)) return json({ error: 'Format non pris en charge.' }, 415);
    const limit = binary ? 3 * 1024 * 1024 : 2 * 1024 * 1024;
    const reader = response.body!.getReader();
    const chunks: Uint8Array[] = [];
    let size = 0;
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.length;
      if (size > limit) { await reader.cancel(); return json({ error: 'Lien trop volumineux. Télécharge le livre puis importe le fichier (25 Mo maximum).' }, 413); }
      chunks.push(value);
    }
    const bytes = Buffer.concat(chunks);
    if (binary) return json({ file: bytes.toString('base64'), filename: `livre.${binary}` });
    const html = bytes.toString('utf8');
    const text = htmlToText(html);
    if (text.trim().length < 40) return json({ error: 'Aucun contenu de recette lisible. Colle le texte de la page.' }, 422);
    return json({ text, title: htmlToText(html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] ?? url.hostname), format: 'web' });
  } catch (error) { return json({ error: error instanceof Error ? error.message : 'Lecture impossible.' }, 400); }
};
