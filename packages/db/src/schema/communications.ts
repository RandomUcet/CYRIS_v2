import {
  pgTable,
  uuid,
  varchar,
  text,
  integer,
  timestamp,
  index,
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
    lastError: varchar('last_error', { length: 120 }),
    lastAttemptAt: timestamp('last_attempt_at', { withTimezone: true }),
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
      sql`${t.status} IN ('QUEUED', 'ACCEPTED', 'FAILED', 'UNKNOWN')`,
    ),
    eventCreatedIdx: index('outbound_email_dispatches_event_created_idx').on(
      t.eventId,
      t.createdAt,
    ),
  }),
);
