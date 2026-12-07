CREATE TABLE IF NOT EXISTS "internal_threads" (
  "id" uuid PRIMARY KEY NOT NULL,
  "event_id" uuid NOT NULL REFERENCES "events"("id") ON DELETE CASCADE,
  "subject" varchar(200) NOT NULL,
  "created_by_user_id" uuid NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "last_message_at" timestamp with time zone DEFAULT now() NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL
);

CREATE INDEX IF NOT EXISTS "internal_threads_event_last_idx"
  ON "internal_threads" ("event_id", "last_message_at");

CREATE TABLE IF NOT EXISTS "internal_messages" (
  "id" uuid PRIMARY KEY NOT NULL,
  "thread_id" uuid NOT NULL REFERENCES "internal_threads"("id") ON DELETE CASCADE,
  "event_id" uuid NOT NULL REFERENCES "events"("id") ON DELETE CASCADE,
  "sender_user_id" uuid NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "status" varchar(16) DEFAULT 'SENT' NOT NULL,
  "subject" varchar(200) NOT NULL,
  "body" text NOT NULL,
  "sent_at" timestamp with time zone,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT "internal_messages_status_chk" CHECK ("status" IN ('DRAFT', 'SENT'))
);

CREATE INDEX IF NOT EXISTS "internal_messages_thread_created_idx"
  ON "internal_messages" ("thread_id", "created_at");

CREATE INDEX IF NOT EXISTS "internal_messages_event_sender_status_idx"
  ON "internal_messages" ("event_id", "sender_user_id", "status");

CREATE TABLE IF NOT EXISTS "internal_message_recipients" (
  "id" uuid PRIMARY KEY NOT NULL,
  "message_id" uuid NOT NULL REFERENCES "internal_messages"("id") ON DELETE CASCADE,
  "event_id" uuid NOT NULL REFERENCES "events"("id") ON DELETE CASCADE,
  "recipient_type" varchar(16) NOT NULL,
  "recipient_id" uuid NOT NULL,
  "folder" varchar(16) DEFAULT 'INBOX' NOT NULL,
  "read_at" timestamp with time zone,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT "internal_message_recipients_type_chk" CHECK (
    "recipient_type" IN ('USER', 'UNIT') AND "folder" IN ('INBOX', 'ARCHIVED')
  )
);

CREATE INDEX IF NOT EXISTS "internal_message_recipients_msg_idx"
  ON "internal_message_recipients" ("message_id");

CREATE INDEX IF NOT EXISTS "internal_message_recipients_event_recip_idx"
  ON "internal_message_recipients" ("event_id", "recipient_type", "recipient_id", "folder");

CREATE TABLE IF NOT EXISTS "internal_message_links" (
  "id" uuid PRIMARY KEY NOT NULL,
  "message_id" uuid NOT NULL REFERENCES "internal_messages"("id") ON DELETE CASCADE,
  "event_id" uuid NOT NULL REFERENCES "events"("id") ON DELETE CASCADE,
  "resource_id" uuid NOT NULL REFERENCES "resources"("id") ON DELETE CASCADE,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL
);

CREATE INDEX IF NOT EXISTS "internal_message_links_msg_idx"
  ON "internal_message_links" ("message_id");

CREATE TABLE IF NOT EXISTS "outbound_email_dispatches" (
  "id" uuid PRIMARY KEY NOT NULL,
  "event_id" uuid NOT NULL REFERENCES "events"("id") ON DELETE CASCADE,
  "sender_user_id" uuid NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "message_id" uuid REFERENCES "internal_messages"("id") ON DELETE SET NULL,
  "recipient_user_id" uuid REFERENCES "users"("id") ON DELETE SET NULL,
  "recipient_unit_id" uuid REFERENCES "organizational_units"("id") ON DELETE SET NULL,
  "recipient_label" varchar(160) NOT NULL,
  "recipient_hash" varchar(64) NOT NULL,
  "subject_summary" varchar(160) NOT NULL,
  "notice_text" text NOT NULL,
  "status" varchar(16) DEFAULT 'QUEUED' NOT NULL,
  "attempt_count" integer DEFAULT 0 NOT NULL,
  "last_error" varchar(120),
  "last_attempt_at" timestamp with time zone,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT "outbound_email_dispatches_status_chk" CHECK (
    "status" IN ('QUEUED', 'ACCEPTED', 'FAILED', 'UNKNOWN')
  )
);

CREATE INDEX IF NOT EXISTS "outbound_email_dispatches_event_created_idx"
  ON "outbound_email_dispatches" ("event_id", "created_at");
