import 'reflect-metadata';
import assert from 'node:assert/strict';
import test from 'node:test';
import { and, eq } from 'drizzle-orm';
import {
  closeDatabaseConnection,
  events,
  getDbClient,
  labAnalyses,
  notifications,
  resources,
  users,
} from '@cyris/db';
import { generateId } from '@cyris/shared';
import { DatabaseService } from '../database/database.service.js';
import { LaboratoryService } from './laboratory.service.js';
import {
  requireVerifiedIsolatedDatabase,
  skipWithoutVerifiedDatabase,
} from '../../regression/isolated-postgres-harness.js';

type TransactionClient = Parameters<Parameters<DatabaseService['client']['transaction']>[0]>[0];
type RequesterNotifier = {
  notifyRequester(
    tx: TransactionClient,
    eventId: string,
    row: typeof labAnalyses.$inferSelect
  ): Promise<void>;
};

skipWithoutVerifiedDatabase(
  'laboratory requester status notifications deduplicate replays but preserve later resource versions',
  async () => {
    const db = getDbClient({ url: requireVerifiedIsolatedDatabase()! });
    const rollback = new Error('ROLLBACK_LAB_NOTIFICATION_INTEGRATION');

    try {
      await db.transaction(async (tx) => {
        const eventId = generateId();
        const requesterId = generateId();
        const analysisId = generateId();
        const updatedAt = new Date('2026-12-01T18:00:00.000Z');
        await tx.insert(events).values({
          id: eventId,
          slug: `lab-notification-${eventId}`,
          name: 'Isolated laboratory notification exercise',
        });
        await tx.insert(users).values({
          id: requesterId,
          email: `${requesterId}@exercise.test`,
          displayName: 'Synthetic laboratory requester',
        });
        await tx.insert(resources).values({
          id: analysisId,
          eventId,
          resourceType: 'lab_analysis',
          ownerUserId: requesterId,
        });
        const [analysis] = await tx.insert(labAnalyses).values({
          id: analysisId,
          analysisNumber: 'LAB-TEST-1',
          status: 'APPROVED',
          requestedByUserId: requesterId,
          analysisType: 'Synthetic analysis',
          approvedAt: updatedAt,
          updatedAt,
        }).returning();
        assert.ok(analysis);

        const service = Object.create(LaboratoryService.prototype) as LaboratoryService;
        const notifier = service as unknown as RequesterNotifier;
        await notifier.notifyRequester(tx, eventId, analysis);
        await notifier.notifyRequester(tx, eventId, analysis);

        const firstVersion = await tx.select().from(notifications).where(and(
          eq(notifications.eventId, eventId),
          eq(notifications.userId, requesterId),
          eq(notifications.type, 'LAB_STATUS')
        ));
        assert.equal(firstVersion.length, 1);
        assert.equal(firstVersion[0]?.userId, requesterId);
        assert.equal(firstVersion[0]?.templateParams && (firstVersion[0].templateParams as { status: string }).status, 'APPROVED');

        await notifier.notifyRequester(tx, eventId, {
          ...analysis,
          updatedAt: new Date(updatedAt.getTime() + 1),
        });
        const laterVersion = await tx.select().from(notifications).where(and(
          eq(notifications.eventId, eventId),
          eq(notifications.userId, requesterId),
          eq(notifications.type, 'LAB_STATUS')
        ));
        assert.equal(laterVersion.length, 2);
        assert.notEqual(laterVersion[0]?.sourceEventId, laterVersion[1]?.sourceEventId);
        throw rollback;
      });
    } catch (error) {
      if (error !== rollback) throw error;
    } finally {
      await closeDatabaseConnection();
    }
  }
);
