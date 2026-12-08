import 'reflect-metadata';
import assert from 'node:assert/strict';
import { createServer, type Socket } from 'node:net';
import test, { type TestContext } from 'node:test';
import { and, eq, sql } from 'drizzle-orm';
import { closeDatabaseConnection, eventMemberships, events, getDbClient, notifications, outboxEvents, userPreferences, users } from '@cyris/db';
import { generateId } from '@cyris/shared';
import { AuthorizationService } from '../modules/authorization/authorization.service.js';
import type { ConfigService } from '../modules/config/config.service.js';
import type { DatabaseService } from '../modules/database/database.service.js';
import { MailService } from '../modules/mail/mail.service.js';
import { NotificationEmailDrainService } from '../modules/notifications/notification-email-drain.service.js';
import { NotificationEmailOutboxService } from '../modules/notifications/notification-email-outbox.service.js';
import { NotificationsService } from '../modules/notifications/notifications.service.js';
import { EmailNotificationProvider } from '../modules/notifications/providers/email-notification.provider.js';
import { InAppNotificationProvider } from '../modules/notifications/providers/in-app-notification.provider.js';
import { PreferencesService } from '../modules/preferences/preferences.service.js';
import { requireVerifiedIsolatedDatabase } from './isolated-postgres-harness.js';

async function capture(t: TestContext) {
  const messages: string[] = [];
  const sockets = new Set<Socket>();
  let refuseNext = false;
  let dropReply = false;
  const server = createServer(socket => {
    sockets.add(socket);
    socket.on('close', () => sockets.delete(socket));
    socket.on('error', () => socket.destroy());
    socket.setEncoding('utf8');
    socket.write('220 isolated-capture.example.invalid\r\n');
    let buffer = '';
    let message: string[] | undefined;
    socket.on('data', chunk => {
      buffer += chunk;
      let end: number;
      while ((end = buffer.indexOf('\r\n')) >= 0) {
        const line = buffer.slice(0, end);
        buffer = buffer.slice(end + 2);
        if (message) {
          if (line !== '.') { message.push(line); continue; }
          messages.push(message.join('\r\n'));
          message = undefined;
          if (dropReply) { dropReply = false; socket.destroy(); return; }
          socket.write('250 fixture accepted\r\n');
        } else if (line === 'DATA') {
          message = [];
          socket.write('354 continue\r\n');
        } else if (line.startsWith('RCPT TO:') && refuseNext) {
          refuseNext = false;
          socket.write('450 fixture try later\r\n');
        } else if (line === 'QUIT') socket.end('221 bye\r\n');
        else socket.write('250 fixture ok\r\n');
      }
    });
  });
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  t.after(() => {
    for (const socket of sockets) socket.destroy();
    return new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
  });
  const address = server.address();
  assert.ok(address && typeof address !== 'string');
  return { port: address.port, messages,
    refuseNextRecipient: () => { refuseNext = true; },
    dropNextFinalReply: () => { dropReply = true; },
  };
}

const databaseUrl = requireVerifiedIsolatedDatabase();
test('notification email persists and retries only delivery attempts the relay did not accept', {
  skip: databaseUrl ? false : 'Requires an explicitly isolated local CYRIS_TEST_DATABASE_URL',
}, async t => {
  const db = getDbClient({ url: databaseUrl!, max: 10 });
  const database = { client: db } as DatabaseService;
  const smtp = await capture(t);
  const config = { values: {
    SMTP_MODE: 'capture', SMTP_NOTIFICATIONS_ENABLED: true, SMTP_HOST: '127.0.0.1', SMTP_PORT: smtp.port,
    SMTP_FROM: 'test-sender@example.invalid', SMTP_FROM_NAME: 'CYRIS', CYRIS_MASTER_KEY: 'disposable-test-key-only',
    PUBLIC_WEB_URL: 'http://cyris-fixture.example.invalid',
  } } as ConfigService;
  const outbox = new NotificationEmailOutboxService(database, config);
  const preferences = new PreferencesService(database);
  const inApp = new InAppNotificationProvider(database);
  const inbox = new NotificationsService(database, preferences, inApp, outbox, new AuthorizationService(database));
  const provider = new EmailNotificationProvider(new MailService(config), config);
  const first = new NotificationEmailDrainService(outbox, inbox, provider);
  const second = new NotificationEmailDrainService(outbox, inbox, provider);
  const eventId = generateId(), userId = generateId(), membershipId = generateId(), foreign = generateId();
  const address = 'operator-' + userId + '@example.invalid';
  const queued = new Set<string>();
  const queueFilter = and(eq(outboxEvents.eventType, 'notification.email'), sql`${outboxEvents.payload}->>'userId' = ${userId}`);
  const emit = async (label: string, noticeEvent = eventId) => {
    const sourceEventId = userId + ':' + label;
    await inbox.emit({ userId, eventId: noticeEvent, type: 'FIXTURE', templateKey: 'fixture.notice', sourceEventId,
      templateParams: { title: 'fixture confidential subject' }, actionUrl: '/fixture-confidential-record' });
    const [row] = await db.select().from(outboxEvents).where(and(queueFilter, sql`${outboxEvents.payload}->>'sourceEventId' = ${sourceEventId}`));
    if (row) queued.add(row.id);
    return row;
  };
  const statusOf = async (id: string) => {
    const [row] = await db.select().from(outboxEvents).where(eq(outboxEvents.id, id));
    assert.ok(row);
    return row;
  };
  const expireLease = (id: string) => db.update(outboxEvents).set({ processedAt: sql`NOW() - INTERVAL '1 second'` }).where(eq(outboxEvents.id, id));

  try {
    await db.insert(events).values([{ id: eventId, slug: eventId, name: 'Mail fixture', status: 'ACTIVE' },
      { id: foreign, slug: foreign, name: 'Other mail fixture', status: 'ACTIVE' }]);
    await db.insert(users).values({ id: userId, email: address, displayName: 'Mail fixture' });
    await db.insert(eventMemberships).values({ id: membershipId, eventId, userId });
    await db.insert(userPreferences).values({ userId, locale: 'en', notificationChannels: { inApp: false, email: true } });

    const abort = new Error('Abort synthetic notification transaction');
    await assert.rejects(db.transaction(async tx => {
      await inbox.emit({ userId, eventId, type: 'FIXTURE', templateKey: 'fixture.notice', sourceEventId: 'rollback:' + userId }, tx);
      throw abort;
    }), error => error === abort);
    assert.equal((await db.select().from(outboxEvents).where(queueFilter)).length, 0);

    const [duplicate, original] = await Promise.all([emit('dedup'), emit('dedup')]);
    assert.ok(original && duplicate);
    assert.equal(duplicate.id, original.id);
    assert.ok(!JSON.stringify(original.payload).includes(address));
    assert.ok(!JSON.stringify(original.payload).includes('confidential'));
    assert.equal((await db.select().from(notifications).where(eq(notifications.userId, userId))).length, 0);
    await Promise.all([first.drain(), second.drain()]);
    assert.equal((await statusOf(original.id)).status, 'MAIL_ACCEPTED');
    assert.deepEqual((await statusOf(original.id)).payload, {});
    assert.equal(smtp.messages.length, 1);
    assert.ok(!smtp.messages[0]?.includes('confidential'));
    await emit('dedup');
    await second.drain();
    assert.equal(smtp.messages.length, 1);

    const revoked = await emit('removed');
    assert.ok(revoked);
    await db.update(eventMemberships).set({ status: 'INACTIVE' }).where(eq(eventMemberships.id, membershipId));
    await first.drain();
    assert.equal((await statusOf(revoked.id)).status, 'MAIL_SKIPPED');
    await db.update(eventMemberships).set({ status: 'ACTIVE' }).where(eq(eventMemberships.id, membershipId));
    const wrongEvent = await emit('foreign', foreign);
    assert.ok(wrongEvent);
    await first.drain();
    assert.equal((await statusOf(wrongEvent.id)).status, 'MAIL_SKIPPED');
    const optedOut = await emit('optout');
    assert.ok(optedOut);
    await preferences.updateUserPreferences(userId, { notificationChannels: { email: false } });
    await first.drain();
    assert.equal((await statusOf(optedOut.id)).status, 'MAIL_SKIPPED');
    await preferences.updateUserPreferences(userId, { notificationChannels: { email: true } });
    const changedAddress = await emit('change-address');
    assert.ok(changedAddress);
    await db.update(users).set({ email: 'new-' + address }).where(eq(users.id, userId));
    await second.drain();
    assert.equal((await statusOf(changedAddress.id)).status, 'MAIL_SKIPPED');
    assert.equal(smtp.messages.length, 1);

    const retry = await emit('smtp-450');
    assert.ok(retry);
    smtp.refuseNextRecipient();
    await first.drain();
    const waiting = await statusOf(retry.id);
    assert.equal(waiting.status, 'MAIL_QUEUED');
    assert.equal(waiting.retryCount, 1);
    assert.ok(waiting.processedAt && waiting.processedAt.getTime() > Date.now());
    await second.drain();
    assert.equal(smtp.messages.length, 1);
    await expireLease(retry.id);
    await Promise.all([first.drain(), second.drain()]);
    assert.equal((await statusOf(retry.id)).status, 'MAIL_ACCEPTED');
    assert.equal((await statusOf(retry.id)).retryCount, 2);
    assert.equal(smtp.messages.length, 2);

    const ambiguous = await emit('lost-final-reply');
    assert.ok(ambiguous);
    smtp.dropNextFinalReply();
    await first.drain();
    assert.equal((await statusOf(ambiguous.id)).status, 'MAIL_UNKNOWN');
    await expireLease(ambiguous.id);
    await second.drain();
    assert.equal(smtp.messages.length, 3);

    const abandoned = await emit('abandoned');
    assert.ok(abandoned);
    const lostCheck = await outbox.claim();
    assert.equal(lostCheck?.id, abandoned.id);
    await expireLease(abandoned.id);
    const reclaimed = await outbox.claim();
    assert.equal(reclaimed?.id, abandoned.id);
    assert.ok(lostCheck && reclaimed);
    assert.equal(await outbox.startSend(lostCheck), false);
    assert.equal(await outbox.startSend(reclaimed), true);
    await expireLease(abandoned.id);
    await second.drain();
    assert.equal((await statusOf(abandoned.id)).status, 'MAIL_UNKNOWN');
    assert.equal(smtp.messages.length, 3);
    const aggregate = await outbox.getStatus();
    assert.ok(aggregate.accepted >= 2 && aggregate.unknown >= 2 && aggregate.skipped >= 4);
    assert.ok(!JSON.stringify(aggregate).includes(address));
  } finally {
    for (const id of queued) await db.delete(outboxEvents).where(eq(outboxEvents.id, id));
    await db.delete(events).where(eq(events.id, eventId));
    await db.delete(events).where(eq(events.id, foreign));
    await db.delete(users).where(eq(users.id, userId));
    await closeDatabaseConnection();
  }
});
