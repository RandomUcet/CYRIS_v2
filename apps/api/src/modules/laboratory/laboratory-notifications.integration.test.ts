import 'reflect-metadata';
import assert from 'node:assert/strict';
import test from 'node:test';
import { and, eq } from 'drizzle-orm';
import {
  auditEvents,
  closeDatabaseConnection,
  events,
  getDbClient,
  labAnalyses,
  analysisReportRevisions,
  analysisReportReceipts,
  notifications,
  resources,
  users,
} from '@cyris/db';
import { generateId } from '@cyris/shared';
import { ConflictException, ForbiddenException } from '@nestjs/common';
import { DatabaseService } from '../database/database.service.js';
import { LaboratoryService } from './laboratory.service.js';
import { AnalysisReportRevisionsService } from './analysis-report-revisions.service.js';
import { AuditService } from '../audit/audit.service.js';
import { ActivityService } from '../resources/activity.service.js';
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

skipWithoutVerifiedDatabase(
  'analysis report revisions enforce strict requester identity, concurrent single receipt, 409 stale revision, revoke+reapprove and legacy untracked state',
  async () => {
    const db = getDbClient({ url: requireVerifiedIsolatedDatabase()!, max: 5 });
    const eventId = generateId();
    const requesterId = generateId();
    const teammateId = generateId();
    const approverId = generateId();
    const analysisId = generateId();
    const legacyId = generateId();
    const now = new Date();

    const database = { client: db } as unknown as DatabaseService;
    const access = {
      getModuleImpacts: async () => new Map(),
      assertCanAccessResource: async () => undefined,
      canAccessResource: async () => true,
      filterAccessibleResourceIds: async (_u: unknown, _e: unknown, ids: string[]) => new Set(ids),
    };
    const audit = new AuditService(database);
    const activity = new ActivityService(database, {} as any, access as any);
    const revisions = new AnalysisReportRevisionsService(database, access as any, audit, activity);
    const actor = (id: string) => ({ id, email: `${id}@exercise.test`, displayName: id, status: 'ACTIVE' as const });

    try {
      await db.insert(events).values({ id: eventId, slug: `rev-${eventId}`, name: 'Revision receipt test' });
      await db.insert(users).values([
        { id: requesterId, email: `${requesterId}@exercise.test`, displayName: 'Requester' },
        { id: teammateId, email: `${teammateId}@exercise.test`, displayName: 'Teammate' },
        { id: approverId, email: `${approverId}@exercise.test`, displayName: 'Approver' },
      ]);
      await db.insert(resources).values([
        { id: analysisId, eventId, resourceType: 'lab_analysis', ownerUserId: requesterId },
        { id: legacyId, eventId, resourceType: 'lab_analysis', ownerUserId: requesterId },
      ]);
      await db.insert(labAnalyses).values([
        { id: analysisId, analysisNumber: 'LAB-REV-1', status: 'APPROVED', requestedByUserId: requesterId, analysisType: 'Chem', conclusion: 'v1 conclusion', approvedAt: now, updatedAt: now },
        { id: legacyId, analysisNumber: 'LAB-LEG-1', status: 'APPROVED', requestedByUserId: requesterId, analysisType: 'Chem', conclusion: 'legacy', approvedAt: now, updatedAt: now },
      ]);

      // Create v1 approved revision and legacy untracked revision
      const rev1 = await db.transaction((tx) =>
        revisions.createApprovedRevision(tx, {
          eventId, analysisType: 'lab_analysis', analysisId, approvedByUserId: approverId, approvedAt: now,
          snapshot: { analysisNumber: 'LAB-REV-1', conclusion: 'v1 conclusion' },
        }),
      );
      const [legacyRev] = await db.insert(analysisReportRevisions).values({
        id: generateId(), eventId, analysisType: 'lab_analysis', analysisId: legacyId, revisionNumber: 1,
        status: 'ACTIVE', approvedAt: now, snapshot: { analysisNumber: 'LAB-LEG-1', conclusion: 'legacy' }, legacyUntracked: true,
      }).returning();

      // Teammate (not requester) is forbidden from confirming receipt
      await assert.rejects(
        revisions.acknowledgeReceipt(eventId, 'lab_analysis', analysisId, { expectedRevisionId: rev1.id }, actor(teammateId)),
        ForbiddenException,
      );

      // Legacy untracked report exposes LEGACY_UNTRACKED and rejects retroactive confirmation
      const legacyPayload = await revisions.getRevisionPayload({
        eventId, analysisType: 'lab_analysis', analysisId: legacyId, requestedByUserId: requesterId,
        status: 'APPROVED', user: actor(requesterId), canSeeSpecialistDraft: false, canApprove: false, evidenceIds: [],
      });
      assert.equal(legacyPayload.receiptState, 'LEGACY_UNTRACKED');
      assert.equal(legacyPayload.canAcknowledgeReceipt, false);

      // Concurrent double-click receipt confirmation creates EXACTLY 1 row and 1 audit event
      const [first, second] = await Promise.all([
        revisions.acknowledgeReceipt(eventId, 'lab_analysis', analysisId, { expectedRevisionId: rev1.id }, actor(requesterId)),
        revisions.acknowledgeReceipt(eventId, 'lab_analysis', analysisId, { expectedRevisionId: rev1.id }, actor(requesterId)),
      ]);
      assert.equal(first.receipt.id, second.receipt.id);
      assert.equal([first.alreadyAcknowledged, second.alreadyAcknowledged].filter((v) => !v).length, 1);
      const receiptRows = await db.select().from(analysisReportReceipts).where(eq(analysisReportReceipts.revisionId, rev1.id));
      assert.equal(receiptRows.length, 1);

      // Revoke v1 & re-approve v2: v1 stays in history as REVOKED, requester content redacted, stale ack rejected with 409
      await db.transaction(async (tx) => {
        const revoked = await revisions.revokeActiveRevision(tx, {
          eventId, analysisType: 'lab_analysis', analysisId, revokedByUserId: approverId, revokedAt: new Date(), reason: 'Correction required',
        });
        assert.equal(revoked?.id, rev1.id);
      });
      const revokedView = await revisions.getRevisionPayload({
        eventId, analysisType: 'lab_analysis', analysisId, requestedByUserId: requesterId,
        status: 'IN_PROGRESS', user: actor(requesterId), canSeeSpecialistDraft: false, canApprove: false,
        evidenceIds: [], requestedRevisionId: rev1.id,
      });
      assert.equal(revokedView.selectedRevision?.status, 'REVOKED');
      assert.equal(revokedView.selectedRevision?.snapshotRedacted, true);
      assert.equal(revokedView.selectedRevision?.snapshot, null);

      const rev2 = await db.transaction((tx) =>
        revisions.createApprovedRevision(tx, {
          eventId, analysisType: 'lab_analysis', analysisId, approvedByUserId: approverId, approvedAt: new Date(),
          snapshot: { analysisNumber: 'LAB-REV-1', conclusion: 'v2 corrected conclusion' },
        }),
      );
      assert.equal(rev2.revisionNumber, 2);
      await assert.rejects(
        revisions.acknowledgeReceipt(eventId, 'lab_analysis', analysisId, { expectedRevisionId: rev1.id }, actor(requesterId)),
        ConflictException,
      );
      const v2Payload = await revisions.getRevisionPayload({
        eventId, analysisType: 'lab_analysis', analysisId, requestedByUserId: requesterId,
        status: 'APPROVED', user: actor(requesterId), canSeeSpecialistDraft: false, canApprove: false, evidenceIds: [],
      });
      assert.equal(v2Payload.receiptState, 'AWAITING_RECEIPT');
      assert.equal(v2Payload.currentRevision?.id, rev2.id);
      assert.equal(v2Payload.revisions.length, 2);

      // Clean up rows respecting immutable audit_events
      assert.ok(legacyRev);
      const ackAudits = await db.select().from(auditEvents).where(and(eq(auditEvents.eventId, eventId), eq(auditEvents.action, 'lab.result.acknowledged')));
      assert.equal(ackAudits.length, 1);
    } finally {
      await db.delete(events).where(eq(events.id, eventId)).catch(() => undefined);
      await db.delete(users).where(eq(users.id, requesterId)).catch(() => undefined);
      await db.delete(users).where(eq(users.id, teammateId)).catch(() => undefined);
      await db.delete(users).where(eq(users.id, approverId)).catch(() => undefined);
      await closeDatabaseConnection();
    }
  }
);
