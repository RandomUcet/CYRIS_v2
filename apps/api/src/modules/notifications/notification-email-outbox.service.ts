import { createHash, createHmac } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { and, eq, sql } from 'drizzle-orm';
import type { NotificationItem } from '@cyris/contracts';
import { SmtpMailboxSchema } from '@cyris/config';
import { outboxEvents } from '@cyris/db';
import { ConfigService } from '../config/config.service.js';
import { DatabaseService } from '../database/database.service.js';
import type { SmtpDeliveryResult } from '../mail/mail.service.js';

const EVENT_TYPE = 'notification.email';
// Older and current generic workers only claim PENDING and PROCESSING rows.
// A generic retry of an interrupted mail send would risk accepting it twice.
const state = {
  queued: 'MAIL_QUEUED', checking: 'MAIL_CHECKING', sending: 'MAIL_SENDING',
  accepted: 'MAIL_ACCEPTED', failed: 'MAIL_FAILED', skipped: 'MAIL_SKIPPED', unknown: 'MAIL_UNKNOWN',
} as const;
const maxAttempts = 3;
const leaseSeconds = 120;
const lifetimeHours = 24;

export type NotificationEmailPayload = Pick<NotificationItem, 'userId' | 'eventId' | 'resourceId' | 'templateKey' | 'sourceEventId'> & {
  mailboxTag: string;
};
export type NotificationEmailClaim = { id: string; attempt: number; payload: NotificationEmailPayload };

type MailDatabase = Pick<DatabaseService['client'], 'insert'>;

/** A stable UUIDv8 maps each existing notification idempotency key onto the outbox primary key. */
function deliveryId(notification: NotificationItem): string {
  const key = notification.sourceEventId
    ? [notification.userId, notification.type, notification.sourceEventId]
    : [notification.id];
  const bytes = createHash('sha256').update(JSON.stringify([EVENT_TYPE, ...key])).digest().subarray(0, 16);
  bytes[6] = (bytes[6]! & 0x0f) | 0x80;
  bytes[8] = (bytes[8]! & 0x3f) | 0x80;
  const hex = bytes.toString('hex');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

@Injectable()
export class NotificationEmailOutboxService {
  constructor(private readonly database: DatabaseService, private readonly config: ConfigService) {}

  get enabled(): boolean {
    return this.config.values.SMTP_NOTIFICATIONS_ENABLED;
  }

  private mailboxTag(address: string): string {
    return createHmac('sha256', this.config.values.CYRIS_MASTER_KEY).update('notification.email\0').update(address).digest('hex');
  }

  matchesMailbox(payload: NotificationEmailPayload, address: string): boolean {
    return SmtpMailboxSchema.safeParse(address).success && payload.mailboxTag === this.mailboxTag(address);
  }

  async enqueue(notification: NotificationItem, address: string, db: MailDatabase): Promise<void> {
    if (!this.enabled || !SmtpMailboxSchema.safeParse(address).success) return;
    await db.insert(outboxEvents).values({
      id: deliveryId(notification),
      eventType: EVENT_TYPE,
      status: state.queued,
      payload: {
        userId: notification.userId,
        eventId: notification.eventId ?? null,
        resourceId: notification.resourceId ?? null,
        templateKey: notification.templateKey,
        sourceEventId: notification.sourceEventId ?? null,
        mailboxTag: this.mailboxTag(address),
      } satisfies NotificationEmailPayload,
    }).onConflictDoNothing();
  }

  async claim(): Promise<NotificationEmailClaim | undefined> {
    const db = this.database.client;
    // Expiration preserves the outbox key for deduplication and removes recipient/scope metadata.
    // SENDING may already have reached the relay. Only CHECKING can be reclaimed for a retry.
    await db.execute(sql`
      WITH expired AS (
        SELECT id FROM outbox_events WHERE event_type = ${EVENT_TYPE}
          AND ((status = ${state.sending} AND processed_at <= NOW())
            OR (status = ${state.checking} AND processed_at <= NOW() AND retry_count >= ${maxAttempts})
            OR (status IN (${state.queued}, ${state.checking}) AND created_at <= NOW() - ${lifetimeHours} * INTERVAL '1 hour'
              AND (processed_at IS NULL OR processed_at <= NOW())))
        ORDER BY created_at, id LIMIT 25 FOR UPDATE SKIP LOCKED
      )
      UPDATE outbox_events o SET
        last_error = CASE WHEN o.status = ${state.sending} THEN 'acceptance_unknown' ELSE 'expired' END,
        status = CASE WHEN o.status = ${state.sending} THEN ${state.unknown} ELSE ${state.failed} END,
        payload = '{}'::jsonb, processed_at = NOW()
      FROM expired WHERE expired.id = o.id
    `);
    if (!this.enabled) return undefined;

    const [claimed] = await db.execute<NotificationEmailClaim>(sql`
      WITH next AS (
        SELECT id FROM outbox_events WHERE event_type = ${EVENT_TYPE}
          AND created_at > NOW() - ${lifetimeHours} * INTERVAL '1 hour' AND retry_count < ${maxAttempts}
          AND status IN (${state.queued}, ${state.checking})
          AND (processed_at IS NULL OR processed_at <= NOW())
        ORDER BY created_at, id LIMIT 1 FOR UPDATE SKIP LOCKED
      )
      UPDATE outbox_events o SET status = ${state.checking}, retry_count = o.retry_count + 1,
        processed_at = NOW() + ${leaseSeconds} * INTERVAL '1 second'
      FROM next WHERE next.id = o.id
      RETURNING o.id, o.retry_count AS attempt, o.payload
    `);
    return claimed;
  }

  private fence(claim: NotificationEmailClaim, status: typeof state.checking | typeof state.sending) {
    return and(eq(outboxEvents.id, claim.id), eq(outboxEvents.eventType, EVENT_TYPE), eq(outboxEvents.status, status),
      eq(outboxEvents.retryCount, claim.attempt), sql`${outboxEvents.processedAt} > NOW()`);
  }

  async startSend(claim: NotificationEmailClaim): Promise<boolean> {
    const rows = await this.database.client.update(outboxEvents)
      .set({ status: state.sending, processedAt: sql`NOW() + ${leaseSeconds} * INTERVAL '1 second'` })
      .where(this.fence(claim, state.checking)).returning({ id: outboxEvents.id });
    return rows.length === 1;
  }

  async skip(claim: NotificationEmailClaim): Promise<void> {
    await this.database.client.update(outboxEvents)
      .set({ status: state.skipped, lastError: 'not_eligible', payload: {}, processedAt: sql`NOW()` })
      .where(this.fence(claim, state.checking));
  }

  async finish(claim: NotificationEmailClaim, result: SmtpDeliveryResult): Promise<void> {
    const retry = result.outcome === 'retry' && claim.attempt < maxAttempts;
    const finalState = result.outcome === 'retry' ? state.failed : state[result.outcome];
    const delaySeconds = 30 * 4 ** (claim.attempt - 1);
    await this.database.client.update(outboxEvents).set({
      status: retry ? state.queued : finalState,
      lastError: result.reason ?? null,
      payload: retry ? claim.payload : {},
      processedAt: retry ? sql`NOW() + ${delaySeconds} * INTERVAL '1 second'` : sql`NOW()`,
    }).where(this.fence(claim, state.sending));
  }

  async getStatus() {
    const [counts] = await this.database.client.execute<{
      queued: number; checking: number; sending: number; accepted: number; failed: number; skipped: number; unknown: number;
    }>(sql`
      SELECT COUNT(*) FILTER (WHERE status = ${state.queued})::int AS queued,
        COUNT(*) FILTER (WHERE status = ${state.checking})::int AS checking,
        COUNT(*) FILTER (WHERE status = ${state.sending})::int AS sending,
        COUNT(*) FILTER (WHERE status = ${state.accepted})::int AS accepted,
        COUNT(*) FILTER (WHERE status = ${state.failed})::int AS failed,
        COUNT(*) FILTER (WHERE status = ${state.skipped})::int AS skipped,
        COUNT(*) FILTER (WHERE status = ${state.unknown})::int AS unknown
      FROM outbox_events WHERE event_type = ${EVENT_TYPE}
        AND status IN (${sql.join(Object.values(state).map(value => sql`${value}`), sql`, `)})
        AND created_at > NOW() - ${lifetimeHours} * INTERVAL '1 hour'
    `);
    return { enabled: this.enabled, ...counts! };
  }
}
