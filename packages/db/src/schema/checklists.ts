import {
  pgTable,
  uuid,
  varchar,
  integer,
  jsonb,
  boolean,
  timestamp,
  index,
} from 'drizzle-orm/pg-core';
import { events, organizationalUnits } from './events.js';
import { users } from './users.js';

export interface StoredChecklistItemDefinition {
  id: string;
  cs: string;
  en: string;
  de?: string;
  pl?: string;
}

export const teamChecklistTemplates = pgTable(
  'team_checklist_templates',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    eventId: uuid('event_id')
      .notNull()
      .references(() => events.id, { onDelete: 'cascade' }),
    unitId: uuid('unit_id').references(() => organizationalUnits.id, { onDelete: 'cascade' }),
    checklistKind: varchar('checklist_kind', { length: 40 }).notNull(),
    evidenceScope: varchar('evidence_scope', { length: 32 }).notNull().default('ALL'),
    version: integer('version').notNull(),
    versionCode: varchar('version_code', { length: 64 }).notNull(),
    title: varchar('title', { length: 160 }).notNull(),
    items: jsonb('items').$type<StoredChecklistItemDefinition[]>().notNull(),
    isActive: boolean('is_active').notNull().default(true),
    createdByUserId: uuid('created_by_user_id').references(() => users.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => ({
    eventKindIdx: index('team_checklist_templates_event_kind_idx').on(
      t.eventId,
      t.checklistKind,
      t.isActive
    ),
  })
);
