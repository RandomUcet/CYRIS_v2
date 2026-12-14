import { useEffect, useState, useCallback } from 'react';

export interface DraftStorage {
  getItem: (key: string) => string | null;
  setItem: (key: string, value: string) => void;
  removeItem: (key: string) => void;
}

const DRAFT_PREFIX = 'cyris.draft:';

export function buildDraftStorageKey(key: string): string {
  return `${DRAFT_PREFIX}${key}`;
}

/** Reads a persisted JSON draft safely; ignores corrupt or missing storage. */
export function readDraftEntry<T>(storage: DraftStorage | null | undefined, key: string): T | null {
  if (!storage || !key) return null;
  try {
    const raw = storage.getItem(buildDraftStorageKey(key));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as unknown;
    return parsed && typeof parsed === 'object' ? (parsed as T) : null;
  } catch {
    return null;
  }
}

/** Persists a dirty JSON draft or removes the entry once clean. */
export function syncDraftEntry<T>(storage: DraftStorage | null | undefined, key: string, value: T, isDirty: boolean): void {
  if (!storage || !key) return;
  try {
    const storageKey = buildDraftStorageKey(key);
    if (isDirty) {
      storage.setItem(storageKey, JSON.stringify(value));
    } else {
      storage.removeItem(storageKey);
    }
  } catch {}
}

export function clearDraftEntry(storage: DraftStorage | null | undefined, key: string): void {
  if (!storage || !key) return;
  try {
    storage.removeItem(buildDraftStorageKey(key));
  } catch {}
}

function browserSessionStorage(): DraftStorage | null {
  if (typeof window === 'undefined') return null;
  try {
    return window.sessionStorage;
  } catch {
    return null;
  }
}

/**
 * Preserves in-progress operator form state across route switches and reloads,
 * and warns before closing the tab while unsaved input is present.
 */
export function useUnsavedDraft<T>({
  storageKey,
  value,
  isDirty,
  onRestore,
}: {
  storageKey: string;
  value: T;
  isDirty: boolean;
  onRestore: (draft: T) => void;
}) {
  const [hasRestoredDraft, setHasRestoredDraft] = useState(false);
  const [restoredKey, setRestoredKey] = useState<string | null>(null);

  useEffect(() => {
    const saved = readDraftEntry<T>(browserSessionStorage(), storageKey);
    if (saved) {
      onRestore(saved);
      setHasRestoredDraft(true);
    } else {
      setHasRestoredDraft(false);
    }
    setRestoredKey(storageKey);
    // Restore only when the logical record draft key changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [storageKey]);

  useEffect(() => {
    // Do not write the empty initial form over the draft being restored.
    if (restoredKey !== storageKey) return;
    syncDraftEntry(browserSessionStorage(), storageKey, value, isDirty);
  }, [storageKey, restoredKey, value, isDirty]);

  useEffect(() => {
    if (!isDirty || typeof window === 'undefined') return;
    const handleBeforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => window.removeEventListener('beforeunload', handleBeforeUnload);
  }, [isDirty]);

  const clearDraft = useCallback(() => {
    clearDraftEntry(browserSessionStorage(), storageKey);
    setHasRestoredDraft(false);
  }, [storageKey]);

  return { hasRestoredDraft, clearDraft };
}
