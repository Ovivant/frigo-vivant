export interface SyncBaseline { userId: string; localRevision: string; remoteRevision: string }
export type SyncDecision = 'create' | 'load' | 'upload' | 'unchanged' | 'conflict';

export function decideSync(localRevision: string, remoteRevision: string | null, hasLocal: boolean, userId: string, baseline: SyncBaseline | null): SyncDecision {
  if (!remoteRevision) return baseline?.userId === userId ? 'conflict' : 'create';
  if (!hasLocal) return 'load';
  if (!baseline || baseline.userId !== userId) return 'conflict';
  const localChanged = localRevision !== baseline.localRevision;
  const remoteChanged = remoteRevision !== baseline.remoteRevision;
  if (localChanged && remoteChanged) return 'conflict';
  if (remoteChanged) return 'load';
  if (localChanged) return 'upload';
  return 'unchanged';
}

const key = 'frigo-vivant:sync-baseline:v1';
export const readSyncBaseline = (): SyncBaseline | null => {
  try {
    const value = JSON.parse(window.localStorage.getItem(key) || 'null') as SyncBaseline | null;
    return value && typeof value.userId === 'string' && typeof value.localRevision === 'string' && typeof value.remoteRevision === 'string' ? value : null;
  } catch { return null; }
};
export const writeSyncBaseline = (value: SyncBaseline) => {
  try { window.localStorage.setItem(key, JSON.stringify(value)); } catch { /* Sync remains conservative on the next launch. */ }
};
