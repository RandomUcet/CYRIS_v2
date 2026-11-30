import { writeChunks } from '../database/write-chunks.js';
import { Injectable, Logger } from '@nestjs/common';
import { Client as TypesenseClient } from 'typesense';
import {
  GLOBAL_SEARCH_COLLECTION,
  cyrisGlobalCollectionSchema,
  defaultSearchProjectionRegistry,
  outboxEvents,
  OutboxStatus,
} from '@cyris/db';
import { generateId } from '@cyris/shared';
import type { SearchDocument } from '@cyris/contracts';
import { DatabaseService } from '../database/database.service.js';
import { SearchService } from './search.service.js';

@Injectable()
export class SearchIndexerService {
  private readonly logger = new Logger(SearchIndexerService.name);

  constructor(
    private readonly databaseService: DatabaseService,
    private readonly searchService: SearchService
  ) {}

  private get client(): TypesenseClient {
    return this.searchService.typesenseClient;
  }

  /**
   * Ensures the global Typesense search collection exists with correct schema.
   * Safe to call multiple times (idempotent).
   */
  async ensureCollection(): Promise<void> {
    try {
      await this.client.collections(GLOBAL_SEARCH_COLLECTION).retrieve();
      this.logger.log(`Typesense collection '${GLOBAL_SEARCH_COLLECTION}' is verified.`);
    } catch {
      this.logger.log(`Creating Typesense collection '${GLOBAL_SEARCH_COLLECTION}'...`);
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      await this.client.collections().create(cyrisGlobalCollectionSchema as any);
      this.logger.log(`Created Typesense collection '${GLOBAL_SEARCH_COLLECTION}'.`);
    }
  }

  /**
   * Directly indexes/upserts a single SearchDocument into Typesense.
   */
  async upsertDocument(doc: SearchDocument): Promise<void> {
    await this.client
      .collections(GLOBAL_SEARCH_COLLECTION)
      .documents()
      .upsert(doc);
  }

  /**
   * Deletes a document from the search index.
   */
  async deleteDocument(type: string, id: string): Promise<void> {
    const canonicalType = defaultSearchProjectionRegistry.resolveCanonicalType(type);
    const docId = `${canonicalType}:${id}`;
    try {
      await this.client
        .collections(GLOBAL_SEARCH_COLLECTION)
        .documents(docId)
        .delete();
    } catch (err) {
      // Ignore 404 Not Found
      const message = (err as Error).message || '';
      if (!message.includes('404') && !message.includes('not found')) {
        this.logger.warn(`Failed to delete document '${docId}': ${message}`);
      }
    }
  }

  /**
   * Full or event-scoped rebuild of the search index from canonical PostgreSQL state.
   * Streams projections in bounded batches to avoid unbounded memory accumulation.
   */
  async reindexAll(
    eventId?: string,
    batchSize: number = 250
  ): Promise<{ indexed: number; failed: number }> {
    await this.ensureCollection();

    const db = this.databaseService.client;
    this.logger.log(
      `Reindexing canonical entities into '${GLOBAL_SEARCH_COLLECTION}'${
        eventId ? ` for event '${eventId}'` : ''
      } (batchSize=${batchSize})...`
    );

    let successCount = 0;
    let failCount = 0;
    let totalCollected = 0;

    try {
      for await (const batch of defaultSearchProjectionRegistry.streamDocumentBatches(db, {
        eventId,
        batchSize,
      })) {
        totalCollected += batch.length;

        const response = await this.client
          .collections(GLOBAL_SEARCH_COLLECTION)
          .documents()
          .import(batch, { action: 'upsert' });

        // Typesense import returns an array of { success: boolean, error?: string }
        for (const res of response as { success: boolean; error?: string }[]) {
          if (res.success) {
            successCount++;
          } else {
            failCount++;
            this.logger.warn(`Failed to index document item: ${res.error}`);
          }
        }
      }

      if (totalCollected === 0) {
        this.logger.log('No search projections found to reindex.');
        return { indexed: 0, failed: 0 };
      }

      this.logger.log(
        `Reindex complete. Collected: ${totalCollected}, Indexed: ${successCount}, Failed: ${failCount}`
      );
      return { indexed: successCount, failed: failCount };
    } catch (err) {
      this.logger.error(`Reindex batch failed: ${(err as Error).message}`);
      throw err;
    }
  }

  /**
   * Emits an atomic outbox event for indexing a canonical entity.
   */
  async emitSearchUpsert(
    type: string,
    id: string,
    txClient?: Parameters<Parameters<DatabaseService['client']['transaction']>[0]>[0]
  ): Promise<void> {
    const db = txClient || this.databaseService.client;
    await db.insert(outboxEvents).values({
      id: generateId(),
      eventType: 'search.upsert',
      payload: { type, id },
      status: OutboxStatus.PENDING,
      retryCount: 0,
    });
  }

  /**
   * Emits an atomic outbox event for removing an entity from search.
   */
  async emitSearchDelete(
    type: string,
    id: string,
    txClient?: Parameters<Parameters<DatabaseService['client']['transaction']>[0]>[0]
  ): Promise<void> {
    const db = txClient || this.databaseService.client;
    await db.insert(outboxEvents).values({
      id: generateId(),
      eventType: 'search.delete',
      payload: { type, id },
      status: OutboxStatus.PENDING,
      retryCount: 0,
    });
  }

  /** Same durable per-record outbox protocol, written in bounded SQL batches. */
  async emitSearchBatch(action:'upsert'|'delete', entries:ReadonlyArray<{type:string;id:string}>,
    tx:Parameters<Parameters<DatabaseService['client']['transaction']>[0]>[0]):Promise<void> {
    for(const page of writeChunks(entries))await tx.insert(outboxEvents).values(page.map(payload=>({
      id:generateId(),eventType:'search.'+action,payload,status:OutboxStatus.PENDING,retryCount:0,
    })));
  }

  /**
   * Prepares relationship-driven reindexing for two related resources.
   * Guarantees both resources are scheduled for reindexing without deep crawling.
   */
  async requestRelationshipReindex(
    source: { type: string; id: string },
    target: { type: string; id: string },
    txClient?: Parameters<Parameters<DatabaseService['client']['transaction']>[0]>[0]
  ): Promise<void> {
    await this.emitSearchUpsert(source.type, source.id, txClient);
    await this.emitSearchUpsert(target.type, target.id, txClient);
  }
}
