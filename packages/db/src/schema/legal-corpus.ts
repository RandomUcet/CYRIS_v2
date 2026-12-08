import {
  pgTable,
  varchar,
  text,
  integer,
  bigint,
  boolean,
  date,
  timestamp,
  uuid,
  jsonb,
  index,
  uniqueIndex,
  unique,
  primaryKey,
  check,
  type AnyPgColumn,
} from 'drizzle-orm/pg-core';
import { sql } from 'drizzle-orm';

/**
 * Global shared versioned legal corpus snapshots (CZ_STATUTE | CZ_JUDIKATURA | EUR_LEX).
 * Strictly separated from event-private curated `legal_library` rows.
 */
export const legalCorpusSnapshots = pgTable(
  'legal_corpus_snapshots',
  {
    id: varchar('id', { length: 80 }).primaryKey(),
    collection: varchar('collection', { length: 32 }).notNull(),
    sourceChannel: varchar('source_channel', { length: 32 }).notNull(),
    sourceEndpoint: text('source_endpoint').notNull(),
    rawSha256: varchar('raw_sha256', { length: 64 }).notNull(),
    normalizedSha256: varchar('normalized_sha256', { length: 64 }).notNull(),
    provisionCount: integer('provision_count').notNull().default(0),
    actCount: integer('act_count').notNull().default(0),
    versionCount: integer('version_count').notNull().default(0),
    status: varchar('status', { length: 24 }).notNull(),
    scopeDate: date('scope_date'),
    parentSnapshotId: varchar('parent_snapshot_id', { length: 80 }).references(
      (): AnyPgColumn => legalCorpusSnapshots.id,
      { onDelete: 'set null' },
    ),
    warningsJson: jsonb('warnings_json').$type<string[]>().notNull().default([]),
    metricsJson: jsonb('metrics_json')
      .$type<Record<string, unknown>>()
      .notNull()
      .default({}),
    createdAt: timestamp('created_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
    activatedAt: timestamp('activated_at', { withTimezone: true }),
    activationId: uuid('activation_id').defaultRandom().notNull(),
    rolledBackAt: timestamp('rolled_back_at', { withTimezone: true }),
  },
  (t) => ({
    oneActivePerCollection: uniqueIndex(
      'legal_corpus_one_active_per_collection_idx',
    )
      .on(t.collection)
      .where(sql`${t.status} = 'ACTIVE'`),
    collectionCreatedIdx: index('legal_corpus_snapshots_collection_created_idx').on(
      t.collection,
      t.createdAt,
    ),
  }),
);

/**
 * Global versioned statutory provisions belonging to an immutable snapshot.
 * Never duplicated per exercise/operation; queried by scenario decision date (`effective_from <= asOf < effective_to`).
 */
export const legalCorpusProvisions = pgTable(
  'legal_corpus_provisions',
  {
    snapshotId: varchar('snapshot_id', { length: 80 })
      .notNull()
      .references(() => legalCorpusSnapshots.id, { onDelete: 'cascade' }),
    id: uuid('id').notNull(),
    collection: varchar('collection', { length: 32 }).notNull(),
    act: varchar('act', { length: 32 }).notNull(),
    actTitle: varchar('act_title', { length: 500 }).notNull(),
    provision: varchar('provision', { length: 100 }).notNull(),
    heading: varchar('heading', { length: 250 }).notNull(),
    text: text('text').notNull(),
    effectiveFrom: date('effective_from').notNull(),
    effectiveTo: date('effective_to'),
    sourceInclusiveEffectiveTo: date('source_inclusive_effective_to'),
    sourceUrl: text('source_url').notNull(),
    eliUri: text('eli_uri').notNull(),
    versionUri: text('version_uri').notNull(),
    versionType: varchar('version_type', { length: 16 }).notNull(),
    repealed: boolean('repealed').notNull().default(false),
    repealDate: date('repeal_date'),
    amendmentRefsJson: jsonb('amendment_refs_json')
      .$type<string[]>()
      .notNull()
      .default([]),
    crossReferenceIdsJson: jsonb('cross_reference_ids_json')
      .$type<string[]>()
      .notNull()
      .default([]),
    hierarchyPath: varchar('hierarchy_path', { length: 120 }),
    sortOrderHex: varchar('sort_order_hex', { length: 64 }),
    sha256: varchar('sha256', { length: 64 }).notNull(),
    sourceChannel: varchar('source_channel', { length: 32 }).notNull(),
    capturedAt: timestamp('captured_at', { withTimezone: true }).notNull(),
    informativeNotice: text('informative_notice').notNull(),
  },
  (t) => ({
    pk: primaryKey({ columns: [t.snapshotId, t.id] }),
    uniqueVersion: unique('legal_corpus_provisions_version_unique').on(
      t.snapshotId,
      t.collection,
      t.act,
      t.provision,
      t.effectiveFrom,
    ),
    effectiveIdx: index('legal_corpus_provisions_effective_idx').on(
      t.snapshotId,
      t.collection,
      t.effectiveFrom,
      t.effectiveTo,
    ),
    actIdx: index('legal_corpus_provisions_act_idx').on(
      t.snapshotId,
      t.collection,
      t.act,
      t.provision,
    ),
  }),
);

/**
 * Persistent resumable legal corpus synchronization jobs and checkpoints.
 */
export const legalCorpusSyncJobs = pgTable(
  'legal_corpus_sync_jobs',
  {
    id: uuid('id').primaryKey(),
    collection: varchar('collection', { length: 32 }).notNull(),
    channel: varchar('channel', { length: 32 }).notNull(),
    mode: varchar('mode', { length: 24 }).notNull(),
    status: varchar('status', { length: 24 }).notNull(),
    scopeDate: date('scope_date'),
    requestedActsJson: jsonb('requested_acts_json')
      .$type<string[]>()
      .notNull()
      .default([]),
    completedActsJson: jsonb('completed_acts_json')
      .$type<string[]>()
      .notNull()
      .default([]),
    failedActsJson: jsonb('failed_acts_json')
      .$type<Record<string, string>>()
      .notNull()
      .default({}),
    cursorJson: jsonb('cursor_json')
      .$type<Record<string, unknown>>()
      .notNull()
      .default({}),
    totalActs: integer('total_acts').notNull().default(0),
    completedActCount: integer('completed_act_count').notNull().default(0),
    stagedProvisionsCount: integer('staged_provisions_count')
      .notNull()
      .default(0),
    targetSnapshotId: varchar('target_snapshot_id', { length: 80 }).references(
      () => legalCorpusSnapshots.id,
      { onDelete: 'set null' },
    ),
    lastError: text('last_error'),
    startedAt: timestamp('started_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
    completedAt: timestamp('completed_at', { withTimezone: true }),
  },
  (t) => ({
    validMode: check('legal_corpus_sync_jobs_mode_check', sql`${t.mode} IN ('CORE_BOOTSTRAP','FULL_CORPUS','INCREMENTAL','DATED_BOOTSTRAP')`),
    datedScope: check('legal_corpus_sync_jobs_dated_scope_check', sql`(${t.mode} = 'DATED_BOOTSTRAP') = (${t.scopeDate} IS NOT NULL)`),
    singleDatedBootstrap: uniqueIndex('legal_corpus_one_dated_bootstrap_idx')
      .on(t.collection)
      .where(sql`${t.mode} = 'DATED_BOOTSTRAP' AND ${t.status} IN ('PENDING','RUNNING','PAUSED','FAILED')`),
    statusIdx: index('legal_corpus_sync_jobs_status_idx').on(
      t.collection,
      t.status,
      t.updatedAt,
    ),
  }),
);

/**
 * Persistent bounded staging batches for streaming/multi-act ingestion.
 * Allows crash-resumable imports without holding multi-GB exports in memory.
 */
export const legalCorpusStagedBatches = pgTable(
  'legal_corpus_staged_batches',
  {
    id: uuid('id').primaryKey(),
    jobId: uuid('job_id')
      .notNull()
      .references(() => legalCorpusSyncJobs.id, { onDelete: 'cascade' }),
    act: varchar('act', { length: 32 }).notNull(),
    batchIndex: integer('batch_index').notNull(),
    rawSha256: varchar('raw_sha256', { length: 64 }).notNull(),
    rawByteLength: bigint('raw_byte_length', { mode: 'number' }).notNull(),
    provisionCount: integer('provision_count').notNull(),
    provisionsJson: jsonb('provisions_json')
      .$type<unknown[]>()
      .notNull()
      .default([]),
    warningsJson: jsonb('warnings_json').$type<string[]>().notNull().default([]),
    createdAt: timestamp('created_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => ({
    jobActBatchUnique: unique('legal_corpus_staged_batches_job_act_idx_unique').on(
      t.jobId,
      t.act,
      t.batchIndex,
    ),
    jobIdx: index('legal_corpus_staged_batches_job_idx').on(t.jobId),
  }),
);

/**
 * Operational synchronization control, distributed lease lock, and search index status
 * per legal collection (prevents duplicate concurrent imports across worker replicas).
 */
export const legalCorpusSyncState = pgTable('legal_corpus_sync_state', {
  collection: varchar('collection', { length: 32 }).primaryKey(),
  paused: boolean('paused').notNull().default(false),
  pauseReason: text('pause_reason'),
  activeJobId: uuid('active_job_id').references(() => legalCorpusSyncJobs.id, {
    onDelete: 'set null',
  }),
  leaseOwner: varchar('lease_owner', { length: 128 }),
  leaseAcquiredAt: timestamp('lease_acquired_at', { withTimezone: true }),
  leaseExpiresAt: timestamp('lease_expires_at', { withTimezone: true }),
  lastSuccessAt: timestamp('last_success_at', { withTimezone: true }),
  lastAttemptAt: timestamp('last_attempt_at', { withTimezone: true }),
  lastError: text('last_error'),
  sourceStatusesJson: jsonb('source_statuses_json')
    .$type<unknown[]>()
    .notNull()
    .default([]),
  searchIndexStatus: varchar('search_index_status', { length: 24 })
    .notNull()
    .default('UNAVAILABLE'),
  searchIndexSyncedSnapshotId: varchar('search_index_synced_snapshot_id', {
    length: 80,
  }).references(() => legalCorpusSnapshots.id, { onDelete: 'set null' }),
  searchIndexLastSyncAt: timestamp('search_index_last_sync_at', {
    withTimezone: true,
  }),
  searchIndexLastError: text('search_index_last_error'),
  metricsJson: jsonb('metrics_json')
    .$type<Record<string, unknown>>()
    .notNull()
    .default({}),
  updatedAt: timestamp('updated_at', { withTimezone: true })
    .notNull()
    .defaultNow(),
});

/** One bounded, unpublished edition staging plan per collection. */
export const legalCorpusEditionStagingPlans = pgTable('legal_corpus_edition_staging_plans', {
  id: uuid('id').primaryKey(),
  collection: varchar('collection', { length: 32 }).notNull().unique(),
  baseSnapshotId: varchar('base_snapshot_id', { length: 80 }).notNull().references(() => legalCorpusSnapshots.id, { onDelete: 'cascade' }),
  baseActivationId: uuid('base_activation_id').notNull(),
  act: varchar('act', { length: 32 }).notNull(),
  from: date('window_from').notNull(),
  through: date('window_through').notNull(),
  headerSha256: varchar('header_sha256', { length: 64 }).notNull(),
  requestSha256: varchar('request_sha256', { length: 64 }).notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

/** Planned edition keys are frozen before fetching any bodies. */
export const legalCorpusStagedEditions = pgTable('legal_corpus_staged_editions', {
  planId: uuid('plan_id').notNull().references(() => legalCorpusEditionStagingPlans.id, {onDelete:'cascade'}),
  versionUri: varchar('version_uri', {length: 240}).notNull(),
  effectiveFrom: date('effective_from').notNull(),
  effectiveTo: date('effective_to'),
  reason: varchar('reason', {length: 24}).notNull().$type<'MISSING_EDITION'|'INTERVAL_CHANGED'|'CHECK_CONTENT'>(),
  rawSha256: varchar('raw_sha256', {length: 64}),
  normalizedSha256: varchar('normalized_sha256', {length: 64}),
  provisionCount: integer('provision_count'),
  payloadBytes: integer('payload_bytes'),
  provisionsJson: jsonb('provisions_json').$type<unknown[]>(),
  verifiedAt: timestamp('verified_at', {withTimezone:true}),
}, t => ({ pk:primaryKey({columns:[t.planId,t.versionUri]}) }));
