import { WorkerHeartbeat } from './worker-heartbeat.js';
import { DrainableWork } from './drainable-work.js';
import { Injectable, OnModuleInit, OnModuleDestroy, Logger } from '@nestjs/common';
import { loadConfig, type EnvConfig } from '@cyris/config';
import { getDbClient, checkDatabaseConnection, closeDatabaseConnection } from '@cyris/db';
import { Redis, type RedisOptions } from 'ioredis';
import { Worker, type Processor, type WorkerOptions } from 'bullmq';
import { OutboxProcessorService } from './outbox/outbox-processor.service.js';
import { ScenarioSchedulerWorkerService } from './scenario/scenario-scheduler.service.js';
import { ExerciseObserverWorkerService } from './scenario/exercise-observer.service.js';
import { LegalCorpusSyncWorkerService } from './legal-corpus/legal-corpus-sync.service.js';

export const DEFAULT_OUTBOX_BATCH_SIZE = 50;
export const MAX_OUTBOX_DRAIN_ROUNDS_PER_TICK = 25;

/**
 * Drains consecutive full outbox batches within one scheduler tick without sleeping
 * for the idle polling interval between full batches, while remaining strictly bounded
 * and cooperative with graceful shutdown (`isStopping()`).
 */
export async function runBoundedOutboxDrain(
  processBatch: (batchSize: number) => Promise<number>,
  isStopping: () => boolean,
  options?: { batchSize?: number; maxRounds?: number }
): Promise<number> {
  const batchSize = Math.max(1, Math.floor(options?.batchSize ?? DEFAULT_OUTBOX_BATCH_SIZE));
  const maxRounds = Math.max(1, Math.floor(options?.maxRounds ?? MAX_OUTBOX_DRAIN_ROUNDS_PER_TICK));
  let totalProcessed = 0;

  for (let round = 0; round < maxRounds; round += 1) {
    if (isStopping()) break;
    const processed = await processBatch(batchSize);
    totalProcessed += processed;
    if (processed < batchSize || isStopping()) break;
    await new Promise<void>((resolve) => setImmediate(resolve));
  }

  return totalProcessed;
}

@Injectable()
export class WorkerService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger('CYRIS-Worker');
  private readonly config: EnvConfig;
  private readonly redisOptions: RedisOptions;
  private redisClient: Redis | null = null;
  private readonly activeWorkers: Worker[] = [];
  private outboxTimer: NodeJS.Timeout | null = null;
  private scenarioTimer: NodeJS.Timeout | null = null;
  private observerTimer: NodeJS.Timeout | null = null;
  private legalCorpusTimer: NodeJS.Timeout | null = null;
  private legalBootstrapTimer: NodeJS.Timeout | null = null;
  private readonly outboxWork=new DrainableWork<number>();
  private readonly heartbeat=new WorkerHeartbeat();
  private heartbeatTimer:NodeJS.Timeout|null=null;
  private readonly scenarioWork=new DrainableWork<void>();
  private stopping=false;

  constructor(
    private readonly outboxProcessor: OutboxProcessorService,
    private readonly scenarioScheduler: ScenarioSchedulerWorkerService,
    private readonly exerciseObserver: ExerciseObserverWorkerService,
    private readonly legalCorpusSync: LegalCorpusSyncWorkerService
  ) {
    this.config = loadConfig();
    const url = new URL(this.config.REDIS_URL);
    const dbSegment = url.pathname.replace(/^\//, '');
    const db = dbSegment && /^\d+$/.test(dbSegment) ? Number(dbSegment) : undefined;
    this.redisOptions = {
      host: url.hostname,
      port: Number(url.port) || 6379,
      username: url.username || undefined,
      password: url.password || undefined,
      db,
      maxRetriesPerRequest: null,
      enableReadyCheck: false,
    };
  }

  get redisConfig(): RedisOptions {
    return this.redisOptions;
  }

  async onModuleInit(): Promise<void> {
    this.heartbeat.clear();
    this.logger.log('Initializing CYRIS Worker runtime...');

    // 1. Verify PostgreSQL connectivity
    try {
      const db = getDbClient({ url: this.config.DATABASE_URL });
      const dbHealth = await checkDatabaseConnection(db);
      this.logger.log(`PostgreSQL connected successfully (latency: ${dbHealth.latencyMs}ms).`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unknown DB error';
      this.logger.error(`Failed to connect to PostgreSQL: ${msg}`);
      throw err;
    }

    // 2. Verify Redis / BullMQ connectivity
    try {
      this.redisClient = new Redis(this.redisOptions);
      const ping = await this.redisClient.ping();
      this.logger.log(`Redis job broker connected successfully (ping response: ${ping}).`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unknown Redis error';
      this.logger.error(`Failed to connect to Redis broker: ${msg}`);
      throw err;
    }

    // 3. Ensure S3 audit bucket exists and run initial outbox check
    await this.outboxProcessor.ensureAuditBucket();
    await this.triggerOutboxProcessing();

    // 4. Start periodic outbox processor (every 3 seconds)
    this.outboxTimer = setInterval(() => {
      void this.triggerOutboxProcessing();
    }, 3000);

    // 5. Start periodic scenario scheduler tick (every 4 seconds)
    this.scenarioTimer = setInterval(() => {
      void this.runScenarioTick();
    }, 4000);

    this.heartbeat.start();
    this.heartbeatTimer=setInterval(()=>{try{this.heartbeat.publish();}catch{this.logger.warn('Worker heartbeat could not be written');}},5000);
    void this.runScenarioTick();
    void this.exerciseObserver.tick();
    this.observerTimer=setInterval(()=>void this.exerciseObserver.tick(),60000);

    // 6. Start bounded periodic official legal corpus synchronization (disabled in test mode or when explicitly opted out)
    const autoLegalSync =
      process.env['CYRIS_LEGAL_CORPUS_AUTO_SYNC'] !== 'false' &&
      this.config.NODE_ENV !== 'test';
    if (autoLegalSync) {
      const intervalMs = Math.max(
        60_000,
        Number(process.env['CYRIS_LEGAL_CORPUS_SYNC_INTERVAL_MS'] ?? 6 * 3_600_000) ||
          6 * 3_600_000,
      );
      void this.legalCorpusSync
        .tick()
        .catch((err) =>
          this.logger.warn(
            `Initial legal corpus sync check deferred: ${err instanceof Error ? err.message : String(err)}`,
          ),
        );
      this.legalCorpusTimer = setInterval(() => {
        void this.legalCorpusSync
          .tick()
          .catch((err) =>
            this.logger.warn(
              `Periodic legal corpus sync error: ${err instanceof Error ? err.message : String(err)}`,
            ),
          );
      }, intervalMs);
      this.legalBootstrapTimer = setInterval(() => {
        void this.legalCorpusSync.tick({onlyQueued:true}).catch(() => this.logger.warn('Queued legal corpus check did not complete'));
      }, 15_000);
    }

    this.logger.log('CYRIS Worker runtime initialized: Outbox archival, scenario scheduling, exercise observation and legal corpus sync active.');
  }

  private async runScenarioTick(){
    if(this.stopping)return;
    await this.scenarioWork.run(async()=>{
      try{await this.scenarioScheduler.tick();}
      catch{this.logger.error('Scenario tick did not complete normally');}
      finally{if(!this.stopping)this.heartbeat.scenarioSettled();}
    },undefined);
  }

  /**
   * Safe execution wrapper for outbox processing.
   * Continues draining consecutive full batches within a bounded cap per tick
   * so write bursts do not stall behind the idle 3-second polling interval.
   */
  async triggerOutboxProcessing(): Promise<number> {
    if(this.stopping)return 0;
    return this.outboxWork.run(async()=>{
      try{
        return await runBoundedOutboxDrain(
          (batchSize) => this.outboxProcessor.processPendingOutbox(batchSize),
          () => this.stopping
        );
      }
      catch(err){this.logger.error(`Outbox archival processing error: ${(err as Error).message}`);return 0;}
    },0);
  }

  /**
   * Helper factory to register background workers when job queues are implemented in later steps.
   */
  registerWorker<DataType = unknown, ResultType = unknown>(
    queueName: string,
    processor: Processor<DataType, ResultType>,
    options?: Partial<WorkerOptions>
  ): Worker<DataType, ResultType> {
    if(this.stopping)throw Error('Worker runtime is stopping');
    const worker = new Worker<DataType, ResultType>(queueName, processor, {
      connection: this.redisOptions,
      ...options,
    });
    this.activeWorkers.push(worker);
    return worker;
  }

  async onModuleDestroy(): Promise<void> {
    this.stopping=true;
    if(this.heartbeatTimer){clearInterval(this.heartbeatTimer);this.heartbeatTimer=null;}
    this.heartbeat.clear();
    this.logger.log('Gracefully stopping worker job listeners...');
    if (this.outboxTimer) {
      clearInterval(this.outboxTimer);
      this.outboxTimer = null;
    }
    if (this.scenarioTimer) {
      clearInterval(this.scenarioTimer);
      this.scenarioTimer = null;
    }
    if(this.observerTimer){clearInterval(this.observerTimer);this.observerTimer=null;}
    if(this.legalCorpusTimer){clearInterval(this.legalCorpusTimer);this.legalCorpusTimer=null;}
    if(this.legalBootstrapTimer){clearInterval(this.legalBootstrapTimer);this.legalBootstrapTimer=null;}
    // Stop admission synchronously and drain every producer before closing DB/Redis.
    await Promise.all([
      this.outboxWork.close(),
      this.scenarioWork.close(),
      this.exerciseObserver.stop(),
      this.legalCorpusSync.stop(),
      ...this.activeWorkers.map((w) => w.close()),
    ]);
    if (this.redisClient) {
      try {
        await this.redisClient.quit();
      } catch {
        this.redisClient.disconnect();
      }
      this.redisClient = null;
    }
    await closeDatabaseConnection();
    this.logger.log('Worker shutdown complete.');
  }
}
