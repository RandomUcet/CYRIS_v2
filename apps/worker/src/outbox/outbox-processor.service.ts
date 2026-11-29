import { Inject, Injectable, Logger, Optional } from '@nestjs/common';
import * as zlib from 'node:zlib';
import * as crypto from 'node:crypto';
import { promisify } from 'node:util';
import {
  S3Client,
  PutObjectCommand,
  GetObjectCommand,
  HeadBucketCommand,
  CreateBucketCommand,
} from '@aws-sdk/client-s3';
import { Client as TypesenseClient } from 'typesense';
import { and, eq, sql } from 'drizzle-orm';
import {
  getDbClient,
  type CyrisDb,
  outboxEvents,
  OutboxStatus,
  documents,
  GLOBAL_SEARCH_COLLECTION,
  cyrisGlobalCollectionSchema,
  defaultSearchProjectionRegistry,
} from '@cyris/db';
import { loadConfig, type EnvConfig } from '@cyris/config';
import { generateId } from '@cyris/shared';
// @ts-ignore
import { PDFParse } from 'pdf-parse';

const gzipAsync = promisify(zlib.gzip);

const DEFAULT_MAX_RETRIES = 5;
const DEFAULT_BASE_BACKOFF_MS = 1_000;
const DEFAULT_MAX_BACKOFF_MS = 60_000;
const DEFAULT_LEASE_MS = 60_000;
const DEFAULT_MAX_TYPESENSE_TIMEOUT_SECONDS = 5;
const DEFAULT_MAX_EXTRACT_BYTES = 25 * 1024 * 1024; // 25 MiB
const MAX_LAST_ERROR_LENGTH = 2_000;
// Separate PostgreSQL xact advisory lock namespaces so claim serialization and
// reconciliation coalescing never contend with each other or unrelated locks.
const SEARCH_ENTITY_CLAIM_LOCK_NS = 732_724;
const SEARCH_ENTITY_RECONCILE_LOCK_NS = 732_725;

export const OUTBOX_PROCESSOR_OPTIONS = Symbol('OUTBOX_PROCESSOR_OPTIONS');

export interface OutboxProcessorOptions {
  db?: CyrisDb;
  s3Client?: Pick<S3Client, 'send'>;
  typesenseClient?: TypesenseClient;
  searchCollection?: string;
  typesenseTimeoutSeconds?: number;
  reclaimReconcileDelayMs?: number;
  maxRetries?: number;
  baseBackoffMs?: number;
  maxBackoffMs?: number;
  leaseMs?: number;
  maxExtractBytes?: number;
  targetBucket?: string;
  storageBucket?: string;
}

interface ClaimedOutboxRow {
  id: string;
  eventType: string;
  payload: unknown;
  status: string;
  retryCount: number;
  lastError: string | null;
  createdAt: Date;
  processedAt: Date | null;
}

class PermanentDocumentExtractionError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'PermanentDocumentExtractionError';
  }
}

function sanitizeLastError(err: unknown): string {
  const raw =
    err instanceof Error
      ? err.message || err.name
      : typeof err === 'string'
      ? err
      : JSON.stringify(err) || 'Unknown error';
  const normalized = raw
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/(bearer\s+)[a-z0-9._~+/=-]+/gi, '$1[REDACTED]')
    .replace(/([a-z]+:\/\/[^:\s/@]+:)[^@\s/]+@/gi, '$1[REDACTED]@')
    .trim();
  if (normalized.length <= MAX_LAST_ERROR_LENGTH) {
    return normalized || 'Unknown error';
  }
  return `${normalized.slice(0, MAX_LAST_ERROR_LENGTH - 3)}...`;
}

function toDate(value: unknown): Date {
  if (value instanceof Date) return value;
  if (typeof value === 'string' || typeof value === 'number') {
    const parsed = new Date(value);
    if (!Number.isNaN(parsed.getTime())) return parsed;
  }
  return new Date();
}

function parsePayload(value: unknown): unknown {
  if (typeof value === 'string') {
    try {
      return JSON.parse(value);
    } catch {
      return {};
    }
  }
  return value;
}

type OutboxTx = Parameters<Parameters<CyrisDb['transaction']>[0]>[0];

function extractSearchTarget(
  payload: unknown
): { canonicalType: string; id: string; reconcile: boolean } | null {
  const p = payload as { type?: unknown; id?: unknown; reconcile?: unknown } | null;
  if (typeof p?.type !== 'string' || typeof p?.id !== 'string') {
    return null;
  }
  const trimmedType = p.type.trim();
  const id = p.id;
  if (!trimmedType || !id) {
    return null;
  }
  return {
    canonicalType: defaultSearchProjectionRegistry.resolveCanonicalType(trimmedType),
    id,
    reconcile: p.reconcile === true,
  };
}

function canonicalSearchKeySql(alias: 'o' | 'o_active' | 'o_p' | 'o_reconcile') {
  const col = sql.raw(alias);
  return sql`CASE lower(btrim(${col}.payload->>'type'))
    WHEN 'task' THEN 'operational_task'
    WHEN 'medical' THEN 'medical_encounter'
    WHEN 'indicator' THEN 'technical_indicator'
    ELSE lower(btrim(${col}.payload->>'type'))
  END || ':' || (${col}.payload->>'id')`;
}

function isTypesenseNotFound(err: unknown): boolean {
  const e = err as { httpStatus?: number; name?: string; message?: string } | null | undefined;
  if (e?.httpStatus === 404 || e?.name === 'ObjectNotFound') return true;
  const msg = (e?.message || '').toLowerCase();
  return msg.includes('404') || msg.includes('not found') || msg.includes('could not find a document');
}

function isS3ObjectMissing(err: unknown): boolean {
  const e = err as {
    name?: string;
    Code?: string;
    code?: string;
    $metadata?: { httpStatusCode?: number };
  } | null | undefined;
  return (
    e?.name === 'NoSuchKey' ||
    e?.Code === 'NoSuchKey' ||
    e?.code === 'NoSuchKey' ||
    e?.$metadata?.httpStatusCode === 404
  );
}

async function readS3BodyWithLimit(body: unknown, maxBytes: number): Promise<Buffer> {
  if (!body) {
    return Buffer.alloc(0);
  }

  // Prefer streaming async iteration so we abort before buffering an oversized object in RAM.
  if (typeof (body as AsyncIterable<unknown>)[Symbol.asyncIterator] === 'function') {
    const chunks: Buffer[] = [];
    let totalBytes = 0;
    const iterable = body as AsyncIterable<Uint8Array | Buffer | string> & {
      destroy?: () => void;
    };

    for await (const chunk of iterable) {
      const buf = Buffer.isBuffer(chunk)
        ? chunk
        : typeof chunk === 'string'
        ? Buffer.from(chunk, 'utf-8')
        : Buffer.from(chunk);
      totalBytes += buf.byteLength;
      if (totalBytes > maxBytes) {
        if (typeof iterable.destroy === 'function') {
          iterable.destroy();
        }
        throw new PermanentDocumentExtractionError(
          `Document size exceeds extraction limit of ${maxBytes} bytes.`
        );
      }
      chunks.push(buf);
    }
    return Buffer.concat(chunks, totalBytes);
  }

  if (typeof (body as { transformToByteArray?: () => Promise<Uint8Array> }).transformToByteArray === 'function') {
    const byteArray = await (body as { transformToByteArray: () => Promise<Uint8Array> }).transformToByteArray();
    if (byteArray.byteLength > maxBytes) {
      throw new PermanentDocumentExtractionError(
        `Document size (${byteArray.byteLength} bytes) exceeds extraction limit of ${maxBytes} bytes.`
      );
    }
    return Buffer.from(byteArray);
  }

  if (Buffer.isBuffer(body)) {
    if (body.byteLength > maxBytes) {
      throw new PermanentDocumentExtractionError(
        `Document size (${body.byteLength} bytes) exceeds extraction limit of ${maxBytes} bytes.`
      );
    }
    return body;
  }

  return Buffer.alloc(0);
}

@Injectable()
export class OutboxProcessorService {
  private readonly logger = new Logger(OutboxProcessorService.name);
  private readonly config: EnvConfig;
  private readonly dbOverride?: CyrisDb;
  private readonly s3Client: Pick<S3Client, 'send'>;
  private readonly typesenseClient: TypesenseClient;
  private readonly searchCollection: string;
  private readonly typesenseTimeoutSeconds: number;
  private readonly reclaimReconcileDelayMs: number;
  private readonly targetBucket: string;
  private readonly storageBucket: string;
  private readonly maxRetries: number;
  private readonly baseBackoffMs: number;
  private readonly maxBackoffMs: number;
  private readonly leaseMs: number;
  private readonly maxExtractBytes: number;
  private collectionVerified = false;
  private auditBucketVerified = false;
  private storageBucketVerified = false;

  constructor(
    @Optional()
    @Inject(OUTBOX_PROCESSOR_OPTIONS)
    options?: OutboxProcessorOptions
  ) {
    this.config = loadConfig();
    this.dbOverride = options?.db;
    this.searchCollection = options?.searchCollection ?? GLOBAL_SEARCH_COLLECTION;
    this.targetBucket = options?.targetBucket ?? (this.config.S3_AUDIT_BUCKET || 'cyris-audit');
    this.storageBucket = options?.storageBucket ?? (this.config.S3_BUCKET || 'cyris-storage');
    this.maxRetries = Math.max(1, options?.maxRetries ?? DEFAULT_MAX_RETRIES);
    this.baseBackoffMs = Math.max(0, options?.baseBackoffMs ?? DEFAULT_BASE_BACKOFF_MS);
    this.maxBackoffMs = Math.max(this.baseBackoffMs, options?.maxBackoffMs ?? DEFAULT_MAX_BACKOFF_MS);
    this.leaseMs = Math.max(1, options?.leaseMs ?? DEFAULT_LEASE_MS);
    this.typesenseTimeoutSeconds = Math.max(
      1,
      options?.typesenseTimeoutSeconds ??
        Math.min(DEFAULT_MAX_TYPESENSE_TIMEOUT_SECONDS, Math.max(1, Math.floor(this.leaseMs / 3_000)))
    );
    // Delayed follow-up after reclaiming an abandoned search lease exceeds the bounded Typesense
    // HTTP timeout so an in-flight write from a crashed worker is converged back to Postgres state.
    this.reclaimReconcileDelayMs = Math.max(
      0,
      options?.reclaimReconcileDelayMs ?? (this.typesenseTimeoutSeconds + 1) * 1_000
    );
    this.maxExtractBytes = Math.max(1, options?.maxExtractBytes ?? DEFAULT_MAX_EXTRACT_BYTES);

    this.s3Client =
      options?.s3Client ??
      new S3Client({
        endpoint: this.config.S3_ENDPOINT,
        region: this.config.S3_REGION,
        credentials: {
          accessKeyId: this.config.S3_ACCESS_KEY,
          secretAccessKey: this.config.S3_SECRET_KEY,
        },
        forcePathStyle: true,
      });

    this.typesenseClient =
      options?.typesenseClient ??
      new TypesenseClient({
        nodes: [
          {
            host: this.config.TYPESENSE_HOST,
            port: this.config.TYPESENSE_PORT,
            protocol: 'http',
          },
        ],
        apiKey: this.config.TYPESENSE_API_KEY,
        connectionTimeoutSeconds: this.typesenseTimeoutSeconds,
        numRetries: 0,
      });
  }

  private resolveDb(): CyrisDb {
    return this.dbOverride ?? getDbClient({ url: this.config.DATABASE_URL });
  }

  /**
   * Ensures the audit and storage destination buckets exist in S3 / MinIO.
   * Cached once each bucket is verified so steady-state batches issue zero HeadBucket RPCs.
   */
  async ensureAuditBucket(): Promise<void> {
    if (!this.auditBucketVerified) {
      this.auditBucketVerified = await this.ensureSingleBucket(this.targetBucket, 'audit');
    }
    if (!this.storageBucketVerified) {
      this.storageBucketVerified = await this.ensureSingleBucket(this.storageBucket, 'storage');
    }
  }

  private async ensureSingleBucket(bucket: string, label: string): Promise<boolean> {
    try {
      await this.s3Client.send(new HeadBucketCommand({ Bucket: bucket }));
      return true;
    } catch {
      try {
        await this.s3Client.send(new CreateBucketCommand({ Bucket: bucket }));
        this.logger.log(`Created ${label} bucket '${bucket}' in S3 storage.`);
        return true;
      } catch (createErr) {
        this.logger.warn(`Could not verify/create ${label} bucket '${bucket}': ${(createErr as Error).message}`);
        return false;
      }
    }
  }

  /**
   * Ensures Typesense collection exists.
   */
  async ensureSearchCollection(): Promise<void> {
    if (this.collectionVerified) return;
    try {
      await this.typesenseClient.collections(this.searchCollection).retrieve();
      this.collectionVerified = true;
    } catch {
      try {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        await this.typesenseClient.collections().create({
          ...cyrisGlobalCollectionSchema,
          name: this.searchCollection,
        } as any);
        this.collectionVerified = true;
        this.logger.log(`Worker verified/created Typesense collection '${this.searchCollection}'.`);
      } catch (err) {
        this.logger.warn(`Could not verify Typesense collection: ${(err as Error).message}`);
      }
    }
  }

  /**
   * Enqueues a coalesced durable authoritative `search.upsert` reconciliation row for a canonical
   * entity inside an existing transaction.
   * - delayMs === 0: immediate reconciliation (used after a stale worker's external write loses DB CAS).
   * - delayMs > 0: delayed follow-up after the bounded Typesense timeout (used on abandoned search lease reclaim).
   */
  private async enqueueSearchReconciliationInTx(
    tx: OutboxTx,
    canonicalType: string,
    id: string,
    delayMs: number
  ): Promise<boolean> {
    const searchKey = `${canonicalType}:${id}`;
    const safeDelayMs = Math.max(0, Math.floor(delayMs));

    await tx.execute(
      sql`SELECT pg_advisory_xact_lock(${SEARCH_ENTITY_RECONCILE_LOCK_NS}, hashtext(${searchKey}))`
    );

    const existing =
      safeDelayMs === 0
        ? await tx.execute<{ id: string }>(sql`
            SELECT o_reconcile.id
            FROM outbox_events o_reconcile
            WHERE o_reconcile.status = ${OutboxStatus.PENDING}
              AND o_reconcile.event_type = 'search.upsert'
              AND o_reconcile.retry_count = 0
              AND NULLIF(btrim(o_reconcile.payload->>'type'), '') IS NOT NULL
              AND NULLIF(o_reconcile.payload->>'id', '') IS NOT NULL
              AND ${canonicalSearchKeySql('o_reconcile')} = ${searchKey}
              AND (o_reconcile.processed_at IS NULL OR o_reconcile.processed_at <= NOW())
            LIMIT 1
          `)
        : await tx.execute<{ id: string }>(sql`
            SELECT o_reconcile.id
            FROM outbox_events o_reconcile
            WHERE o_reconcile.status = ${OutboxStatus.PENDING}
              AND o_reconcile.event_type = 'search.upsert'
              AND NULLIF(btrim(o_reconcile.payload->>'type'), '') IS NOT NULL
              AND NULLIF(o_reconcile.payload->>'id', '') IS NOT NULL
              AND ${canonicalSearchKeySql('o_reconcile')} = ${searchKey}
              AND o_reconcile.processed_at >= NOW() + (${safeDelayMs}::double precision * INTERVAL '1 millisecond')
            LIMIT 1
          `);

    if (existing.length > 0) {
      return false;
    }

    await tx.insert(outboxEvents).values({
      id: generateId(),
      eventType: 'search.upsert',
      status: OutboxStatus.PENDING,
      retryCount: 0,
      payload: { type: canonicalType, id, reconcile: true },
      processedAt:
        safeDelayMs > 0
          ? sql`NOW() + (${safeDelayMs}::double precision * INTERVAL '1 millisecond')`
          : null,
    });
    return true;
  }

  private async enqueueSearchReconciliation(
    db: CyrisDb,
    canonicalType: string,
    id: string,
    delayMs: number
  ): Promise<boolean> {
    return db.transaction((tx) =>
      this.enqueueSearchReconciliationInTx(tx, canonicalType, id, delayMs)
    );
  }

  /**
   * Reclaims abandoned PROCESSING rows whose lease (stored in processed_at) has expired.
   * Increments retry_count, writes last_error, and returns to PENDING with backoff or FAILED at maxRetries.
   */
  async reclaimAbandonedLeases(limit: number = 100): Promise<number> {
    const db = this.resolveDb();
    const safeLimit = Math.max(1, Math.floor(limit));

    const reclaimed = await db.transaction(async tx=>{
      const rows=await tx.execute<{id:string;status:string;retryCount:number;eventType:string;payload:unknown}>(sql`
      UPDATE outbox_events
      SET
        retry_count = retry_count + 1,
        last_error = 'Recovered abandoned processing lease',
        status = CASE
          WHEN retry_count + 1 >= ${this.maxRetries} THEN ${OutboxStatus.FAILED}
          ELSE ${OutboxStatus.PENDING}
        END,
        processed_at = CASE
          WHEN retry_count + 1 >= ${this.maxRetries} THEN NOW()
          ELSE NOW() + (
            LEAST(
              ${this.maxBackoffMs}::double precision,
              ${this.baseBackoffMs}::double precision * POWER(2, retry_count)
            ) * INTERVAL '1 millisecond'
          )
        END
      WHERE id IN (
        SELECT id
        FROM outbox_events
        WHERE status = ${OutboxStatus.PROCESSING}
          AND (processed_at IS NULL OR processed_at <= NOW())
        ORDER BY created_at ASC, id ASC
        LIMIT ${safeLimit}
        FOR UPDATE SKIP LOCKED
      )
      RETURNING id, status, retry_count AS "retryCount", event_type AS "eventType", payload
      `);
      // A dead-lettered abandoned extraction must not leave the current document
      // permanently PENDING. Never overwrite an already completed or newer version.
      for(const row of rows){
        if(row.status!==OutboxStatus.FAILED||row.eventType!=='document.extract_text')continue;
        const payload=parsePayload(row.payload) as {documentId?:string;objectKey?:string}|null;
        if(typeof payload?.documentId!=='string'||!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(payload.documentId)||typeof payload.objectKey!=='string')continue;
        await tx.update(documents).set({textExtractionStatus:'FAILED',updatedAt:new Date()})
          .where(and(eq(documents.id,payload.documentId),eq(documents.objectKey,payload.objectKey),eq(documents.textExtractionStatus,'PENDING')));
      }
      // For abandoned search.* leases recovered back to PENDING, schedule a bounded delayed
      // authoritative reconciliation pass (exceeding the Typesense client timeout) so any
      // late-landing in-flight HTTP write from a crashed owner is converged back to PostgreSQL.
      if (this.reclaimReconcileDelayMs > 0) {
        for (const row of rows) {
          if (
            row.status !== OutboxStatus.PENDING ||
            (row.eventType !== 'search.upsert' && row.eventType !== 'search.delete')
          ) {
            continue;
          }
          const target = extractSearchTarget(parsePayload(row.payload));
          if (!target || target.reconcile) {
            continue;
          }
          await this.enqueueSearchReconciliationInTx(
            tx,
            target.canonicalType,
            target.id,
            this.reclaimReconcileDelayMs
          );
        }
      }
      return rows;
    });

    if (reclaimed.length > 0) {
      const deadLettered = reclaimed.filter((r) => r.status === OutboxStatus.FAILED).length;
      this.logger.warn(
        `Recovered ${reclaimed.length} abandoned PROCESSING outbox lease(s) (${deadLettered} transitioned to FAILED).`
      );
    }

    return reclaimed.length;
  }

  /**
   * Atomically claims a deterministic batch of eligible PENDING outbox rows using FOR UPDATE SKIP LOCKED.
   * For search.upsert / search.delete rows, enforces per-canonical-entity serialization across workers
   * and within a batch so concurrent workers never execute out-of-order writes for the same entity
   * (including aliases such as task/operational_task, medical/medical_encounter, indicator/technical_indicator).
   * While status = PROCESSING, processed_at holds the lease expiry timestamp.
   */
  private async claimPendingBatch(db: CyrisDb, batchSize: number): Promise<ClaimedOutboxRow[]> {
    const safeBatchSize = Math.max(1, Math.floor(batchSize));

    const rawRows = await db.transaction(async (tx) => {
      // Step 1: Select & row-lock up to safeBatchSize eligible head-of-entity rows (SKIP LOCKED),
      // excluding canonical search entities that already have a PROCESSING row.
      const candidates = await tx.execute<{ id: string; searchKey: string | null }>(sql`
        WITH active_search_keys AS (
          SELECT DISTINCT ${canonicalSearchKeySql('o_active')} AS search_key
          FROM outbox_events o_active
          WHERE o_active.status = ${OutboxStatus.PROCESSING}
            AND o_active.event_type IN ('search.upsert', 'search.delete')
            AND NULLIF(btrim(o_active.payload->>'type'), '') IS NOT NULL
            AND NULLIF(o_active.payload->>'id', '') IS NOT NULL
        ),
        pending_ranked AS (
          SELECT
            o_p.id,
            o_p.created_at,
            CASE
              WHEN o_p.event_type IN ('search.upsert', 'search.delete')
                AND NULLIF(btrim(o_p.payload->>'type'), '') IS NOT NULL
                AND NULLIF(o_p.payload->>'id', '') IS NOT NULL
              THEN ${canonicalSearchKeySql('o_p')}
              ELSE NULL
            END AS search_key
          FROM outbox_events o_p
          WHERE o_p.status = ${OutboxStatus.PENDING}
            AND (o_p.processed_at IS NULL OR o_p.processed_at <= NOW())
        ),
        per_entity_head AS (
          SELECT
            id,
            search_key,
            CASE
              WHEN search_key IS NULL THEN 1
              ELSE ROW_NUMBER() OVER (PARTITION BY search_key ORDER BY created_at ASC, id ASC)
            END AS key_rank
          FROM pending_ranked
          WHERE search_key IS NULL
             OR search_key NOT IN (SELECT search_key FROM active_search_keys)
        )
        SELECT o_lock.id, h.search_key AS "searchKey"
        FROM outbox_events o_lock
        INNER JOIN per_entity_head h ON h.id = o_lock.id
        WHERE h.key_rank = 1
          AND o_lock.status = ${OutboxStatus.PENDING}
          AND (o_lock.processed_at IS NULL OR o_lock.processed_at <= NOW())
        ORDER BY o_lock.created_at ASC, o_lock.id ASC
        LIMIT ${safeBatchSize}
        FOR UPDATE OF o_lock SKIP LOCKED
      `);

      if (candidates.length === 0) {
        return [];
      }

      // Step 2: Acquire non-blocking per-entity xact advisory locks ONLY on the <= safeBatchSize
      // canonical search keys we locked in Step 1 (zero contention across distinct entities).
      const searchKeys = Array.from(
        new Set(candidates.map((c) => c.searchKey).filter((k): k is string => Boolean(k)))
      ).sort();

      const lockedSearchKeys = new Set<string>();
      if (searchKeys.length > 0) {
        const keyValues = sql.join(searchKeys.map((k) => sql`(${k}::text)`), sql`, `);
        const lockResults = await tx.execute<{ searchKey: string; acquired: boolean }>(sql`
          SELECT v.search_key AS "searchKey",
                 pg_try_advisory_xact_lock(${SEARCH_ENTITY_CLAIM_LOCK_NS}, hashtext(v.search_key)) AS acquired
          FROM (VALUES ${keyValues}) AS v(search_key)
        `);
        for (const r of lockResults) {
          if (r.acquired) {
            lockedSearchKeys.add(r.searchKey);
          }
        }
      }

      const approvedIds = candidates
        .filter((c) => !c.searchKey || lockedSearchKeys.has(c.searchKey))
        .map((c) => c.id);

      if (approvedIds.length === 0) {
        return [];
      }

      // Step 3: Under a fresh READ COMMITTED snapshot after acquiring per-entity locks, re-verify
      // no concurrent worker committed a PROCESSING row for the same canonical search entity.
      const idList = sql.join(approvedIds.map((id) => sql`${id}::uuid`), sql`, `);
      return tx.execute<{
        id: string;
        eventType: string;
        payload: unknown;
        status: string;
        retryCount: number;
        lastError: string | null;
        createdAt: Date | string;
        processedAt: Date | string | null;
      }>(sql`
        UPDATE outbox_events AS o
        SET
          status = ${OutboxStatus.PROCESSING},
          processed_at = NOW() + (${this.leaseMs}::double precision * INTERVAL '1 millisecond')
        WHERE o.id IN (${idList})
          AND o.status = ${OutboxStatus.PENDING}
          AND (
            o.event_type NOT IN ('search.upsert', 'search.delete')
            OR NULLIF(btrim(o.payload->>'type'), '') IS NULL
            OR NULLIF(o.payload->>'id', '') IS NULL
            OR NOT EXISTS (
              SELECT 1
              FROM outbox_events o_active
              WHERE o_active.status = ${OutboxStatus.PROCESSING}
                AND o_active.event_type IN ('search.upsert', 'search.delete')
                AND NULLIF(btrim(o_active.payload->>'type'), '') IS NOT NULL
                AND NULLIF(o_active.payload->>'id', '') IS NOT NULL
                AND ${canonicalSearchKeySql('o_active')} = ${canonicalSearchKeySql('o')}
            )
          )
        RETURNING
          o.id,
          o.event_type AS "eventType",
          o.payload,
          o.status,
          o.retry_count AS "retryCount",
          o.last_error AS "lastError",
          o.created_at AS "createdAt",
          o.processed_at AS "processedAt"
      `);
    });

    const rows: ClaimedOutboxRow[] = rawRows.map((r) => ({
      id: r.id,
      eventType: r.eventType,
      payload: parsePayload(r.payload),
      status: r.status,
      retryCount: Number(r.retryCount ?? 0),
      lastError: r.lastError ?? null,
      createdAt: toDate(r.createdAt),
      processedAt: r.processedAt ? toDate(r.processedAt) : null,
    }));

    // Enforce deterministic processing order matching ORDER BY created_at ASC, id ASC.
    rows.sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime() || a.id.localeCompare(b.id));
    return rows;
  }

  // retry_count advances on every reclaim and retry. Together with PROCESSING
  // and a live lease it is a generation fence, not merely a retry statistic.
  private leaseFence(row: ClaimedOutboxRow) {
    return and(eq(outboxEvents.id,row.id),eq(outboxEvents.status,OutboxStatus.PROCESSING),
      eq(outboxEvents.retryCount,row.retryCount),sql`${outboxEvents.processedAt} > NOW()`);
  }

  private async renewLease(db:CyrisDb,row:ClaimedOutboxRow):Promise<boolean>{
    const renewed=await db.update(outboxEvents)
      .set({processedAt:sql`NOW() + (${this.leaseMs}::double precision * INTERVAL '1 millisecond')`})
      .where(this.leaseFence(row)).returning({id:outboxEvents.id});
    return renewed.length===1;
  }

  private async completeLease(db:CyrisDb,row:ClaimedOutboxRow):Promise<boolean>{
    const completed=await db.update(outboxEvents)
      .set({status:OutboxStatus.PROCESSED,processedAt:sql`NOW()`,lastError:null})
      .where(this.leaseFence(row)).returning({id:outboxEvents.id});
    return completed.length===1;
  }

  /**
   * Persists failure metadata, increments retryCount, and either schedules exponential backoff
   * (PENDING with processed_at = next_attempt_at) or dead-letters to FAILED at maxRetries.
   * Returns the count of rows where the generation-fenced update applied.
   */
  private async recordFailure(db: CyrisDb, rows: ClaimedOutboxRow[], err: unknown): Promise<number> {
    const errorMessage = sanitizeLastError(err);
    let appliedCount = 0;

    for (const row of rows) {
      const nextRetryCount = row.retryCount + 1;
      const exhausted = nextRetryCount >= this.maxRetries;

      const delayMs = Math.min(this.maxBackoffMs, this.baseBackoffMs * Math.pow(2, row.retryCount));
      const applied=await db.transaction(async tx=>{
        const changed=await tx.update(outboxEvents).set({
          status:exhausted?OutboxStatus.FAILED:OutboxStatus.PENDING,
          retryCount:nextRetryCount,lastError:errorMessage,
          processedAt:exhausted?sql`NOW()`:sql`NOW() + (${delayMs}::double precision * INTERVAL '1 millisecond')`,
        }).where(this.leaseFence(row)).returning({id:outboxEvents.id});
        if(!changed.length)return false;
        if(exhausted&&row.eventType==='document.extract_text'){
          const payload=row.payload as {documentId?:string;objectKey?:string}|null;
          if(typeof payload?.documentId==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(payload.documentId)&&typeof payload.objectKey==='string')await tx.update(documents)
            .set({textExtractionStatus:'FAILED',updatedAt:new Date()})
            .where(and(eq(documents.id,payload.documentId),eq(documents.objectKey,payload.objectKey),eq(documents.textExtractionStatus,'PENDING')));
        }
        return true;
      });
      if(applied){
        appliedCount++;
        this.logger.warn(`Outbox event '${row.id}' (${row.eventType}) attempt ${nextRetryCount}/${this.maxRetries}: ${errorMessage}`);
      }
    }

    return appliedCount;
  }

  /**
   * Processes pending outbox events (audit archival, search indexing, document text extraction, domain events).
   * Returns the count of successfully processed outbox events.
   */
  async processPendingOutbox(batchSize: number = 50): Promise<number> {
    const db = this.resolveDb();

    // 0. Reclaim any abandoned PROCESSING leases before claiming fresh work.
    await this.reclaimAbandonedLeases(Math.max(batchSize * 2, 100));

    // 1. Atomically claim a batch of eligible PENDING rows (FOR UPDATE SKIP LOCKED).
    const claimedRows = await this.claimPendingBatch(db, batchSize);
    if (claimedRows.length === 0) {
      return 0;
    }

    this.logger.log(`Claimed ${claimedRows.length} pending outbox events to process.`);
    let completedCount=0;
    const complete=async(row:ClaimedOutboxRow)=>{if(await this.completeLease(db,row))completedCount++;};

    // 2. Process audit.archival events
    const auditRows:ClaimedOutboxRow[]=[];
    for(const row of claimedRows.filter(r=>r.eventType==='audit.archival'))if(await this.renewLease(db,row))auditRows.push(row);
    if (auditRows.length > 0) {
      try {
        await this.archiveAuditBatch(auditRows);
        for(const row of auditRows)await complete(row);
      } catch (err) {
        this.logger.error(`Failed to archive audit batch (${auditRows.length} events): ${(err as Error).message}`);
        await this.recordFailure(db, auditRows, err);
      }
    }

    // 3. Process search.upsert and search.delete events
    const searchRows = claimedRows.filter(
      (r) => r.eventType === 'search.upsert' || r.eventType === 'search.delete'
    );

    if (searchRows.length > 0) {
      await this.ensureSearchCollection();

      for (const row of searchRows) {
        if(!await this.renewLease(db,row))continue;
        const target = extractSearchTarget(row.payload);

        if (!target) {
          this.logger.warn(
            `Malformed ${row.eventType} outbox event '${row.id}' (missing type or id); acknowledging to avoid blocking retention.`
          );
          await complete(row);
          continue;
        }

        const { canonicalType, id } = target;
        const docId = `${canonicalType}:${id}`;
        let attemptedExternalWrite = false;

        try {
          if (row.eventType === 'search.upsert') {
            const doc = await defaultSearchProjectionRegistry.buildDocument(db, canonicalType, id);
            // Re-verify the live lease immediately before mutating external Typesense state so
            // an already-expired worker does not dispatch a stale projection snapshot.
            if (!(await this.renewLease(db, row))) {
              this.logger.warn(
                `Aborted search.upsert for '${docId}' (outbox '${row.id}'): lease lost before external Typesense write.`
              );
              continue;
            }
            attemptedExternalWrite = true;
            if (doc) {
              await this.typesenseClient
                .collections(this.searchCollection)
                .documents()
                .upsert(doc);
              this.logger.log(`Indexed document '${doc.id}' into '${this.searchCollection}'.`);
            } else {
              // Document was deleted or hidden (RESTRICTED/SCENARIO); remove canonical doc ID from Typesense.
              await this.deleteFromTypesenseIdempotent(docId);
            }
          } else {
            attemptedExternalWrite = true;
            await this.deleteFromTypesenseIdempotent(docId);
            this.logger.log(`Deleted document '${docId}' from '${this.searchCollection}'.`);
          }

          if (await this.completeLease(db, row)) {
            completedCount++;
          } else {
            // DB CAS alone cannot undo or fence an external Typesense write that already ran
            // after this generation lost its lease. Enqueue an authoritative reconciliation row
            // so a fresh worker converges Typesense back to PostgreSQL state.
            this.logger.warn(
              `Lease lost after external Typesense write for '${docId}' (outbox '${row.id}'); scheduling authoritative reconciliation.`
            );
            await this.enqueueSearchReconciliation(db, canonicalType, id, 0);
          }
        } catch (err) {
          const recorded = await this.recordFailure(db, [row], err);
          if (attemptedExternalWrite && recorded === 0) {
            // Even when the client observes an error (e.g., timeout), the external mutation may
            // have landed on Typesense; schedule authoritative reconciliation because the lease was lost.
            this.logger.warn(
              `Lease lost after failed external Typesense write for '${docId}' (outbox '${row.id}'); scheduling authoritative reconciliation.`
            );
            await this.enqueueSearchReconciliation(db, canonicalType, id, 0);
          }
        }
      }
    }

    // 4. Process document.extract_text events
    const docRows = claimedRows.filter((r) => r.eventType === 'document.extract_text');
    for (const row of docRows) {
      if(!await this.renewLease(db,row))continue;
      try {
        await this.processDocumentTextExtraction(row, db);
        await complete(row);
      } catch (err) {
        await this.recordFailure(db, [row], err);
      }
    }

    // 5. Process scenario.inject.released and log structured warnings for unknown event types
    const otherRows = claimedRows.filter(
      (r) =>
        r.eventType !== 'audit.archival' &&
        r.eventType !== 'search.upsert' &&
        r.eventType !== 'search.delete' &&
        r.eventType !== 'document.extract_text'
    );

    for (const row of otherRows) {
      if (row.eventType === 'scenario.inject.released') {
        const meta = (row.payload ?? {}) as { eventId?: string; injectId?: string; injectNumber?: string };
        this.logger.debug(
          `Acknowledged scenario.inject.released outbox event '${row.id}' (eventId=${meta.eventId ?? 'unknown'}, inject=${meta.injectNumber ?? meta.injectId ?? 'unknown'}).`
        );
        await complete(row);
      } else {
        this.logger.warn(
          `Unknown outbox eventType '${row.eventType}' for event '${row.id}'; acknowledging without side effects.`
        );
        await complete(row);
      }
    }

    return completedCount;
  }

  private async deleteFromTypesenseIdempotent(docId: string): Promise<void> {
    try {
      await this.typesenseClient
        .collections(this.searchCollection)
        .documents(docId)
        .delete();
    } catch (err) {
      if (isTypesenseNotFound(err)) {
        return;
      }
      throw err;
    }
  }

  /**
   * Compiles a deterministic NDJSON batch, compresses asynchronously with gzip,
   * computes a deterministic S3 key from sorted batch event IDs so retries overwrite idempotently,
   * and uploads to S3.
   */
  private async archiveAuditBatch(rows: ClaimedOutboxRow[]): Promise<void> {
    await this.ensureAuditBucket();

    const sortedRows = [...rows].sort(
      (a, b) => a.createdAt.getTime() - b.createdAt.getTime() || a.id.localeCompare(b.id)
    );
    const sortedIds = sortedRows.map((r) => r.id).sort((a, b) => a.localeCompare(b));
    const batchHash = crypto
      .createHash('sha256')
      .update(sortedIds.join(','))
      .digest('hex')
      .slice(0, 32);

    const anchorDate = sortedRows[0]?.createdAt ?? new Date();
    const year = anchorDate.getUTCFullYear();
    const month = String(anchorDate.getUTCMonth() + 1).padStart(2, '0');
    const day = String(anchorDate.getUTCDate()).padStart(2, '0');

    // NDJSON format: each line represents one audit event
    const ndjsonLines = sortedRows.map((r) => JSON.stringify(r.payload)).join('\n') + '\n';

    // Compress asynchronously with Gzip (never blocking the event loop)
    const uncompressedBuffer = Buffer.from(ndjsonLines, 'utf-8');
    const compressedBuffer = await gzipAsync(uncompressedBuffer);

    // Compute SHA-256 hash of the archive object
    const sha256Hash = crypto.createHash('sha256').update(compressedBuffer).digest('hex');

    // Deterministic key format: audit/YYYY/MM/DD/<sha256-prefix>.ndjson.gz
    const s3Key = `audit/${year}/${month}/${day}/${batchHash}.ndjson.gz`;

    this.logger.log(
      `Archiving ${sortedRows.length} audit events to S3 '${this.targetBucket}/${s3Key}' (SHA-256: ${sha256Hash})...`
    );

    await this.s3Client.send(
      new PutObjectCommand({
        Bucket: this.targetBucket,
        Key: s3Key,
        Body: compressedBuffer,
        ContentType: 'application/gzip',
        Metadata: {
          sha256: sha256Hash,
          batchId: batchHash,
          eventCount: String(sortedRows.length),
          archivedAt: new Date().toISOString(),
        },
      })
    );
  }

  /**
   * Processes asynchronous text extraction for an uploaded document.
   * Enforces maxExtractBytes before buffering and distinguishes transient S3/network errors
   * (rethrown for outbox retry) from permanent corrupt/oversize/missing document errors.
   */
  private async processDocumentTextExtraction(row: ClaimedOutboxRow, db: CyrisDb): Promise<void> {
    const payload = row.payload as {
      documentId?: string;
      objectKey?: string;
      mimeType?: string;
    } | null;

    if (!payload?.documentId || !payload?.objectKey) {
      this.logger.warn(
        `Malformed document.extract_text outbox event '${row.id}' (missing documentId or objectKey); acknowledging.`
      );
      return;
    }

    const { documentId, objectKey, mimeType = 'text/plain' } = payload;
    this.logger.log(`Worker extracting text for document '${documentId}' (${mimeType})...`);

    let extractedText: string | null = null;
    let extractionStatus = 'COMPLETED';

    // 1. Fetch object from S3 — transient S3/network errors MUST propagate for outbox retry.
    let buffer: Buffer;
    try {
      const response = await this.s3Client.send(
        new GetObjectCommand({
          Bucket: this.storageBucket,
          Key: objectKey,
        })
      );

      if (typeof response.ContentLength === 'number' && response.ContentLength > this.maxExtractBytes) {
        const body = response.Body as { destroy?: () => void } | undefined;
        if (body && typeof body.destroy === 'function') {
          body.destroy();
        }
        throw new PermanentDocumentExtractionError(
          `Document '${documentId}' ContentLength (${response.ContentLength} bytes) exceeds extraction cap (${this.maxExtractBytes} bytes).`
        );
      }

      buffer = await readS3BodyWithLimit(response.Body, this.maxExtractBytes);
    } catch (err) {
      if (err instanceof PermanentDocumentExtractionError || isS3ObjectMissing(err)) {
        this.logger.warn(
          `Permanent extraction failure for document '${documentId}': ${(err as Error).message}`
        );
        await this.markDocumentExtractionResult(db,row,documentId,objectKey,null,'FAILED');
        return;
      }
      // Transient S3 / network / storage error — rethrow so OutboxProcessorService retries with backoff.
      throw err;
    }

    // 2. Extract text based on MIME type — corrupt/unparseable payloads are permanent document errors.
    if (
      mimeType.startsWith('text/') ||
      mimeType === 'application/json' ||
      mimeType === 'application/xml'
    ) {
      extractedText = buffer.toString('utf-8');
    } else if (mimeType === 'application/pdf') {
      let parser: { getText: () => Promise<unknown>; destroy?: () => Promise<void> } | null = null;
      try {
        parser = new PDFParse({
          data: new Uint8Array(buffer.buffer, buffer.byteOffset, buffer.byteLength),
        });
        const pdfData = await parser.getText();
        extractedText =
          typeof pdfData === 'string'
            ? pdfData
            : ((pdfData as { text?: string } | null)?.text || null);
      } catch (pdfErr) {
        this.logger.warn(
          `Corrupt or unsupported PDF for document '${documentId}': ${(pdfErr as Error).message}`
        );
        extractionStatus = 'FAILED';
      } finally {
        if (parser && typeof parser.destroy === 'function') {
          await parser.destroy().catch(() => undefined);
        }
      }
    } else {
      extractionStatus = 'NO_TEXT';
    }

    if (extractionStatus === 'COMPLETED' && (!extractedText || extractedText.trim().length === 0)) {
      extractionStatus = 'NO_TEXT';
    }

    await this.markDocumentExtractionResult(db,row,documentId,objectKey,extractedText,extractionStatus);
    this.logger.log(`Document '${documentId}' text extraction finished with status '${extractionStatus}'.`);
  }

  private async markDocumentExtractionResult(
    db: CyrisDb,
    row: ClaimedOutboxRow,
    documentId: string,
    objectKey: string,
    extractedText: string | null,
    extractionStatus: string
  ): Promise<void> {
    await db.transaction(async tx=>{
      // Lock the live claim while updating the document and enqueueing search.
      // An expired or reclaimed generation must never write extracted content.
      const [claim]=await tx.select({id:outboxEvents.id}).from(outboxEvents)
        .where(this.leaseFence(row)).for('update');
      if(!claim)return;
      const changed=await tx.update(documents).set({
        extractedText:extractedText?extractedText.slice(0,100000):null,
        textExtractionStatus:extractionStatus,updatedAt:new Date(),
      }).where(and(eq(documents.id,documentId),eq(documents.objectKey,objectKey)))
        .returning({id:documents.id});
      if(changed.length)await tx.insert(outboxEvents).values({
        id:generateId(),eventType:'search.upsert',status:OutboxStatus.PENDING,
        payload:{type:'document',id:documentId},
      });
    });
  }
}
