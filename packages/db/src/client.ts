import postgres from 'postgres';
import { drizzle, type PostgresJsDatabase } from 'drizzle-orm/postgres-js';
import { sql } from 'drizzle-orm';
import { loadConfig } from '@cyris/config';
import * as schema from './schema/index.js';

export type CyrisDatabase = PostgresJsDatabase<typeof schema>;

export class DatabaseReadAbortedError extends Error {
  readonly code = 'CYRIS_DB_READ_ABORTED';

  constructor(message = 'Read query aborted after client disconnect') {
    super(message);
    this.name = 'DatabaseReadAbortedError';
  }
}

export class DatabaseStatementTimeoutError extends Error {
  readonly code = 'CYRIS_DB_STATEMENT_TIMEOUT';
  readonly pgCode = '57014';
  readonly timeoutMs: number;

  constructor(message = 'Database query exceeded statement timeout', timeoutMs = 0) {
    super(message);
    this.name = 'DatabaseStatementTimeoutError';
    this.timeoutMs = timeoutMs;
  }
}

export interface DatabasePoolMetrics {
  poolMax: number;
  statementTimeoutMs: number;
  inFlightQueries: number;
  peakInFlightQueries: number;
  inFlightTransactions: number;
  totalQueries: number;
  abortedBeforeStartTotal: number;
  cancelledReadsTotal: number;
  timedOutQueriesTotal: number;
}

export interface DatabaseRuntimeHooks {
  /**
   * Returns an AbortSignal ONLY when the current async context is a cancellable
   * read-only HTTP request outside of any transaction. Must return undefined for
   * mutations, transactions, health probes, and background jobs.
   */
  getReadAbortSignal?: () => AbortSignal | undefined;
  /**
   * Optional wrapper invoked around db.transaction(...) callbacks so nested async
   * context marks the request as in-transaction / non-cancellable.
   */
  runInTransactionContext?: <T>(fn: () => Promise<T>) => Promise<T>;
}

export interface DatabaseClientOptions extends DatabaseRuntimeHooks {
  url?: string;
  max?: number;
  idleTimeout?: number;
  connectTimeout?: number;
  /**
   * Optional PostgreSQL connection-level statement_timeout in milliseconds.
   * Applied only when explicitly configured (e.g. interactive API runtime, NOT migrations).
   */
  statementTimeoutMs?: number;
}

const MUTATING_SQL_PATTERN =
  /\b(?:INSERT\s+INTO|UPDATE\s+|DELETE\s+FROM|MERGE\s+INTO|TRUNCATE\s+|CREATE\s+|ALTER\s+|DROP\s+|LOCK\s+TABLE|GRANT\s+|REVOKE\s+)\b/i;

/**
 * Defense-in-depth SQL guard: only plain read queries (SELECT / read-only WITH CTEs)
 * may ever be aborted or cancelled on client disconnect. Write statements are never cancelled.
 */
export function isSafeCancellableReadSql(queryText: string): boolean {
  const stripped = queryText.replace(/^(?:\s*(?:\/\*[\s\S]*?\*\/|--[^\n]*\n?))*/, '').trimStart();
  if (!/^(?:SELECT|WITH)\b/i.test(stripped)) {
    return false;
  }
  return !MUTATING_SQL_PATTERN.test(stripped);
}

interface PostgresLikeError {
  code?: unknown;
  message?: unknown;
}

function isStatementTimeoutError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const candidate = err as PostgresLikeError;
  return (
    candidate.code === '57014' &&
    typeof candidate.message === 'string' &&
    /statement timeout/i.test(candidate.message)
  );
}

function isUserCanceledQueryError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const candidate = err as PostgresLikeError;
  return candidate.code === '57014';
}

interface InternalPoolState {
  poolMax: number;
  statementTimeoutMs: number;
  inFlightQueries: number;
  peakInFlightQueries: number;
  inFlightTransactions: number;
  totalQueries: number;
  abortedBeforeStartTotal: number;
  cancelledReadsTotal: number;
  timedOutQueriesTotal: number;
}

function createInitialMetrics(poolMax = 0, statementTimeoutMs = 0): InternalPoolState {
  return {
    poolMax,
    statementTimeoutMs,
    inFlightQueries: 0,
    peakInFlightQueries: 0,
    inFlightTransactions: 0,
    totalQueries: 0,
    abortedBeforeStartTotal: 0,
    cancelledReadsTotal: 0,
    timedOutQueriesTotal: 0,
  };
}

let clientInstance: postgres.Sql | null = null;
let dbInstance: CyrisDatabase | null = null;
let runtimeHooks: DatabaseRuntimeHooks = {};
let poolMetrics: InternalPoolState = createInitialMetrics();

export function configureDatabaseRuntimeHooks(hooks: DatabaseRuntimeHooks): void {
  runtimeHooks = {
    ...runtimeHooks,
    ...hooks,
  };
}

export function getDatabasePoolMetrics(): DatabasePoolMetrics {
  return { ...poolMetrics };
}

export function resetDatabasePoolMetrics(): void {
  const { poolMax, statementTimeoutMs, inFlightQueries, inFlightTransactions } = poolMetrics;
  poolMetrics = {
    poolMax,
    statementTimeoutMs,
    inFlightQueries,
    peakInFlightQueries: inFlightQueries,
    inFlightTransactions,
    totalQueries: 0,
    abortedBeforeStartTotal: 0,
    cancelledReadsTotal: 0,
    timedOutQueriesTotal: 0,
  };
}

/**
 * Lightweight Query-compatible rejection object used when a cancellable read query
 * is skipped before acquiring a PostgreSQL connection because the client already disconnected.
 * Creates the rejected Promise lazily so chaining `.values()` never triggers an unhandled rejection.
 */
function createAbortedPendingQuery(error: DatabaseReadAbortedError): unknown {
  const abortedQuery: Record<string, unknown> = {
    values() {
      return abortedQuery;
    },
    raw() {
      return abortedQuery;
    },
    simple() {
      return abortedQuery;
    },
    execute() {
      return abortedQuery;
    },
    cancel() {
      return Promise.resolve();
    },
    then(onFulfilled?: (value: never) => unknown, onRejected?: (reason: unknown) => unknown) {
      return Promise.reject(error).then(onFulfilled, onRejected);
    },
    catch(onRejected?: (reason: unknown) => unknown) {
      return Promise.reject(error).catch(onRejected);
    },
    finally(onFinally?: () => void) {
      return Promise.reject(error).finally(onFinally);
    },
  };
  return abortedQuery;
}

interface PendingPostgresQuery {
  executed?: boolean;
  handle: () => Promise<void>;
  resolve: (value: unknown) => void;
  reject: (reason: unknown) => void;
  cancel?: () => Promise<void>;
}

function instrumentPendingQuery(
  pending: PendingPostgresQuery,
  readAbortSignal: AbortSignal | undefined
): PendingPostgresQuery {
  let started = false;
  let settled = false;
  let cancelledByAbort = false;

  const onAbort = () => {
    if (settled || cancelledByAbort) return;
    cancelledByAbort = true;
    poolMetrics.cancelledReadsTotal += 1;
    if (typeof pending.cancel === 'function') {
      Promise.resolve(pending.cancel()).catch(() => undefined);
    }
  };

  const cleanup = () => {
    if (settled) return;
    settled = true;
    if (readAbortSignal) {
      readAbortSignal.removeEventListener('abort', onAbort);
    }
    if (started) {
      poolMetrics.inFlightQueries = Math.max(0, poolMetrics.inFlightQueries - 1);
    }
  };

  const origResolve = pending.resolve;
  const origReject = pending.reject;
  const origHandle = pending.handle;

  pending.resolve = (value: unknown) => {
    cleanup();
    origResolve(value);
  };

  pending.reject = (reason: unknown) => {
    cleanup();
    if (cancelledByAbort && isUserCanceledQueryError(reason)) {
      origReject(new DatabaseReadAbortedError('Read query cancelled after client disconnect'));
      return;
    }
    if (isStatementTimeoutError(reason)) {
      poolMetrics.timedOutQueriesTotal += 1;
      const msg =
        reason instanceof Error ? reason.message : 'Database query exceeded statement timeout';
      origReject(new DatabaseStatementTimeoutError(msg, poolMetrics.statementTimeoutMs));
      return;
    }
    origReject(reason);
  };

  pending.handle = async function patchedHandle(this: PendingPostgresQuery) {
    if (started) {
      return origHandle.call(this);
    }

    if (readAbortSignal?.aborted) {
      started = true;
      this.executed = true;
      poolMetrics.abortedBeforeStartTotal += 1;
      settled = true;
      origReject(new DatabaseReadAbortedError('Read query skipped after client disconnect'));
      return;
    }

    started = true;
    poolMetrics.inFlightQueries += 1;
    poolMetrics.totalQueries += 1;
    if (poolMetrics.inFlightQueries > poolMetrics.peakInFlightQueries) {
      poolMetrics.peakInFlightQueries = poolMetrics.inFlightQueries;
    }

    if (readAbortSignal) {
      readAbortSignal.addEventListener('abort', onAbort, { once: true });
    }

    return origHandle.call(this);
  };

  return pending;
}

function wrapPostgresSqlClient<T extends object>(rawClient: T, allowReadCancel: boolean): T {
  return new Proxy(rawClient, {
    get(target, prop, receiver) {
      if (prop === 'unsafe') {
        const origUnsafe = Reflect.get(target, 'unsafe', receiver) as (
          query: string,
          params?: unknown[],
          queryOptions?: Record<string, unknown>
        ) => PendingPostgresQuery;

        return (
          queryText: string,
          params?: unknown[],
          queryOptions?: Record<string, unknown>
        ) => {
          const canCancel = allowReadCancel && isSafeCancellableReadSql(queryText);
          const signal = canCancel ? runtimeHooks.getReadAbortSignal?.() : undefined;

          if (signal?.aborted) {
            poolMetrics.abortedBeforeStartTotal += 1;
            return createAbortedPendingQuery(
              new DatabaseReadAbortedError('Read query skipped after client disconnect')
            );
          }

          const pending = origUnsafe.call(target, queryText, params, queryOptions);
          return instrumentPendingQuery(pending, signal);
        };
      }

      if (prop === 'begin') {
        const origBegin = Reflect.get(target, 'begin', receiver) as (
          ...args: unknown[]
        ) => Promise<unknown>;

        return (...args: unknown[]) => {
          const wrapTxCallback = (fn: (txClient: object) => Promise<unknown>) => {
            return async (txClient: object) => {
              // Transactions are NEVER cancelled on client disconnect so committed/active
              // mutations always finish atomically.
              const instrumentedTx = wrapPostgresSqlClient(txClient, false);
              poolMetrics.inFlightTransactions += 1;
              try {
                if (runtimeHooks.runInTransactionContext) {
                  return await runtimeHooks.runInTransactionContext(() => fn(instrumentedTx));
                }
                return await fn(instrumentedTx);
              } finally {
                poolMetrics.inFlightTransactions = Math.max(
                  0,
                  poolMetrics.inFlightTransactions - 1
                );
              }
            };
          };

          if (args.length === 1 && typeof args[0] === 'function') {
            return origBegin.call(target, wrapTxCallback(args[0] as (txClient: object) => Promise<unknown>));
          }
          if (args.length >= 2 && typeof args[1] === 'function') {
            return origBegin.call(
              target,
              args[0],
              wrapTxCallback(args[1] as (txClient: object) => Promise<unknown>)
            );
          }
          return origBegin.apply(target, args);
        };
      }

      if (prop === 'savepoint') {
        const origSavepoint = Reflect.get(target, 'savepoint', receiver) as (
          ...args: unknown[]
        ) => Promise<unknown>;
        if (typeof origSavepoint === 'function') {
          return (...args: unknown[]) => {
            if (args.length === 1 && typeof args[0] === 'function') {
              const fn = args[0] as (spClient: object) => Promise<unknown>;
              return origSavepoint.call(target, (spClient: object) =>
                fn(wrapPostgresSqlClient(spClient, false))
              );
            }
            if (args.length >= 2 && typeof args[1] === 'function') {
              const fn = args[1] as (spClient: object) => Promise<unknown>;
              return origSavepoint.call(target, args[0], (spClient: object) =>
                fn(wrapPostgresSqlClient(spClient, false))
              );
            }
            return origSavepoint.apply(target, args);
          };
        }
      }

      const value = Reflect.get(target, prop, receiver);
      return typeof value === 'function' ? value.bind(target) : value;
    },
  });
}

/**
 * Creates or retrieves the singleton PostgreSQL connection pool and Drizzle client.
 */
export function getDbClient(options?: DatabaseClientOptions): CyrisDatabase {
  if (options?.getReadAbortSignal || options?.runInTransactionContext) {
    configureDatabaseRuntimeHooks({
      ...(options.getReadAbortSignal ? { getReadAbortSignal: options.getReadAbortSignal } : {}),
      ...(options.runInTransactionContext
        ? { runInTransactionContext: options.runInTransactionContext }
        : {}),
    });
  }

  if (dbInstance) {
    return dbInstance;
  }

  const config = loadConfig();
  const databaseUrl = options?.url ?? config.DATABASE_URL;
  const max = options?.max ?? 20;
  const statementTimeoutMs =
    typeof options?.statementTimeoutMs === 'number' &&
    Number.isFinite(options.statementTimeoutMs) &&
    options.statementTimeoutMs > 0
      ? Math.floor(options.statementTimeoutMs)
      : 0;

  poolMetrics = createInitialMetrics(max, statementTimeoutMs);

  clientInstance = postgres(databaseUrl, {
    max,
    idle_timeout: options?.idleTimeout ?? 20,
    connect_timeout: options?.connectTimeout ?? 10,
    prepare: false, // Recommended for serverless / pgbouncer / general pooled connections
    ...(statementTimeoutMs > 0
      ? {
          connection: {
            statement_timeout: statementTimeoutMs,
          },
        }
      : {}),
  });

  const instrumentedClient = wrapPostgresSqlClient(clientInstance, true);
  dbInstance = drizzle(instrumentedClient, { schema });
  return dbInstance;
}

/**
 * Executes a simple query to verify connectivity and measure latency.
 */
export async function checkDatabaseConnection(
  client?: CyrisDatabase
): Promise<{ ok: boolean; latencyMs: number }> {
  const db = client ?? getDbClient();
  const start = Date.now();
  await db.execute(sql`SELECT 1 as alive`);
  const latencyMs = Date.now() - start;
  return { ok: true, latencyMs };
}

/**
 * Closes the underlying postgres connection pool during application shutdown.
 */
export async function closeDatabaseConnection(): Promise<void> {
  if (clientInstance) {
    await clientInstance.end();
    clientInstance = null;
    dbInstance = null;
  }
  runtimeHooks = {};
  poolMetrics = createInitialMetrics();
}
