export interface PollingWindowTarget {
  setInterval(handler: () => void, timeout: number): number;
  clearInterval(id: number): void;
  addEventListener(type: string, listener: EventListener): void;
  removeEventListener(type: string, listener: EventListener): void;
}

export interface PollingDocumentTarget {
  readonly hidden: boolean;
  addEventListener(type: string, listener: EventListener): void;
  removeEventListener(type: string, listener: EventListener): void;
}

export interface ScopedPollerOptions {
  /** Polling interval in milliseconds while tab is visible. */
  intervalMs: number;
  /** Minimum elapsed ms after a successful fetch before focus/visibility triggers another fetch. */
  focusCooldownMs?: number;
  /** Custom window events that trigger an immediate forced refresh (bypassing focus cooldown). */
  customEvents?: string[];
  /** Fetch routine; returns true when a fresh response was obtained (starts focus cooldown). */
  fetcher: (signal: AbortSignal) => Promise<boolean>;
  /** Injectable clock for deterministic testing. */
  now?: () => number;
  /** Injectable window target for testing. */
  windowTarget?: PollingWindowTarget;
  /** Injectable document target for testing. */
  documentTarget?: PollingDocumentTarget;
}

export interface ScopedPoller {
  /** Trigger an immediate refresh; `force` bypasses focus cooldown and queues a follow-up if in flight. */
  trigger: (options?: { force?: boolean }) => Promise<void>;
  /** Abort in-flight work, clear timers, and detach all listeners. */
  stop: () => void;
}

/**
 * Coordinates visibility-aware polling with in-flight deduplication, focus cooldown,
 * and AbortController lifecycle cleanup.
 */
export function startScopedPoller(options: ScopedPollerOptions): ScopedPoller {
  const {
    intervalMs,
    focusCooldownMs = 3000,
    customEvents = [],
    fetcher,
    now = () => Date.now(),
    windowTarget = typeof window !== 'undefined' ? (window as unknown as PollingWindowTarget) : undefined,
    documentTarget = typeof document !== 'undefined' ? document : undefined,
  } = options;

  const controller = new AbortController();
  const { signal } = controller;
  let inFlight = false;
  let queuedForce = false;
  let lastSuccessAt = -Infinity;

  const isHidden = () => Boolean(documentTarget?.hidden);

  const run = async (triggerOptions?: { force?: boolean; respectCooldown?: boolean }): Promise<void> => {
    const force = Boolean(triggerOptions?.force);
    const respectCooldown = Boolean(triggerOptions?.respectCooldown);

    if (signal.aborted) return;
    if (!force && isHidden()) return;
    if (!force && respectCooldown && now() - lastSuccessAt < focusCooldownMs) return;

    if (inFlight) {
      if (force) queuedForce = true;
      return;
    }

    inFlight = true;
    try {
      const succeeded = await fetcher(signal);
      if (!signal.aborted && succeeded) {
        lastSuccessAt = now();
      }
    } catch {
      // Callers handle error state; keep poller alive for subsequent retries.
    } finally {
      inFlight = false;
      if (queuedForce && !signal.aborted) {
        queuedForce = false;
        void run({ force: true });
      }
    }
  };

  const onInterval = () => {
    if (!isHidden()) {
      void run();
    }
  };

  const onFocus = () => {
    if (!isHidden()) {
      void run({ respectCooldown: true });
    }
  };

  const onVisibilityChange = () => {
    if (!isHidden()) {
      void run({ respectCooldown: true });
    }
  };

  const onCustomEvent = () => {
    void run({ force: true });
  };

  // Run initial fetch immediately (even if tab starts visible; if hidden, wait until visible).
  if (!isHidden()) {
    void run({ force: true });
  }

  const intervalId = windowTarget?.setInterval(onInterval, intervalMs);
  windowTarget?.addEventListener('focus', onFocus);
  documentTarget?.addEventListener('visibilitychange', onVisibilityChange);
  for (const eventName of customEvents) {
    windowTarget?.addEventListener(eventName, onCustomEvent);
  }

  return {
    trigger: (triggerOptions) => run({ force: triggerOptions?.force ?? true }),
    stop: () => {
      if (signal.aborted) return;
      controller.abort();
      if (intervalId !== undefined) {
        windowTarget?.clearInterval(intervalId);
      }
      windowTarget?.removeEventListener('focus', onFocus);
      documentTarget?.removeEventListener('visibilitychange', onVisibilityChange);
      for (const eventName of customEvents) {
        windowTarget?.removeEventListener(eventName, onCustomEvent);
      }
    },
  };
}

/**
 * Builds a deterministic isolation key combining authenticated user, View As preview, and event.
 */
export function buildScopeKey(
  userId: string | null | undefined,
  viewAsId: string | null | undefined,
  eventId: string | null | undefined
): string {
  return `${userId ?? ''}:${viewAsId ?? ''}:${eventId ?? ''}`;
}

/**
 * Structural equality helper for JSON-serializable API polling payloads to prevent
 * redundant React state updates and subtree re-renders.
 */
export function arePayloadsStructurallyEqual(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (a == null || b == null) return false;
  try {
    return JSON.stringify(a) === JSON.stringify(b);
  } catch {
    return false;
  }
}
