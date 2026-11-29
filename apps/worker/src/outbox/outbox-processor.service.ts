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
const DEFAULT_MAX_EXTRACT_BYTES = 25 * 1024 * 1024; // 25 MiB
const MAX_LAST_ERROR_LENGTH = 2_000;

export const OUTBOX_PROCESSOR_OPTIONS = Symbol('OUTBOX_PROCESSOR_OPTIONS');

export interface OutboxProcessorOptions {
  db?: CyrisDb;
  s3Client?: Pick<S3Client, 'send'>;
  typesenseClient?: TypesenseClient;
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
    this.targetBucket = options?.targetBucket ?? (this.config.S3_AUDIT_BUCKET || 'cyris-audit');
    this.storageBucket = options?.storageBucket ?? (this.config.S3_BUCKET || 'cyris-storage');
    this.maxRetries = Math.max(1, options?.maxRetries ?? DEFAULT_MAX_RETRIES);
    this.baseBackoffMs = Math.max(0, options?.baseBackoffMs ?? DEFAULT_BASE_BACKOFF_MS);
    this.maxBackoffMs = Math.max(this.baseBackoffMs, options?.maxBackoffMs ?? DEFAULT_MAX_BACKOFF_MS);
    this.leaseMs = Math.max(1, options?.leaseMs ?? DEFAULT_LEASE_MS);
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
        connectionTimeoutSeconds: 5,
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
      await this.typesenseClient.collections(GLOBAL_SEARCH_COLLECTION).retrieve();
      this.collectionVerified = true;
    } catch {
      try {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        await this.typesenseClient.collections().create(cyrisGlobalCollectionSchema as any);
        this.collectionVerified = true;
        this.logger.log(`Worker verified/created Typesense collection '${GLOBAL_SEARCH_COLLECTION}'.`);
      } catch (err) {
        this.logger.warn(`Could not verify Typesense collection: ${(err as Error).message}`);
      }
    }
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
   * While status = PROCESSING, processed_at holds the lease expiry timestamp.
   */
  private async claimPendingBatch(db: CyrisDb, batchSize: number): Promise<ClaimedOutboxRow[]> {
    const safeBatchSize = Math.max(1, Math.floor(batchSize));

    const rawRows = await db.execute<{
      id: string;
      eventType: string;
      payload: unknown;
      status: string;
      retryCount: number;
      lastError: string | null;
      createdAt: Date | string;
      processedAt: Date | string | null;
    }>(sql`
      WITH claimed AS (
        SELECT id
        FROM outbox_events
        WHERE status = ${OutboxStatus.PENDING}
          AND (processed_at IS NULL OR processed_at <= NOW())
        ORDER BY created_at ASC, id ASC
        LIMIT ${safeBatchSize}
        FOR UPDATE SKIP LOCKED
      )
      UPDATE outbox_events AS o
      SET
        status = ${OutboxStatus.PROCESSING},
        processed_at = NOW() + (${this.leaseMs}::double precision * INTERVAL '1 millisecond')
      FROM claimed
      WHERE o.id = claimed.id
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
   */
  private async recordFailure(db: CyrisDb, rows: ClaimedOutboxRow[], err: unknown): Promise<void> {
    const errorMessage = sanitizeLastError(err);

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
      if(applied)this.logger.warn(`Outbox event '${row.id}' (${row.eventType}) attempt ${nextRetryCount}/${this.maxRetries}: ${errorMessage}`);
    }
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
        const payload = row.payload as { type?: string; id?: string } | null;
        const rawType = payload?.type;
        const id = payload?.id;

        if (!rawType || !id) {
          this.logger.warn(
            `Malformed ${row.eventType} outbox event '${row.id}' (missing type or id); acknowledging to avoid blocking retention.`
          );
          await complete(row);
          continue;
        }

        const canonicalType = defaultSearchProjectionRegistry.resolveCanonicalType(rawType);
        const docId = `${canonicalType}:${id}`;

        try {
          if (row.eventType === 'search.upsert') {
            const doc = await defaultSearchProjectionRegistry.buildDocument(db, canonicalType, id);
            if (doc) {
              await this.typesenseClient
                .collections(GLOBAL_SEARCH_COLLECTION)
                .documents()
                .upsert(doc);
              this.logger.log(`Indexed document '${doc.id}' into '${GLOBAL_SEARCH_COLLECTION}'.`);
            } else {
              // Document was deleted or hidden (RESTRICTED/SCENARIO); remove canonical doc ID from Typesense.
              await this.deleteFromTypesenseIdempotent(docId);
            }
          } else {
            await this.deleteFromTypesenseIdempotent(docId);
            this.logger.log(`Deleted document '${docId}' from '${GLOBAL_SEARCH_COLLECTION}'.`);
          }

          await complete(row);
        } catch (err) {
          await this.recordFailure(db, [row], err);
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
        .collections(GLOBAL_SEARCH_COLLECTION)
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
