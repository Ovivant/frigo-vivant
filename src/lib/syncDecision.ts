// Ancienne référence de synchro (document complet, avant la synchro par élément).
// Elle ne sert plus qu'à reconnaître un compte déjà synchronisé sur cet appareil.
export interface SyncBaseline { userId: string; localRevision: string; remoteRevision: string }

const key = 'frigo-vivant:sync-baseline:v1';
export const readSyncBaseline = (): SyncBaseline | null => {
  try {
    const value = JSON.parse(window.localStorage.getItem(key) || 'null') as SyncBaseline | null;
    return value && typeof value.userId === 'string' && typeof value.localRevision === 'string' && typeof value.remoteRevision === 'string' ? value : null;
  } catch { return null; }
};
