import {
  pgTable,
  uuid,
  varchar,
  text,
  integer,
  boolean,
  jsonb,
  timestamp,
  index,
  uniqueIndex,
} from 'drizzle-orm/pg-core';
import { sql } from 'drizzle-orm';
import { generateId } from '@cyris/shared';
import { events } from './events.js';
import { resources } from './resources.js';
import { users } from './users.js';

export const AnalysisReportType = {
  LAB_ANALYSIS: 'lab_analysis',
  FORENSIC_ANALYSIS: 'forensic_analysis',
} as const;

export type AnalysisReportTypeValue = (typeof AnalysisReportType)[keyof typeof AnalysisReportType];

export const AnalysisRevisionStatus = {
  ACTIVE: 'ACTIVE',
  SUPERSEDED: 'SUPERSEDED',
  REVOKED: 'REVOKED',
} as const;

export type AnalysisRevisionStatusValue = (typeof AnalysisRevisionStatus)[keyof typeof AnalysisRevisionStatus];

/**
 * Immutable versioned snapshot of an approved laboratory or digital forensics report.
 * At most one ACTIVE revision exists per (analysis_type, analysis_id).
 */
export const analysisReportRevisions = pgTable(
  'analysis_report_revisions',
  {
    id: uuid('id').primaryKey().$defaultFn(() => generateId()),
    eventId: uuid('event_id')
      .notNull()
      .references(() => events.id, { onDelete: 'cascade' }),
    analysisType: varchar('analysis_type', { length: 32 }).notNull(),
    analysisId: uuid('analysis_id')
      .notNull()
      .references(() => resources.id, { onDelete: 'cascade' }),
    revisionNumber: integer('revision_number').notNull(),
    status: varchar('status', { length: 32 }).notNull().default(AnalysisRevisionStatus.ACTIVE),
    approvedByUserId: uuid('approved_by_user_id').references(() => users.id, { onDelete: 'set null' }),
    approvedAt: timestamp('approved_at', { withTimezone: true }).notNull(),
    revokedByUserId: uuid('revoked_by_user_id').references(() => users.id, { onDelete: 'set null' }),
    revokedAt: timestamp('revoked_at', { withTimezone: true }),
    revocationReason: text('revocation_reason'),
    snapshot: jsonb('snapshot').notNull(),
    legacyUntracked: boolean('legacy_untracked').notNull().default(false),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => ({
    numberUnique: uniqueIndex('analysis_report_revisions_number_uidx').on(
      table.analysisType,
      table.analysisId,
      table.revisionNumber,
    ),
    activeUnique: uniqueIndex('analysis_report_revisions_active_uidx')
      .on(table.analysisType, table.analysisId)
      .where(sql`${table.status} = 'ACTIVE'`),
    lookupIdx: index('analysis_report_revisions_lookup_idx').on(
      table.eventId,
      table.analysisType,
      table.analysisId,
      table.revisionNumber,
    ),
  }),
);

/**
 * Explicit requester acknowledgement of a specific approved report revision.
 * DB-level UNIQUE(revision_id) guarantees idempotency across double-clicks & concurrent tabs.
 */
export const analysisReportReceipts = pgTable(
  'analysis_report_receipts',
  {
    id: uuid('id').primaryKey().$defaultFn(() => generateId()),
    eventId: uuid('event_id')
      .notNull()
      .references(() => events.id, { onDelete: 'cascade' }),
    revisionId: uuid('revision_id')
      .notNull()
      .references(() => analysisReportRevisions.id, { onDelete: 'cascade' }),
    analysisType: varchar('analysis_type', { length: 32 }).notNull(),
    analysisId: uuid('analysis_id')
      .notNull()
      .references(() => resources.id, { onDelete: 'cascade' }),
    acknowledgedByUserId: uuid('acknowledged_by_user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    acknowledgedAt: timestamp('acknowledged_at', { withTimezone: true }).notNull().defaultNow(),
    note: text('note'),
  },
  (table) => ({
    revisionUnique: uniqueIndex('analysis_report_receipts_revision_uidx').on(table.revisionId),
    analysisIdx: index('analysis_report_receipts_analysis_idx').on(
      table.eventId,
      table.analysisType,
      table.analysisId,
    ),
  }),
);
