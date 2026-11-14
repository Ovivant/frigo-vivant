import type { PurchaseHistoryEntry } from '../types';

export async function ticketFileFingerprint(file: Blob): Promise<string | undefined> {
  if (!globalThis.crypto?.subtle) return undefined;
  try {
    const digest = await globalThis.crypto.subtle.digest('SHA-256', await file.arrayBuffer());
    return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
  } catch { return undefined; }
}

export const ticketAlreadyImported = (fingerprint: string | undefined, history: PurchaseHistoryEntry[]) =>
  Boolean(fingerprint && history.some((entry) => entry.ticketFingerprint === fingerprint));
