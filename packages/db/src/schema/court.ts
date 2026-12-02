import {
  pgTable,
  boolean,
  uuid,
  varchar,
  text,
  timestamp,
  jsonb,
  index,
  uniqueIndex,
} from 'drizzle-orm/pg-core';
import { sql } from 'drizzle-orm';
import { generateId } from '@cyris/shared';
import { events } from './events.js';
import { users } from './users.js';
import { resources } from './resources.js';
import { cases } from './investigation.js';
import { evidence } from './evidence.js';
import { documents } from './documents.js';
import { auditEvents } from './audit.js';

export const courtCases = pgTable(
  'court_cases',
  {
    id: uuid('id')
      .primaryKey()
      .references(() => resources.id, { onDelete: 'cascade' }),
    courtCaseNumber: varchar('court_case_number', { length: 32 }).notNull(),
    eventId: uuid('event_id')
      .notNull()
      .references(() => events.id, { onDelete: 'cascade' }),
    title: text('title').notNull(),
    summary: text('summary'),
    status: varchar('status', { length: 32 }).notNull().default('PREPARATION'),
    originatingCaseId: uuid('originating_case_id').references(() => cases.id, { onDelete: 'set null' }),
    openedAt: timestamp('opened_at', { withTimezone: true }).notNull().defaultNow(),
    closedAt: timestamp('closed_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => ({
    eventNumberUnique: uniqueIndex('court_cases_event_num_unique').on(
      table.eventId,
      table.courtCaseNumber
    ),
    eventStatusIdx: index('court_cases_event_status_idx').on(table.eventId, table.status),
    originatingCaseIdx: index('court_cases_originating_case_idx').on(table.originatingCaseId),
  })
);

export const courtCaseParties = pgTable(
  'court_case_parties',
  {
    id: uuid('id')
      .primaryKey()
      .$defaultFn(() => generateId()),
    courtCaseId: uuid('court_case_id')
      .notNull()
      .references(() => courtCases.id, { onDelete: 'cascade' }),
    partyResourceId: uuid('party_resource_id')
      .notNull()
      .references(() => resources.id, { onDelete: 'cascade' }),
    partyRole: varchar('party_role', { length: 32 }).notNull().default('DEFENCE'),
    notes: text('notes'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => ({
    courtCaseIdx: index('court_case_parties_case_idx').on(table.courtCaseId),
    partyResourceIdx: index('court_case_parties_party_idx').on(table.partyResourceId),
  })
);

export const charges = pgTable(
  'charges',
  {
    id: uuid('id')
      .primaryKey()
      .$defaultFn(() => generateId()),
    courtCaseId: uuid('court_case_id')
      .notNull()
      .references(() => courtCases.id, { onDelete: 'cascade' }),
    code: varchar('code', { length: 64 }),
    title: text('title').notNull(),
    description: text('description').notNull(),
    status: varchar('status', { length: 32 }).notNull().default('FILED'),
    relatedCaseResourceId: uuid('related_case_resource_id').references(() => resources.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => ({
    courtCaseIdx: index('charges_case_idx').on(table.courtCaseId),
    statusIdx: index('charges_status_idx').on(table.status),
  })
);

export const courtExhibits = pgTable(
  'court_exhibits',
  {
    id: uuid('id')
      .primaryKey()
      .$defaultFn(() => generateId()),
    courtCaseId: uuid('court_case_id')
      .notNull()
      .references(() => courtCases.id, { onDelete: 'cascade' }),
    evidenceId: uuid('evidence_id')
      .notNull()
      .references(() => evidence.id, { onDelete: 'cascade' }),
    documentId: uuid('document_id').references(() => documents.id, { onDelete: 'set null' }),
    exhibitNumber: varchar('exhibit_number', { length: 32 }).notNull(),
    status: varchar('status', { length: 32 }).notNull().default('SUBMITTED'),
    proposedByUserId: uuid('proposed_by_user_id').references(() => users.id, { onDelete: 'set null' }),
    proposedAt: timestamp('proposed_at', { withTimezone: true }).notNull().defaultNow(),
    decisionByUserId: uuid('decision_by_user_id').references(() => users.id, { onDelete: 'set null' }),
    decidedAt: timestamp('decided_at', { withTimezone: true }),
    decisionReason: text('decision_reason'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => ({
    caseExhibitUnique: uniqueIndex('court_exhibits_case_num_unique').on(
      table.courtCaseId,
      table.exhibitNumber
    ),
    caseEvidenceUnique: uniqueIndex('court_exhibits_case_evidence_unique').on(
      table.courtCaseId,
      table.evidenceId
    ),
    courtCaseIdx: index('court_exhibits_case_idx').on(table.courtCaseId),
  })
);

export const courtHearings = pgTable(
  'court_hearings',
  {
    id: uuid('id')
      .primaryKey()
      .$defaultFn(() => generateId()),
    courtCaseId: uuid('court_case_id')
      .notNull()
      .references(() => courtCases.id, { onDelete: 'cascade' }),
    title: text('title').notNull(),
    scheduledAt: timestamp('scheduled_at', { withTimezone: true }).notNull(),
    startedAt: timestamp('started_at', { withTimezone: true }),
    endedAt: timestamp('ended_at', { withTimezone: true }),
    status: varchar('status', { length: 32 }).notNull().default('SCHEDULED'),
    locationResourceId: uuid('location_resource_id').references(() => resources.id, { onDelete: 'set null' }),
    notes: text('notes'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => ({
    courtCaseIdx: index('court_hearings_case_idx').on(table.courtCaseId),
    scheduledIdx: index('court_hearings_scheduled_idx').on(table.scheduledAt),
  })
);

export const courtFilings = pgTable(
  'court_filings',
  {
    id: uuid('id')
      .primaryKey()
      .$defaultFn(() => generateId()),
    courtCaseId: uuid('court_case_id')
      .notNull()
      .references(() => courtCases.id, { onDelete: 'cascade' }),
    documentId: uuid('document_id')
      .notNull()
      .references(() => documents.id, { onDelete: 'cascade' }),
    filingType: varchar('filing_type', { length: 64 }).notNull().default('MOTION'),
    filedByUserId: uuid('filed_by_user_id').references(() => users.id, { onDelete: 'set null' }),
    filedAt: timestamp('filed_at', { withTimezone: true }).notNull().defaultNow(),
    notes: text('notes'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => ({
    courtCaseIdx: index('court_filings_case_idx').on(table.courtCaseId),
    docIdx: index('court_filings_doc_idx').on(table.documentId),
  })
);

export const courtDecisions = pgTable(
  'court_decisions',
  {
    id: uuid('id')
      .primaryKey()
      .$defaultFn(() => generateId()),
    courtCaseId: uuid('court_case_id')
      .notNull()
      .references(() => courtCases.id, { onDelete: 'cascade' }),
    decisionType: varchar('decision_type', { length: 64 }).notNull().default('VERDICT_CONVICTION'),
    summary: text('summary').notNull(),
    reasoning: text('reasoning'),
    decidedAt: timestamp('decided_at', { withTimezone: true }).notNull().defaultNow(),
    decidedByUserId: uuid('decided_by_user_id').references(() => users.id, { onDelete: 'set null' }),
    documentId: uuid('document_id').references(() => documents.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => ({
    courtCaseIdx: index('court_decisions_case_idx').on(table.courtCaseId),
  })
);

/**
 * First-class controlled disclosure grants scoped to a specific court case,
 * target resource, and active recipient (USER or UNIT). Kept strictly orthogonal
 * to independent resource_access_control grants so revoking an individual
 * disclosure never removes independent grants or other active disclosures.
 */
export const courtDisclosures = pgTable(
  'court_disclosures',
  {
    id: uuid('id')
      .primaryKey()
      .$defaultFn(() => generateId()),
    eventId: uuid('event_id')
      .notNull()
      .references(() => events.id, { onDelete: 'cascade' }),
    courtCaseId: uuid('court_case_id')
      .notNull()
      .references(() => courtCases.id, { onDelete: 'cascade' }),
    targetResourceId: uuid('target_resource_id')
      .notNull()
      .references(() => resources.id, { onDelete: 'cascade' }),
    targetResourceType: varchar('target_resource_type', { length: 64 }).notNull(),
    targetIdentifier: varchar('target_identifier', { length: 128 }).notNull(),
    targetTitle: text('target_title').notNull(),
    principalType: varchar('principal_type', { length: 32 }).notNull(),
    principalId: uuid('principal_id').notNull(),
    principalLabel: text('principal_label').notNull(),
    reason: text('reason').notNull(),
    disclosedByUserId: uuid('disclosed_by_user_id').references(() => users.id, { onDelete: 'set null' }),
    actorDisplayName: text('actor_display_name').notNull(),
    actorRoles: jsonb('actor_roles').$type<string[]>().notNull().default([]),
    actorUnits: jsonb('actor_units').$type<string[]>().notNull().default([]),
    disclosedAt: timestamp('disclosed_at', { withTimezone: true }).notNull().defaultNow(),
    grantAuditEventId: uuid('grant_audit_event_id').references(() => auditEvents.id, { onDelete: 'set null' }),
    historyOnly: boolean('history_only').notNull().default(false),
    revokedAt: timestamp('revoked_at', { withTimezone: true }),
    revokedByUserId: uuid('revoked_by_user_id').references(() => users.id, { onDelete: 'set null' }),
    revokedByDisplayName: text('revoked_by_display_name'),
    revokedActorRoles: jsonb('revoked_actor_roles').$type<string[]>(),
    revokedActorUnits: jsonb('revoked_actor_units').$type<string[]>(),
    revocationReason: text('revocation_reason'),
    revokeAuditEventId: uuid('revoke_audit_event_id').references(() => auditEvents.id, { onDelete: 'set null' }),
  },
  (table) => ({
    eventCaseDisclosedIdx: index('court_disclosures_event_case_idx').on(
      table.eventId,
      table.courtCaseId,
      table.disclosedAt
    ),
    activeTargetPrincipalIdx: index('court_disclosures_active_target_idx')
      .on(table.targetResourceId, table.principalType, table.principalId)
      .where(sql`revoked_at IS NULL AND NOT history_only`),
    eventTargetIdx: index('court_disclosures_event_target_idx').on(
      table.eventId,
      table.targetResourceId
    ),
  })
);
