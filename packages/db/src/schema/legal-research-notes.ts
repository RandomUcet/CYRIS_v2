import {
  pgTable,
  uuid,
  varchar,
  text,
  date,
  timestamp,
  jsonb,
  index,
  check,
} from 'drizzle-orm/pg-core';
import { sql } from 'drizzle-orm';
import { events } from './events.js';
import { users } from './users.js';

export type StoredLegalNoteCitation = {
  origin: 'OFFICIAL_GLOBAL_CORPUS' | 'EXERCISE_CURATED_OVERRIDE';
  sourceId: string;
  snapshotId: string | null;
  act: string;
  provision: string;
  heading: string;
  effectiveFrom: string;
  effectiveTo: string | null;
  sourceUrl: string;
  sha256: string;
};

/**
 * Event-scoped legal research notes and verified statutory citation bundles.
 * May optionally be attached to an authorized court case or investigation case
 * within the same event.
 */
export const legalResearchNotes = pgTable(
  'legal_research_notes',
  {
    id: uuid('id').primaryKey(),
    eventId: uuid('event_id')
      .notNull()
      .references(() => events.id, { onDelete: 'cascade' }),
    authorUserId: uuid('author_user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    title: varchar('title', { length: 200 }).notNull(),
    question: text('question'),
    asOf: date('as_of').notNull(),
    body: text('body').notNull(),
    citationsJson: jsonb('citations_json')
      .$type<StoredLegalNoteCitation[]>()
      .notNull()
      .default([]),
    targetType: varchar('target_type', { length: 32 }),
    targetId: uuid('target_id'),
    attachedAt: timestamp('attached_at', { withTimezone: true }),
    attachedByUserId: uuid('attached_by_user_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    createdAt: timestamp('created_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => ({
    targetPairingCheck: check(
      'legal_research_notes_target_pairing_chk',
      sql`(${t.targetType} IS NULL AND ${t.targetId} IS NULL) OR (${t.targetType} IN ('COURT_CASE', 'INVESTIGATION_CASE') AND ${t.targetId} IS NOT NULL)`,
    ),
    eventUpdatedIdx: index('legal_research_notes_event_updated_idx').on(
      t.eventId,
      t.updatedAt,
    ),
    eventAuthorIdx: index('legal_research_notes_event_author_idx').on(
      t.eventId,
      t.authorUserId,
    ),
    eventTargetIdx: index('legal_research_notes_event_target_idx').on(
      t.eventId,
      t.targetType,
      t.targetId,
    ),
  }),
);
