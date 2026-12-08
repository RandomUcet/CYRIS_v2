import {
  pgTable,
  uuid,
  varchar,
  text,
  integer,
  boolean,
  timestamp,
  index,
  uniqueIndex,
  check,
} from 'drizzle-orm/pg-core';
import { sql } from 'drizzle-orm';
import { events } from './events.js';
import { users } from './users.js';
import { resources } from './resources.js';
import { organizationalUnits } from './events.js';

export const internalThreads = pgTable(
  'internal_threads',
  {
    id: uuid('id').primaryKey(),
    eventId: uuid('event_id')
      .notNull()
      .references(() => events.id, { onDelete: 'cascade' }),
    subject: varchar('subject', { length: 200 }).notNull(),
    createdByUserId: uuid('created_by_user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    lastMessageAt: timestamp('last_message_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
    createdAt: timestamp('created_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => ({
    eventLastIdx: index('internal_threads_event_last_idx').on(
      t.eventId,
      t.lastMessageAt,
    ),
  }),
);

export const internalMessages = pgTable(
  'internal_messages',
  {
    id: uuid('id').primaryKey(),
    threadId: uuid('thread_id')
      .notNull()
      .references(() => internalThreads.id, { onDelete: 'cascade' }),
    eventId: uuid('event_id')
      .notNull()
      .references(() => events.id, { onDelete: 'cascade' }),
    senderUserId: uuid('sender_user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    status: varchar('status', { length: 16 }).notNull().default('SENT'),
    subject: varchar('subject', { length: 200 }).notNull(),
    body: text('body').notNull(),
    audienceSnapshotted: boolean('audience_snapshotted').notNull().default(false),
    audienceSnapshotStatus: varchar('audience_snapshot_status', { length: 32 })
      .notNull()
      .default('UNVERIFIED_LEGACY'),
    sentAt: timestamp('sent_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => ({
    statusCheck: check(
      'internal_messages_status_chk',
      sql`${t.status} IN ('DRAFT', 'SENT')`,
    ),
    audienceSnapshotStatusCheck: check(
      'internal_messages_audience_snapshot_status_chk',
      sql`${t.audienceSnapshotStatus} IN ('VERIFIED_SEND_TIME', 'DIRECT_ONLY_MIGRATED', 'UNVERIFIED_LEGACY')`,
    ),
    threadCreatedIdx: index('internal_messages_thread_created_idx').on(
      t.threadId,
      t.createdAt,
    ),
    eventSenderStatusIdx: index('internal_messages_event_sender_status_idx').on(
      t.eventId,
      t.senderUserId,
      t.status,
    ),
  }),
);

export const internalMessageRecipients = pgTable(
  'internal_message_recipients',
  {
    id: uuid('id').primaryKey(),
    messageId: uuid('message_id')
      .notNull()
      .references(() => internalMessages.id, { onDelete: 'cascade' }),
    eventId: uuid('event_id')
      .notNull()
      .references(() => events.id, { onDelete: 'cascade' }),
    recipientType: varchar('recipient_type', { length: 16 }).notNull(),
    recipientId: uuid('recipient_id').notNull(),
    folder: varchar('folder', { length: 16 }).notNull().default('INBOX'),
    readAt: timestamp('read_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => ({
    typeCheck: check(
      'internal_message_recipients_type_chk',
      sql`${t.recipientType} IN ('USER', 'UNIT') AND ${t.folder} IN ('INBOX', 'ARCHIVED')`,
    ),
    msgIdx: index('internal_message_recipients_msg_idx').on(t.messageId),
    eventRecipIdx: index('internal_message_recipients_event_recip_idx').on(
      t.eventId,
      t.recipientType,
      t.recipientId,
      t.folder,
    ),
  }),
);

export const internalMessageUserDeliveries = pgTable(
  'internal_message_user_deliveries',
  {
    id: uuid('id').primaryKey(),
    messageId: uuid('message_id')
      .notNull()
      .references(() => internalMessages.id, { onDelete: 'cascade' }),
    threadId: uuid('thread_id')
      .notNull()
      .references(() => internalThreads.id, { onDelete: 'cascade' }),
    eventId: uuid('event_id')
      .notNull()
      .references(() => events.id, { onDelete: 'cascade' }),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    sourceUnitId: uuid('source_unit_id').references(() => organizationalUnits.id, {
      onDelete: 'set null',
    }),
    folder: varchar('folder', { length: 16 }).notNull().default('INBOX'),
    deliveryProvenance: varchar('delivery_provenance', { length: 32 })
      .notNull()
      .default('SEND_TIME_SNAPSHOT'),
    readAt: timestamp('read_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => ({
    folderCheck: check(
      'internal_message_user_deliveries_folder_chk',
      sql`${t.folder} IN ('INBOX', 'ARCHIVED')`,
    ),
    provenanceCheck: check(
      'internal_message_user_deliveries_provenance_chk',
      sql`${t.deliveryProvenance} IN ('SEND_TIME_SNAPSHOT', 'DIRECT_RECIPIENT_BACKFILL')`,
    ),
    msgUserUnique: uniqueIndex('internal_message_user_deliveries_msg_user_uidx').on(
      t.messageId,
      t.userId,
    ),
    eventUserFolderIdx: index('internal_message_user_deliveries_event_user_folder_idx').on(
      t.eventId,
      t.userId,
      t.folder,
      t.readAt,
    ),
    threadUserIdx: index('internal_message_user_deliveries_thread_user_idx').on(
      t.threadId,
      t.userId,
    ),
  }),
);

export const internalMessageLinks = pgTable(
  'internal_message_links',
  {
    id: uuid('id').primaryKey(),
    messageId: uuid('message_id')
      .notNull()
      .references(() => internalMessages.id, { onDelete: 'cascade' }),
    eventId: uuid('event_id')
      .notNull()
      .references(() => events.id, { onDelete: 'cascade' }),
    resourceId: uuid('resource_id')
      .notNull()
      .references(() => resources.id, { onDelete: 'cascade' }),
    createdAt: timestamp('created_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => ({
    msgIdx: index('internal_message_links_msg_idx').on(t.messageId),
  }),
);

export const outboundEmailDispatches = pgTable(
  'outbound_email_dispatches',
  {
    id: uuid('id').primaryKey(),
    eventId: uuid('event_id')
      .notNull()
      .references(() => events.id, { onDelete: 'cascade' }),
    senderUserId: uuid('sender_user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    messageId: uuid('message_id').references(() => internalMessages.id, {
      onDelete: 'set null',
    }),
    recipientUserId: uuid('recipient_user_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    recipientUnitId: uuid('recipient_unit_id').references(
      () => organizationalUnits.id,
      { onDelete: 'set null' },
    ),
    recipientLabel: varchar('recipient_label', { length: 160 }).notNull(),
    recipientHash: varchar('recipient_hash', { length: 64 }).notNull(),
    subjectSummary: varchar('subject_summary', { length: 160 }).notNull(),
    noticeText: text('notice_text').notNull(),
    status: varchar('status', { length: 16 }).notNull().default('QUEUED'),
    attemptCount: integer('attempt_count').notNull().default(0),
    attemptOwnerId: varchar('attempt_owner_id', { length: 64 }),
    attemptToken: uuid('attempt_token'),
    attemptLeaseExpiresAt: timestamp('attempt_lease_expires_at', { withTimezone: true }),
    lastError: varchar('last_error', { length: 120 }),
    lastAttemptAt: timestamp('last_attempt_at', { withTimezone: true }),
    idempotencyKey: varchar('idempotency_key', { length: 128 }),
    reconciledAt: timestamp('reconciled_at', { withTimezone: true }),
    reconciledByUserId: uuid('reconciled_by_user_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    reconciliationResolution: varchar('reconciliation_resolution', { length: 32 }),
    reconciliationNote: text('reconciliation_note'),
    quarantinedAt: timestamp('quarantined_at', { withTimezone: true }),
    quarantineReason: varchar('quarantine_reason', { length: 120 }),
    createdAt: timestamp('created_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => ({
    statusCheck: check(
      'outbound_email_dispatches_status_chk',
      sql`${t.status} IN ('QUEUED', 'ACCEPTED', 'FAILED', 'UNKNOWN', 'QUARANTINED')`,
    ),
    reconciliationCheck: check(
      'outbound_email_dispatches_reconciliation_chk',
      sql`${t.reconciliationResolution} IS NULL OR ${t.reconciliationResolution} IN ('CONFIRMED_DELIVERED', 'CONFIRMED_NOT_DELIVERED', 'DISMISSED')`,
    ),
    eventCreatedIdx: index('outbound_email_dispatches_event_created_idx').on(
      t.eventId,
      t.createdAt,
    ),
    statusLeaseIdx: index('outbound_email_dispatches_status_lease_idx').on(
      t.status,
      t.attemptLeaseExpiresAt,
    ),
    eventIdempotencyUidx: uniqueIndex('outbound_email_dispatches_event_idempotency_uidx')
      .on(t.eventId, t.idempotencyKey)
      .where(sql`${t.idempotencyKey} IS NOT NULL`),
  }),
);
