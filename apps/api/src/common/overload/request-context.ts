import { AsyncLocalStorage } from 'node:async_hooks';

export interface HttpRequestContext {
  readonly requestId: string;
  readonly method: string;
  readonly path: string;
  readonly isReadOnly: boolean;
  readonly isHealthProbe: boolean;
  readonly abortController: AbortController;
  readonly startedAtMs: number;
  /**
   * True once execution enters a DB transaction or non-cancellable mutation section.
   * Prevents client disconnect from ever aborting committed or in-flight writes.
   */
  inTransaction: boolean;
  /** True once the client socket closes prematurely before response completion. */
  disconnected: boolean;
}

export class ClientDisconnectedError extends Error {
  readonly isClientDisconnected = true;

  constructor(message = 'Client disconnected before response completed') {
    super(message);
    this.name = 'ClientDisconnectedError';
  }
}

const requestContextStorage = new AsyncLocalStorage<HttpRequestContext>();

export function runWithRequestContext<T>(ctx: HttpRequestContext, fn: () => T): T {
  return requestContextStorage.run(ctx, fn);
}

export function getRequestContext(): HttpRequestContext | undefined {
  return requestContextStorage.getStore();
}

export function isCurrentRequestCancellableRead(): boolean {
  const ctx = requestContextStorage.getStore();
  return Boolean(ctx && ctx.isReadOnly && !ctx.isHealthProbe && !ctx.inTransaction);
}

export function getCurrentReadAbortSignal(): AbortSignal | undefined {
  const ctx = requestContextStorage.getStore();
  if (!ctx || !ctx.isReadOnly || ctx.isHealthProbe || ctx.inTransaction) {
    return undefined;
  }
  return ctx.abortController.signal;
}

export function runInNonCancellableTransactionContext<T>(fn: () => Promise<T>): Promise<T> {
  const ctx = requestContextStorage.getStore();
  if (!ctx || ctx.inTransaction) {
    return fn();
  }
  const nested: HttpRequestContext = {
    ...ctx,
    inTransaction: true,
  };
  return requestContextStorage.run(nested, fn);
}
