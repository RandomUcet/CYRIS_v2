import { Injectable, OnModuleDestroy, Logger } from '@nestjs/common';
import {
  getDbClient,
  checkDatabaseConnection,
  closeDatabaseConnection,
  getDatabasePoolMetrics,
  type CyrisDatabase,
  type DatabasePoolMetrics,
} from '@cyris/db';
import { ConfigService } from '../config/config.service.js';
import {
  getCurrentReadAbortSignal,
  runInNonCancellableTransactionContext,
} from '../../common/overload/request-context.js';

export const DEFAULT_API_DB_STATEMENT_TIMEOUT_MS = 15_000;

function resolveStatementTimeoutMs(env = process.env): number {
  const raw = env.CYRIS_DB_STATEMENT_TIMEOUT_MS;
  if (!raw) return DEFAULT_API_DB_STATEMENT_TIMEOUT_MS;
  const parsed = Number.parseInt(raw, 10);
  if (!Number.isFinite(parsed) || parsed < 100 || parsed > 120_000) {
    return DEFAULT_API_DB_STATEMENT_TIMEOUT_MS;
  }
  return parsed;
}

@Injectable()
export class DatabaseService implements OnModuleDestroy {
  private readonly logger = new Logger(DatabaseService.name);
  private readonly db: CyrisDatabase;

  constructor(private readonly configService: ConfigService) {
    this.db = getDbClient({
      url: this.configService.values.DATABASE_URL,
      statementTimeoutMs: resolveStatementTimeoutMs(),
      getReadAbortSignal: getCurrentReadAbortSignal,
      runInTransactionContext: runInNonCancellableTransactionContext,
    });
  }

  get client(): CyrisDatabase {
    return this.db;
  }

  getPoolMetrics(): DatabasePoolMetrics {
    return getDatabasePoolMetrics();
  }

  async checkHealth(): Promise<{ status: 'up' | 'down'; latencyMs?: number; error?: string }> {
    try {
      const result = await checkDatabaseConnection(this.db);
      return { status: 'up', latencyMs: result.latencyMs };
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unknown database error';
      this.logger.error(`Database healthcheck failed: ${message}`);
      return { status: 'down', error: 'Database connection failed' };
    }
  }

  async onModuleDestroy(): Promise<void> {
    this.logger.log('Closing database connection pool...');
    await closeDatabaseConnection();
  }
}
