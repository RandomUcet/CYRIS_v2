import { Injectable, NotFoundException, BadRequestException, ForbiddenException, Optional } from '@nestjs/common';
import { eq, desc, and, inArray, isNull } from 'drizzle-orm';
import { DatabaseService } from '../database/database.service.js';
import { ResourceService } from '../resources/resource.service.js';
import { ResourceAccessService } from '../resources/resource-access.service.js';
import { ResourceAssignmentService } from '../resources/resource-assignment.service.js';
import { IdentifierAllocatorService } from '../resources/identifier-allocator.service.js';
import { AuditService } from '../audit/audit.service.js';
import { ActivityService } from '../resources/activity.service.js';
import { SearchIndexerService } from '../search/search-indexer.service.js';
import type { AuthenticatedUser } from '../auth/session.service.js';
import {
  incidents,
  cases,
  resources,
  resourceRelationships,
  evidence,
  operationalTasks,
  persons,
  organisations,
  locations,
  vehicles,
  devices,
  organizationalUnits,
  users,
  labAnalyses,
  labAnalysisEvidence,
  forensicAnalyses,
  forensicAnalysisEvidence,
  type ResourceVisibilityValue,
} from '@cyris/db';
import { AnalysisReportRevisionsService } from '../laboratory/analysis-report-revisions.service.js';
import { generateId, Permissions } from '@cyris/shared';
import type {
  CreateIncidentRequest,
  UpdateIncidentRequest,
  IncidentResponse,
  CreateCaseRequest,
  UpdateCaseRequest,
  CaseResponse,
  AssignResourceRequest,
  ResourceAssignmentItem,
} from '@cyris/contracts';
import { CASE_STATUS_TRANSITIONS, type CaseWorkspaceResponse } from '@cyris/contracts';
import { caseWorkspaceLinks } from './case-workspace-links.js';

@Injectable()
export class InvestigationService {
  constructor(
    private readonly databaseService: DatabaseService,
    private readonly resourceService: ResourceService,
    private readonly resourceAccessService: ResourceAccessService,
    private readonly resourceAssignmentService: ResourceAssignmentService,
    private readonly identifierAllocatorService: IdentifierAllocatorService,
    private readonly auditService: AuditService,
    private readonly activityService: ActivityService,
    private readonly searchIndexerService: SearchIndexerService,
    @Optional() private readonly reportRevisions?: AnalysisReportRevisionsService
  ) {}

  private get db() {
    return this.databaseService.client;
  }

  /** Batch-resolves unit names and lead display names without N+1 queries. */
  private async resolveOwnershipNames(
    eventId: string,
    items: Array<{ owningUnitId: string | null; leadUserId: string | null }>
  ): Promise<{ unitNames: Map<string, string>; userNames: Map<string, string> }> {
    const unitIds = [...new Set(items.map((item) => item.owningUnitId).filter((id): id is string => Boolean(id)))];
    const userIds = [...new Set(items.map((item) => item.leadUserId).filter((id): id is string => Boolean(id)))];
    const [unitRows, userRows] = await Promise.all([
      unitIds.length
        ? this.db
            .select({ id: organizationalUnits.id, name: organizationalUnits.name })
            .from(organizationalUnits)
            .where(and(eq(organizationalUnits.eventId, eventId), inArray(organizationalUnits.id, unitIds)))
        : Promise.resolve([]),
      userIds.length
        ? this.db.select({ id: users.id, displayName: users.displayName }).from(users).where(inArray(users.id, userIds))
        : Promise.resolve([]),
    ]);
    return {
      unitNames: new Map(unitRows.map((u) => [u.id, u.name])),
      userNames: new Map(userRows.map((u) => [u.id, u.displayName])),
    };
  }

  // ============================================================================
  // Incidents
  // ============================================================================

  async listIncidents(eventId: string, user: AuthenticatedUser): Promise<IncidentResponse[]> {
    const rows = await this.db
      .select({ inc: incidents, resource: resources })
      .from(incidents)
      .innerJoin(resources, eq(incidents.id, resources.id))
      .where(eq(resources.eventId, eventId))
      .orderBy(desc(incidents.createdAt));

    const visibleRows: typeof rows = [];
    for (const r of rows) {
      if (await this.resourceAccessService.canAccessResource(user, r.inc.id, Permissions.INCIDENT_READ)) {
        visibleRows.push(r);
      }
    }
    const { unitNames, userNames } = await this.resolveOwnershipNames(
      eventId,
      visibleRows.map((r) => r.inc)
    );
    return visibleRows.map((r) => ({
      id: r.inc.id,
      eventId: r.resource.eventId,
      incidentNumber: r.inc.incidentNumber,
      title: r.inc.title,
      description: r.inc.description,
      status: r.inc.status,
      priority: r.inc.priority,
      occurredAt: r.inc.occurredAt ? r.inc.occurredAt.toISOString() : null,
      detectedAt: r.inc.detectedAt ? r.inc.detectedAt.toISOString() : null,
      owningUnitId: r.inc.owningUnitId,
      owningUnitName: r.inc.owningUnitId ? unitNames.get(r.inc.owningUnitId) ?? null : null,
      leadUserId: r.inc.leadUserId,
      leadUserName: r.inc.leadUserId ? userNames.get(r.inc.leadUserId) ?? null : null,
      closedAt: r.inc.closedAt ? r.inc.closedAt.toISOString() : null,
      visibility: r.resource.visibility,
      createdAt: r.inc.createdAt.toISOString(),
      updatedAt: r.inc.updatedAt.toISOString(),
    }));
  }

  async createIncident(
    eventId: string,
    data: CreateIncidentRequest,
    user: AuthenticatedUser
  ): Promise<IncidentResponse> {
    const incidentId = generateId();

    return this.db.transaction(async (tx) => {
      // 1. Allocate sequential identifier (e.g. INC-0001)
      const incidentNumber = await this.identifierAllocatorService.allocate(
        eventId,
        'INC',
        'INC',
        tx
      );

      // 2. Create base resource
      await this.resourceService.registerResource(eventId, 'incident', {
        id: incidentId,
        visibility: data.visibility as ResourceVisibilityValue,
        owningUnitId: data.owningUnitId,
        ownerUserId: user.id,
        txClient: tx,
      });

      // 3. Create incident domain row with identical ID
      const [created] = await tx
        .insert(incidents)
        .values({
          id: incidentId,
          incidentNumber,
          title: data.title,
          description: data.description ?? null,
          status: data.status,
          priority: data.priority,
          occurredAt: data.occurredAt ? new Date(data.occurredAt) : null,
          detectedAt: data.detectedAt ? new Date(data.detectedAt) : null,
          owningUnitId: data.owningUnitId ?? null,
          leadUserId: data.leadUserId ?? null,
        })
        .returning();

      // 4. Audit
      await this.auditService.record({
        action: 'incident.created',
        category: 'incident',
        eventId,
        resourceType: 'incident',
        resourceId: incidentId,
        actorUserId: user.id,
        metadata: { incidentNumber, title: data.title, priority: data.priority },
      });

      // 5. Activity
      await this.activityService.recordActivity(
        {
          eventId,
          resourceId: incidentId,
          activityType: 'incident.created',
          actorUserId: user.id,
          title: `Created incident ${incidentNumber}: ${data.title}`,
          summary: data.description ?? undefined,
          visibility: data.visibility,
        },
        tx
      );

      // 6. Search outbox
      await this.searchIndexerService.emitSearchUpsert('incident', incidentId, tx);

      return {
        id: created!.id,
        eventId,
        incidentNumber: created!.incidentNumber,
        title: created!.title,
        description: created!.description,
        status: created!.status,
        priority: created!.priority,
        occurredAt: created!.occurredAt ? created!.occurredAt.toISOString() : null,
        detectedAt: created!.detectedAt ? created!.detectedAt.toISOString() : null,
        owningUnitId: created!.owningUnitId,
        leadUserId: created!.leadUserId,
        closedAt: created!.closedAt ? created!.closedAt.toISOString() : null,
        visibility: data.visibility || 'EVENT',
        createdAt: created!.createdAt.toISOString(),
        updatedAt: created!.updatedAt.toISOString(),
      };
    });
  }

  async getIncident(
    eventId: string,
    incidentId: string,
    user: AuthenticatedUser
  ): Promise<IncidentResponse> {
    await this.resourceAccessService.assertCanAccessResource(user, incidentId, Permissions.INCIDENT_READ);

    const [row] = await this.db
      .select({ inc: incidents, resource: resources })
      .from(incidents)
      .innerJoin(resources, eq(incidents.id, resources.id))
      .where(eq(incidents.id, incidentId))
      .limit(1);

    if (!row || row.resource.eventId !== eventId) {
      throw new NotFoundException(`Incident '${incidentId}' not found`);
    }

    const { unitNames, userNames } = await this.resolveOwnershipNames(eventId, [row.inc]);

    return {
      id: row.inc.id,
      eventId: row.resource.eventId,
      incidentNumber: row.inc.incidentNumber,
      title: row.inc.title,
      description: row.inc.description,
      status: row.inc.status,
      priority: row.inc.priority,
      occurredAt: row.inc.occurredAt ? row.inc.occurredAt.toISOString() : null,
      detectedAt: row.inc.detectedAt ? row.inc.detectedAt.toISOString() : null,
      owningUnitId: row.inc.owningUnitId,
      owningUnitName: row.inc.owningUnitId ? unitNames.get(row.inc.owningUnitId) ?? null : null,
      leadUserId: row.inc.leadUserId,
      leadUserName: row.inc.leadUserId ? userNames.get(row.inc.leadUserId) ?? null : null,
      closedAt: row.inc.closedAt ? row.inc.closedAt.toISOString() : null,
      visibility: row.resource.visibility,
      createdAt: row.inc.createdAt.toISOString(),
      updatedAt: row.inc.updatedAt.toISOString(),
    };
  }

  async updateIncident(
    eventId: string,
    incidentId: string,
    data: UpdateIncidentRequest,
    user: AuthenticatedUser
  ): Promise<IncidentResponse> {
    await this.resourceAccessService.assertCanAccessResource(user, incidentId, Permissions.INCIDENT_UPDATE);

    const existing = await this.getIncident(eventId, incidentId, user);

    const updatePayload: Record<string, unknown> = { updatedAt: new Date() };
    if (data.title !== undefined) updatePayload.title = data.title;
    if (data.description !== undefined) updatePayload.description = data.description;
    if (data.status !== undefined) updatePayload.status = data.status;
    if (data.priority !== undefined) updatePayload.priority = data.priority;
    if (data.owningUnitId !== undefined) updatePayload.owningUnitId = data.owningUnitId;
    if (data.leadUserId !== undefined) updatePayload.leadUserId = data.leadUserId;
    if (data.closedAt !== undefined) {
      updatePayload.closedAt = data.closedAt ? new Date(data.closedAt) : null;
    }

    const [updated] = await this.db
      .update(incidents)
      .set(updatePayload)
      .where(eq(incidents.id, incidentId))
      .returning();

    // Audit
    await this.auditService.record({
      action: 'incident.updated',
      category: 'incident',
      eventId,
      resourceType: 'incident',
      resourceId: incidentId,
      actorUserId: user.id,
      metadata: { incidentNumber: updated!.incidentNumber, status: updated!.status },
    });

    // If status changed, emit explicit activity
    if (data.status && data.status !== existing.status) {
      await this.activityService.recordActivity({
        eventId,
        resourceId: incidentId,
        activityType: 'incident.status_changed',
        actorUserId: user.id,
        title: `Incident ${updated!.incidentNumber} transitioned to ${data.status}`,
        metadata: { from: existing.status, to: data.status },
      });
    }

    await this.searchIndexerService.emitSearchUpsert('incident', incidentId);

    return {
      ...existing,
      ...updated!,
      owningUnitName: updated!.owningUnitId === existing.owningUnitId ? existing.owningUnitName ?? null : null,
      leadUserName: updated!.leadUserId === existing.leadUserId ? existing.leadUserName ?? null : null,
      occurredAt: updated!.occurredAt ? updated!.occurredAt.toISOString() : null,
      detectedAt: updated!.detectedAt ? updated!.detectedAt.toISOString() : null,
      closedAt: updated!.closedAt ? updated!.closedAt.toISOString() : null,
      createdAt: updated!.createdAt.toISOString(),
      updatedAt: updated!.updatedAt.toISOString(),
    };
  }

  async assignIncident(
    eventId: string,
    incidentId: string,
    data: AssignResourceRequest,
    user: AuthenticatedUser
  ): Promise<ResourceAssignmentItem> {
    await this.resourceAccessService.assertCanAccessResource(user, incidentId, Permissions.INCIDENT_ASSIGN);
    return this.resourceAssignmentService.assignResource(
      eventId,
      incidentId,
      data,
      user.id,
      { activityType: 'incident.assigned', activityTitle: 'Incident assigned' }
    );
  }

  // ============================================================================
  // Cases
  // ============================================================================

  async listCases(eventId: string, user: AuthenticatedUser): Promise<CaseResponse[]> {
    const rows = await this.db
      .select({ cs: cases, resource: resources })
      .from(cases)
      .innerJoin(resources, eq(cases.id, resources.id))
      .where(eq(resources.eventId, eventId))
      .orderBy(desc(cases.createdAt));

    const visibleRows: typeof rows = [];
    for (const r of rows) {
      if (await this.resourceAccessService.canAccessResource(user, r.cs.id, Permissions.CASE_READ)) {
        visibleRows.push(r);
      }
    }
    const { unitNames, userNames } = await this.resolveOwnershipNames(
      eventId,
      visibleRows.map((r) => r.cs)
    );
    return visibleRows.map((r) => ({
      id: r.cs.id,
      eventId: r.resource.eventId,
      caseNumber: r.cs.caseNumber,
      title: r.cs.title,
      summary: r.cs.summary,
      status: r.cs.status,
      priority: r.cs.priority,
      owningUnitId: r.cs.owningUnitId,
      owningUnitName: r.cs.owningUnitId ? unitNames.get(r.cs.owningUnitId) ?? null : null,
      leadUserId: r.cs.leadUserId,
      leadUserName: r.cs.leadUserId ? userNames.get(r.cs.leadUserId) ?? null : null,
      openedAt: r.cs.openedAt.toISOString(),
      closedAt: r.cs.closedAt ? r.cs.closedAt.toISOString() : null,
      visibility: r.resource.visibility,
      createdAt: r.cs.createdAt.toISOString(),
      updatedAt: r.cs.updatedAt.toISOString(),
    }));
  }

  async createCase(
    eventId: string,
    data: CreateCaseRequest,
    user: AuthenticatedUser
  ): Promise<CaseResponse> {
    const caseId = generateId();

    return this.db.transaction(async (tx) => {
      // 1. Allocate caseNumber (e.g. CASE-0001)
      const caseNumber = await this.identifierAllocatorService.allocate(eventId, 'CASE', 'CASE', tx);

      // 2. Create base resource
      await this.resourceService.registerResource(eventId, 'case', {
        id: caseId,
        visibility: data.visibility as ResourceVisibilityValue,
        owningUnitId: data.owningUnitId,
        ownerUserId: user.id,
        txClient: tx,
      });

      // 3. Create case domain row with identical ID
      const [created] = await tx
        .insert(cases)
        .values({
          id: caseId,
          caseNumber,
          title: data.title,
          summary: data.summary ?? null,
          status: data.status,
          priority: data.priority,
          owningUnitId: data.owningUnitId ?? null,
          leadUserId: data.leadUserId ?? null,
          openedAt: data.openedAt ? new Date(data.openedAt) : new Date(),
        })
        .returning();

      // 4. Audit
      await this.auditService.record({
        action: 'case.created',
        category: 'case',
        eventId,
        resourceType: 'case',
        resourceId: caseId,
        actorUserId: user.id,
        metadata: { caseNumber, title: data.title, priority: data.priority },
      });

      // 5. Activity
      await this.activityService.recordActivity(
        {
          eventId,
          resourceId: caseId,
          activityType: 'case.created',
          actorUserId: user.id,
          title: `Opened Case ${caseNumber}: ${data.title}`,
          summary: data.summary ?? undefined,
          visibility: data.visibility,
        },
        tx
      );

      // 6. Search outbox
      await this.searchIndexerService.emitSearchUpsert('case', caseId, tx);

      return {
        id: created!.id,
        eventId,
        caseNumber: created!.caseNumber,
        title: created!.title,
        summary: created!.summary,
        status: created!.status,
        priority: created!.priority,
        owningUnitId: created!.owningUnitId,
        leadUserId: created!.leadUserId,
        openedAt: created!.openedAt.toISOString(),
        closedAt: created!.closedAt ? created!.closedAt.toISOString() : null,
        visibility: data.visibility || 'EVENT',
        createdAt: created!.createdAt.toISOString(),
        updatedAt: created!.updatedAt.toISOString(),
      };
    });
  }

  async getCase(eventId: string, caseId: string, user: AuthenticatedUser): Promise<CaseResponse> {
    await this.resourceAccessService.assertCanAccessResource(user, caseId, Permissions.CASE_READ);

    const [row] = await this.db
      .select({ cs: cases, resource: resources })
      .from(cases)
      .innerJoin(resources, eq(cases.id, resources.id))
      .where(eq(cases.id, caseId))
      .limit(1);

    if (!row || row.resource.eventId !== eventId) {
      throw new NotFoundException(`Case '${caseId}' not found`);
    }

    const { unitNames, userNames } = await this.resolveOwnershipNames(eventId, [row.cs]);

    return {
      id: row.cs.id,
      eventId: row.resource.eventId,
      caseNumber: row.cs.caseNumber,
      title: row.cs.title,
      summary: row.cs.summary,
      status: row.cs.status,
      priority: row.cs.priority,
      owningUnitId: row.cs.owningUnitId,
      owningUnitName: row.cs.owningUnitId ? unitNames.get(row.cs.owningUnitId) ?? null : null,
      leadUserId: row.cs.leadUserId,
      leadUserName: row.cs.leadUserId ? userNames.get(row.cs.leadUserId) ?? null : null,
      openedAt: row.cs.openedAt.toISOString(),
      closedAt: row.cs.closedAt ? row.cs.closedAt.toISOString() : null,
      visibility: row.resource.visibility,
      createdAt: row.cs.createdAt.toISOString(),
      updatedAt: row.cs.updatedAt.toISOString(),
    };
  }

  async getCaseWorkspace(
      eventId: string,
      caseId: string,
      user: AuthenticatedUser
    ): Promise<CaseWorkspaceResponse> {
      const caseData = await this.getCase(eventId, caseId, user);
      const impacts = await this.resourceAccessService.getModuleImpacts(eventId, user);
      const relationships = impacts.get('relationships') === 'UNAVAILABLE' ? [] : await this.db
        .select()
        .from(resourceRelationships)
        .where(
          and(
            eq(resourceRelationships.eventId, eventId),
            isNull(resourceRelationships.removedAt),
            eq(resourceRelationships.sourceResourceId, caseId)
          )
        )
        .limit(100);

      const relatedIds = relationships.map((relationship) => relationship.targetResourceId);
      const candidates = relatedIds.length
        ? await this.db.select({ id: resources.id, resourceType: resources.resourceType }).from(resources)
          .where(and(eq(resources.eventId, eventId), inArray(resources.id, relatedIds)))
        : [];
      const readable = new Map<string, string[]>();
      for (const resource of candidates) {
        const permission = resource.resourceType === 'incident' ? Permissions.INCIDENT_READ :
          resource.resourceType === 'evidence' ? Permissions.EVIDENCE_READ : Permissions.REGISTRY_READ;
        if (!await this.resourceAccessService.canAccessResource(user, resource.id, permission)) continue;
        const ids = readable.get(resource.resourceType) ?? [];
        ids.push(resource.id);
        readable.set(resource.resourceType, ids);
      }
      const typeIds = (type: string) => readable.get(type) ?? [];

      const [incidentRows, evidenceRows, personRows, organisationRows, locationRows, vehicleRows, deviceRows, taskCandidates] =
        await Promise.all([
          this.db.select().from(incidents).where(inArray(incidents.id, typeIds('incident'))),
          this.db.select().from(evidence).where(inArray(evidence.id, typeIds('evidence'))),
          this.db.select().from(persons).where(inArray(persons.id, typeIds('person'))),
          this.db.select().from(organisations).where(inArray(organisations.id, typeIds('organisation'))),
          this.db.select().from(locations).where(inArray(locations.id, typeIds('location'))),
          this.db.select().from(vehicles).where(inArray(vehicles.id, typeIds('vehicle'))),
          this.db.select().from(devices).where(inArray(devices.id, typeIds('device'))),
          impacts.get('tasks') === 'UNAVAILABLE' ? [] : this.db.select().from(operationalTasks)
            .where(and(eq(operationalTasks.eventId, eventId), eq(operationalTasks.sourceResourceId, caseId))).limit(100),
        ]);

      const taskRows: (typeof operationalTasks.$inferSelect)[] = [];
      for (const task of taskCandidates) {
        if (await this.resourceAccessService.canAccessResource(user, task.id, Permissions.TASK_READ)) taskRows.push(task);
      }
      const entities = [
        ...personRows.map((row) => ({ id: row.id, resourceType: 'person', title: row.displayName })),
        ...organisationRows.map((row) => ({ id: row.id, resourceType: 'organisation', title: row.name })),
        ...locationRows.map((row) => ({ id: row.id, resourceType: 'location', title: row.name })),
        ...vehicleRows.map((row) => ({ id: row.id, resourceType: 'vehicle', title: row.label })),
        ...deviceRows.map((row) => ({ id: row.id, resourceType: 'device', title: row.label })),
      ];

      const relationshipGraph = impacts.get('relationships') === 'UNAVAILABLE' ? undefined : caseWorkspaceLinks(eventId, {
        id: caseId,
        title: caseData.title,
        identifier: caseData.caseNumber,
        type: 'case',
      }, relationships, [
        ...incidentRows.map(row => ({ id: row.id, type: 'incident', title: row.title, identifier: row.incidentNumber })),
        ...evidenceRows.map(row => ({ id: row.id, type: 'evidence', title: row.title, identifier: row.evidenceNumber })),
        ...entities.map(row => ({ id: row.id, type: row.resourceType, title: row.title, identifier: '' })),
      ]);

      let recentActivity: Awaited<ReturnType<ActivityService['getActivityFeed']>> = [];
      if (impacts.get('timeline') !== 'UNAVAILABLE') {
        try {
          recentActivity = await this.activityService.getActivityFeed({
            eventId,
            resourceId: caseId,
            limit: 25,
          }, user);
        } catch (err) {
          if (!(err instanceof ForbiddenException)) throw err;
        }
      }

      const caseEvidenceIds = evidenceRows.map((row) => row.id);
      const [rawLabLinks, rawForensicLinks] = caseEvidenceIds.length
        ? await Promise.all([
            this.db
              .select({
                evidenceId: labAnalysisEvidence.evidenceId,
                id: labAnalyses.id,
                analysisNumber: labAnalyses.analysisNumber,
                analysisType: labAnalyses.analysisType,
                status: labAnalyses.status,
                assignedUnitId: labAnalyses.assignedUnitId,
                approvedAt: labAnalyses.approvedAt,
              })
              .from(labAnalysisEvidence)
              .innerJoin(labAnalyses, eq(labAnalyses.id, labAnalysisEvidence.analysisId))
              .innerJoin(resources, eq(resources.id, labAnalyses.id))
              .where(and(inArray(labAnalysisEvidence.evidenceId, caseEvidenceIds), eq(resources.eventId, eventId))),
            this.db
              .select({
                evidenceId: forensicAnalysisEvidence.evidenceId,
                id: forensicAnalyses.id,
                analysisNumber: forensicAnalyses.analysisNumber,
                analysisType: forensicAnalyses.analysisType,
                status: forensicAnalyses.status,
                assignedUnitId: forensicAnalyses.assignedUnitId,
                approvedAt: forensicAnalyses.approvedAt,
              })
              .from(forensicAnalysisEvidence)
              .innerJoin(forensicAnalyses, eq(forensicAnalyses.id, forensicAnalysisEvidence.analysisId))
              .innerJoin(resources, eq(resources.id, forensicAnalyses.id))
              .where(and(inArray(forensicAnalysisEvidence.evidenceId, caseEvidenceIds), eq(resources.eventId, eventId))),
          ])
        : [[], []];

      const [allowedLabIds, allowedForensicIds] = await Promise.all([
        rawLabLinks.length
          ? this.resourceAccessService.filterAccessibleResourceIds(
              user, eventId, [...new Set(rawLabLinks.map((r) => r.id))], Permissions.LAB_READ,
            )
          : Promise.resolve(new Set<string>()),
        rawForensicLinks.length
          ? this.resourceAccessService.filterAccessibleResourceIds(
              user, eventId, [...new Set(rawForensicLinks.map((r) => r.id))], Permissions.FORENSICS_READ,
            )
          : Promise.resolve(new Set<string>()),
      ]);
      const labIds = [...allowedLabIds];
      const forensicIds = [...allowedForensicIds];
      const [labRevMap, forensicRevMap] = await Promise.all([
        this.reportRevisions && labIds.length
          ? this.reportRevisions.getLatestRevisionsBatch(eventId, 'lab_analysis', labIds)
          : Promise.resolve(new Map()),
        this.reportRevisions && forensicIds.length
          ? this.reportRevisions.getLatestRevisionsBatch(eventId, 'forensic_analysis', forensicIds)
          : Promise.resolve(new Map()),
      ]);
      const specialistUnitIds = [
        ...new Set(
          [...rawLabLinks, ...rawForensicLinks]
            .map((r) => r.assignedUnitId)
            .filter((id): id is string => Boolean(id)),
        ),
      ];
      const specialistUnitRows = specialistUnitIds.length
        ? await this.db
            .select({ id: organizationalUnits.id, name: organizationalUnits.name })
            .from(organizationalUnits)
            .where(and(inArray(organizationalUnits.id, specialistUnitIds), eq(organizationalUnits.eventId, eventId)))
        : [];
      const unitNameMap = new Map(specialistUnitRows.map((u) => [u.id, u.name]));

      const labMap = new Map<string, any>();
      for (const r of rawLabLinks) {
        if (!allowedLabIds.has(r.id)) continue;
        const rev = labRevMap.get(r.id);
        const existing = labMap.get(r.id);
        if (existing) {
          if (!existing.evidenceIds.includes(r.evidenceId)) existing.evidenceIds.push(r.evidenceId);
        } else {
          labMap.set(r.id, {
            id: r.id,
            analysisNumber: r.analysisNumber,
            analysisType: r.analysisType,
            status: r.status,
            assignedUnitName: r.assignedUnitId ? unitNameMap.get(r.assignedUnitId) ?? null : null,
            approvedAt: r.approvedAt?.toISOString() ?? null,
            latestRevisionId: rev?.revisionId ?? null,
            latestRevisionNumber: rev?.revisionNumber ?? null,
            receiptStatus: rev?.receiptStatus ?? null,
            evidenceIds: [r.evidenceId],
          });
        }
      }
      const forensicMap = new Map<string, any>();
      for (const r of rawForensicLinks) {
        if (!allowedForensicIds.has(r.id)) continue;
        const rev = forensicRevMap.get(r.id);
        const existing = forensicMap.get(r.id);
        if (existing) {
          if (!existing.evidenceIds.includes(r.evidenceId)) existing.evidenceIds.push(r.evidenceId);
        } else {
          forensicMap.set(r.id, {
            id: r.id,
            analysisNumber: r.analysisNumber,
            analysisType: r.analysisType,
            status: r.status,
            assignedUnitName: r.assignedUnitId ? unitNameMap.get(r.assignedUnitId) ?? null : null,
            approvedAt: r.approvedAt?.toISOString() ?? null,
            latestRevisionId: rev?.revisionId ?? null,
            latestRevisionNumber: rev?.revisionNumber ?? null,
            receiptStatus: rev?.receiptStatus ?? null,
            evidenceIds: [r.evidenceId],
          });
        }
      }
      const linkedLabAnalyses = [...labMap.values()];
      const linkedForensicAnalyses = [...forensicMap.values()];

      return {
        case: caseData,
        allowedActions: {
          update: !impacts.has('cases') && await this.resourceAccessService.canAccessResource(user, caseId, Permissions.CASE_UPDATE),
          assign: !impacts.has('cases') && await this.resourceAccessService.canAccessResource(user, caseId, Permissions.CASE_ASSIGN),
          close: !impacts.has('cases') && await this.resourceAccessService.canAccessResource(user, caseId, Permissions.CASE_CLOSE),
          createEvidence: !impacts.has('evidence') && await this.resourceAccessService.canAccessResource(user, caseId, Permissions.EVIDENCE_CREATE),
          createTask: !impacts.has('tasks') && await this.resourceAccessService.canAccessResource(user, caseId, Permissions.TASK_CREATE),
        },
        allowedTransitions: impacts.has('cases') ? [] : [...(CASE_STATUS_TRANSITIONS[caseData.status as keyof typeof CASE_STATUS_TRANSITIONS] ?? [])],
        related: {
          incidents: incidentRows.map((row) => ({
            id: row.id,
            incidentNumber: row.incidentNumber,
            title: row.title,
            status: row.status,
            priority: row.priority,
          })),
          evidence: evidenceRows.map((row) => ({
            id: row.id,
            evidenceNumber: row.evidenceNumber,
            title: row.title,
            evidenceType: row.evidenceType,
            status: row.status,
            currentHolderType: row.currentHolderType,
            currentHolderId: row.currentHolderId,
          })),
          entities,
          tasks: taskRows.map((row) => ({
            id: row.id,
            taskNumber: row.taskNumber,
            title: row.title,
            status: row.status,
            priority: row.priority,
            assignedUnitId: row.assignedUnitId,
            assignedUserId: row.assignedUserId,
            dueAt: row.dueAt?.toISOString() ?? null,
          })),
          labAnalyses: linkedLabAnalyses,
          forensicAnalyses: linkedForensicAnalyses,
        },
        relationshipGraph,
        counts: {
          incidents: incidentRows.length,
          evidence: evidenceRows.length,
          entities: entities.length,
          tasks: taskRows.length,
          labAnalyses: linkedLabAnalyses.length,
          forensicAnalyses: linkedForensicAnalyses.length,
        },
        recentActivity,
      };
    }

  async updateCase(
    eventId: string,
    caseId: string,
    data: UpdateCaseRequest,
    user: AuthenticatedUser
  ): Promise<CaseResponse> {
    await this.resourceAccessService.assertCanAccessResource(user, caseId, Permissions.CASE_UPDATE);

    const existing = await this.getCase(eventId, caseId, user);

    if (data.status && !CASE_STATUS_TRANSITIONS[existing.status as keyof typeof CASE_STATUS_TRANSITIONS]?.includes(data.status)) {
      throw new BadRequestException(`Case cannot transition from ${existing.status} to ${data.status}`);
    }

    const updatePayload: Record<string, unknown> = { updatedAt: new Date() };
    if (data.title !== undefined) updatePayload.title = data.title;
    if (data.summary !== undefined) updatePayload.summary = data.summary;
    if (data.status !== undefined) updatePayload.status = data.status;
    if (data.priority !== undefined) updatePayload.priority = data.priority;
    if (data.owningUnitId !== undefined) updatePayload.owningUnitId = data.owningUnitId;
    if (data.leadUserId !== undefined) updatePayload.leadUserId = data.leadUserId;
    if (data.closedAt !== undefined) {
      updatePayload.closedAt = data.closedAt ? new Date(data.closedAt) : null;
    } else if (data.status === 'CLOSED') {
      updatePayload.closedAt = new Date();
    } else if (data.status && existing.status === 'CLOSED') {
      updatePayload.closedAt = null;
    }

    const [updated] = await this.db
      .update(cases)
      .set(updatePayload)
      .where(eq(cases.id, caseId))
      .returning();

    // Audit
    await this.auditService.record({
      action: 'case.updated',
      category: 'case',
      eventId,
      resourceType: 'case',
      resourceId: caseId,
      actorUserId: user.id,
      metadata: { caseNumber: updated!.caseNumber, status: updated!.status },
    });

    // Activity on status change
    if (data.status && data.status !== existing.status) {
      await this.activityService.recordActivity({
        eventId,
        resourceId: caseId,
        activityType: 'case.status_changed',
        actorUserId: user.id,
        title: `Case ${updated!.caseNumber} transitioned to ${data.status}`,
        metadata: { from: existing.status, to: data.status },
      });
    }

    await this.searchIndexerService.emitSearchUpsert('case', caseId);

    return {
      ...existing,
      ...updated!,
      openedAt: updated!.openedAt.toISOString(),
      closedAt: updated!.closedAt ? updated!.closedAt.toISOString() : null,
      createdAt: updated!.createdAt.toISOString(),
      updatedAt: updated!.updatedAt.toISOString(),
    };
  }

  async assignCase(
    eventId: string,
    caseId: string,
    data: AssignResourceRequest,
    user: AuthenticatedUser
  ): Promise<ResourceAssignmentItem> {
    await this.resourceAccessService.assertCanAccessResource(user, caseId, Permissions.CASE_ASSIGN);
    return this.resourceAssignmentService.assignResource(
      eventId,
      caseId,
      data,
      user.id,
      { activityType: 'case.assigned', activityTitle: 'Case assigned' }
    );
  }

  async closeCase(
    eventId: string,
    caseId: string,
    reason?: string,
    user?: AuthenticatedUser
  ): Promise<CaseResponse> {
    if (user) {
      await this.resourceAccessService.assertCanAccessResource(user, caseId, Permissions.CASE_CLOSE);
    }

    const existing = await this.getCase(eventId, caseId, user!);

    const [updated] = await this.db
      .update(cases)
      .set({
        status: 'CLOSED',
        closedAt: new Date(),
        updatedAt: new Date(),
      })
      .where(eq(cases.id, caseId))
      .returning();

    await this.auditService.record({
      action: 'case.closed',
      category: 'case',
      eventId,
      resourceType: 'case',
      resourceId: caseId,
      actorUserId: user?.id,
      metadata: { reason },
    });

    await this.activityService.recordActivity({
      eventId,
      resourceId: caseId,
      activityType: 'case.status_changed',
      actorUserId: user?.id,
      title: `Case ${updated!.caseNumber} closed`,
      reason,
      metadata: { from: existing.status, to: 'CLOSED' },
    });

    await this.searchIndexerService.emitSearchUpsert('case', caseId);

    return {
      ...existing,
      ...updated!,
      openedAt: updated!.openedAt.toISOString(),
      closedAt: updated!.closedAt ? updated!.closedAt.toISOString() : null,
      createdAt: updated!.createdAt.toISOString(),
      updatedAt: updated!.updatedAt.toISOString(),
    };
  }
}
