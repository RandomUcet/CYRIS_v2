export interface HttpAdmissionConfig {
  /** Maximum concurrently executing non-health HTTP requests (matched to DB pool max=20). */
  maxConcurrent: number;
  /** Maximum requests allowed to wait in the bounded FIFO admission queue. */
  maxQueued: number;
  /** Maximum milliseconds a request may wait in the admission queue before honest 503 shedding. */
  maxQueueWaitMs: number;
  /** Retry-After header value in seconds sent with 503 Service Unavailable responses. */
  retryAfterSeconds: number;
}

export interface HttpAdmissionMetrics {
  inFlightTotal: number;
  inFlightReads: number;
  inFlightMutations: number;
  peakInFlight: number;
  queued: number;
  peakQueued: number;
  shedOverloadTotal: number;
  shedQueueFullTotal: number;
  shedQueueTimeoutTotal: number;
  abortedInQueueTotal: number;
  disconnectedInFlightTotal: number;
  completedTotal: number;
  maxConcurrent: number;
  maxQueued: number;
  maxQueueWaitMs: number;
}

export type AdmissionResult =
  | { status: 'admitted'; release: () => void }
  | { status: 'shed'; reason: 'queue_full' | 'queue_timeout'; retryAfterSeconds: number }
  | { status: 'aborted' };

export const DEFAULT_HTTP_ADMISSION_CONFIG: Readonly<HttpAdmissionConfig> = Object.freeze({
  maxConcurrent: 32,
  maxQueued: 48,
  maxQueueWaitMs: 1500,
  retryAfterSeconds: 2,
});

function parseBoundedInt(
  raw: string | undefined,
  fallback: number,
  min: number,
  max: number
): number {
  if (!raw) return fallback;
  const parsed = Number.parseInt(raw, 10);
  if (!Number.isFinite(parsed) || parsed < min || parsed > max) {
    return fallback;
  }
  return parsed;
}

export function resolveHttpAdmissionConfig(
  env: Record<string, string | undefined> = process.env
): HttpAdmissionConfig {
  return {
    maxConcurrent: parseBoundedInt(
      env.CYRIS_HTTP_MAX_CONCURRENT,
      DEFAULT_HTTP_ADMISSION_CONFIG.maxConcurrent,
      1,
      256
    ),
    maxQueued: parseBoundedInt(
      env.CYRIS_HTTP_MAX_QUEUED,
      DEFAULT_HTTP_ADMISSION_CONFIG.maxQueued,
      0,
      512
    ),
    maxQueueWaitMs: parseBoundedInt(
      env.CYRIS_HTTP_MAX_QUEUE_WAIT_MS,
      DEFAULT_HTTP_ADMISSION_CONFIG.maxQueueWaitMs,
      50,
      15_000
    ),
    retryAfterSeconds: parseBoundedInt(
      env.CYRIS_HTTP_RETRY_AFTER_SECONDS,
      DEFAULT_HTTP_ADMISSION_CONFIG.retryAfterSeconds,
      1,
      60
    ),
  };
}

interface QueuedWaiter {
  readonly isReadOnly: boolean;
  readonly signal: AbortSignal;
  readonly timer: ReturnType<typeof setTimeout>;
  readonly onAbort: () => void;
  readonly resolve: (result: AdmissionResult) => void;
  settled: boolean;
}

/**
 * Bounded HTTP admission controller implementing explicit concurrency caps,
 * short FIFO queueing with disconnect-aware cancellation, and honest 503 shedding.
 */
export class HttpAdmissionController {
  readonly config: Readonly<HttpAdmissionConfig>;

  private inFlightTotal = 0;
  private inFlightReads = 0;
  private inFlightMutations = 0;
  private peakInFlight = 0;
  private peakQueued = 0;
  private shedQueueFullTotal = 0;
  private shedQueueTimeoutTotal = 0;
  private abortedInQueueTotal = 0;
  private disconnectedInFlightTotal = 0;
  private completedTotal = 0;

  private readonly queue: QueuedWaiter[] = [];

  constructor(config?: Partial<HttpAdmissionConfig>) {
    const base = resolveHttpAdmissionConfig();
    this.config = Object.freeze({
      maxConcurrent: config?.maxConcurrent ?? base.maxConcurrent,
      maxQueued: config?.maxQueued ?? base.maxQueued,
      maxQueueWaitMs: config?.maxQueueWaitMs ?? base.maxQueueWaitMs,
      retryAfterSeconds: config?.retryAfterSeconds ?? base.retryAfterSeconds,
    });
  }

  /**
   * Zero-allocation synchronous fast path when capacity is available.
   * Returns null only when the request must wait in the bounded queue.
   */
  tryAcquireImmediate(isReadOnly: boolean, signal: AbortSignal): AdmissionResult | null {
    if (signal.aborted) {
      this.abortedInQueueTotal += 1;
      return { status: 'aborted' };
    }

    if (this.inFlightTotal < this.config.maxConcurrent) {
      return {
        status: 'admitted',
        release: this.enterActiveSlot(isReadOnly),
      };
    }

    if (this.queue.length >= this.config.maxQueued) {
      this.shedQueueFullTotal += 1;
      return {
        status: 'shed',
        reason: 'queue_full',
        retryAfterSeconds: this.config.retryAfterSeconds,
      };
    }

    return null;
  }

  /**
   * Acquires an admission slot, entering the bounded FIFO queue if saturated.
   * If the client disconnects while queued, the waiter is dequeued immediately
   * without consuming an execution slot or running downstream auth/DB work.
   */
  acquire(isReadOnly: boolean, signal: AbortSignal): Promise<AdmissionResult> {
    const immediate = this.tryAcquireImmediate(isReadOnly, signal);
    if (immediate) {
      return Promise.resolve(immediate);
    }

    return new Promise<AdmissionResult>((resolve) => {
      const waiter: QueuedWaiter = {
        isReadOnly,
        signal,
        settled: false,
        resolve,
        timer: setTimeout(() => {
          if (waiter.settled) return;
          waiter.settled = true;
          this.removeWaiter(waiter);
          signal.removeEventListener('abort', waiter.onAbort);
          this.shedQueueTimeoutTotal += 1;
          resolve({
            status: 'shed',
            reason: 'queue_timeout',
            retryAfterSeconds: this.config.retryAfterSeconds,
          });
        }, this.config.maxQueueWaitMs),
        onAbort: () => {
          if (waiter.settled) return;
          waiter.settled = true;
          clearTimeout(waiter.timer);
          this.removeWaiter(waiter);
          this.abortedInQueueTotal += 1;
          resolve({ status: 'aborted' });
        },
      };

      signal.addEventListener('abort', waiter.onAbort, { once: true });
      this.queue.push(waiter);
      if (this.queue.length > this.peakQueued) {
        this.peakQueued = this.queue.length;
      }
    });
  }

  recordDisconnectedInFlight(): void {
    this.disconnectedInFlightTotal += 1;
  }

  getMetrics(): HttpAdmissionMetrics {
    return {
      inFlightTotal: this.inFlightTotal,
      inFlightReads: this.inFlightReads,
      inFlightMutations: this.inFlightMutations,
      peakInFlight: this.peakInFlight,
      queued: this.queue.length,
      peakQueued: this.peakQueued,
      shedOverloadTotal: this.shedQueueFullTotal + this.shedQueueTimeoutTotal,
      shedQueueFullTotal: this.shedQueueFullTotal,
      shedQueueTimeoutTotal: this.shedQueueTimeoutTotal,
      abortedInQueueTotal: this.abortedInQueueTotal,
      disconnectedInFlightTotal: this.disconnectedInFlightTotal,
      completedTotal: this.completedTotal,
      maxConcurrent: this.config.maxConcurrent,
      maxQueued: this.config.maxQueued,
      maxQueueWaitMs: this.config.maxQueueWaitMs,
    };
  }

  resetCounters(): void {
    this.peakInFlight = this.inFlightTotal;
    this.peakQueued = this.queue.length;
    this.shedQueueFullTotal = 0;
    this.shedQueueTimeoutTotal = 0;
    this.abortedInQueueTotal = 0;
    this.disconnectedInFlightTotal = 0;
    this.completedTotal = 0;
  }

  private enterActiveSlot(isReadOnly: boolean): () => void {
    this.inFlightTotal += 1;
    if (isReadOnly) {
      this.inFlightReads += 1;
    } else {
      this.inFlightMutations += 1;
    }
    if (this.inFlightTotal > this.peakInFlight) {
      this.peakInFlight = this.inFlightTotal;
    }

    let released = false;
    return () => {
      if (released) return;
      released = true;

      this.inFlightTotal = Math.max(0, this.inFlightTotal - 1);
      if (isReadOnly) {
        this.inFlightReads = Math.max(0, this.inFlightReads - 1);
      } else {
        this.inFlightMutations = Math.max(0, this.inFlightMutations - 1);
      }
      this.completedTotal += 1;
      this.drainQueue();
    };
  }

  private drainQueue(): void {
    while (this.inFlightTotal < this.config.maxConcurrent && this.queue.length > 0) {
      const waiter = this.queue.shift()!;
      if (waiter.settled) {
        continue;
      }

      waiter.settled = true;
      clearTimeout(waiter.timer);
      waiter.signal.removeEventListener('abort', waiter.onAbort);

      if (waiter.signal.aborted) {
        this.abortedInQueueTotal += 1;
        waiter.resolve({ status: 'aborted' });
        continue;
      }

      waiter.resolve({
        status: 'admitted',
        release: this.enterActiveSlot(waiter.isReadOnly),
      });
    }
  }

  private removeWaiter(target: QueuedWaiter): void {
    const idx = this.queue.indexOf(target);
    if (idx >= 0) {
      this.queue.splice(idx, 1);
    }
  }
}
