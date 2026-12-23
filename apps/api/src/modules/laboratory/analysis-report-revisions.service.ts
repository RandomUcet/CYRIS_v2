import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { and, desc, eq, inArray, sql } from 'drizzle-orm';
import {
  analysisReportReceipts,
  analysisReportRevisions,
  events,
  forensicAnalyses,
  labAnalyses,
  resources,
  users,
} from '@cyris/db';
import { generateId, Permissions } from '@cyris/shared';
import type {
  AcknowledgeAnalysisReceiptRequest,
  AcknowledgeAnalysisReceiptResponse,
  AnalysisReceiptState,
  AnalysisReportRevisionSummary,
  AnalysisReportType,
  AnalysisSourceCaseLink,
} from '@cyris/contracts';
import type { AuthenticatedUser } from '../auth/session.service.js';
import { DatabaseService } from '../database/database.service.js';
import { ResourceAccessService } from '../resources/resource-access.service.js';
import { AuditService } from '../audit/audit.service.js';
import { ActivityService } from '../resources/activity.service.js';
import { assertServiceOperation } from '../disruptions/disruption-policy.js';

type Tx = Parameters<Parameters<DatabaseService['client']['transaction']>[0]>[0];
type RevisionRow = typeof analysisReportRevisions.$inferSelect;
type ReceiptRow = typeof analysisReportReceipts.$inferSelect;

export interface AnalysisRevisionPayload {
  receiptState: AnalysisReceiptState;
  currentRevision: AnalysisReportRevisionSummary | null;
  selectedRevision: AnalysisReportRevisionSummary | null;
  revisions: AnalysisReportRevisionSummary[];
  canAcknowledgeReceipt: boolean;
  canRevokeApproval: boolean;
  requesterUnavailable: boolean;
  sourceCases: AnalysisSourceCaseLink[];
}

@Injectable()
export class AnalysisReportRevisionsService {
  constructor(
    private readonly databaseService: DatabaseService,
    private readonly resourceAccessService: ResourceAccessService,
    private readonly auditService: AuditService,
    private readonly activityService: ActivityService,
  ) {}

  private get db() {
    return this.databaseService.client;
  }

  async createApprovedRevision(
    tx: Tx,
    params: {
      eventId: string;
      analysisType: AnalysisReportType;
      analysisId: string;
      approvedByUserId: string;
      approvedAt: Date;
      snapshot: Record<string, unknown>;
    },
  ): Promise<RevisionRow> {
    // Supersede any existing ACTIVE revision for this analysis.
    await tx
      .update(analysisReportRevisions)
      .set({ status: 'SUPERSEDED' })
      .where(
        and(
          eq(analysisReportRevisions.analysisType, params.analysisType),
          eq(analysisReportRevisions.analysisId, params.analysisId),
          eq(analysisReportRevisions.status, 'ACTIVE'),
        ),
      );

    const [maxRow] = await tx
      .select({
        maxRev: sql<number>`COALESCE(MAX(${analysisReportRevisions.revisionNumber}), 0)::int`,
      })
      .from(analysisReportRevisions)
      .where(
        and(
          eq(analysisReportRevisions.analysisType, params.analysisType),
          eq(analysisReportRevisions.analysisId, params.analysisId),
        ),
      );

    const nextNumber = (maxRow?.maxRev ?? 0) + 1;
    const [created] = await tx
      .insert(analysisReportRevisions)
      .values({
        id: generateId(),
        eventId: params.eventId,
        analysisType: params.analysisType,
        analysisId: params.analysisId,
        revisionNumber: nextNumber,
        status: 'ACTIVE',
        approvedByUserId: params.approvedByUserId,
        approvedAt: params.approvedAt,
        snapshot: params.snapshot,
        legacyUntracked: false,
      })
      .returning();

    return created!;
  }

  async revokeActiveRevision(
    tx: Tx,
    params: {
      eventId: string;
      analysisType: AnalysisReportType;
      analysisId: string;
      revokedByUserId: string;
      revokedAt: Date;
      reason: string;
    },
  ): Promise<RevisionRow | null> {
    const [revoked] = await tx
      .update(analysisReportRevisions)
      .set({
        status: 'REVOKED',
        revokedByUserId: params.revokedByUserId,
        revokedAt: params.revokedAt,
        revocationReason: params.reason,
      })
      .where(
        and(
          eq(analysisReportRevisions.eventId, params.eventId),
          eq(analysisReportRevisions.analysisType, params.analysisType),
          eq(analysisReportRevisions.analysisId, params.analysisId),
          eq(analysisReportRevisions.status, 'ACTIVE'),
        ),
      )
      .returning();

    return revoked ?? null;
  }

  async getActiveRevisionForLink(
    tx: Tx,
    eventId: string,
    analysisType: AnalysisReportType,
    analysisId: string,
  ): Promise<RevisionRow | null> {
    const [row] = await tx
      .select()
      .from(analysisReportRevisions)
      .where(
        and(
          eq(analysisReportRevisions.eventId, eventId),
          eq(analysisReportRevisions.analysisType, analysisType),
          eq(analysisReportRevisions.analysisId, analysisId),
          eq(analysisReportRevisions.status, 'ACTIVE'),
        ),
      )
      .limit(1);
    return row ?? null;
  }

  async acknowledgeReceipt(
    eventId: string,
    analysisType: AnalysisReportType,
    analysisId: string,
    input: AcknowledgeAnalysisReceiptRequest,
    user: AuthenticatedUser,
  ): Promise<AcknowledgeAnalysisReceiptResponse> {
    const readPerm = analysisType === 'lab_analysis' ? Permissions.LAB_READ : Permissions.FORENSICS_READ;
    const moduleKey = analysisType === 'lab_analysis' ? 'lab' : 'forensics';

    // Pre-check read authorization outside transaction for fast 404/403.
    await this.resourceAccessService.assertCanAccessResource(user, analysisId, readPerm);

    return this.db.transaction(async (tx) => {
      await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${`receipt:${eventId}:${analysisType}:${analysisId}`}))`);

      // Lock operation status to prevent writes on CLOSED/ARCHIVED operations.
      const [ev] = await tx
        .select({ status: events.status })
        .from(events)
        .where(eq(events.id, eventId))
        .for('update')
        .limit(1);
      if (!ev) throw new NotFoundException('Operation not found');
      if (['CLOSED', 'ARCHIVED'].includes(ev.status)) {
        throw new ConflictException('Operation is read-only');
      }

      // Check active operational holds & disruptions.
      const impacts = await this.resourceAccessService.getModuleImpacts(eventId, user);
      assertServiceOperation(impacts.get(moduleKey), 'write');

      // Lock analysis row and re-verify read access inside TX.
      let status: string;
      let requestedByUserId: string | null;
      let analysisNumber: string;
      let visibility: string;

      if (analysisType === 'lab_analysis') {
        const [row] = await tx
          .select({
            status: labAnalyses.status,
            requestedByUserId: labAnalyses.requestedByUserId,
            analysisNumber: labAnalyses.analysisNumber,
            visibility: resources.visibility,
          })
          .from(labAnalyses)
          .innerJoin(resources, eq(resources.id, labAnalyses.id))
          .where(and(eq(labAnalyses.id, analysisId), eq(resources.eventId, eventId)))
          .for('update')
          .limit(1);
        if (!row) throw new NotFoundException('Laboratory analysis not found');
        status = row.status;
        requestedByUserId = row.requestedByUserId;
        analysisNumber = row.analysisNumber;
        visibility = row.visibility;
      } else {
        const [row] = await tx
          .select({
            status: forensicAnalyses.status,
            requestedByUserId: forensicAnalyses.requestedByUserId,
            analysisNumber: forensicAnalyses.analysisNumber,
            visibility: resources.visibility,
          })
          .from(forensicAnalyses)
          .innerJoin(resources, eq(resources.id, forensicAnalyses.id))
          .where(and(eq(forensicAnalyses.id, analysisId), eq(forensicAnalyses.eventId, eventId)))
          .for('update')
          .limit(1);
        if (!row) throw new NotFoundException('Forensic analysis not found');
        status = row.status;
        requestedByUserId = row.requestedByUserId;
        analysisNumber = row.analysisNumber;
        visibility = row.visibility;
      }

      await this.resourceAccessService.assertCanAccessResource(user, analysisId, readPerm, tx);

      // Strict requester identity: team membership alone NEVER permits confirming receipt.
      if (!requestedByUserId || user.id !== requestedByUserId) {
        throw new ForbiddenException('Only the original requester can confirm receipt of this result');
      }

      if (status !== 'APPROVED') {
        throw new ConflictException({
          code: 'REVISION_CHANGED',
          message: 'This analysis is no longer in APPROVED status; reload to view the current state.',
          currentRevisionId: null,
          currentStatus: status,
        });
      }

      const [activeRevision] = await tx
        .select()
        .from(analysisReportRevisions)
        .where(
          and(
            eq(analysisReportRevisions.eventId, eventId),
            eq(analysisReportRevisions.analysisType, analysisType),
            eq(analysisReportRevisions.analysisId, analysisId),
            eq(analysisReportRevisions.status, 'ACTIVE'),
          ),
        )
        .for('update')
        .limit(1);

      if (!activeRevision) {
        throw new ConflictException({
          code: 'REVISION_CHANGED',
          message: 'No active approved revision exists for this analysis; reload to view the current state.',
          currentRevisionId: null,
          currentStatus: status,
        });
      }

      if (activeRevision.legacyUntracked) {
        throw new BadRequestException('Legacy pre-tracking reports cannot be retroactively confirmed');
      }

      if (activeRevision.id !== input.expectedRevisionId) {
        throw new ConflictException({
          code: 'REVISION_CHANGED',
          message: 'A newer approved revision is available; reload the page before confirming receipt.',
          currentRevisionId: activeRevision.id,
          currentRevisionNumber: activeRevision.revisionNumber,
          currentStatus: status,
        });
      }

      const [inserted] = await tx
        .insert(analysisReportReceipts)
        .values({
          id: generateId(),
          eventId,
          revisionId: activeRevision.id,
          analysisType,
          analysisId,
          acknowledgedByUserId: user.id,
          note: input.note?.trim() || null,
        })
        .onConflictDoNothing({ target: analysisReportReceipts.revisionId })
        .returning();

      let receiptRow: ReceiptRow | undefined = inserted;
      const alreadyAcknowledged = !inserted;

      if (!receiptRow) {
        const [existing] = await tx
          .select()
          .from(analysisReportReceipts)
          .where(eq(analysisReportReceipts.revisionId, activeRevision.id))
          .limit(1);
        if (!existing) {
          throw new ConflictException('Could not confirm receipt due to concurrent modification');
        }
        receiptRow = existing;
      } else {
        const category = analysisType === 'lab_analysis' ? 'laboratory' : 'forensics';
        const action = analysisType === 'lab_analysis' ? 'lab.result.acknowledged' : 'forensics.result.acknowledged';
        await this.auditService.record({
          action,
          category,
          eventId,
          resourceType: analysisType,
          resourceId: analysisId,
          actorUserId: user.id,
          metadata: {
            analysisNumber,
            revisionId: activeRevision.id,
            revisionNumber: activeRevision.revisionNumber,
            receiptId: receiptRow.id,
          },
          txClient: tx,
        });
        await this.activityService.recordActivity(
          {
            eventId,
            resourceId: analysisId,
            activityType: action,
            actorUserId: user.id,
            title: `${analysisNumber} receipt confirmed (v${activeRevision.revisionNumber})`,
            visibility: visibility as any,
            metadata: {
              revisionId: activeRevision.id,
              revisionNumber: activeRevision.revisionNumber,
              receiptId: receiptRow.id,
            },
          },
          tx,
        );
      }

      const [actor] = await tx
        .select({ displayName: users.displayName, email: users.email })
        .from(users)
        .where(eq(users.id, receiptRow.acknowledgedByUserId))
        .limit(1);

      return {
        receipt: {
          id: receiptRow.id,
          revisionId: receiptRow.revisionId,
          acknowledgedByUserId: receiptRow.acknowledgedByUserId,
          acknowledgedByName: actor?.displayName || actor?.email || null,
          acknowledgedAt: receiptRow.acknowledgedAt.toISOString(),
          note: receiptRow.note ?? null,
        },
        revisionId: activeRevision.id,
        revisionNumber: activeRevision.revisionNumber,
        alreadyAcknowledged,
      };
    });
  }

  async getRevisionPayload(params: {
    eventId: string;
    analysisType: AnalysisReportType;
    analysisId: string;
    requestedByUserId: string | null;
    status: string;
    user: AuthenticatedUser;
    canSeeSpecialistDraft: boolean;
    canApprove: boolean;
    evidenceIds: string[];
    requestedRevisionId?: string;
  }): Promise<AnalysisRevisionPayload> {
    const {
      eventId,
      analysisType,
      analysisId,
      requestedByUserId,
      status,
      user,
      canSeeSpecialistDraft,
      canApprove,
      evidenceIds,
      requestedRevisionId,
    } = params;

    const revRows = await this.db
      .select()
      .from(analysisReportRevisions)
      .where(
        and(
          eq(analysisReportRevisions.eventId, eventId),
          eq(analysisReportRevisions.analysisType, analysisType),
          eq(analysisReportRevisions.analysisId, analysisId),
        ),
      )
      .orderBy(desc(analysisReportRevisions.revisionNumber));

    const receiptRows = revRows.length
      ? await this.db
          .select()
          .from(analysisReportReceipts)
          .where(inArray(analysisReportReceipts.revisionId, revRows.map((r) => r.id)))
      : [];
    const receiptByRev = new Map<string, ReceiptRow>(receiptRows.map((r) => [r.revisionId, r]));

    const userIds = new Set<string>();
    for (const rev of revRows) {
      if (rev.approvedByUserId) userIds.add(rev.approvedByUserId);
      if (rev.revokedByUserId) userIds.add(rev.revokedByUserId);
    }
    for (const rec of receiptRows) userIds.add(rec.acknowledgedByUserId);
    if (requestedByUserId && (canSeeSpecialistDraft || canApprove)) userIds.add(requestedByUserId);

    const userMap = new Map<string, { displayName: string; status: string; testExpiresAt: Date | null }>();
    if (userIds.size > 0) {
      const uRows = await this.db
        .select({
          id: users.id,
          displayName: users.displayName,
          status: users.status,
          testExpiresAt: users.testExpiresAt,
        })
        .from(users)
        .where(inArray(users.id, [...userIds]));
      for (const u of uRows) userMap.set(u.id, u);
    }

    const toSummary = (row: RevisionRow, includeSnapshot: boolean): AnalysisReportRevisionSummary => {
      const rec = receiptByRev.get(row.id);
      const isRevoked = row.status === 'REVOKED';
      const redactSnapshot = isRevoked && !canSeeSpecialistDraft;
      return {
        id: row.id,
        revisionNumber: row.revisionNumber,
        status: row.status as AnalysisReportRevisionSummary['status'],
        approvedAt: row.approvedAt.toISOString(),
        approvedByUserId: row.approvedByUserId,
        approvedByName: row.approvedByUserId ? userMap.get(row.approvedByUserId)?.displayName ?? null : null,
        revokedAt: row.revokedAt ? row.revokedAt.toISOString() : null,
        revokedByName: row.revokedByUserId ? userMap.get(row.revokedByUserId)?.displayName ?? null : null,
        revocationReason: row.revocationReason ?? null,
        legacyUntracked: row.legacyUntracked,
        receipt: rec
          ? {
              id: rec.id,
              revisionId: rec.revisionId,
              acknowledgedByUserId: rec.acknowledgedByUserId,
              acknowledgedByName: userMap.get(rec.acknowledgedByUserId)?.displayName ?? null,
              acknowledgedAt: rec.acknowledgedAt.toISOString(),
              note: rec.note ?? null,
            }
          : null,
        ...(includeSnapshot
          ? redactSnapshot
            ? { snapshot: null, snapshotRedacted: true }
            : { snapshot: (row.snapshot ?? {}) as Record<string, unknown>, snapshotRedacted: false }
          : {}),
      };
    };

    const activeRow = revRows.find((r) => r.status === 'ACTIVE') ?? null;
    const currentRevision = activeRow ? toSummary(activeRow, true) : null;
    const selectedRow = requestedRevisionId
      ? revRows.find((r) => r.id === requestedRevisionId) ?? null
      : activeRow;
    const selectedRevision = selectedRow ? toSummary(selectedRow, true) : null;
    const revisions = revRows.map((r) => toSummary(r, false));

    let receiptState: AnalysisReceiptState = 'NOT_APPROVED';
    if (status === 'APPROVED' && activeRow) {
      if (activeRow.legacyUntracked) {
        receiptState = 'LEGACY_UNTRACKED';
      } else if (receiptByRev.has(activeRow.id)) {
        receiptState = 'ACKNOWLEDGED';
      } else {
        receiptState = 'AWAITING_RECEIPT';
      }
    }

    const canAcknowledgeReceipt = Boolean(
      requestedByUserId && user.id === requestedByUserId && receiptState === 'AWAITING_RECEIPT',
    );
    const canRevokeApproval = Boolean(canApprove && status === 'APPROVED');

    // Only inform leads/specialists/approvers when the requester can no longer receive the result.
    let requesterUnavailable = false;
    if (receiptState === 'AWAITING_RECEIPT' && requestedByUserId && (canSeeSpecialistDraft || canApprove)) {
      const reqUser = userMap.get(requestedByUserId);
      const readPerm = analysisType === 'lab_analysis' ? Permissions.LAB_READ : Permissions.FORENSICS_READ;
      if (
        !reqUser ||
        reqUser.status !== 'ACTIVE' ||
        (reqUser.testExpiresAt && reqUser.testExpiresAt.getTime() <= Date.now())
      ) {
        requesterUnavailable = true;
      } else {
        const canReadNow = await this.resourceAccessService.canAccessResource(
          { id: requestedByUserId, email: '', displayName: reqUser.displayName, status: 'ACTIVE' },
          analysisId,
          readPerm,
        );
        requesterUnavailable = !canReadNow;
      }
    }

    // Resolve authorized linked investigation cases via evidence relationships.
    const sourceCases = await this.resolveAuthorizedSourceCases(eventId, evidenceIds, user);

    return {
      receiptState,
      currentRevision,
      selectedRevision,
      revisions,
      canAcknowledgeReceipt,
      canRevokeApproval,
      requesterUnavailable,
      sourceCases,
    };
  }

  private async resolveAuthorizedSourceCases(
    eventId: string,
    evidenceIds: string[],
    user: AuthenticatedUser,
  ): Promise<AnalysisSourceCaseLink[]> {
    if (evidenceIds.length === 0) return [];
    const relResult = await this.db.execute(sql`
      SELECT DISTINCT
        ic.id,
        ic.case_number AS "caseNumber",
        ic.title,
        ev.id AS "evidenceId",
        ev.evidence_number AS "evidenceNumber"
      FROM resource_relationships rr
      INNER JOIN cases ic ON (ic.id = rr.source_resource_id OR ic.id = rr.target_resource_id)
      INNER JOIN resources rc ON rc.id = ic.id AND rc.event_id = ${eventId} AND rc.visibility <> 'SCENARIO'
      INNER JOIN evidence ev ON (ev.id = rr.source_resource_id OR ev.id = rr.target_resource_id)
      WHERE rr.event_id = ${eventId}
        AND ev.id IN (${sql.join(evidenceIds.map((id) => sql`${id}::uuid`), sql`, `)})
        AND ic.id <> ev.id
    `);
    const candidates = (Array.isArray(relResult) ? relResult : (relResult as any).rows ?? []) as Array<{
      id: string;
      caseNumber: string;
      title: string;
      evidenceId: string;
      evidenceNumber: string;
    }>;
    if (candidates.length === 0) return [];
    const caseIds = [...new Set(candidates.map((c) => c.id))];
    const allowed = await this.resourceAccessService.filterAccessibleResourceIds(
      user,
      eventId,
      caseIds,
      Permissions.CASE_READ,
    );
    const seen = new Set<string>();
    const result: AnalysisSourceCaseLink[] = [];
    for (const c of candidates) {
      if (!allowed.has(c.id)) continue;
      const key = `${c.id}:${c.evidenceId}`;
      if (seen.has(key)) continue;
      seen.add(key);
      result.push({
        id: c.id,
        caseNumber: c.caseNumber,
        title: c.title,
        evidenceId: c.evidenceId,
        evidenceNumber: c.evidenceNumber,
      });
    }
    return result;
  }

  /** Batch helper for My Work & Case Detail — avoids N+1 queries. */
  async getLatestRevisionsBatch(
    eventId: string,
    analysisType: AnalysisReportType,
    analysisIds: string[],
  ): Promise<
    Map<
      string,
      {
        revisionId: string;
        revisionNumber: number;
        status: string;
        approvedAt: string;
        legacyUntracked: boolean;
        acknowledgedAt: string | null;
        acknowledgedByName: string | null;
        receiptStatus: 'AWAITING_RECEIPT' | 'ACKNOWLEDGED' | 'LEGACY_UNTRACKED';
      }
    >
  > {
    const map = new Map();
    if (analysisIds.length === 0) return map;
    const revRows = await this.db
      .select({
        id: analysisReportRevisions.id,
        analysisId: analysisReportRevisions.analysisId,
        revisionNumber: analysisReportRevisions.revisionNumber,
        status: analysisReportRevisions.status,
        approvedAt: analysisReportRevisions.approvedAt,
        legacyUntracked: analysisReportRevisions.legacyUntracked,
        receiptId: analysisReportReceipts.id,
        acknowledgedAt: analysisReportReceipts.acknowledgedAt,
        acknowledgedByName: users.displayName,
      })
      .from(analysisReportRevisions)
      .leftJoin(analysisReportReceipts, eq(analysisReportReceipts.revisionId, analysisReportRevisions.id))
      .leftJoin(users, eq(users.id, analysisReportReceipts.acknowledgedByUserId))
      .where(
        and(
          eq(analysisReportRevisions.eventId, eventId),
          eq(analysisReportRevisions.analysisType, analysisType),
          eq(analysisReportRevisions.status, 'ACTIVE'),
          inArray(analysisReportRevisions.analysisId, analysisIds),
        ),
      );
    for (const r of revRows) {
      map.set(r.analysisId, {
        revisionId: r.id,
        revisionNumber: r.revisionNumber,
        status: r.status,
        approvedAt: r.approvedAt.toISOString(),
        legacyUntracked: r.legacyUntracked,
        acknowledgedAt: r.acknowledgedAt ? r.acknowledgedAt.toISOString() : null,
        acknowledgedByName: r.acknowledgedByName ?? null,
        receiptStatus: r.legacyUntracked
          ? 'LEGACY_UNTRACKED'
          : r.receiptId
            ? 'ACKNOWLEDGED'
            : 'AWAITING_RECEIPT',
      });
    }
    return map;
  }

  /** Batch helper to find the first authorized investigation case per analysis via linked evidence. */
  async getSourceCasesForAnalysesBatch(
    eventId: string,
    analysisType: AnalysisReportType,
    analysisIds: string[],
    user: AuthenticatedUser,
  ): Promise<Map<string, { id: string; caseNumber: string; title: string }>> {
    const result = new Map<string, { id: string; caseNumber: string; title: string }>();
    if (analysisIds.length === 0) return result;
    const linkTable =
      analysisType === 'lab_analysis' ? sql`lab_analysis_evidence` : sql`forensic_analysis_evidence`;
    const rows = await this.db.execute(sql`
      SELECT DISTINCT
        lt.analysis_id AS "analysisId",
        ic.id AS "caseId",
        ic.case_number AS "caseNumber",
        ic.title AS "caseTitle"
      FROM ${linkTable} lt
      INNER JOIN resource_relationships rr
        ON rr.event_id = ${eventId}
       AND (rr.source_resource_id = lt.evidence_id OR rr.target_resource_id = lt.evidence_id)
      INNER JOIN cases ic
        ON (ic.id = rr.source_resource_id OR ic.id = rr.target_resource_id)
       AND ic.id <> lt.evidence_id
      INNER JOIN resources rc
        ON rc.id = ic.id AND rc.event_id = ${eventId} AND rc.visibility <> 'SCENARIO'
      WHERE lt.analysis_id IN (${sql.join(analysisIds.map((id) => sql`${id}::uuid`), sql`, `)})
    `);
    const list = (Array.isArray(rows) ? rows : (rows as any).rows ?? []) as Array<{
      analysisId: string;
      caseId: string;
      caseNumber: string;
      caseTitle: string;
    }>;
    if (list.length === 0) return result;
    const allowed = await this.resourceAccessService.filterAccessibleResourceIds(
      user,
      eventId,
      [...new Set(list.map((r) => r.caseId))],
      Permissions.CASE_READ,
    );
    for (const r of list) {
      if (!allowed.has(r.caseId) || result.has(r.analysisId)) continue;
      result.set(r.analysisId, { id: r.caseId, caseNumber: r.caseNumber, title: r.caseTitle });
    }
    return result;
  }
}
