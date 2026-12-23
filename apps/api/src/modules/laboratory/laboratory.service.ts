import { Injectable, NotFoundException, BadRequestException, ConflictException, ForbiddenException, Optional } from '@nestjs/common';
import { eq, desc, inArray, and, ne, sql, isNull, or, gt } from 'drizzle-orm';
import { DatabaseService } from '../database/database.service.js';
import { ResourceService } from '../resources/resource.service.js';
import { ResourceAccessService } from '../resources/resource-access.service.js';
import { IdentifierAllocatorService } from '../resources/identifier-allocator.service.js';
import { AuditService } from '../audit/audit.service.js';
import { ActivityService } from '../resources/activity.service.js';
import { SearchIndexerService } from '../search/search-indexer.service.js';
import { NotificationsService } from '../notifications/notifications.service.js';
import { AuthorizationService } from '../authorization/authorization.service.js';
import { ChecklistsService } from '../checklists/checklists.service.js';
import { AnalysisReportRevisionsService } from './analysis-report-revisions.service.js';
import type { AuthenticatedUser } from '../auth/session.service.js';
import {
  evidence,evidenceCustodyTransfers,evidenceCustodyDispatches,events,
  labAnalyses,
  labAnalysisEvidence,notifications,auditEvents,
  resources,
  organizationalUnits,
  unitCapabilities,
  eventMemberships,
  membershipUnitAssignments,
  resourceAssignments,
  users,
  previewTeamAccounts,
  MembershipStatus,
  UserStatus,
  type ResourceVisibilityValue,
  type LabAnalysisStatusValue,
} from '@cyris/db';
import { generateId, Permissions, type PermissionKey } from '@cyris/shared';
import type {
  CreateLabAnalysisRequest,
  UpdateLabAnalysisRequest,
  LabAnalysisResponse,
  LabAnalysisDetail,
  ReassignLabAnalysisRequest,
  CorrectLabAnalysisRequest,ConfirmLabSampleReceipt,
  AcknowledgeAnalysisReceiptRequest,
  RevokeAnalysisApprovalRequest,
} from '@cyris/contracts';
import {ConfirmLabSampleReceiptSchema,LabSampleReceiptSchema,createLabIntakeChecklistSnapshot} from '@cyris/contracts';
import { selectLowestWorkloadCandidate } from './laboratory-assignment.js';
import { assertServiceOperation } from '../disruptions/disruption-policy.js';
import { readModuleImpacts } from '../disruptions/read-module-impacts.js';

const VALID_TRANSITIONS: Record<LabAnalysisStatusValue, LabAnalysisStatusValue[]> = {
  REQUESTED: ['ACCEPTED', 'REJECTED', 'CANCELLED'],
  ACCEPTED: ['IN_PROGRESS', 'CANCELLED'],
  IN_PROGRESS: ['COMPLETED', 'CANCELLED'],
  COMPLETED: ['APPROVED', 'IN_PROGRESS'],
  APPROVED: [],
  REJECTED: [],
  CANCELLED: [],
};

@Injectable()
export class LaboratoryService {
  constructor(
    private readonly databaseService: DatabaseService,
    private readonly resourceService: ResourceService,
    private readonly resourceAccessService: ResourceAccessService,
    private readonly identifierAllocatorService: IdentifierAllocatorService,
    private readonly auditService: AuditService,
    private readonly activityService: ActivityService,
    private readonly searchIndexerService: SearchIndexerService,
    private readonly notificationsService: NotificationsService,
    private readonly authorizationService: AuthorizationService,
    @Optional() private readonly checklistsService?: ChecklistsService,
    @Optional() private readonly reportRevisions?: AnalysisReportRevisionsService
  ) {}

  private get db() {
    return this.databaseService.client;
  }

  async listEligibleWorkers(
    eventId: string,
    unitId: string,
    user: AuthenticatedUser
  ): Promise<Array<{ id: string; displayName: string }>> {
    await this.assertLaboratoryUnit(eventId, unitId);
    await this.authorizationService.assertAuthorized({
      user,
      permission: Permissions.LAB_REASSIGN,
      context: { eventId, unitId },
    });
    const members = await this.db
      .select({ id: users.id, displayName: users.displayName })
      .from(eventMemberships)
      .innerJoin(membershipUnitAssignments, eq(membershipUnitAssignments.membershipId, eventMemberships.id))
      .innerJoin(users, eq(users.id, eventMemberships.userId))
      .where(and(
        eq(eventMemberships.eventId, eventId),
        eq(eventMemberships.status, MembershipStatus.ACTIVE),
        eq(membershipUnitAssignments.unitId, unitId),
        eq(users.status, UserStatus.ACTIVE)
      ));
    const eligible: Array<{ id: string; displayName: string }> = [];
    for (const member of members) {
      if (await this.isEligibleLaboratoryWorker(eventId, unitId, member.id, member.displayName)) {
        eligible.push(member);
      }
    }
    return eligible.sort((a, b) => a.displayName.localeCompare(b.displayName));
  }

  private async resolveLaboratoryUnit(
    eventId: string,
    requestedUnitId?: string | null
  ): Promise<{ unitId: string | null; ambiguous: boolean }> {
    if (requestedUnitId) {
      const [unit] = await this.db
        .select({ id: organizationalUnits.id, eventId: organizationalUnits.eventId })
        .from(organizationalUnits)
        .where(
          and(
            eq(organizationalUnits.id, requestedUnitId),
            eq(organizationalUnits.eventId, eventId),isNull(organizationalUnits.archivedAt)
          )
        )
        .limit(1);

      if (!unit) {
        throw new BadRequestException('The requested laboratory unit is not valid for this exercise');
      }
      const [capability] = await this.db
        .select({ unitId: unitCapabilities.unitId })
        .from(unitCapabilities)
        .where(and(
          eq(unitCapabilities.unitId, unit.id),
          eq(unitCapabilities.capabilityKey, 'chemical_analysis')
        ))
        .limit(1);
      if (!capability) {
        throw new BadRequestException('The requested unit is not enabled for laboratory work');
      }
      return { unitId: unit.id, ambiguous: false };
    }

    const candidates = await this.db
      .select({ unitId: unitCapabilities.unitId })
      .from(unitCapabilities)
      .innerJoin(
        organizationalUnits,
        eq(unitCapabilities.unitId, organizationalUnits.id)
      )
      .where(
        and(
          eq(organizationalUnits.eventId, eventId),isNull(organizationalUnits.archivedAt),
          eq(unitCapabilities.capabilityKey, 'chemical_analysis')
        )
      );

    if (candidates.length === 1) return { unitId: candidates[0]!.unitId, ambiguous: false };
    return { unitId: null, ambiguous: candidates.length > 1 };
  }

  private async assertLaboratoryUnit(eventId: string, unitId: string): Promise<void> {
    const [unit] = await this.db
      .select({ id: organizationalUnits.id })
      .from(organizationalUnits)
      .innerJoin(unitCapabilities, eq(unitCapabilities.unitId, organizationalUnits.id))
      .where(and(
        eq(organizationalUnits.id, unitId),
        eq(organizationalUnits.eventId, eventId),isNull(organizationalUnits.archivedAt),
        eq(unitCapabilities.capabilityKey, 'chemical_analysis')
      ))
      .limit(1);
    if (!unit) {
      throw new BadRequestException('The destination unit is not enabled for laboratory work in this exercise');
    }
  }

  private async assertEligibleLaboratoryWorker(
    eventId: string,
    unitId: string,
    userId: string
  ): Promise<void> {
    await this.assertLaboratoryUnit(eventId, unitId);
    const [targetUser] = await this.db
      .select({ id: users.id, status: users.status })
      .from(users)
      .where(eq(users.id, userId))
      .limit(1);
    if (!targetUser || targetUser.status !== UserStatus.ACTIVE) {
      throw new BadRequestException('The laboratory worker is inactive or does not exist');
    }
    const [membership] = await this.db
      .select({ id: eventMemberships.id })
      .from(eventMemberships)
      .innerJoin(
        membershipUnitAssignments,
        eq(membershipUnitAssignments.membershipId, eventMemberships.id)
      )
      .where(and(
        eq(eventMemberships.eventId, eventId),
        eq(eventMemberships.userId, userId),
        eq(eventMemberships.status, MembershipStatus.ACTIVE),
        eq(membershipUnitAssignments.unitId, unitId)
      ))
      .limit(1);
    if (!membership) {
      throw new BadRequestException('The laboratory worker is not an active member of the destination unit');
    }
    if (!(await this.isEligibleLaboratoryWorker(eventId, unitId, userId))) {
      throw new BadRequestException('The destination user is not permitted to perform laboratory work');
    }
  }

  private async isEligibleLaboratoryWorker(
    eventId: string,
    unitId: string,
    userId: string,
    displayName = ''
  ): Promise<boolean> {
    // Use the same eligibility policy for manual and automatic assignment.
    // Preview identities are not operational workers; partial grants must not
    // cause a request to be assigned to someone unable to finish the workflow.
    const [active]=await this.db.select({id:users.id}).from(users)
      .leftJoin(previewTeamAccounts,eq(previewTeamAccounts.userId,users.id))
      .where(and(eq(users.id,userId),eq(users.status,UserStatus.ACTIVE),
        or(isNull(users.testExpiresAt),gt(users.testExpiresAt,new Date())),isNull(previewTeamAccounts.userId))).limit(1);
    if(!active)return false;
    const required=[Permissions.LAB_READ,Permissions.LAB_ACCEPT,Permissions.LAB_WORK,Permissions.LAB_COMPLETE] as const;
    const allowed=await this.authorizationService.eventCapabilities({
      user:{id:userId,email:'',displayName,status:'ACTIVE'},permissions:required,
      eventId,unitId,resourceScopes:['ASSIGNED'],requireUnitMembership:true,
    });
    return required.every(permission=>allowed.has(permission));
  }

  async listLaboratoryUnits(eventId: string, user: AuthenticatedUser): Promise<Array<{ id: string; name: string }>> {
    const units = await this.db
      .select({ id: organizationalUnits.id, name: organizationalUnits.name })
      .from(organizationalUnits)
      .innerJoin(unitCapabilities, eq(unitCapabilities.unitId, organizationalUnits.id))
      .where(
        and(
          eq(organizationalUnits.eventId, eventId),isNull(organizationalUnits.archivedAt),
          eq(unitCapabilities.capabilityKey, 'chemical_analysis')
        )
      )
      .orderBy(organizationalUnits.name);
    const visible: Array<{ id: string; name: string }> = [];
    for (const unit of units) {
      const canRequest = await this.authorizationService.authorize({
        user, permission: Permissions.LAB_REQUEST, context: { eventId, unitId: unit.id },
      });
      const canReassign = await this.authorizationService.authorize({
        user, permission: Permissions.LAB_REASSIGN, context: { eventId, unitId: unit.id },
      });
      if (canRequest || canReassign) visible.push(unit);
    }
    return visible;
  }

  private async selectEligibleAnalyst(
    eventId: string,
    unitId: string,
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    txClient?: any
  ): Promise<string | null> {
    const db = txClient || this.db;
    const memberships = await db
      .select({
        membershipId: eventMemberships.id,
        userId: eventMemberships.userId,
      })
      .from(eventMemberships)
      .innerJoin(
        membershipUnitAssignments,
        eq(membershipUnitAssignments.membershipId, eventMemberships.id)
      )
      .innerJoin(users, eq(users.id, eventMemberships.userId))
      .where(
        and(
          eq(eventMemberships.eventId, eventId),
          eq(eventMemberships.status, MembershipStatus.ACTIVE),
          eq(users.status, UserStatus.ACTIVE),
          eq(membershipUnitAssignments.unitId, unitId)
        )
      );

    const eligible: Array<{ userId: string }> = [];
    for (const member of memberships) {
      const allowed = await this.isEligibleLaboratoryWorker(eventId, unitId, member.userId);
      if (allowed) eligible.push({ userId: member.userId });
    }

    if (eligible.length === 0) return null;

    const workloadRows = await db
      .select({ assignedToUserId: labAnalyses.assignedToUserId })
      .from(labAnalyses)
      .where(
        and(
          eq(labAnalyses.assignedUnitId, unitId),
          inArray(labAnalyses.status, ['REQUESTED', 'ACCEPTED', 'IN_PROGRESS'])
        )
      );

    const workload = new Map<string, number>();
    for (const row of workloadRows) {
      if (!row.assignedToUserId) continue;
      workload.set(row.assignedToUserId, (workload.get(row.assignedToUserId) ?? 0) + 1);
    }

    const selected = selectLowestWorkloadCandidate(
      eligible.map((candidate) => ({
        userId: candidate.userId,
        workload: workload.get(candidate.userId) ?? 0,
      }))
    );
    return selected?.userId ?? null;
  }

  async listAnalyses(eventId: string, user: AuthenticatedUser,evidenceId?:string): Promise<LabAnalysisResponse[]> {
    if(evidenceId){
      const [item]=await this.db.select({id:evidence.id}).from(evidence).innerJoin(resources,eq(resources.id,evidence.id)).where(and(eq(evidence.id,evidenceId),eq(resources.eventId,eventId))).limit(1);
      if(!item)throw new NotFoundException('Evidence not found');
      await this.resourceAccessService.assertCanAccessResource(user,evidenceId,Permissions.EVIDENCE_READ);
    }
    const rows = await this.db
      .select({ analysis: labAnalyses, resource: resources })
      .from(labAnalyses)
      .innerJoin(resources, eq(labAnalyses.id, resources.id))
      .where(and(eq(resources.eventId, eventId),evidenceId?inArray(labAnalyses.id,this.db.select({id:labAnalysisEvidence.analysisId}).from(labAnalysisEvidence).where(eq(labAnalysisEvidence.evidenceId,evidenceId))):undefined))
      .orderBy(desc(labAnalyses.createdAt));

    const visibleRows: typeof rows = [];
    for (const r of rows) {
      if (await this.resourceAccessService.canAccessResource(user, r.analysis.id, Permissions.LAB_READ)) {
        visibleRows.push(r);
      }
    }

    const analysisIds = visibleRows.map((r) => r.analysis.id);
    const evidenceByAnalysis = new Map<string, string[]>();
    if (analysisIds.length > 0) {
      const evidenceLinks = await this.db
        .select({ analysisId: labAnalysisEvidence.analysisId, evidenceId: labAnalysisEvidence.evidenceId })
        .from(labAnalysisEvidence)
        .where(inArray(labAnalysisEvidence.analysisId, analysisIds));
      for (const link of evidenceLinks) {
        const list = evidenceByAnalysis.get(link.analysisId) ?? [];
        list.push(link.evidenceId);
        evidenceByAnalysis.set(link.analysisId, list);
      }
    }

    const unitIds = [...new Set(visibleRows.flatMap((r) => [r.analysis.assignedUnitId, r.analysis.requestedFromUnitId]).filter((id): id is string => Boolean(id)))];
    const userIds = [...new Set(visibleRows.flatMap((r) => [r.analysis.requestedByUserId, r.analysis.assignedToUserId]).filter((id): id is string => Boolean(id)))];
    const [unitRows, userRows] = await Promise.all([
      unitIds.length
        ? this.db.select({ id: organizationalUnits.id, name: organizationalUnits.name }).from(organizationalUnits).where(and(eq(organizationalUnits.eventId, eventId), inArray(organizationalUnits.id, unitIds)))
        : Promise.resolve([]),
      userIds.length
        ? this.db.select({ id: users.id, displayName: users.displayName }).from(users).where(inArray(users.id, userIds))
        : Promise.resolve([]),
    ]);
    const lookup = {
      units: new Map(unitRows.map((u) => [u.id, u.name])),
      users: new Map(userRows.map((u) => [u.id, u.displayName])),
    };

    const accessible: LabAnalysisResponse[] = [];
    for (const r of visibleRows) {
      accessible.push(await this.viewerReport({
        id: r.analysis.id,
        eventId: r.resource.eventId,
        analysisNumber: r.analysis.analysisNumber,
        status: r.analysis.status,
        requestedByUserId: r.analysis.requestedByUserId,
        requestedFromUnitId: r.analysis.requestedFromUnitId,
        assignedToUserId: r.analysis.assignedToUserId,
        assignedUnitId: r.analysis.assignedUnitId,
        requestedAt: r.analysis.requestedAt.toISOString(),
        acceptedAt: r.analysis.acceptedAt ? r.analysis.acceptedAt.toISOString() : null,
        startedAt: r.analysis.startedAt ? r.analysis.startedAt.toISOString() : null,
        completedAt: r.analysis.completedAt ? r.analysis.completedAt.toISOString() : null,
        approvedAt: r.analysis.approvedAt ? r.analysis.approvedAt.toISOString() : null,
        analysisType: r.analysis.analysisType,
        purpose: r.analysis.purpose,
        method: r.analysis.method,
        findings: r.analysis.findings,
        conclusion: r.analysis.conclusion,
        visibility: r.resource.visibility,
        createdAt: r.analysis.createdAt.toISOString(),
        updatedAt: r.analysis.updatedAt.toISOString(),
        evidenceIds: evidenceByAnalysis.get(r.analysis.id) ?? [],
      }, user, lookup));
    }

    return accessible;
  }

  async getAnalysis(
    eventId: string,
    analysisId: string,
    user: AuthenticatedUser
  ): Promise<LabAnalysisResponse> {
    await this.resourceAccessService.assertCanAccessResource(user, analysisId, Permissions.LAB_READ);

    const [row] = await this.db
      .select({ analysis: labAnalyses, resource: resources })
      .from(labAnalyses)
      .innerJoin(resources, eq(labAnalyses.id, resources.id))
      .where(eq(labAnalyses.id, analysisId))
      .limit(1);

    if (!row || row.resource.eventId !== eventId) {
      throw new NotFoundException(`Laboratory analysis '${analysisId}' not found`);
    }

    const evidenceLinks = await this.db
      .select({ evidenceId: labAnalysisEvidence.evidenceId })
      .from(labAnalysisEvidence)
      .where(eq(labAnalysisEvidence.analysisId, analysisId));

    return this.viewerReport({
      id: row.analysis.id,
      eventId: row.resource.eventId,
      analysisNumber: row.analysis.analysisNumber,
      status: row.analysis.status,
      requestedByUserId: row.analysis.requestedByUserId,
      requestedFromUnitId: row.analysis.requestedFromUnitId,
      assignedToUserId: row.analysis.assignedToUserId,
      assignedUnitId: row.analysis.assignedUnitId,
      requestedAt: row.analysis.requestedAt.toISOString(),
      acceptedAt: row.analysis.acceptedAt ? row.analysis.acceptedAt.toISOString() : null,
      startedAt: row.analysis.startedAt ? row.analysis.startedAt.toISOString() : null,
      completedAt: row.analysis.completedAt ? row.analysis.completedAt.toISOString() : null,
      approvedAt: row.analysis.approvedAt ? row.analysis.approvedAt.toISOString() : null,
      analysisType: row.analysis.analysisType,
      purpose: row.analysis.purpose,
      method: row.analysis.method,
      findings: row.analysis.findings,
      conclusion: row.analysis.conclusion,
      visibility: row.resource.visibility,
      createdAt: row.analysis.createdAt.toISOString(),
      updatedAt: row.analysis.updatedAt.toISOString(),
      evidenceIds: evidenceLinks.map((l) => l.evidenceId),
    },user);
  }

  private async viewerReport(
    record: LabAnalysisResponse,
    user: AuthenticatedUser,
    lookup?: { units: Map<string, string>; users: Map<string, string> }
  ): Promise<LabAnalysisResponse> {
    const reportAvailable=record.status==='APPROVED'&&!!record.approvedAt;
    const internal=reportAvailable||(await Promise.all([Permissions.LAB_WORK,Permissions.LAB_COMPLETE,Permissions.LAB_APPROVE,Permissions.LAB_CORRECT].map(p=>this.resourceAccessService.canAccessResource(user,record.id,p)))).some(Boolean);
    const evidenceIds:string[]=[];
    for(const id of record.evidenceIds??[])if(await this.resourceAccessService.canAccessResource(user,id,Permissions.EVIDENCE_READ))evidenceIds.push(id);
    let requesterName: string | null = lookup ? lookup.users.get(record.requestedByUserId) ?? null : null;
    let analystName: string | null = record.assignedToUserId && lookup ? lookup.users.get(record.assignedToUserId) ?? null : null;
    let unitName: string | null = record.assignedUnitId && lookup ? lookup.units.get(record.assignedUnitId) ?? null : null;
    let requestingUnitName: string | null = record.requestedFromUnitId && lookup ? lookup.units.get(record.requestedFromUnitId) ?? null : null;
    if (!lookup) {
      const [requester]=await this.db.select({name:users.displayName}).from(users).where(eq(users.id,record.requestedByUserId)).limit(1);
      const [analyst]=record.assignedToUserId?await this.db.select({name:users.displayName}).from(users).where(eq(users.id,record.assignedToUserId)).limit(1):[];
      const [unit]=record.assignedUnitId?await this.db.select({name:organizationalUnits.name}).from(organizationalUnits).where(and(eq(organizationalUnits.id,record.assignedUnitId),eq(organizationalUnits.eventId,record.eventId))).limit(1):[];
      const [origin]=record.requestedFromUnitId?await this.db.select({name:organizationalUnits.name}).from(organizationalUnits).where(and(eq(organizationalUnits.id,record.requestedFromUnitId),eq(organizationalUnits.eventId,record.eventId))).limit(1):[];
      requesterName = requester?.name ?? null;
      analystName = analyst?.name ?? null;
      unitName = unit?.name ?? null;
      requestingUnitName = origin?.name ?? null;
    }
    return {...record,evidenceIds,reportAvailable,requesterName,analystName,requestingUnitName,unitName,...(!internal&&{method:null,findings:null,conclusion:null})};
  }

  private async listActiveUnitUsersByPermission(
    tx: any,
    eventId: string,
    unitId: string,
    permission: PermissionKey,
    analysisId: string,
    excludeUserIds: string[] = []
  ): Promise<string[]> {
    const now = new Date();
    const exclude = new Set(excludeUserIds);
    const members = await tx.select({
      id: users.id,
      email: users.email,
      displayName: users.displayName,
      status: users.status,
    })
      .from(eventMemberships)
      .innerJoin(membershipUnitAssignments, eq(membershipUnitAssignments.membershipId, eventMemberships.id))
      .innerJoin(users, eq(users.id, eventMemberships.userId))
      .leftJoin(previewTeamAccounts, eq(previewTeamAccounts.userId, users.id))
      .where(and(
        eq(eventMemberships.eventId, eventId),
        eq(eventMemberships.status, MembershipStatus.ACTIVE),
        eq(membershipUnitAssignments.unitId, unitId),
        eq(users.status, UserStatus.ACTIVE),
        isNull(previewTeamAccounts.userId),
        or(isNull(users.testExpiresAt), gt(users.testExpiresAt, now)),
      ));
    const allowedIds: string[] = [];
    for (const member of members) {
      if (exclude.has(member.id)) continue;
      if (await this.resourceAccessService.canAccessResource(member, analysisId, permission, tx)) {
        allowedIds.push(member.id);
      }
    }
    return [...new Set(allowedIds)];
  }

  private async notifyUnitPool(
    tx: any,
    eventId: string,
    row: typeof labAnalyses.$inferSelect,
    unitId: string | null,
    permission: PermissionKey,
    sourceEventId: string,
    excludeUserIds: string[] = []
  ) {
    if (!unitId) return;
    const recipientIds = await this.listActiveUnitUsersByPermission(tx, eventId, unitId, permission, row.id, excludeUserIds);
    if (!recipientIds.length) return;
    await tx.insert(notifications).values(
      recipientIds.map((userId) => ({
        id: generateId(),
        userId,
        eventId,
        type: 'LAB_ASSIGNED',
        severity: 'ACTION',
        templateKey: 'lab.assigned',
        templateParams: { analysisNumber: row.analysisNumber, analysisType: row.analysisType },
        resourceId: row.id,
        actionUrl: `/events/${eventId}/lab/${row.id}`,
        sourceEventId,
      }))
    ).onConflictDoNothing();
  }

  private async notifyRequester(
    tx:any,
    eventId:string,
    row:typeof labAnalyses.$inferSelect,
    actorUserId?:string,
    revision?:{id:string;revisionNumber:number}|null,
  ){
    // Mandatory, transactionally persisted in-app lifecycle receipt. No draft content or findings.
    const sourceEventId = row.status === 'APPROVED' && revision
      ? `lab-approved-rev-${revision.id}`
      : `lab-status-${row.id}-${row.updatedAt.getTime()}`;
    const actionUrl = row.status === 'APPROVED' && revision
      ? `/events/${eventId}/lab/${row.id}?revision=${revision.id}`
      : `/events/${eventId}/lab/${row.id}`;
    const severity = row.status==='APPROVED'||row.status==='REJECTED'||row.status==='CANCELLED'?'ACTION':'INFO';
    const recipientIds = new Set<string>([row.requestedByUserId]);
    if ((row.status === 'APPROVED' || row.status === 'REJECTED') && row.requestedFromUnitId) {
      const teammates = await this.listActiveUnitUsersByPermission(
        tx, eventId, row.requestedFromUnitId, Permissions.LAB_READ, row.id, actorUserId ? [actorUserId] : []
      );
      for (const teammateId of teammates) recipientIds.add(teammateId);
    }
    await tx.insert(notifications).values(
      [...recipientIds].map((userId) => ({
        id: generateId(),
        userId,
        eventId,
        type: 'LAB_STATUS',
        severity,
        templateKey: 'lab.request.status',
        templateParams: {
          analysisNumber: row.analysisNumber,
          status: row.status,
          ...(revision ? { revisionNumber: revision.revisionNumber } : {}),
        },
        resourceId: row.id,
        actionUrl,
        sourceEventId,
      }))
    ).onConflictDoNothing();
  }

  async getAnalysisDetail(
    eventId: string,
    analysisId: string,
    user: AuthenticatedUser,
    requestedRevisionId?: string,
  ): Promise<LabAnalysisDetail> {
    const record = await this.getAnalysis(eventId, analysisId, user);
    const [accept, work, complete, approve] = await Promise.all([
      Permissions.LAB_ACCEPT, Permissions.LAB_WORK, Permissions.LAB_COMPLETE, Permissions.LAB_APPROVE,
    ].map(permission => this.resourceAccessService.canAccessResource(user, analysisId, permission)));
    const visibleIds: string[] = [];
    for (const id of record.evidenceIds ?? []) {
      if (await this.resourceAccessService.canAccessResource(user, id, Permissions.EVIDENCE_READ)) visibleIds.push(id);
    }
    const [items, analysts, units] = await Promise.all([
      visibleIds.length ? this.db.select({ id: evidence.id, title: evidence.title, evidenceNumber: evidence.evidenceNumber, status: evidence.status })
        .from(evidence).innerJoin(resources, eq(evidence.id, resources.id)).where(and(inArray(evidence.id, visibleIds), eq(resources.eventId, eventId))) : [],
      record.assignedToUserId ? this.db.select({ name: users.displayName }).from(users).where(eq(users.id, record.assignedToUserId)) : [],
      record.assignedUnitId ? this.db.select({ name: organizationalUnits.name }).from(organizationalUnits)
        .where(and(eq(organizationalUnits.eventId, eventId), eq(organizationalUnits.id, record.assignedUnitId))) : [],
    ]);
    // Assigned laboratory personnel receive only a minimal sample manifest for EVENT-visible inputs.
    // This is not a grant of EVIDENCE_READ or access to files, custody, relations or restricted inputs.
    const manifest:LabAnalysisDetail['evidenceItems']=items.map(item=>({...item,canOpen:true}));
    const impacts = await this.resourceAccessService.getModuleImpacts(eventId, user);
    if((accept||work||complete||approve)&&impacts.get('evidence')!=='UNAVAILABLE'){
      const samples=await this.db.select({id:evidence.id,title:evidence.title,evidenceNumber:evidence.evidenceNumber,status:evidence.status}).from(labAnalysisEvidence).innerJoin(evidence,eq(evidence.id,labAnalysisEvidence.evidenceId)).innerJoin(resources,eq(resources.id,evidence.id)).where(and(eq(labAnalysisEvidence.analysisId,analysisId),eq(resources.eventId,eventId),eq(resources.visibility,'EVENT')));
      const known=new Set(items.map(item=>item.id));
      for(const item of samples)if(!known.has(item.id))manifest.push({...item,canOpen:false});
    }
    // Expose only receipt metadata for the exact latest dispatch to this lab,
    // never the sender's full custody history or other units' transfers.
    if(record.assignedUnitId){
      const mayConfirm = accept && record.assignedToUserId === user.id &&
        ['REQUESTED', 'ACCEPTED'].includes(record.status) && !impacts.has('evidence') && !impacts.has('lab');
      for(const item of manifest){
        const [pending]=await this.db.select().from(evidenceCustodyDispatches)
          .where(and(eq(evidenceCustodyDispatches.evidenceId,item.id),eq(evidenceCustodyDispatches.status,'PENDING'))).limit(1);
        if(pending){
          if(pending.toHolderType==='UNIT'&&pending.toHolderId===record.assignedUnitId&&
            mayConfirm&&pending.dispatchedByUserId!==user.id)
            item.pendingReceiptTransferId=pending.id;
          continue;
        }
        const [dispatch]=await this.db.select().from(evidenceCustodyTransfers).where(eq(evidenceCustodyTransfers.evidenceId,item.id))
          .orderBy(desc(evidenceCustodyTransfers.occurredAt),desc(evidenceCustodyTransfers.id)).limit(1);
        if(!dispatch||dispatch.toHolderType!=='UNIT'||dispatch.toHolderId!==record.assignedUnitId)continue;
        // A dispatch can be confirmed only once across all linked requests.
        // Only the request that accepted it may display the condition notes.
        const [receipt]=await this.db.select({
          metadata: sql<unknown>`CASE WHEN ${auditEvents.metadata}->>'analysisId' = ${analysisId} THEN ${auditEvents.metadata} END`,
        }).from(auditEvents).where(and(eq(auditEvents.eventId,eventId),
          eq(auditEvents.resourceId,item.id),eq(auditEvents.resourceType,'evidence'),eq(auditEvents.action,'evidence.lab_received'),
          sql`${auditEvents.metadata}->>'transferId' = ${dispatch.id}`)).limit(1);
        if (receipt) {
          const parsed = LabSampleReceiptSchema.safeParse(receipt.metadata);
          if (parsed.success) item.receipt = parsed.data;
        } else {
          const [resolvedDispatch]=await this.db.select({id:evidenceCustodyDispatches.id}).from(evidenceCustodyDispatches)
            .where(and(eq(evidenceCustodyDispatches.id,dispatch.id),eq(evidenceCustodyDispatches.evidenceId,item.id))).limit(1);
          if(!resolvedDispatch&&mayConfirm&&item.status==='IN_TRANSIT'&&dispatch.transferredByUserId!==user.id)
            item.pendingReceiptTransferId=dispatch.id;
        }
      }
    }
    // The rejection receipt is an intentional requester-visible operational
    // reason, separate from confidential drafts and organizer correction notes.
    let rejectionReason:string|null=null;
    if(record.status==='REJECTED'){
      const [receipt]=await this.db.select({action:auditEvents.action,metadata:auditEvents.metadata}).from(auditEvents)
        .where(and(eq(auditEvents.eventId,eventId),eq(auditEvents.resourceId,analysisId),
          eq(auditEvents.resourceType,'lab_analysis'),inArray(auditEvents.action,['lab.rejected','lab.corrected']),
          sql`${auditEvents.metadata}->>'newStatus' = 'REJECTED'`))
        .orderBy(desc(auditEvents.occurredAt),desc(auditEvents.id)).limit(1);
      const reason=(receipt?.metadata as {rejectionReason?:unknown}|undefined)?.rejectionReason;
      if(receipt?.action==='lab.rejected'&&typeof reason==='string')rejectionReason=reason;
    }
    const revisionPayload = this.reportRevisions
      ? await this.reportRevisions.getRevisionPayload({
          eventId,
          analysisType: 'lab_analysis',
          analysisId,
          requestedByUserId: record.requestedByUserId,
          status: record.status,
          user,
          canSeeSpecialistDraft: Boolean(work || complete || approve),
          canApprove: Boolean(approve),
          evidenceIds: items.map((item) => item.id),
          requestedRevisionId,
        })
      : null;

    // Never serve a REVOKED revision's content as current/active to non-specialists.
    const hideRevokedBody = Boolean(
      revisionPayload?.selectedRevision?.status === 'REVOKED' &&
      !(work || complete || approve),
    );
    const snapshot = revisionPayload?.selectedRevision && !revisionPayload.selectedRevision.snapshotRedacted
      ? revisionPayload.selectedRevision.snapshot
      : null;
    const viewedAsHistorical = Boolean(
      requestedRevisionId &&
      revisionPayload?.selectedRevision &&
      revisionPayload.selectedRevision.id !== revisionPayload.currentRevision?.id,
    );

    return {
      ...record,
      ...(hideRevokedBody
        ? { method: null, findings: null, conclusion: null }
        : viewedAsHistorical && snapshot
          ? {
              method: (snapshot.method as string | null | undefined) ?? record.method,
              findings: (snapshot.findings as string | null | undefined) ?? record.findings,
              conclusion: (snapshot.conclusion as string | null | undefined) ?? record.conclusion,
            }
          : {}),
      rejectionReason,
      evidenceIds: items.map(item => item.id),
      evidenceItems: manifest,
      analystName: analysts[0]?.name ?? null,
      unitName: units[0]?.name ?? null,
      actions: {
        accept: !!accept,
        work: !!work,
        complete: !!complete,
        approve: !!approve,
        acknowledgeReceipt: revisionPayload?.canAcknowledgeReceipt ?? false,
        revokeApproval: revisionPayload?.canRevokeApproval ?? false,
      },
      ...(revisionPayload ? {
        receiptState: revisionPayload.receiptState,
        currentRevision: revisionPayload.currentRevision,
        selectedRevision: revisionPayload.selectedRevision,
        revisions: revisionPayload.revisions,
        canAcknowledgeReceipt: revisionPayload.canAcknowledgeReceipt,
        canRevokeApproval: revisionPayload.canRevokeApproval,
        requesterUnavailable: revisionPayload.requesterUnavailable,
        sourceCases: revisionPayload.sourceCases,
      } : {}),
    };
  }

  /** Physical receipt is independent of request acceptance. The exact dispatch
   * must still be current; no ACL grant, no sender self-confirmation. */
  async confirmSampleReceipt(eventId:string,analysisId:string,input:ConfirmLabSampleReceipt,user:AuthenticatedUser){
    const parsed=ConfirmLabSampleReceiptSchema.safeParse(input);
    if(!parsed.success)throw new BadRequestException('Observed condition and valid checklist answers are required when provided');
    const data=parsed.data;
    const record=await this.getAnalysis(eventId,analysisId,user);
    if(!record.assignedUnitId||record.assignedToUserId!==user.id)throw new ForbiddenException('Only the assigned laboratory recipient may confirm receipt');
    await this.resourceAccessService.assertCanAccessResource(user,analysisId,Permissions.LAB_ACCEPT);
    await this.assertEligibleLaboratoryWorker(eventId,record.assignedUnitId,user.id);
    return this.db.transaction(async tx=>{
      const [event]=await tx.select({status:events.status}).from(events).where(eq(events.id,eventId)).for('update').limit(1);
      if(!event||['CLOSED','ARCHIVED'].includes(event.status))throw new ConflictException('Exercise is read-only');
      const [analysis]=await tx.select({row:labAnalyses}).from(labAnalyses).innerJoin(resources,eq(resources.id,labAnalyses.id))
        .where(and(eq(labAnalyses.id,analysisId),eq(resources.eventId,eventId))).for('update').limit(1);
      const current=analysis?.row;
      if(!current||current.assignedToUserId!==user.id||current.assignedUnitId!==record.assignedUnitId)throw new ConflictException('Assignment changed');
      if(!['REQUESTED','ACCEPTED'].includes(current.status))throw new ConflictException('Sample intake is closed for this request');
      await this.resourceAccessService.assertCanAccessResource(user,analysisId,Permissions.LAB_ACCEPT,tx);
      const [sample]=await tx.select({ev:evidence,visibility:resources.visibility}).from(labAnalysisEvidence)
        .innerJoin(evidence,eq(evidence.id,labAnalysisEvidence.evidenceId)).innerJoin(resources,eq(resources.id,evidence.id))
        .where(and(eq(labAnalysisEvidence.analysisId,analysisId),eq(evidence.id,data.evidenceId),eq(resources.eventId,eventId))).for('update').limit(1);
      if(!sample)throw new BadRequestException('Sample is not linked to this request');
      const isPlatformAdmin = await this.authorizationService.authorize({ user, permission: Permissions.PLATFORM_MANAGE });
      const impacts = await readModuleImpacts(tx, eventId, user.id, isPlatformAdmin);
      assertServiceOperation(impacts.get('lab'), 'write');
      assertServiceOperation(impacts.get('evidence'), 'write');
      if(sample.visibility!=='EVENT'&&!await this.resourceAccessService.canAccessResource(user,data.evidenceId,Permissions.EVIDENCE_READ,tx))throw new ForbiddenException('Sample requires explicit access');
      // Pending two-phase dispatches take precedence over legacy history.
      // The laboratory's assigned receiver has a narrowly scoped intake
      // authority for EVENT-visible samples, not a general evidence grant.
      const [pending]=await tx.select().from(evidenceCustodyDispatches).where(and(
        eq(evidenceCustodyDispatches.evidenceId,data.evidenceId),eq(evidenceCustodyDispatches.status,'PENDING'))).for('update').limit(1);
      if(pending){
        if(pending.id!==data.transferId||pending.toHolderType!=='UNIT'||pending.toHolderId!==current.assignedUnitId||
          pending.fromHolderType!==sample.ev.currentHolderType||pending.fromHolderId!==sample.ev.currentHolderId)
          throw new ConflictException('Dispatch changed; reload the sample');
        if(pending.dispatchedByUserId===user.id)throw new ForbiddenException('Sender cannot confirm their own dispatch');
        if(['DISPOSED','RELEASED'].includes(sample.ev.status))throw new ConflictException('Evidence is no longer in active custody');
        const [active]=await tx.select({id:users.id}).from(eventMemberships)
          .innerJoin(users,eq(users.id,eventMemberships.userId))
          .innerJoin(membershipUnitAssignments,eq(membershipUnitAssignments.membershipId,eventMemberships.id))
          .innerJoin(organizationalUnits,eq(organizationalUnits.id,membershipUnitAssignments.unitId))
          .leftJoin(previewTeamAccounts,eq(previewTeamAccounts.userId,users.id))
          .where(and(eq(eventMemberships.eventId,eventId),eq(eventMemberships.status,MembershipStatus.ACTIVE),
            eq(users.id,user.id),eq(users.status,UserStatus.ACTIVE),or(isNull(users.testExpiresAt),gt(users.testExpiresAt,new Date())),
            eq(organizationalUnits.id,current.assignedUnitId),eq(organizationalUnits.eventId,eventId),
            isNull(organizationalUnits.archivedAt),isNull(previewTeamAccounts.userId))).for('share',{of:[users,eventMemberships,organizationalUnits,membershipUnitAssignments]}).limit(1);
        if(!active)throw new ForbiddenException('Receiving analyst is no longer eligible');
        const now=new Date();
        let checklistSnapshot:ReturnType<typeof createLabIntakeChecklistSnapshot>|Awaited<ReturnType<ChecklistsService['buildSubmissionSnapshot']>>|undefined;
        if(data.checklist){
          if('templateId' in data.checklist){
            if(!this.checklistsService)throw new BadRequestException('Checklist template service unavailable');
            checklistSnapshot=await this.checklistsService.buildSubmissionSnapshot(eventId,'LAB_INTAKE',data.checklist,user.id,now.toISOString());
          }else{
            checklistSnapshot=createLabIntakeChecklistSnapshot(data.checklist,user.id,now.toISOString());
          }
        }
        await tx.insert(evidenceCustodyTransfers).values({id:pending.id,evidenceId:data.evidenceId,occurredAt:now,
          transferredByUserId:user.id,fromHolderType:pending.fromHolderType,fromHolderId:pending.fromHolderId,
          toHolderType:pending.toHolderType,toHolderId:pending.toHolderId,reason:pending.reason,notes:pending.notes});
        await tx.update(evidence).set({currentHolderType:'UNIT',currentHolderId:pending.toHolderId,status:'SECURED',updatedAt:now})
          .where(eq(evidence.id,data.evidenceId));
        await tx.update(evidenceCustodyDispatches).set({status:'ACCEPTED',resolvedAt:now,resolvedByUserId:user.id})
          .where(eq(evidenceCustodyDispatches.id,pending.id));
        await tx.insert(notifications).values({
          userId:pending.dispatchedByUserId,eventId,resourceId:data.evidenceId,type:'EVIDENCE_DISPATCH_RESOLVED',severity:'INFO',
          templateKey:'evidence.custody.resolved',templateParams:{status:'ACCEPTED'},sourceEventId:pending.id,
          actionUrl:`/events/${eventId}/evidence/${data.evidenceId}`,
        }).onConflictDoNothing();
        const receipt={transferId:pending.id,receivedAt:now.toISOString(),condition:data.condition,...(checklistSnapshot?{checklist:checklistSnapshot}:{})};
        await this.auditService.record({action:'evidence.custody.accepted',category:'evidence',eventId,resourceType:'evidence',
          resourceId:data.evidenceId,actorUserId:user.id,metadata:{dispatchId:pending.id,dispatchedByUserId:pending.dispatchedByUserId,
            fromHolderType:pending.fromHolderType,fromHolderId:pending.fromHolderId,toHolderType:pending.toHolderType,toHolderId:pending.toHolderId},txClient:tx});
        await this.auditService.record({action:'evidence.lab_received',category:'evidence',eventId,resourceType:'evidence',
          resourceId:data.evidenceId,actorUserId:user.id,metadata:{...receipt,analysisId,unitId:current.assignedUnitId},txClient:tx});
        await this.activityService.recordActivity({eventId,resourceId:data.evidenceId,activityType:'evidence.lab_received',actorUserId:user.id,
          title:'Laboratory confirmed physical receipt',visibility:sample.visibility as ResourceVisibilityValue},tx);
        await this.searchIndexerService.emitSearchUpsert('evidence',data.evidenceId,tx);
        return receipt;
      }
      const [dispatch]=await tx.select().from(evidenceCustodyTransfers).where(eq(evidenceCustodyTransfers.evidenceId,data.evidenceId))
        .orderBy(desc(evidenceCustodyTransfers.occurredAt),desc(evidenceCustodyTransfers.id)).limit(1);
      if(!dispatch||dispatch.id!==data.transferId||dispatch.toHolderType!=='UNIT'||dispatch.toHolderId!==current.assignedUnitId||
        sample.ev.currentHolderType!=='UNIT'||sample.ev.currentHolderId!==current.assignedUnitId)throw new ConflictException('Dispatch changed; reload the sample');
      // In the two-phase ledger the transfer actor is the receiver, not the
      // dispatcher. A resolved dispatch must never be treated as legacy intake.
      const [resolvedDispatch]=await tx.select({id:evidenceCustodyDispatches.id}).from(evidenceCustodyDispatches)
        .where(and(eq(evidenceCustodyDispatches.id,dispatch.id),eq(evidenceCustodyDispatches.evidenceId,data.evidenceId))).limit(1);
      if(resolvedDispatch)throw new ConflictException('Dispatch already resolved');
      if(dispatch.transferredByUserId===user.id)throw new ForbiddenException('Sender cannot confirm their own dispatch');
      const [old]=await tx.select({id:auditEvents.id}).from(auditEvents).where(and(eq(auditEvents.eventId,eventId),eq(auditEvents.resourceId,data.evidenceId),
        eq(auditEvents.action,'evidence.lab_received'),sql`${auditEvents.metadata}->>'transferId' = ${dispatch.id}`)).limit(1);
      if(old)throw new ConflictException('Dispatch already confirmed');
      if(sample.ev.status!=='IN_TRANSIT')throw new ConflictException('Sample is not in transit');
      const now=new Date();
      let checklistSnapshot:ReturnType<typeof createLabIntakeChecklistSnapshot>|Awaited<ReturnType<ChecklistsService['buildSubmissionSnapshot']>>|undefined;
      if(data.checklist){
        if('templateId' in data.checklist){
          if(!this.checklistsService)throw new BadRequestException('Checklist template service unavailable');
          checklistSnapshot=await this.checklistsService.buildSubmissionSnapshot(eventId,'LAB_INTAKE',data.checklist,user.id,now.toISOString());
        }else{
          checklistSnapshot=createLabIntakeChecklistSnapshot(data.checklist,user.id,now.toISOString());
        }
      }
      const receipt={transferId:dispatch.id,receivedAt:now.toISOString(),condition:data.condition,...(checklistSnapshot?{checklist:checklistSnapshot}:{})};
      await tx.update(evidence).set({status:'SECURED',updatedAt:now}).where(eq(evidence.id,data.evidenceId));
      await this.auditService.record({action:'evidence.lab_received',category:'evidence',eventId,resourceType:'evidence',resourceId:data.evidenceId,
        actorUserId:user.id,metadata:{...receipt,analysisId,unitId:current.assignedUnitId},txClient:tx});
      await this.activityService.recordActivity({eventId,resourceId:data.evidenceId,activityType:'evidence.lab_received',actorUserId:user.id,
        title:'Laboratory confirmed physical receipt',visibility:sample.visibility as ResourceVisibilityValue},tx);
      await this.searchIndexerService.emitSearchUpsert('evidence',data.evidenceId,tx);
      return receipt;
    });
  }

  async createAnalysis(
    eventId: string,
    data: CreateLabAnalysisRequest,
    user: AuthenticatedUser
  ): Promise<LabAnalysisResponse> {
    // A request never makes a nonpublic source globally visible.
    let visibility=data.visibility as ResourceVisibilityValue;
    for (const evId of data.evidenceIds) {
      const evidenceResource = await this.resourceService.getResource(evId);
      if (!evidenceResource || evidenceResource.eventId !== eventId || evidenceResource.resourceType!=='evidence') {
        throw new BadRequestException('All evidence references must belong to this exercise');
      }
      await this.resourceAccessService.assertCanAccessResource(user, evId, Permissions.EVIDENCE_READ);
      if(evidenceResource.visibility==='SCENARIO')throw new BadRequestException('Scenario-private evidence must be released before operational laboratory submission');
      if(evidenceResource.visibility!=='EVENT'&&visibility==='EVENT')visibility='UNIT';
    }

    // New clients specify the destination independently. Preserve old clients' destination field.
    const resolved = await this.resolveLaboratoryUnit(eventId, data.assignedUnitId ?? data.requestedFromUnitId);
    if (!resolved.unitId) {
      throw new BadRequestException(
        resolved.ambiguous
          ? 'Multiple laboratory units are available; select a responsible laboratory unit'
          : 'No laboratory unit is configured for this exercise'
      );
    }
    await this.authorizationService.assertAuthorized({
      user,
      permission: Permissions.LAB_REQUEST,
      context: { eventId, unitId: resolved.unitId },
    });
    const originUnits=await this.db.select({id:organizationalUnits.id}).from(organizationalUnits)
      .innerJoin(membershipUnitAssignments,eq(membershipUnitAssignments.unitId,organizationalUnits.id))
      .innerJoin(eventMemberships,eq(eventMemberships.id,membershipUnitAssignments.membershipId))
      .where(and(eq(organizationalUnits.eventId,eventId),isNull(organizationalUnits.archivedAt),
        eq(eventMemberships.eventId,eventId),eq(eventMemberships.userId,user.id),eq(eventMemberships.status,MembershipStatus.ACTIVE)));
    const origins=[...new Set(originUnits.map(u=>u.id))];
    const explicitOrigin=data.assignedUnitId?data.requestedFromUnitId:undefined;
    if(explicitOrigin&&!origins.includes(explicitOrigin))throw new BadRequestException('Requesting unit must belong to requester');
    // Do not guess when an account belongs to several teams.
    const originUnitId=explicitOrigin??(origins.length===1?origins[0]!:null);
    const analysisId = generateId();
    let assignedToUserId: string | null = null;

    const result = await this.db.transaction(async (tx) => {
      // Serialize assignment decisions for this exercise/unit so concurrent
      // requests observe the same committed workload.
      await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${`${eventId}:${resolved.unitId}`}))`);
      assignedToUserId = await this.selectEligibleAnalyst(eventId, resolved.unitId!, tx);

      // 2. Allocate sequential identifier (e.g. LAB-0001)
      const analysisNumber = await this.identifierAllocatorService.allocate(
        eventId,
        'LAB',
        'LAB',
        tx
      );

      // 3. Register base resource
      await this.resourceService.registerResource(eventId, 'lab_analysis', {
        id: analysisId,
        visibility,
        owningUnitId: resolved.unitId,
        ownerUserId: user.id,
        txClient: tx,
      });

      // 4. Create lab analysis domain record
      const [created] = await tx
        .insert(labAnalyses)
        .values({
          id: analysisId,
          analysisNumber,
          status: 'REQUESTED',
          requestedByUserId: user.id,
          requestedFromUnitId: originUnitId,
          assignedUnitId: resolved.unitId,
          assignedToUserId,
          analysisType: data.analysisType,
          purpose: data.purpose ?? null,
          method: data.method ?? null,
        })
        .returning();

      await tx.delete(resourceAssignments).where(eq(resourceAssignments.resourceId, analysisId));
      if (assignedToUserId) {
        await tx.insert(resourceAssignments).values({
          id: generateId(),
          eventId,
          resourceId: analysisId,
          userId: assignedToUserId,
          unitId: null,
          assignedByUserId: user.id,
        });
      }

      // 5. Link evidence items and record canonical relationship for case/graph traceability
      for (const evId of data.evidenceIds) {
        await tx.insert(labAnalysisEvidence).values({
          analysisId,
          evidenceId: evId,
        });
        await this.resourceService.createRelationship({
          eventId,
          sourceResourceId: analysisId,
          targetResourceId: evId,
          relationshipType: 'ANALYZES_EVIDENCE',
          createdByUserId: user.id,
          txClient: tx,
        });
      }

      // 6. Audit
      await this.auditService.record({
        action: 'lab.requested',
        category: 'laboratory',
        eventId,
        resourceType: 'lab_analysis',
        resourceId: analysisId,
        actorUserId: user.id,
        metadata: {
          analysisNumber,
          analysisType: data.analysisType,
          evidenceIds: data.evidenceIds,
          requestedFromUnitId:originUnitId,
          assignedUnitId:resolved.unitId,
        },
        txClient: tx,
      });

      // 7. Activity
      await this.activityService.recordActivity(
        {
          eventId,
          resourceId: analysisId,
          activityType: 'lab.requested',
          actorUserId: user.id,
          title: `Requested lab analysis ${analysisNumber} (${data.analysisType})`,
          summary: data.purpose ?? undefined,
          causationId: data.causationId,
          relatedResourceIds: data.evidenceIds,
          visibility,
        },
        tx
      );

      // 8. Search outbox and receipt to requester.
      await this.notifyRequester(tx,eventId,created!,user.id);
      if (!assignedToUserId) {
        await this.notifyUnitPool(tx, eventId, created!, resolved.unitId!, Permissions.LAB_WORK, `lab-pool-${analysisId}`);
        // Also alert unit leads/approvers when 0 eligible analysts exist so unassigned work can be claimed/assigned.
        await this.notifyUnitPool(tx, eventId, created!, resolved.unitId!, Permissions.LAB_REASSIGN, `lab-unassigned-lead-${analysisId}`);
        await this.notifyUnitPool(tx, eventId, created!, resolved.unitId!, Permissions.LAB_APPROVE, `lab-unassigned-approver-${analysisId}`);
      }
      await this.searchIndexerService.emitSearchUpsert('lab_analysis', analysisId, tx);

      await this.auditService.record({
        action: assignedToUserId ? 'lab.assignment.auto' : 'lab.assignment.unassigned',
        category: 'laboratory',
        eventId,
        resourceType: 'lab_analysis',
        resourceId: analysisId,
        actorUserId: user.id,
        metadata: {
          assignedUnitId: resolved.unitId,
          assignedToUserId,
          policy: 'lowest_workload_stable_user_id',
        },
        txClient: tx,
      });

      return {
        reportAvailable:false,
        id: created!.id,
        eventId,
        analysisNumber: created!.analysisNumber,
        status: created!.status,
        requestedByUserId: created!.requestedByUserId,
        requestedFromUnitId: created!.requestedFromUnitId,
        assignedToUserId: created!.assignedToUserId,
        assignedUnitId: created!.assignedUnitId,
        requestedAt: created!.requestedAt.toISOString(),
        acceptedAt: null,
        startedAt: null,
        completedAt: null,
        approvedAt: null,
        analysisType: created!.analysisType,
        purpose: created!.purpose,
        method: created!.method,
        findings: created!.findings,
        conclusion: created!.conclusion,
        visibility,
        createdAt: created!.createdAt.toISOString(),
        updatedAt: created!.updatedAt.toISOString(),
        evidenceIds: data.evidenceIds,
      };
    });

    if (assignedToUserId) {
      await this.notificationsService.emit({
        userId: assignedToUserId,
        eventId,
        type: 'LAB_ASSIGNED',
        severity: 'ACTION',
        templateKey: 'lab.assigned',
        templateParams: {
          analysisNumber: result.analysisNumber,
          analysisType: result.analysisType,
        },
        resourceId: result.id,
        actionUrl: `/events/${eventId}/lab/${result.id}`,
        sourceEventId: `lab-assigned-${result.id}-${assignedToUserId}`,
      });
    }

    return result;
  }

  async updateAnalysis(
    eventId: string,
    analysisId: string,
    data: UpdateLabAnalysisRequest,
    user: AuthenticatedUser
  ): Promise<LabAnalysisResponse> {
    if (data.assignedToUserId !== undefined || data.assignedUnitId !== undefined) {
      throw new BadRequestException('Laboratory assignments must be changed through the reassignment workflow');
    }
    const existing = await this.getAnalysis(eventId, analysisId, user);
    const currentStatus = existing.status as LabAnalysisStatusValue;
    const writesReport=data.method!==undefined||data.findings!==undefined||data.conclusion!==undefined;
    if(!existing.assignedToUserId&&currentStatus==='REQUESTED'&&writesReport)throw new BadRequestException('Claim the laboratory request before writing the report');
    if(writesReport){
      if(!['REQUESTED','ACCEPTED','IN_PROGRESS'].includes(currentStatus))throw new BadRequestException('Report is locked; reopen for revision first');
      await this.resourceAccessService.assertCanAccessResource(user,analysisId,Permissions.LAB_WORK);
    }
    if(data.status==='REJECTED'&&(!data.notes?.trim()||data.notes.trim().length>2000))throw new BadRequestException('Provide a reason for rejecting the sample (1–2000 characters)');
    if(data.status==='REJECTED'&&writesReport)throw new BadRequestException('A rejected sample must not contain a new report');
    if(data.status==='COMPLETED'&&!(data.conclusion??existing.conclusion)?.trim())throw new BadRequestException('A conclusion is required before completion');
    if(data.status==='APPROVED'&&!existing.conclusion?.trim())throw new BadRequestException('A completed report must contain a conclusion');

    // Validate required permission based on status change or content update
    if (data.status && data.status !== currentStatus) {
      const allowed = VALID_TRANSITIONS[currentStatus];
      if (!allowed.includes(data.status as LabAnalysisStatusValue)) {
        throw new BadRequestException(
          `Invalid status transition from '${currentStatus}' to '${data.status}'`
        );
      }

      switch (data.status) {
        case 'ACCEPTED':
        case 'REJECTED':
          await this.resourceAccessService.assertCanAccessResource(user, analysisId, Permissions.LAB_ACCEPT);
          break;
        case 'IN_PROGRESS':
          await this.resourceAccessService.assertCanAccessResource(user, analysisId, Permissions.LAB_WORK);
          break;
        case 'COMPLETED':
          await this.resourceAccessService.assertCanAccessResource(user, analysisId, Permissions.LAB_COMPLETE);
          break;
        case 'APPROVED':
          await this.resourceAccessService.assertCanAccessResource(user, analysisId, Permissions.LAB_APPROVE);
          break;
        default:
          await this.resourceAccessService.assertCanAccessResource(user, analysisId, Permissions.LAB_WORK);
      }
    } else {
      await this.resourceAccessService.assertCanAccessResource(user, analysisId, Permissions.LAB_WORK);
    }

    const now = new Date();
    const updatePayload: Record<string, unknown> = { updatedAt: now };

    if (data.assignedToUserId !== undefined) updatePayload.assignedToUserId = data.assignedToUserId;
    if (data.assignedUnitId !== undefined) updatePayload.assignedUnitId = data.assignedUnitId;
    if (data.method !== undefined) updatePayload.method = data.method;
    if (data.findings !== undefined) updatePayload.findings = data.findings;
    if (data.conclusion !== undefined) updatePayload.conclusion = data.conclusion;

    if (data.status && data.status !== currentStatus) {
      updatePayload.status = data.status;
      if (data.status === 'ACCEPTED') updatePayload.acceptedAt = now;
      if (data.status === 'IN_PROGRESS' && !existing.startedAt) updatePayload.startedAt = now;
      if(data.status==='IN_PROGRESS'&&currentStatus==='COMPLETED'){updatePayload.completedAt=null;updatePayload.approvedAt=null;}
      if (data.status === 'COMPLETED') updatePayload.completedAt = now;
      if (data.status === 'APPROVED') updatePayload.approvedAt = now;
    }

    const updated = await this.db.transaction(async (tx) => {
      await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${`${eventId}:${analysisId}`}))`);
      const [locked]=await tx.select().from(labAnalyses).where(eq(labAnalyses.id,analysisId)).for('update').limit(1);
      if(!locked||locked.status!==currentStatus||locked.updatedAt.toISOString()!==existing.updatedAt)throw new ConflictException('Laboratory analysis changed while this update was being processed');
      updatePayload.updatedAt=new Date(Math.max(Date.now(),locked.updatedAt.getTime()+1));
      if(writesReport)await this.resourceAccessService.assertCanAccessResource(user,analysisId,Permissions.LAB_WORK,tx);
      const permission=data.status&&data.status!==currentStatus?data.status==='ACCEPTED'||data.status==='REJECTED'?Permissions.LAB_ACCEPT:data.status==='COMPLETED'?Permissions.LAB_COMPLETE:data.status==='APPROVED'?Permissions.LAB_APPROVE:Permissions.LAB_WORK:Permissions.LAB_WORK;
      await this.resourceAccessService.assertCanAccessResource(user,analysisId,permission,tx);
      if(!locked.assignedToUserId&&locked.status==='REQUESTED'&&(data.status==='ACCEPTED'||data.status==='REJECTED')){
        if(!locked.assignedUnitId)throw new BadRequestException('Assign a responsible laboratory first');
        await this.assertEligibleLaboratoryWorker(eventId,locked.assignedUnitId,user.id);
        // Locked status and optimistic timestamp ensure exactly one winner.
        updatePayload.assignedToUserId=user.id;
        await tx.delete(resourceAssignments).where(eq(resourceAssignments.resourceId,analysisId));
        await tx.insert(resourceAssignments).values({id:generateId(),eventId,resourceId:analysisId,
          userId:user.id,unitId:null,assignedByUserId:user.id});
        await this.auditService.record({action:'lab.assignment.claimed',category:'laboratory',eventId,
          resourceType:'lab_analysis',resourceId:analysisId,actorUserId:user.id,
          metadata:{assignedUnitId:locked.assignedUnitId,assignedToUserId:user.id},txClient:tx});
      }
      const [row] = await tx
        .update(labAnalyses)
        .set(updatePayload)
        .where(and(eq(labAnalyses.id, analysisId), eq(labAnalyses.status, currentStatus)))
        .returning();
      if (!row) {
        throw new ConflictException('Laboratory analysis changed while this update was being processed');
      }

      const auditAction = data.status && data.status !== currentStatus
        ? data.status === 'COMPLETED'
          ? 'lab.completed'
          : data.status === 'REJECTED' ? 'lab.rejected'
          : data.status === 'APPROVED'
            ? 'lab.approved'
            : 'lab.status.changed'
        : 'lab.updated';

      await this.auditService.record({
        action: auditAction,
        category: 'laboratory',
        eventId,
        resourceType: 'lab_analysis',
        resourceId: analysisId,
        actorUserId: user.id,
        metadata: {
          analysisNumber: row.analysisNumber,
          previousStatus: currentStatus,
          newStatus: data.status,
          ...(data.status==='REJECTED'?{rejectionReason:data.notes!.trim()}:{}),
        },
        txClient: tx,
      });

      if (data.status && data.status !== currentStatus) {
        let activityType = 'lab.status_changed';
        let title = `Lab analysis ${row.analysisNumber} status changed to ${data.status}`;

        if (data.status === 'ACCEPTED') {
          activityType = 'lab.accepted';
          title = `Lab analysis ${row.analysisNumber} accepted`;
        } else if (data.status === 'IN_PROGRESS') {
          activityType = 'lab.started';
          title = `Work started on lab analysis ${row.analysisNumber}`;
        } else if (data.status === 'COMPLETED') {
          activityType = 'lab.completed';
          title = `Lab analysis ${row.analysisNumber} completed; awaiting approval`;
        } else if (data.status === 'APPROVED') {
          activityType = 'lab.approved';
          title = `Lab analysis ${row.analysisNumber} approved`;
        } else if (data.status === 'REJECTED') {
          activityType = 'lab.rejected';
          title = `Lab analysis ${row.analysisNumber} rejected`;
        }

        await this.activityService.recordActivity({
          eventId,
          resourceId: analysisId,
          activityType,
          actorUserId: user.id,
          title,
          visibility:existing.visibility as ResourceVisibilityValue,
          summary:undefined,
          causationId: data.causationId,
          relatedResourceIds: existing.evidenceIds,
          metadata: { from: currentStatus, to: data.status },
        }, tx);
      }

      let approvedRevision: { id: string; revisionNumber: number } | null = null;
      if (data.status === 'APPROVED' && currentStatus !== 'APPROVED' && this.reportRevisions) {
        const rev = await this.reportRevisions.createApprovedRevision(tx, {
          eventId,
          analysisType: 'lab_analysis',
          analysisId,
          approvedByUserId: user.id,
          approvedAt: row.approvedAt ?? updatePayload.updatedAt as Date,
          snapshot: {
            analysisType: 'lab_analysis',
            analysisNumber: row.analysisNumber,
            kind: row.analysisType,
            method: row.method,
            findings: row.findings,
            conclusion: row.conclusion,
            evidenceIds: existing.evidenceIds ?? [],
            approvedAt: (row.approvedAt ?? (updatePayload.updatedAt as Date)).toISOString(),
            approvedByUserId: user.id,
          },
        });
        approvedRevision = { id: rev.id, revisionNumber: rev.revisionNumber };
      }

      if(data.status&&data.status!==currentStatus){
        await this.notifyRequester(tx,eventId,row,user.id,approvedRevision);
        if(data.status==='COMPLETED'){
          await this.notifyUnitPool(tx,eventId,row,row.assignedUnitId,Permissions.LAB_APPROVE,`lab-approval-${row.id}-${row.updatedAt.getTime()}`,[user.id]);
        }
      }
      await this.searchIndexerService.emitSearchUpsert('lab_analysis', analysisId, tx);
      return row;
    });

    return this.viewerReport({
      ...existing,
      ...updated,
      requestedAt: updated.requestedAt.toISOString(),
      acceptedAt: updated.acceptedAt ? updated.acceptedAt.toISOString() : null,
      startedAt: updated.startedAt ? updated.startedAt.toISOString() : null,
      completedAt: updated.completedAt ? updated.completedAt.toISOString() : null,
      approvedAt: updated.approvedAt ? updated.approvedAt.toISOString() : null,
      createdAt: updated.createdAt.toISOString(),
      updatedAt: updated.updatedAt.toISOString(),
    },user);
  }

  async reassignAnalysis(
    eventId: string,
    analysisId: string,
    data: ReassignLabAnalysisRequest,
    user: AuthenticatedUser
  ): Promise<LabAnalysisResponse> {
    const existing = await this.getAnalysis(eventId, analysisId, user);
    if(['APPROVED','CANCELLED','REJECTED'].includes(existing.status))throw new BadRequestException('Reopen the request before reassignment');
    const destinationUnitId = data.assignedUnitId ?? existing.assignedUnitId ?? existing.requestedFromUnitId;
    if (!destinationUnitId) {
      throw new BadRequestException('A destination laboratory unit is required');
    }
    // Coordinating the destination does not authorize taking another laboratory's work.
    await this.authorizationService.assertAuthorized({
      user,
      permission: Permissions.LAB_REASSIGN,
      context: { eventId, unitId: existing.assignedUnitId ?? existing.requestedFromUnitId ?? undefined },
    });
    await this.authorizationService.assertAuthorized({
      user,
      permission: Permissions.LAB_REASSIGN,
      context: { eventId, unitId: destinationUnitId },
    });

    await this.assertLaboratoryUnit(eventId, destinationUnitId);

    if (data.assignedToUserId) {
      await this.assertEligibleLaboratoryWorker(eventId, destinationUnitId, data.assignedToUserId);
    }

    const assigneeId = data.assignedToUserId ?? null;
    await this.db.transaction(async (tx) => {
      await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${`${eventId}:${analysisId}`}))`);
      const [locked]=await tx.select().from(labAnalyses).where(eq(labAnalyses.id,analysisId)).for('update').limit(1);
      if (!locked) throw new NotFoundException('Laboratory analysis not found');
      if (['APPROVED', 'CANCELLED', 'REJECTED'].includes(locked.status)) {
        throw new BadRequestException('Reopen the request before reassignment');
      }
      if (locked.assignedUnitId === destinationUnitId && locked.assignedToUserId === assigneeId) return;
      if (locked.updatedAt.toISOString() !== existing.updatedAt) throw new ConflictException('Laboratory analysis changed; reload before reassignment');
      const now = new Date(Math.max(Date.now(), locked.updatedAt.getTime() + 1));
      await tx.update(labAnalyses)
        .set({ assignedUnitId: destinationUnitId, assignedToUserId: assigneeId, updatedAt: now })
        .where(eq(labAnalyses.id, analysisId));
      await tx.update(resources).set({ owningUnitId: destinationUnitId, updatedAt: now }).where(eq(resources.id, analysisId));
      await tx.delete(resourceAssignments).where(eq(resourceAssignments.resourceId, analysisId));
      if (data.assignedToUserId) {
        await tx.insert(resourceAssignments).values({
          id: generateId(), eventId, resourceId: analysisId, userId: data.assignedToUserId,
          unitId: null, assignedByUserId: user.id,
        });
      }
      const auditId = await this.auditService.record({
        action: 'lab.reassigned', category: 'laboratory', eventId, resourceType: 'lab_analysis',
        resourceId: analysisId, actorUserId: user.id,
        metadata: {
          previousAssignedUnitId: locked.assignedUnitId,
          previousAssignedToUserId: locked.assignedToUserId,
          assignedUnitId: destinationUnitId,
          assignedToUserId: data.assignedToUserId ?? null,
          reason: data.reason,
        },
        txClient: tx,
      });
      await this.activityService.recordActivity({
        eventId, resourceId: analysisId, activityType: 'lab.reassigned',
        actorUserId: user.id, title: `Lab analysis reassigned: ${existing.analysisNumber}`,
        visibility:existing.visibility as ResourceVisibilityValue,relatedResourceIds: existing.evidenceIds,
      }, tx);
      await this.searchIndexerService.emitSearchUpsert('lab_analysis', analysisId, tx);
      if (assigneeId) {
        await this.notificationsService.emit({
          userId: assigneeId, eventId, type: 'LAB_ASSIGNED', severity: 'ACTION', templateKey: 'lab.assigned',
          templateParams: { analysisNumber: existing.analysisNumber, reason: data.reason },
          resourceId: analysisId, actionUrl: `/events/${eventId}/lab/${analysisId}`, sourceEventId: auditId,
        }, tx);
      } else {
        await this.notifyUnitPool(tx, eventId, locked, destinationUnitId, Permissions.LAB_WORK, auditId);
      }
    });

    return this.getAnalysis(eventId, analysisId, user);
  }

  async correctAnalysis(
    eventId: string,
    analysisId: string,
    data: CorrectLabAnalysisRequest,
    user: AuthenticatedUser
  ): Promise<LabAnalysisResponse> {
    await this.authorizationService.assertAuthorized({
      user,
      permission: Permissions.LAB_CORRECT,
      context: { eventId, unitId: data.assignedUnitId ?? undefined },
    });

    const existing = await this.getAnalysis(eventId, analysisId, user);
    if (data.status) {
      if (data.status === 'APPROVED' && (existing.status !== 'COMPLETED'||!existing.conclusion?.trim())) {
        throw new BadRequestException('Organizer correction cannot approve an analysis that is not completed');
      }
    }

    const now = new Date();
    const updates: Record<string, unknown> = { updatedAt: now };
    if (data.status) {
      updates.status = data.status;
      if (data.status === 'REQUESTED') {
        updates.acceptedAt = null;
        updates.startedAt = null;
        updates.completedAt = null;
        updates.approvedAt = null;
      } else if (data.status === 'APPROVED') {
        updates.approvedAt = now;
      } else if (existing.status === 'APPROVED') {
        updates.approvedAt = null;
      }
    }
    const effectiveUnitId = data.assignedUnitId === undefined
      ? existing.assignedUnitId
      : data.assignedUnitId;
    const effectiveUserId = data.assignedToUserId === undefined
      ? existing.assignedToUserId
      : data.assignedToUserId;
    if (data.assignedUnitId !== undefined) {
      if (data.assignedUnitId) await this.assertLaboratoryUnit(eventId, data.assignedUnitId);
      updates.assignedUnitId = data.assignedUnitId;
    }
    if (effectiveUserId) {
      if (!effectiveUnitId) throw new BadRequestException('A destination laboratory unit is required');
      await this.assertEligibleLaboratoryWorker(eventId, effectiveUnitId, effectiveUserId);
    }
    if (data.assignedToUserId !== undefined) {
      updates.assignedToUserId = data.assignedToUserId;
    }

    await this.db.transaction(async (tx) => {
      await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${`${eventId}:${analysisId}`}))`);
      const [locked]=await tx.select().from(labAnalyses).where(eq(labAnalyses.id,analysisId)).for('update').limit(1);
      if(!locked||locked.status!==existing.status||locked.updatedAt.toISOString()!==existing.updatedAt)
        throw new ConflictException('Laboratory analysis changed; reload before correction');
      await this.resourceAccessService.assertCanAccessResource(user,analysisId,Permissions.LAB_CORRECT,tx);
      const committedAt=new Date(Math.max(Date.now(),locked.updatedAt.getTime()+1));
      updates.updatedAt=committedAt;
      if(data.status==='APPROVED')updates.approvedAt=committedAt;
      const [row]=await tx.update(labAnalyses).set(updates).where(and(eq(labAnalyses.id, analysisId),eq(labAnalyses.status,existing.status))).returning();
      if(!row)throw new ConflictException('Laboratory analysis changed');
      let correctedRevision: { id: string; revisionNumber: number } | null = null;
      if (this.reportRevisions && data.status && data.status !== existing.status) {
        if (existing.status === 'APPROVED' && data.status !== 'APPROVED') {
          await this.reportRevisions.revokeActiveRevision(tx, {
            eventId,
            analysisType: 'lab_analysis',
            analysisId,
            revokedByUserId: user.id,
            revokedAt: committedAt,
            reason: data.reason,
          });
        } else if (data.status === 'APPROVED') {
          const rev = await this.reportRevisions.createApprovedRevision(tx, {
            eventId,
            analysisType: 'lab_analysis',
            analysisId,
            approvedByUserId: user.id,
            approvedAt: committedAt,
            snapshot: {
              analysisType: 'lab_analysis',
              analysisNumber: row.analysisNumber,
              kind: row.analysisType,
              method: row.method,
              findings: row.findings,
              conclusion: row.conclusion,
              evidenceIds: existing.evidenceIds ?? [],
              approvedAt: committedAt.toISOString(),
              approvedByUserId: user.id,
            },
          });
          correctedRevision = { id: rev.id, revisionNumber: rev.revisionNumber };
        }
      }
      if(data.status&&data.status!==existing.status)await this.notifyRequester(tx,eventId,row,user.id,correctedRevision);
      if(effectiveUserId&&effectiveUserId!==locked.assignedToUserId){
        await tx.insert(notifications).values({
          id:generateId(),userId:effectiveUserId,eventId,type:'LAB_ASSIGNED',severity:'ACTION',
          templateKey:'lab.assigned',templateParams:{analysisNumber:row.analysisNumber,reason:data.reason},
          resourceId:analysisId,actionUrl:`/events/${eventId}/lab/${analysisId}`,sourceEventId:`lab-corrected-${analysisId}-${committedAt.getTime()}`,
        }).onConflictDoNothing();
      } else if(!effectiveUserId&&effectiveUnitId&&(effectiveUnitId!==locked.assignedUnitId||data.status==='REQUESTED')){
        await this.notifyUnitPool(tx,eventId,row,effectiveUnitId,Permissions.LAB_WORK,`lab-corrected-pool-${analysisId}-${committedAt.getTime()}`);
      }
      await tx.update(resources).set({
        owningUnitId: effectiveUnitId,
        updatedAt: now,
      }).where(eq(resources.id, analysisId));
      await tx.delete(resourceAssignments).where(eq(resourceAssignments.resourceId, analysisId));
      if (effectiveUserId && effectiveUnitId) {
        await tx.insert(resourceAssignments).values({
          id: generateId(), eventId, resourceId: analysisId, userId: effectiveUserId,
          unitId: null, assignedByUserId: user.id,
        });
      }
      await this.auditService.record({
      action: 'lab.corrected',
      category: 'laboratory',
      eventId,
      resourceType: 'lab_analysis',
      resourceId: analysisId,
      actorUserId: user.id,
      metadata: {
        previousStatus: existing.status,
        previousAssignedUnitId: existing.assignedUnitId,
        previousAssignedToUserId: existing.assignedToUserId,
        newStatus: data.status ?? existing.status,
        assignedUnitId: data.assignedUnitId,
        assignedToUserId: data.assignedToUserId,
        reason: data.reason,
        },
        txClient: tx,
      });
      await this.activityService.recordActivity({
        eventId, resourceId: analysisId, activityType: 'lab.corrected', actorUserId: user.id,
        title: `Lab analysis corrected: ${existing.analysisNumber}`,visibility:existing.visibility as ResourceVisibilityValue,
        relatedResourceIds: existing.evidenceIds,
      }, tx);
      await this.searchIndexerService.emitSearchUpsert('lab_analysis', analysisId, tx);
    });
    return this.getAnalysis(eventId, analysisId, user);
  }

  async acknowledgeReceipt(
    eventId: string,
    analysisId: string,
    input: AcknowledgeAnalysisReceiptRequest,
    user: AuthenticatedUser,
  ) {
    if (!this.reportRevisions) {
      throw new BadRequestException('Revision service unavailable');
    }
    return this.reportRevisions.acknowledgeReceipt(eventId, 'lab_analysis', analysisId, input, user);
  }

  async revokeApproval(
    eventId: string,
    analysisId: string,
    input: RevokeAnalysisApprovalRequest,
    user: AuthenticatedUser,
  ): Promise<LabAnalysisDetail> {
    if (!this.reportRevisions) {
      throw new BadRequestException('Revision service unavailable');
    }
    const existing = await this.getAnalysis(eventId, analysisId, user);
    await this.resourceAccessService.assertCanAccessResource(user, analysisId, Permissions.LAB_APPROVE);
    if (existing.status !== 'APPROVED') {
      throw new BadRequestException('Only an approved laboratory analysis can have its approval revoked');
    }
    await this.db.transaction(async (tx) => {
      await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${`${eventId}:${analysisId}`}))`);
      const [ev] = await tx.select({ status: events.status }).from(events).where(eq(events.id, eventId)).for('update').limit(1);
      if (!ev || ['CLOSED', 'ARCHIVED'].includes(ev.status)) {
        throw new ConflictException('Operation is read-only');
      }
      const impacts = await this.resourceAccessService.getModuleImpacts(eventId, user);
      assertServiceOperation(impacts.get('lab'), 'write');

      const [locked] = await tx.select().from(labAnalyses).where(eq(labAnalyses.id, analysisId)).for('update').limit(1);
      if (!locked || locked.status !== 'APPROVED') {
        throw new ConflictException('Laboratory analysis status changed; reload before revoking approval');
      }
      await this.resourceAccessService.assertCanAccessResource(user, analysisId, Permissions.LAB_APPROVE, tx);
      const now = new Date(Math.max(Date.now(), locked.updatedAt.getTime() + 1));

      const revoked = await this.reportRevisions!.revokeActiveRevision(tx, {
        eventId,
        analysisType: 'lab_analysis',
        analysisId,
        revokedByUserId: user.id,
        revokedAt: now,
        reason: input.reason,
      });

      const [row] = await tx
        .update(labAnalyses)
        .set({ status: 'IN_PROGRESS', approvedAt: null, completedAt: null, updatedAt: now })
        .where(eq(labAnalyses.id, analysisId))
        .returning();

      await this.auditService.record({
        action: 'lab.approval.revoked',
        category: 'laboratory',
        eventId,
        resourceType: 'lab_analysis',
        resourceId: analysisId,
        actorUserId: user.id,
        metadata: {
          analysisNumber: locked.analysisNumber,
          previousStatus: 'APPROVED',
          newStatus: 'IN_PROGRESS',
          revokedRevisionId: revoked?.id ?? null,
          revokedRevisionNumber: revoked?.revisionNumber ?? null,
          reason: input.reason,
        },
        txClient: tx,
      });

      await this.activityService.recordActivity({
        eventId,
        resourceId: analysisId,
        activityType: 'lab.approval_revoked',
        actorUserId: user.id,
        title: `Lab analysis ${locked.analysisNumber} approval revoked`,
        visibility: existing.visibility as ResourceVisibilityValue,
        relatedResourceIds: existing.evidenceIds,
        metadata: { revokedRevisionId: revoked?.id ?? null, reason: input.reason },
      }, tx);

      await this.notifyRequester(tx, eventId, row!, user.id);
      await this.searchIndexerService.emitSearchUpsert('lab_analysis', analysisId, tx);
    });
    return this.getAnalysisDetail(eventId, analysisId, user);
  }
}
