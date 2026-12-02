import {
  Injectable,
  NotFoundException,
  ForbiddenException,
  BadRequestException,
  ConflictException,
  Logger,
  Optional,
} from '@nestjs/common';
import { eq, and, desc, asc, sql, inArray, isNull, isNotNull, or } from 'drizzle-orm';
import { DatabaseService } from '../database/database.service.js';
import { AuditService } from '../audit/audit.service.js';
import { ActivityService } from '../resources/activity.service.js';
import { ResourceService } from '../resources/resource.service.js';
import { ResourceAccessService } from '../resources/resource-access.service.js';
import { IdentifierAllocatorService } from '../resources/identifier-allocator.service.js';
import {
  courtCases,
  courtCaseParties,
  charges,
  courtExhibits,
  courtHearings,
  courtFilings,
  courtDecisions,
  courtDisclosures,
  courtRequests,
  resources,
  resourceAccessControl,
  cases,
  evidence,
  evidenceCustodyTransfers,
  persons,
  organisations,
  locations,
  organizationalUnits,
  documents,
  labAnalyses,
  forensicAnalyses,
  users,
  eventMemberships,
  membershipUnitAssignments,
  roles,
  roleAssignments,
  auditEvents,
  activityEvents,
  outboxEvents,
  OutboxStatus,
  MembershipStatus,
  ResourceVisibility,
  type ResourceVisibilityValue,
} from '@cyris/db';
import { Permissions, type PermissionKey, generateId } from '@cyris/shared';
import type { AuthenticatedUser } from '../auth/session.service.js';
import type {
  CourtCaseItem,
  CourtCaseDetail,
  CourtCaseParty,
  Charge,
  CourtExhibit,
  CourtHearing,
  CourtFiling,
  CourtDecision,
  CourtTimelineEvent,
  CreateCourtCaseRequest,
  UpdateCourtCaseStatusRequest,
  AddCourtCasePartyRequest,
  CreateChargeRequest,
  UpdateChargeStatusRequest,
  SubmitCourtExhibitRequest,
  DecideCourtExhibitRequest,
  CreateCourtHearingRequest,
  UpdateCourtHearingStatusRequest,
  CreateCourtFilingRequest,
  CreateCourtDecisionRequest,
  CourtQueryFilters,
} from '@cyris/contracts';
import { CourtRequestsService } from './court-requests.service.js';
import {
  DISCLOSABLE_RESOURCE_PERMISSIONS,
  buildCourtResourceHref,
  requiredChargeStatusPermission,
  requiredFilingRolePermission,
  type CourtAuditEntry,
  type CourtDisclosureItem,
  type CourtPrintableReport,
  type CreateCourtDisclosureRequest,
  type RevokeCourtDisclosureRequest,
  type DisclosableResourceType,
} from './court-disclosure.schemas.js';

const courtSourceTypes = {
  evidence: ['evidence'],
  document: ['document'],
  case: ['case'],
  party: ['person', 'organisation'],
  location: ['location'],
} as const;
type CourtSource = keyof typeof courtSourceTypes;

const sourceReadPermission: Readonly<Record<CourtSource, PermissionKey>> = {
  evidence: Permissions.EVIDENCE_READ,
  document: Permissions.DOCUMENT_READ,
  case: Permissions.CASE_READ,
  party: Permissions.REGISTRY_READ,
  location: Permissions.REGISTRY_READ,
};

@Injectable()
export class CourtService {
  private readonly logger = new Logger(CourtService.name);

  constructor(
    private readonly databaseService: DatabaseService,
    private readonly auditService: AuditService,
    private readonly activityService: ActivityService,
    private readonly resourceService: ResourceService,
    private readonly resourceAccessService: ResourceAccessService,
    private readonly identifierAllocator: IdentifierAllocatorService,
    @Optional() private readonly courtRequestsService?: CourtRequestsService
  ) {}

  private get db() {
    return this.databaseService.client;
  }

  private async sourceInEvent(eventId: string, id: string, kind: CourtSource): Promise<boolean> {
    const [row] = await this.db
      .select({ id: resources.id })
      .from(resources)
      .where(
        and(
          eq(resources.id, id),
          eq(resources.eventId, eventId),
          inArray(resources.resourceType, [...courtSourceTypes[kind]])
        )
      )
      .limit(1);
    return Boolean(row);
  }

  private async canReadSource(
    eventId: string,
    id: string,
    kind: CourtSource,
    user: AuthenticatedUser
  ): Promise<boolean> {
    return (
      (await this.sourceInEvent(eventId, id, kind)) &&
      (await this.resourceAccessService.canAccessResource(user, id, sourceReadPermission[kind]))
    );
  }

  private async batchVisibleSources(
    eventId: string,
    ids: string[],
    kind: CourtSource,
    user: AuthenticatedUser
  ): Promise<Set<string>> {
    const unique = Array.from(new Set(ids.filter(Boolean)));
    if (unique.length === 0) return new Set();
    const validRows = await this.db
      .select({ id: resources.id })
      .from(resources)
      .where(
        and(
          inArray(resources.id, unique),
          eq(resources.eventId, eventId),
          inArray(resources.resourceType, [...courtSourceTypes[kind]])
        )
      );
    if (validRows.length === 0) return new Set();
    return this.resourceAccessService.filterAccessibleResourceIds(
      user,
      eventId,
      validRows.map((r) => r.id),
      sourceReadPermission[kind]
    );
  }

  private async assertReadableSource(
    eventId: string,
    id: string,
    kind: CourtSource,
    user: AuthenticatedUser,
    options?: { rejectScenario?: boolean }
  ): Promise<void> {
    const [row] = await this.db
      .select({ id: resources.id, visibility: resources.visibility })
      .from(resources)
      .where(
        and(
          eq(resources.id, id),
          eq(resources.eventId, eventId),
          inArray(resources.resourceType, [...courtSourceTypes[kind]])
        )
      )
      .limit(1);
    if (!row) throw new NotFoundException('Linked source not found in this exercise');
    if (options?.rejectScenario && row.visibility === ResourceVisibility.SCENARIO) {
      const canReadScenario = await this.resourceAccessService.canAccessResource(
        user,
        id,
        sourceReadPermission[kind]
      );
      if (!canReadScenario) {
        throw new NotFoundException('Linked source not found in this exercise');
      }
      throw new ForbiddenException('Scenario-only records cannot be linked into court proceedings');
    }
    await this.resourceAccessService.assertCanAccessResource(user, id, sourceReadPermission[kind]);
  }

  private async canAccessAny(
    user: AuthenticatedUser,
    courtCaseId: string,
    permissions: readonly PermissionKey[]
  ): Promise<boolean> {
    for (const permission of permissions) {
      if (await this.resourceAccessService.canAccessResource(user, courtCaseId, permission)) {
        return true;
      }
    }
    return false;
  }

  private async loadActorProvenance(
    eventId: string,
    userId: string
  ): Promise<{ roles: string[]; units: string[] }> {
    const [membership] = await this.db
      .select({ id: eventMemberships.id })
      .from(eventMemberships)
      .where(
        and(
          eq(eventMemberships.eventId, eventId),
          eq(eventMemberships.userId, userId),
          eq(eventMemberships.status, MembershipStatus.ACTIVE)
        )
      )
      .limit(1);

    if (!membership) return { roles: [], units: [] };

    const [roleRows, unitRows] = await Promise.all([
      this.db
        .select({ name: roles.name })
        .from(roleAssignments)
        .innerJoin(roles, eq(roles.id, roleAssignments.roleId))
        .where(and(eq(roleAssignments.membershipId, membership.id), eq(roles.eventId, eventId))),
      this.db
        .select({ name: organizationalUnits.name })
        .from(membershipUnitAssignments)
        .innerJoin(organizationalUnits, eq(organizationalUnits.id, membershipUnitAssignments.unitId))
        .where(
          and(
            eq(membershipUnitAssignments.membershipId, membership.id),
            eq(organizationalUnits.eventId, eventId),
            isNull(organizationalUnits.archivedAt)
          )
        ),
    ]);

    return {
      roles: Array.from(new Set(roleRows.map((r) => r.name))),
      units: Array.from(new Set(unitRows.map((u) => u.name))),
    };
  }

  private async resolveDisclosableTarget(
    eventId: string,
    resourceId: string,
    resourceType: DisclosableResourceType
  ): Promise<{ identifier: string; title: string; href: string }> {
    const href = buildCourtResourceHref(eventId, resourceType, resourceId);
    if (resourceType === 'evidence') {
      const [row] = await this.db
        .select({ num: evidence.evidenceNumber, title: evidence.title })
        .from(evidence)
        .where(eq(evidence.id, resourceId))
        .limit(1);
      return { identifier: row?.num || 'EV', title: row?.title || 'Evidence', href };
    }
    if (resourceType === 'document') {
      const [row] = await this.db
        .select({ num: documents.documentNumber, title: documents.title })
        .from(documents)
        .where(eq(documents.id, resourceId))
        .limit(1);
      return { identifier: row?.num || 'DOC', title: row?.title || 'Document', href };
    }
    if (resourceType === 'lab_analysis') {
      const [row] = await this.db
        .select({ num: labAnalyses.analysisNumber, title: labAnalyses.analysisType })
        .from(labAnalyses)
        .where(eq(labAnalyses.id, resourceId))
        .limit(1);
      return { identifier: row?.num || 'LAB', title: row?.title || 'Laboratory Report', href };
    }
    const [row] = await this.db
      .select({ num: forensicAnalyses.analysisNumber })
      .from(forensicAnalyses)
      .where(and(eq(forensicAnalyses.id, resourceId), eq(forensicAnalyses.eventId, eventId)))
      .limit(1);
    return { identifier: row?.num || 'FOR', title: row?.num || 'Forensic Report', href };
  }

  /** Reject a court case addressed through another exercise, before any action. */
  async assertCaseInEvent(eventId: string, courtCaseId: string): Promise<void> {
    const [row] = await this.db
      .select({ id: courtCases.id })
      .from(courtCases)
      .innerJoin(resources, eq(resources.id, courtCases.id))
      .where(and(eq(courtCases.id, courtCaseId), eq(courtCases.eventId, eventId), eq(resources.eventId, eventId)))
      .limit(1);
    if (!row) throw new NotFoundException('Court case not found in this exercise');
  }

  /**
   * Creates a new legal matter / court case.
   */
  async createCourtCase(
    eventId: string,
    dto: CreateCourtCaseRequest,
    user: AuthenticatedUser
  ): Promise<CourtCaseDetail> {
    if (dto.originatingCaseId) await this.assertReadableSource(eventId, dto.originatingCaseId, 'case', user);
    if (dto.owningUnitId) {
      const [unit] = await this.db
        .select({ id: organizationalUnits.id })
        .from(organizationalUnits)
        .where(
          and(
            eq(organizationalUnits.id, dto.owningUnitId),
            eq(organizationalUnits.eventId, eventId),
            isNull(organizationalUnits.archivedAt)
          )
        )
        .limit(1);
      if (!unit) throw new NotFoundException('Owning unit not found in this exercise');
    }
    const courtCaseId = generateId();
    const now = new Date();

    const courtCaseNumber = await this.identifierAllocator.allocate(eventId, 'COURT_CASE', 'CRT');

    await this.db.transaction(async (tx) => {
      // 1. Register common resource
      await this.resourceService.registerResource(eventId, 'court_case', {
        id: courtCaseId,
        visibility: (dto.visibility as ResourceVisibilityValue) || ResourceVisibility.EVENT,
        owningUnitId: dto.owningUnitId || null,
        ownerUserId: user.id,
        txClient: tx,
      });

      // 2. Insert court_case row
      await tx.insert(courtCases).values({
        id: courtCaseId,
        courtCaseNumber,
        eventId,
        title: dto.title,
        summary: dto.summary || null,
        status: 'PREPARATION',
        originatingCaseId: dto.originatingCaseId || null,
        openedAt: now,
        createdAt: now,
        updatedAt: now,
      });

      // 3. Link originating investigation case if provided
      if (dto.originatingCaseId) {
        await this.resourceService.createRelationship({
          eventId,
          sourceResourceId: courtCaseId,
          targetResourceId: dto.originatingCaseId,
          relationshipType: 'ORIGINATING_INVESTIGATION',
          createdByUserId: user.id,
          txClient: tx,
        });
      }

      // 4. Outbox for search indexing
      await tx.insert(outboxEvents).values({
        id: generateId(),
        eventType: 'search.upsert',
        status: OutboxStatus.PENDING,
        payload: {
          type: 'court_case',
          id: courtCaseId,
        },
      });
    });

    // 5. Audit
    await this.auditService.record({
      action: 'court.case.created',
      category: 'court',
      eventId,
      resourceType: 'court_case',
      resourceId: courtCaseId,
      actorUserId: user.id,
      metadata: {
        courtCaseNumber,
        title: dto.title,
        originatingCaseId: dto.originatingCaseId || null,
      },
    });

    // 6. Activity
    await this.activityService.recordActivity({
      eventId,
      resourceId: courtCaseId,
      activityType: 'court.case.created',
      actorUserId: user.id,
      title: `Court Case Opened: ${courtCaseNumber} — ${dto.title}`,
      summary: dto.summary || 'Initial preparation of legal proceedings',
    });

    return this.getCourtCaseDetail(courtCaseId, user);
  }

  /**
   * Updates Court Case lifecycle status.
   */
  async updateStatus(
    courtCaseId: string,
    dto: UpdateCourtCaseStatusRequest,
    user: AuthenticatedUser
  ): Promise<CourtCaseDetail> {
    await this.resourceAccessService.assertCanAccessResource(user, courtCaseId, Permissions.COURT_UPDATE);
    if (dto.status === 'DECIDED') {
      await this.resourceAccessService.assertCanAccessResource(
        user,
        courtCaseId,
        Permissions.COURT_DECISION_CREATE
      );
    }

    const [existing] = await this.db
      .select()
      .from(courtCases)
      .where(eq(courtCases.id, courtCaseId))
      .limit(1);

    if (!existing) {
      throw new NotFoundException(`Court case '${courtCaseId}' not found`);
    }

    const now = new Date();
    const updateData: Partial<typeof courtCases.$inferInsert> = {
      status: dto.status,
      updatedAt: now,
    };

    if (dto.status === 'CLOSED' && !existing.closedAt) {
      updateData.closedAt = now;
    } else if (dto.status !== 'CLOSED' && existing.status === 'CLOSED') {
      updateData.closedAt = null;
    }
    if (dto.summary !== undefined) {
      updateData.summary = dto.summary;
    }

    await this.db.update(courtCases).set(updateData).where(eq(courtCases.id, courtCaseId));

    // Audit
    await this.auditService.record({
      action: 'court.case.status_updated',
      category: 'court',
      eventId: existing.eventId,
      resourceType: 'court_case',
      resourceId: courtCaseId,
      actorUserId: user.id,
      metadata: {
        courtCaseNumber: existing.courtCaseNumber,
        previousStatus: existing.status,
        newStatus: dto.status,
      },
    });

    // Activity
    await this.activityService.recordActivity({
      eventId: existing.eventId,
      resourceId: courtCaseId,
      activityType: 'court.case.status_updated',
      actorUserId: user.id,
      title: `Court Case Status: ${existing.courtCaseNumber} is now ${dto.status}`,
      summary: dto.summary || `Lifecycle transition to ${dto.status}`,
    });

    // Reindex search
    await this.db.insert(outboxEvents).values({
      id: generateId(),
      eventType: 'search.upsert',
      status: OutboxStatus.PENDING,
      payload: {
        type: 'court_case',
        id: courtCaseId,
      },
    });

    return this.getCourtCaseDetail(courtCaseId, user);
  }

  /**
   * Adds a party / role to a court case (references existing Person or Organisation).
   */
  async addParty(
    courtCaseId: string,
    dto: AddCourtCasePartyRequest,
    user: AuthenticatedUser
  ): Promise<CourtCaseParty> {
    await this.resourceAccessService.assertCanAccessResource(user, courtCaseId, Permissions.COURT_ASSIGN);

    const [courtCase] = await this.db
      .select({
        eventId: courtCases.eventId,
        courtCaseNumber: courtCases.courtCaseNumber,
        status: courtCases.status,
      })
      .from(courtCases)
      .where(eq(courtCases.id, courtCaseId))
      .limit(1);

    if (!courtCase) {
      throw new NotFoundException(`Court case '${courtCaseId}' not found`);
    }
    if (courtCase.status === 'CLOSED') {
      throw new ConflictException('Closed legal matters cannot be modified');
    }

    await this.assertReadableSource(courtCase.eventId, dto.partyResourceId, 'party', user, {
      rejectScenario: true,
    });
    const partyId = generateId();
    const now = new Date();

    const created = await this.db.transaction(async (tx) => {
      const [party] = await tx
        .insert(courtCaseParties)
        .values({
          id: partyId,
          courtCaseId,
          partyResourceId: dto.partyResourceId,
          partyRole: dto.partyRole,
          notes: dto.notes || null,
          createdAt: now,
        })
        .returning();

      // Link in resource relationships
      await this.resourceService.createRelationship({
        eventId: courtCase.eventId,
        sourceResourceId: courtCaseId,
        targetResourceId: dto.partyResourceId,
        txClient: tx,
        relationshipType: `PARTY_${dto.partyRole}`,
        createdByUserId: user.id,
      });

      // Audit
      await this.auditService.record({
        txClient: tx,
        action: 'court.party.added',
        category: 'court',
        eventId: courtCase.eventId,
        resourceType: 'court_case_party',
        resourceId: partyId,
        actorUserId: user.id,
        metadata: {
          courtCaseNumber: courtCase.courtCaseNumber,
          partyResourceId: dto.partyResourceId,
          partyRole: dto.partyRole,
        },
      });

      // Activity
      await this.activityService.recordActivity(
        {
          eventId: courtCase.eventId,
          resourceId: courtCaseId,
          activityType: 'court.party.added',
          relatedResourceIds: [dto.partyResourceId],
          actorUserId: user.id,
          title: `Party Added to ${courtCase.courtCaseNumber}: ${dto.partyRole}`,
          summary: dto.notes || `Assigned role ${dto.partyRole}`,
        },
        tx
      );
      return party!;
    });

    return {
      id: created!.id,
      courtCaseId: created!.courtCaseId,
      partyResourceId: created!.partyResourceId,
      partyRole: created!.partyRole,
      notes: created!.notes,
      createdAt: created!.createdAt.toISOString(),
    };
  }

  /**
   * Adds a fictional/scenario-friendly charge to a court case (Prosecutor authority only).
   */
  async createCharge(
    courtCaseId: string,
    dto: CreateChargeRequest,
    user: AuthenticatedUser
  ): Promise<Charge> {
    await this.resourceAccessService.assertCanAccessResource(
      user,
      courtCaseId,
      Permissions.COURT_CHARGE_MANAGE
    );

    const [courtCase] = await this.db
      .select({
        eventId: courtCases.eventId,
        courtCaseNumber: courtCases.courtCaseNumber,
        status: courtCases.status,
      })
      .from(courtCases)
      .where(eq(courtCases.id, courtCaseId))
      .limit(1);

    if (!courtCase) {
      throw new NotFoundException(`Court case '${courtCaseId}' not found`);
    }
    if (courtCase.status === 'CLOSED') {
      throw new ConflictException('Closed legal matters cannot accept new charges');
    }

    if (dto.relatedCaseResourceId) {
      await this.assertReadableSource(courtCase.eventId, dto.relatedCaseResourceId, 'case', user);
    }
    const chargeId = generateId();
    const now = new Date();

    const [created] = await this.db
      .insert(charges)
      .values({
        id: chargeId,
        courtCaseId,
        code: dto.code || null,
        title: dto.title,
        description: dto.description,
        status: 'FILED',
        relatedCaseResourceId: dto.relatedCaseResourceId || null,
        createdAt: now,
        updatedAt: now,
      })
      .returning();

    // Audit
    await this.auditService.record({
      action: 'court.charge.added',
      category: 'court',
      eventId: courtCase.eventId,
      resourceType: 'charge',
      resourceId: chargeId,
      actorUserId: user.id,
      metadata: {
        courtCaseNumber: courtCase.courtCaseNumber,
        code: dto.code || null,
        title: dto.title,
      },
    });

    // Activity
    await this.activityService.recordActivity({
      eventId: courtCase.eventId,
      resourceId: courtCaseId,
      activityType: 'court.charge.added',
      actorUserId: user.id,
      title: `Charge Filed: ${dto.code ? `[${dto.code}] ` : ''}${dto.title}`,
      summary: dto.description.slice(0, 150),
    });

    return {
      id: created!.id,
      courtCaseId: created!.courtCaseId,
      code: created!.code,
      title: created!.title,
      description: created!.description,
      status: created!.status,
      relatedCaseResourceId: created!.relatedCaseResourceId,
      createdAt: created!.createdAt.toISOString(),
      updatedAt: created!.updatedAt.toISOString(),
    };
  }

  /**
   * Updates charge disposition status with strict prosecutorial vs judicial separation.
   */
  async updateChargeStatus(
    courtCaseId: string,
    chargeId: string,
    dto: UpdateChargeStatusRequest,
    user: AuthenticatedUser
  ): Promise<Charge> {
    const initialPermission = requiredChargeStatusPermission(dto.status);
    await this.resourceAccessService.assertCanAccessResource(user, courtCaseId, initialPermission);

    const [courtCase] = await this.db
      .select({
        eventId: courtCases.eventId,
        courtCaseNumber: courtCases.courtCaseNumber,
        status: courtCases.status,
      })
      .from(courtCases)
      .where(eq(courtCases.id, courtCaseId))
      .limit(1);

    if (!courtCase) {
      throw new NotFoundException(`Court case '${courtCaseId}' not found`);
    }
    if (courtCase.status === 'CLOSED') {
      throw new ConflictException('Closed legal matters cannot modify charge disposition');
    }

    const [existing] = await this.db
      .select()
      .from(charges)
      .where(and(eq(charges.id, chargeId), eq(charges.courtCaseId, courtCaseId)))
      .limit(1);

    if (!existing) {
      throw new NotFoundException(`Charge '${chargeId}' not found in this court case`);
    }

    // Once a judicial disposition exists (anything other than FILED), ONLY judicial authority
    // (COURT_DECISION_CREATE) may modify or revert the charge status.
    const transitionPermission = requiredChargeStatusPermission(dto.status, existing.status);
    if (transitionPermission !== initialPermission) {
      await this.resourceAccessService.assertCanAccessResource(user, courtCaseId, transitionPermission);
    }

    const now = new Date();
    const updated = await this.db.transaction(async (tx) => {
      const [row] = await tx
        .update(charges)
        .set({ status: dto.status, updatedAt: now })
        .where(and(eq(charges.id, chargeId), eq(charges.courtCaseId, courtCaseId)))
        .returning();

      await this.auditService.record({
        txClient: tx,
        action: 'court.charge.status_updated',
        category: 'court',
        eventId: courtCase.eventId,
        resourceType: 'charge',
        resourceId: chargeId,
        actorUserId: user.id,
        metadata: {
          courtCaseNumber: courtCase.courtCaseNumber,
          title: existing.title,
          previousStatus: existing.status,
          newStatus: dto.status,
        },
      });

      await this.activityService.recordActivity(
        {
          eventId: courtCase.eventId,
          resourceId: courtCaseId,
          activityType: 'court.charge.status_updated',
          actorUserId: user.id,
          title: `Charge Status Updated: ${existing.title} -> ${dto.status}`,
          summary: `Previous status: ${existing.status}`,
        },
        tx
      );
      return row!;
    });

    const relatedVisible =
      updated.relatedCaseResourceId &&
      (await this.canReadSource(courtCase.eventId, updated.relatedCaseResourceId, 'case', user));

    return {
      id: updated.id,
      courtCaseId: updated.courtCaseId,
      code: updated.code,
      title: updated.title,
      description: updated.description,
      status: updated.status,
      relatedCaseResourceId: relatedVisible ? updated.relatedCaseResourceId : null,
      createdAt: updated.createdAt.toISOString(),
      updatedAt: updated.updatedAt.toISOString(),
    };
  }

  /**
   * Submits existing Evidence as a Court Exhibit.
   * STRICT: Never duplicates Evidence row and never auto-discloses RESTRICTED evidence.
   */
  async submitExhibit(
    courtCaseId: string,
    dto: SubmitCourtExhibitRequest,
    user: AuthenticatedUser
  ): Promise<CourtExhibit> {
    await this.resourceAccessService.assertCanAccessResource(
      user,
      courtCaseId,
      Permissions.COURT_EXHIBIT_SUBMIT
    );

    const [courtCase] = await this.db
      .select({
        eventId: courtCases.eventId,
        courtCaseNumber: courtCases.courtCaseNumber,
        status: courtCases.status,
      })
      .from(courtCases)
      .where(eq(courtCases.id, courtCaseId))
      .limit(1);

    if (!courtCase) {
      throw new NotFoundException(`Court case '${courtCaseId}' not found`);
    }
    if (courtCase.status === 'CLOSED') {
      throw new ConflictException('Closed legal matters cannot accept new exhibits');
    }

    await this.assertReadableSource(courtCase.eventId, dto.evidenceId, 'evidence', user, {
      rejectScenario: true,
    });
    if (dto.documentId) {
      await this.assertReadableSource(courtCase.eventId, dto.documentId, 'document', user, {
        rejectScenario: true,
      });
    }

    // Verify canonical evidence exists
    const [ev] = await this.db
      .select({ id: evidence.id, evidenceNumber: evidence.evidenceNumber, description: evidence.description })
      .from(evidence)
      .where(eq(evidence.id, dto.evidenceId))
      .limit(1);

    if (!ev) {
      throw new NotFoundException(`Canonical evidence item '${dto.evidenceId}' not found`);
    }

    const [duplicate] = await this.db
      .select({ id: courtExhibits.id })
      .from(courtExhibits)
      .where(and(eq(courtExhibits.courtCaseId, courtCaseId), eq(courtExhibits.evidenceId, dto.evidenceId)))
      .limit(1);
    if (duplicate) {
      throw new ConflictException('Evidence is already submitted as an exhibit in this court case');
    }

    // Determine exhibit number if not provided
    let exhibitNumber = dto.exhibitNumber;
    if (!exhibitNumber) {
      const existingExhibits = await this.db
        .select({ id: courtExhibits.id })
        .from(courtExhibits)
        .where(eq(courtExhibits.courtCaseId, courtCaseId));
      exhibitNumber = `EX-${String(existingExhibits.length + 1).padStart(2, '0')}`;
    }

    const exhibitId = generateId();
    const now = new Date();

    const [created] = await this.db
      .insert(courtExhibits)
      .values({
        id: exhibitId,
        courtCaseId,
        evidenceId: dto.evidenceId,
        documentId: dto.documentId || null,
        exhibitNumber,
        status: 'SUBMITTED',
        proposedByUserId: user.id,
        proposedAt: now,
        createdAt: now,
        updatedAt: now,
      })
      .returning();

    // Link relationship
    await this.resourceService.createRelationship({
      eventId: courtCase.eventId,
      sourceResourceId: courtCaseId,
      targetResourceId: dto.evidenceId,
      relationshipType: 'SUBMITTED_EXHIBIT',
      createdByUserId: user.id,
      metadata: { exhibitNumber },
    });

    // Audit
    await this.auditService.record({
      action: 'court.exhibit.submitted',
      category: 'court',
      eventId: courtCase.eventId,
      resourceType: 'court_exhibit',
      resourceId: exhibitId,
      actorUserId: user.id,
      metadata: {
        courtCaseNumber: courtCase.courtCaseNumber,
        exhibitNumber,
        evidenceNumber: ev.evidenceNumber,
      },
    });

    // Activity
    await this.activityService.recordActivity({
      eventId: courtCase.eventId,
      resourceId: courtCaseId,
      activityType: 'court.exhibit.submitted',
      relatedResourceIds: dto.documentId ? [dto.evidenceId, dto.documentId] : [dto.evidenceId],
      actorUserId: user.id,
      title: `Exhibit Submitted: ${exhibitNumber} (${ev.evidenceNumber})`,
      summary: `Evidence ${ev.evidenceNumber} submitted to court for admission`,
    });

    return {
      id: created!.id,
      courtCaseId: created!.courtCaseId,
      evidenceId: created!.evidenceId,
      evidenceNumber: ev.evidenceNumber,
      evidenceDescription: ev.description || undefined,
      documentId: created!.documentId,
      exhibitNumber: created!.exhibitNumber,
      status: created!.status,
      proposedByUserId: created!.proposedByUserId,
      proposedAt: created!.proposedAt.toISOString(),
      decisionByUserId: created!.decisionByUserId,
      decidedAt: created!.decidedAt ? created!.decidedAt.toISOString() : null,
      decisionReason: created!.decisionReason,
      chainOfCustodyCount: 0,
      createdAt: created!.createdAt.toISOString(),
      updatedAt: created!.updatedAt.toISOString(),
    };
  }

  /**
   * Judicial ruling on Exhibit admissibility: ADMITTED, EXCLUDED, or WITHDRAWN.
   */
  async decideExhibit(
    courtCaseId: string,
    exhibitId: string,
    dto: DecideCourtExhibitRequest,
    user: AuthenticatedUser
  ): Promise<CourtExhibit> {
    await this.resourceAccessService.assertCanAccessResource(
      user,
      courtCaseId,
      Permissions.COURT_EXHIBIT_DECIDE
    );

    const [courtCase] = await this.db
      .select({
        eventId: courtCases.eventId,
        courtCaseNumber: courtCases.courtCaseNumber,
        status: courtCases.status,
      })
      .from(courtCases)
      .where(eq(courtCases.id, courtCaseId))
      .limit(1);

    if (!courtCase) {
      throw new NotFoundException(`Court case '${courtCaseId}' not found`);
    }
    if (courtCase.status === 'CLOSED') {
      throw new ConflictException('Closed legal matters cannot decide exhibits');
    }

    const [exhibit] = await this.db
      .select()
      .from(courtExhibits)
      .where(and(eq(courtExhibits.id, exhibitId), eq(courtExhibits.courtCaseId, courtCaseId)))
      .limit(1);

    if (!exhibit) {
      throw new NotFoundException(`Court exhibit '${exhibitId}' not found`);
    }

    await this.assertReadableSource(courtCase.eventId, exhibit.evidenceId, 'evidence', user);
    if (exhibit.documentId) {
      await this.assertReadableSource(courtCase.eventId, exhibit.documentId, 'document', user);
    }
    const now = new Date();
    const [updated] = await this.db
      .update(courtExhibits)
      .set({
        status: dto.status,
        decisionByUserId: user.id,
        decidedAt: now,
        decisionReason: dto.decisionReason,
        updatedAt: now,
      })
      .where(eq(courtExhibits.id, exhibitId))
      .returning();

    const action = {
      ADMITTED: 'court.exhibit.admitted',
      EXCLUDED: 'court.exhibit.excluded',
      WITHDRAWN: 'court.exhibit.withdrawn',
    }[dto.status];

    // Audit
    await this.auditService.record({
      action,
      category: 'court',
      eventId: courtCase.eventId,
      resourceType: 'court_exhibit',
      resourceId: exhibitId,
      actorUserId: user.id,
      metadata: {
        courtCaseNumber: courtCase.courtCaseNumber,
        exhibitNumber: exhibit.exhibitNumber,
        decisionReason: dto.decisionReason,
      },
    });

    // Activity
    await this.activityService.recordActivity({
      eventId: courtCase.eventId,
      resourceId: courtCaseId,
      activityType: action,
      relatedResourceIds: exhibit.documentId ? [exhibit.evidenceId, exhibit.documentId] : [exhibit.evidenceId],
      actorUserId: user.id,
      title: `Exhibit ${dto.status}: ${exhibit.exhibitNumber}`,
      summary: dto.decisionReason,
    });

    const [[ev], [doc], [custody]] = await Promise.all([
      this.db
        .select({ evidenceNumber: evidence.evidenceNumber, description: evidence.description })
        .from(evidence)
        .where(eq(evidence.id, exhibit.evidenceId))
        .limit(1),
      exhibit.documentId
        ? this.db
            .select({ title: documents.title })
            .from(documents)
            .where(eq(documents.id, exhibit.documentId))
            .limit(1)
        : Promise.resolve([undefined]),
      this.db
        .select({ count: sql<number>`count(*)::int` })
        .from(evidenceCustodyTransfers)
        .where(eq(evidenceCustodyTransfers.evidenceId, exhibit.evidenceId)),
    ]);

    return {
      id: updated!.id,
      courtCaseId: updated!.courtCaseId,
      evidenceId: updated!.evidenceId,
      evidenceNumber: ev?.evidenceNumber,
      evidenceDescription: ev?.description || undefined,
      documentId: updated!.documentId,
      documentTitle: doc?.title || undefined,
      exhibitNumber: updated!.exhibitNumber,
      status: updated!.status,
      proposedByUserId: updated!.proposedByUserId,
      proposedAt: updated!.proposedAt.toISOString(),
      decisionByUserId: updated!.decisionByUserId,
      decidedAt: updated!.decidedAt ? updated!.decidedAt.toISOString() : null,
      decisionReason: updated!.decisionReason,
      chainOfCustodyCount: custody?.count ?? 0,
      createdAt: updated!.createdAt.toISOString(),
      updatedAt: updated!.updatedAt.toISOString(),
    };
  }

  /**
   * Schedules a Court Hearing (Judicial authority).
   */
  async createHearing(
    courtCaseId: string,
    dto: CreateCourtHearingRequest,
    user: AuthenticatedUser
  ): Promise<CourtHearing> {
    await this.resourceAccessService.assertCanAccessResource(
      user,
      courtCaseId,
      Permissions.COURT_HEARING_MANAGE
    );

    const [courtCase] = await this.db
      .select({
        eventId: courtCases.eventId,
        courtCaseNumber: courtCases.courtCaseNumber,
        status: courtCases.status,
      })
      .from(courtCases)
      .where(eq(courtCases.id, courtCaseId))
      .limit(1);

    if (!courtCase) {
      throw new NotFoundException(`Court case '${courtCaseId}' not found`);
    }
    if (courtCase.status === 'CLOSED') {
      throw new ConflictException('Closed legal matters cannot schedule hearings');
    }

    if (dto.locationResourceId) {
      await this.assertReadableSource(courtCase.eventId, dto.locationResourceId, 'location', user);
    }
    const hearingId = generateId();
    const now = new Date();

    const [created] = await this.db
      .insert(courtHearings)
      .values({
        id: hearingId,
        courtCaseId,
        title: dto.title,
        scheduledAt: new Date(dto.scheduledAt),
        status: 'SCHEDULED',
        locationResourceId: dto.locationResourceId || null,
        notes: dto.notes || null,
        createdAt: now,
        updatedAt: now,
      })
      .returning();

    // Audit
    await this.auditService.record({
      action: 'court.hearing.scheduled',
      category: 'court',
      eventId: courtCase.eventId,
      resourceType: 'court_hearing',
      resourceId: hearingId,
      actorUserId: user.id,
      metadata: {
        courtCaseNumber: courtCase.courtCaseNumber,
        title: dto.title,
        scheduledAt: dto.scheduledAt,
      },
    });

    // Activity
    await this.activityService.recordActivity({
      eventId: courtCase.eventId,
      resourceId: courtCaseId,
      activityType: 'court.hearing.scheduled',
      actorUserId: user.id,
      title: `Hearing Scheduled: ${dto.title}`,
      summary: `Scheduled for ${dto.scheduledAt}`,
    });

    return {
      id: created!.id,
      courtCaseId: created!.courtCaseId,
      title: created!.title,
      scheduledAt: created!.scheduledAt.toISOString(),
      startedAt: null,
      endedAt: null,
      status: created!.status,
      locationResourceId: created!.locationResourceId,
      notes: created!.notes,
      createdAt: created!.createdAt.toISOString(),
      updatedAt: created!.updatedAt.toISOString(),
    };
  }

  /**
   * Updates hearing lifecycle: SCHEDULED -> IN_SESSION -> COMPLETED
   */
  async updateHearingStatus(
    courtCaseId: string,
    hearingId: string,
    dto: UpdateCourtHearingStatusRequest,
    user: AuthenticatedUser
  ): Promise<CourtHearing> {
    await this.resourceAccessService.assertCanAccessResource(
      user,
      courtCaseId,
      Permissions.COURT_HEARING_MANAGE
    );

    const [courtCase] = await this.db
      .select({
        eventId: courtCases.eventId,
        courtCaseNumber: courtCases.courtCaseNumber,
        status: courtCases.status,
      })
      .from(courtCases)
      .where(eq(courtCases.id, courtCaseId))
      .limit(1);

    if (!courtCase) {
      throw new NotFoundException(`Court case '${courtCaseId}' not found`);
    }
    if (courtCase.status === 'CLOSED') {
      throw new ConflictException('Closed legal matters cannot update hearings');
    }

    const [hearing] = await this.db
      .select()
      .from(courtHearings)
      .where(and(eq(courtHearings.id, hearingId), eq(courtHearings.courtCaseId, courtCaseId)))
      .limit(1);

    if (!hearing) {
      throw new NotFoundException(`Hearing '${hearingId}' not found`);
    }

    const now = new Date();
    const updateData: Partial<typeof courtHearings.$inferInsert> = {
      status: dto.status,
      updatedAt: now,
    };

    if (dto.status === 'IN_SESSION' && !hearing.startedAt) {
      updateData.startedAt = now;
    } else if (dto.status === 'COMPLETED' && !hearing.endedAt) {
      updateData.endedAt = now;
    }
    if (dto.notes !== undefined) {
      updateData.notes = dto.notes;
    }

    const [updated] = await this.db
      .update(courtHearings)
      .set(updateData)
      .where(eq(courtHearings.id, hearingId))
      .returning();

    const activityType =
      dto.status === 'IN_SESSION'
        ? 'court.hearing.started'
        : dto.status === 'COMPLETED'
        ? 'court.hearing.completed'
        : 'court.hearing.updated';

    // Audit
    await this.auditService.record({
      action: activityType,
      category: 'court',
      eventId: courtCase.eventId,
      resourceType: 'court_hearing',
      resourceId: hearingId,
      actorUserId: user.id,
      metadata: {
        courtCaseNumber: courtCase.courtCaseNumber,
        previousStatus: hearing.status,
        newStatus: dto.status,
      },
    });

    // Activity
    await this.activityService.recordActivity({
      eventId: courtCase.eventId,
      resourceId: courtCaseId,
      activityType,
      actorUserId: user.id,
      title: `Hearing ${dto.status}: ${hearing.title}`,
      summary: dto.notes || `Session transitioned to ${dto.status}`,
    });

    const locationVisible =
      updated!.locationResourceId &&
      (await this.canReadSource(courtCase.eventId, updated!.locationResourceId, 'location', user));
    let locationName: string | undefined;
    if (locationVisible && updated!.locationResourceId) {
      const [loc] = await this.db
        .select({ name: locations.name })
        .from(locations)
        .where(eq(locations.id, updated!.locationResourceId))
        .limit(1);
      locationName = loc?.name;
    }

    return {
      id: updated!.id,
      courtCaseId: updated!.courtCaseId,
      title: updated!.title,
      scheduledAt: updated!.scheduledAt.toISOString(),
      startedAt: updated!.startedAt ? updated!.startedAt.toISOString() : null,
      endedAt: updated!.endedAt ? updated!.endedAt.toISOString() : null,
      status: updated!.status,
      locationResourceId: locationVisible ? updated!.locationResourceId : null,
      locationName,
      notes: updated!.notes,
      createdAt: updated!.createdAt.toISOString(),
      updatedAt: updated!.updatedAt.toISOString(),
    };
  }

  /**
   * Files a legal submission referencing a shared Document.
   * Enforces strict role separation for prosecutorial (INDICTMENT) and judicial (ORDER/JUDGMENT) filings.
   */
  async createFiling(
    courtCaseId: string,
    dto: CreateCourtFilingRequest,
    user: AuthenticatedUser
  ): Promise<CourtFiling> {
    await this.resourceAccessService.assertCanAccessResource(
      user,
      courtCaseId,
      Permissions.COURT_FILING_CREATE
    );

    const rolePerm = requiredFilingRolePermission(dto.filingType);
    if (rolePerm) {
      await this.resourceAccessService.assertCanAccessResource(user, courtCaseId, rolePerm);
    }

    const [courtCase] = await this.db
      .select({
        eventId: courtCases.eventId,
        courtCaseNumber: courtCases.courtCaseNumber,
        status: courtCases.status,
      })
      .from(courtCases)
      .where(eq(courtCases.id, courtCaseId))
      .limit(1);

    if (!courtCase) {
      throw new NotFoundException(`Court case '${courtCaseId}' not found`);
    }
    if (courtCase.status === 'CLOSED') {
      throw new ConflictException('Closed legal matters cannot accept new filings');
    }

    await this.assertReadableSource(courtCase.eventId, dto.documentId, 'document', user, {
      rejectScenario: true,
    });

    // Verify document exists
    const [doc] = await this.db
      .select({ id: documents.id, title: documents.title, documentNumber: documents.documentNumber })
      .from(documents)
      .where(eq(documents.id, dto.documentId))
      .limit(1);

    if (!doc) {
      throw new NotFoundException(`Shared document '${dto.documentId}' not found`);
    }

    const filingId = generateId();
    const now = new Date();

    const [created] = await this.db
      .insert(courtFilings)
      .values({
        id: filingId,
        courtCaseId,
        documentId: dto.documentId,
        filingType: dto.filingType,
        filedByUserId: user.id,
        filedAt: now,
        notes: dto.notes || null,
        createdAt: now,
      })
      .returning();

    // Link relationship
    await this.resourceService.createRelationship({
      eventId: courtCase.eventId,
      sourceResourceId: courtCaseId,
      targetResourceId: dto.documentId,
      relationshipType: 'COURT_FILING_DOCUMENT',
      createdByUserId: user.id,
      metadata: { filingType: dto.filingType },
    });

    // Audit
    await this.auditService.record({
      action: 'court.filing.created',
      category: 'court',
      eventId: courtCase.eventId,
      resourceType: 'court_filing',
      resourceId: filingId,
      actorUserId: user.id,
      metadata: {
        courtCaseNumber: courtCase.courtCaseNumber,
        filingType: dto.filingType,
        documentTitle: doc.title,
        documentNumber: doc.documentNumber || null,
      },
    });

    // Activity
    await this.activityService.recordActivity({
      eventId: courtCase.eventId,
      resourceId: courtCaseId,
      activityType: 'court.filing.created',
      relatedResourceIds: [dto.documentId],
      actorUserId: user.id,
      title: `Legal Filing Submitted: ${dto.filingType}`,
      summary: `${doc.documentNumber || doc.title} filed by ${user.displayName || user.email}`,
    });

    return {
      id: created!.id,
      courtCaseId: created!.courtCaseId,
      documentId: created!.documentId,
      documentTitle: doc.title,
      documentNumber: doc.documentNumber || undefined,
      filingType: created!.filingType,
      filedByUserId: created!.filedByUserId,
      filedAt: created!.filedAt.toISOString(),
      notes: created!.notes,
      createdAt: created!.createdAt.toISOString(),
    };
  }

  /**
   * Issues a court verdict / decision (Judicial authority only).
   */
  async createDecision(
    courtCaseId: string,
    dto: CreateCourtDecisionRequest,
    user: AuthenticatedUser
  ): Promise<CourtDecision> {
    await this.resourceAccessService.assertCanAccessResource(
      user,
      courtCaseId,
      Permissions.COURT_DECISION_CREATE
    );

    const now = new Date();
    const created = await this.db.transaction(async (tx) => {
      const [courtCase] = await tx
        .select()
        .from(courtCases)
        .where(eq(courtCases.id, courtCaseId))
        .for('update')
        .limit(1);
      if (!courtCase) throw new NotFoundException('Court case not found');
      if (courtCase.status === 'CLOSED') {
        throw new BadRequestException('Reopen the court case before recording a decision');
      }
      if (dto.documentId) {
        await this.assertReadableSource(courtCase.eventId, dto.documentId, 'document', user, {
          rejectScenario: true,
        });
      }

      const [decision] = await tx
        .insert(courtDecisions)
        .values({
          id: generateId(),
          courtCaseId,
          decisionType: dto.decisionType,
          summary: dto.summary,
          reasoning: dto.reasoning || null,
          decidedAt: now,
          decidedByUserId: user.id,
          documentId: dto.documentId || null,
          createdAt: now,
        })
        .returning();
      await tx
        .update(courtCases)
        .set({
          status: dto.decisionType === 'INTERLOCUTORY_ORDER' ? courtCase.status : 'DECIDED',
          updatedAt: now,
        })
        .where(eq(courtCases.id, courtCaseId));
      await this.auditService.record({
        action: 'court.decision.issued',
        category: 'court',
        eventId: courtCase.eventId,
        resourceType: 'court_decision',
        resourceId: decision!.id,
        actorUserId: user.id,
        metadata: { courtCaseNumber: courtCase.courtCaseNumber, decisionType: dto.decisionType },
        txClient: tx,
      });
      await this.activityService.recordActivity(
        {
          eventId: courtCase.eventId,
          resourceId: courtCaseId,
          activityType: 'court.decision.issued',
          actorUserId: user.id,
          title: `Judicial Decision Issued: ${dto.decisionType}`,
          summary: dto.summary,
        },
        tx
      );
      await tx.insert(outboxEvents).values({
        id: generateId(),
        eventType: 'search.upsert',
        status: OutboxStatus.PENDING,
        payload: { type: 'court_case', id: courtCaseId },
      });
      return decision!;
    });

    return {
      id: created.id,
      courtCaseId: created.courtCaseId,
      decisionType: created.decisionType,
      summary: created.summary,
      reasoning: created.reasoning,
      decidedAt: created.decidedAt.toISOString(),
      decidedByUserId: created.decidedByUserId,
      documentId: created.documentId,
      createdAt: created.createdAt.toISOString(),
    };
  }

  /**
   * Explicitly grants controlled disclosure of a single authorized resource
   * (evidence, document, approved lab report, or approved forensic report)
   * to a single active exercise user or unit, with immutable audit provenance.
   * Never auto-discloses unrelated restricted records or SCENARIO records.
   */
  async discloseResource(
    eventId: string,
    courtCaseId: string,
    dto: CreateCourtDisclosureRequest,
    user: AuthenticatedUser
  ): Promise<CourtDisclosureItem> {
    await this.assertCaseInEvent(eventId, courtCaseId);
    await this.resourceAccessService.assertCanAccessResource(user, courtCaseId, Permissions.COURT_READ);

    const canDiscloseInCourt = await this.canAccessAny(user, courtCaseId, [
      Permissions.COURT_EXHIBIT_SUBMIT,
      Permissions.COURT_EXHIBIT_DECIDE,
      Permissions.COURT_UPDATE,
      Permissions.COURT_REQUEST_RESPOND,
    ]);
    if (!canDiscloseInCourt) {
      throw new ForbiddenException('Missing court authority to grant controlled disclosure');
    }

    const [courtCase] = await this.db
      .select({
        id: courtCases.id,
        eventId: courtCases.eventId,
        courtCaseNumber: courtCases.courtCaseNumber,
        status: courtCases.status,
      })
      .from(courtCases)
      .where(and(eq(courtCases.id, courtCaseId), eq(courtCases.eventId, eventId)))
      .limit(1);

    if (!courtCase) throw new NotFoundException('Court case not found in this exercise');
    if (courtCase.status === 'CLOSED') {
      throw new ConflictException('Closed legal matters cannot grant new disclosures');
    }

    const [source] = await this.db
      .select({
        id: resources.id,
        eventId: resources.eventId,
        resourceType: resources.resourceType,
        visibility: resources.visibility,
        owningUnitId: resources.owningUnitId,
        ownerUserId: resources.ownerUserId,
      })
      .from(resources)
      .where(and(eq(resources.id, dto.resourceId), eq(resources.eventId, eventId)))
      .limit(1);

    if (!source) {
      throw new NotFoundException('Target resource not found in this exercise');
    }

    // Eliminate existence/visibility/type oracles: check readability FIRST before revealing
    // whether a resource is SCENARIO-scoped or non-disclosable.
    const readPermForType: Readonly<Record<string, PermissionKey>> = {
      ...DISCLOSABLE_RESOURCE_PERMISSIONS,
      case: Permissions.CASE_READ,
      incident: Permissions.INCIDENT_READ,
      person: Permissions.REGISTRY_READ,
      organisation: Permissions.REGISTRY_READ,
      location: Permissions.REGISTRY_READ,
      vehicle: Permissions.REGISTRY_READ,
      device: Permissions.REGISTRY_READ,
      weapon: Permissions.REGISTRY_READ,
      licence: Permissions.REGISTRY_READ,
      medical_encounter: Permissions.MEDICAL_READ,
      operational_task: Permissions.TASK_READ,
      task: Permissions.TASK_READ,
      court_case: Permissions.COURT_READ,
    };
    const readPerm = Object.hasOwn(readPermForType, source.resourceType)
      ? readPermForType[source.resourceType]
      : undefined;
    const canReadSource = readPerm
      ? await this.resourceAccessService.canAccessResource(user, dto.resourceId, readPerm)
      : false;
    if (!canReadSource) {
      throw new NotFoundException('Target resource not found in this exercise');
    }
    if (source.visibility === ResourceVisibility.SCENARIO) {
      throw new ForbiddenException('Scenario-only records cannot be disclosed through court proceedings');
    }
    if (!Object.hasOwn(DISCLOSABLE_RESOURCE_PERMISSIONS, source.resourceType)) {
      throw new BadRequestException('Only evidence, documents, and approved specialist reports can be disclosed');
    }
    const disclosableType = source.resourceType as DisclosableResourceType;

    // Block unapproved lab or forensic drafts from ever being disclosed
    if (disclosableType === 'lab_analysis') {
      const [lab] = await this.db
        .select({ status: labAnalyses.status, approvedAt: labAnalyses.approvedAt })
        .from(labAnalyses)
        .where(eq(labAnalyses.id, dto.resourceId))
        .limit(1);
      if (!lab || lab.status !== 'APPROVED' || !lab.approvedAt) {
        throw new BadRequestException('Only approved specialist reports can be disclosed');
      }
    } else if (disclosableType === 'forensic_analysis') {
      const [forensic] = await this.db
        .select({ status: forensicAnalyses.status, approvedAt: forensicAnalyses.approvedAt })
        .from(forensicAnalyses)
        .where(and(eq(forensicAnalyses.id, dto.resourceId), eq(forensicAnalyses.eventId, eventId)))
        .limit(1);
      if (!forensic || forensic.status !== 'APPROVED' || !forensic.approvedAt) {
        throw new BadRequestException('Only approved specialist reports can be disclosed');
      }
    }

    // For RESTRICTED resources, ONLY owner, judicial authority, or platform admin may grant disclosure
    // (a bare read-grant recipient in owningUnitId must NOT be able to re-disclose RESTRICTED records).
    // For UNIT resources, active members of owningUnitId may also grant disclosure.
    if (source.visibility === ResourceVisibility.RESTRICTED || source.visibility === ResourceVisibility.UNIT) {
      const isOwner = source.ownerUserId === user.id;
      const isJudicialOrder = await this.resourceAccessService.canAccessResource(
        user,
        courtCaseId,
        Permissions.COURT_EXHIBIT_DECIDE
      );
      const isPlatformAdmin = await this.resourceAccessService.canAccessResource(
        user,
        courtCaseId,
        Permissions.PLATFORM_MANAGE
      );
      let isOwningUnitMember = false;
      if (
        source.visibility === ResourceVisibility.UNIT &&
        source.owningUnitId &&
        !isOwner &&
        !isJudicialOrder &&
        !isPlatformAdmin
      ) {
        const [unitMember] = await this.db
          .select({ id: membershipUnitAssignments.id })
          .from(eventMemberships)
          .innerJoin(membershipUnitAssignments, eq(membershipUnitAssignments.membershipId, eventMemberships.id))
          .innerJoin(organizationalUnits, eq(organizationalUnits.id, membershipUnitAssignments.unitId))
          .where(
            and(
              eq(eventMemberships.eventId, eventId),
              eq(eventMemberships.userId, user.id),
              eq(eventMemberships.status, MembershipStatus.ACTIVE),
              eq(membershipUnitAssignments.unitId, source.owningUnitId),
              eq(organizationalUnits.eventId, eventId),
              isNull(organizationalUnits.archivedAt)
            )
          )
          .limit(1);
        isOwningUnitMember = Boolean(unitMember);
      }
      if (!isOwner && !isOwningUnitMember && !isJudicialOrder && !isPlatformAdmin) {
        throw new ForbiddenException(
          'Only the resource owner, owning unit (for unit-scoped records), or judicial authority can disclose restricted records'
        );
      }
    }

    // Validate target principal belongs to the same active exercise
    let principalLabel = '';
    if (dto.principalType === 'USER') {
      const [targetMember] = await this.db
        .select({
          displayName: users.displayName,
          status: users.status,
          testExpiresAt: users.testExpiresAt,
        })
        .from(eventMemberships)
        .innerJoin(users, eq(users.id, eventMemberships.userId))
        .where(
          and(
            eq(eventMemberships.eventId, eventId),
            eq(eventMemberships.userId, dto.principalId),
            eq(eventMemberships.status, MembershipStatus.ACTIVE)
          )
        )
        .limit(1);
      if (
        !targetMember ||
        targetMember.status !== 'ACTIVE' ||
        (targetMember.testExpiresAt && targetMember.testExpiresAt <= new Date())
      ) {
        throw new BadRequestException('Disclosure recipient must be an active participant in this exercise');
      }
      principalLabel = targetMember.displayName;
    } else {
      const [targetUnit] = await this.db
        .select({ name: organizationalUnits.name })
        .from(organizationalUnits)
        .where(
          and(
            eq(organizationalUnits.id, dto.principalId),
            eq(organizationalUnits.eventId, eventId),
            isNull(organizationalUnits.archivedAt)
          )
        )
        .limit(1);
      if (!targetUnit) {
        throw new BadRequestException('Disclosure recipient team must be an active unit in this exercise');
      }
      principalLabel = targetUnit.name;
    }

    const [provenance, targetInfo] = await Promise.all([
      this.loadActorProvenance(eventId, user.id),
      this.resolveDisclosableTarget(eventId, dto.resourceId, disclosableType),
    ]);

    const now = new Date();
    const actorDisplayName = user.displayName || user.email || 'Authorized Participant';

    const disclosureId = await this.db.transaction(async (tx) => {
      const grantAuditEventId = await this.auditService.record({
        txClient: tx,
        action: 'court.resource.disclosed',
        category: 'court',
        eventId,
        resourceType: 'court_case',
        resourceId: courtCaseId,
        actorUserId: user.id,
        metadata: {
          courtCaseNumber: courtCase.courtCaseNumber,
          targetResourceId: dto.resourceId,
          targetResourceType: disclosableType,
          targetIdentifier: targetInfo.identifier,
          targetTitle: targetInfo.title,
          principalType: dto.principalType,
          principalId: dto.principalId,
          principalLabel,
          actorRoles: provenance.roles,
          actorUnits: provenance.units,
          reason: dto.reason,
        },
      });

      // Strictly scope explicit court disclosure grant to a first-class provenance record
      // orthogonal to independent resource_access_control grants — never widen visibility
      // and never overwrite independent access grants.
      await tx.insert(courtDisclosures).values({
        id: grantAuditEventId,
        eventId,
        courtCaseId,
        targetResourceId: dto.resourceId,
        targetResourceType: disclosableType,
        targetIdentifier: targetInfo.identifier,
        targetTitle: targetInfo.title,
        principalType: dto.principalType,
        principalId: dto.principalId,
        principalLabel,
        reason: dto.reason,
        disclosedByUserId: user.id,
        actorDisplayName,
        actorRoles: provenance.roles,
        actorUnits: provenance.units,
        disclosedAt: now,
        grantAuditEventId,
      });

      return grantAuditEventId;
    });

    return {
      id: disclosureId,
      courtCaseId,
      courtCaseNumber: courtCase.courtCaseNumber,
      targetResourceId: dto.resourceId,
      targetResourceType: disclosableType,
      targetIdentifier: targetInfo.identifier,
      targetTitle: targetInfo.title,
      targetHref: targetInfo.href,
      principalType: dto.principalType,
      principalId: dto.principalId,
      principalLabel,
      reason: dto.reason,
      actorUserId: user.id,
      actorDisplayName,
      actorRoles: provenance.roles,
      actorUnits: provenance.units,
      disclosedAt: now.toISOString(),
      status: 'ACTIVE',
      active: true,
      canRevoke: true,
      revokedAt: null,
      revokedByUserId: null,
      revokedByDisplayName: null,
      revokedActorRoles: [],
      revokedActorUnits: [],
      revocationReason: null,
    };
  }

  /**
   * Explicitly revokes a single individual controlled disclosure record with mandatory
   * reason and immutable audit provenance. Preserves independent resource_access_control
   * grants and any other active court disclosures.
   */
  async revokeDisclosure(
    eventId: string,
    courtCaseId: string,
    disclosureId: string,
    dto: RevokeCourtDisclosureRequest,
    user: AuthenticatedUser
  ): Promise<CourtDisclosureItem> {
    await this.assertCaseInEvent(eventId, courtCaseId);
    await this.resourceAccessService.assertCanAccessResource(user, courtCaseId, Permissions.COURT_READ);

    const canRevokeInCourt = await this.canAccessAny(user, courtCaseId, [
      Permissions.COURT_EXHIBIT_SUBMIT,
      Permissions.COURT_EXHIBIT_DECIDE,
      Permissions.COURT_UPDATE,
      Permissions.COURT_REQUEST_RESPOND,
    ]);
    if (!canRevokeInCourt) {
      throw new ForbiddenException('Missing court authority to revoke controlled disclosure');
    }

    const [courtCase] = await this.db
      .select({
        id: courtCases.id,
        courtCaseNumber: courtCases.courtCaseNumber,
        status: courtCases.status,
      })
      .from(courtCases)
      .where(and(eq(courtCases.id, courtCaseId), eq(courtCases.eventId, eventId)))
      .limit(1);

    if (!courtCase) {
      throw new NotFoundException('Court case not found in this exercise');
    }

    const [disclosure] = await this.db
      .select()
      .from(courtDisclosures)
      .where(
        and(
          eq(courtDisclosures.id, disclosureId),
          eq(courtDisclosures.eventId, eventId),
          eq(courtDisclosures.courtCaseId, courtCaseId)
        )
      )
      .limit(1);

    if (!disclosure) {
      throw new NotFoundException('Controlled disclosure not found in this court case');
    }

    const [source] = await this.db
      .select({
        id: resources.id,
        resourceType: resources.resourceType,
        visibility: resources.visibility,
        owningUnitId: resources.owningUnitId,
        ownerUserId: resources.ownerUserId,
      })
      .from(resources)
      .where(and(eq(resources.id, disclosure.targetResourceId), eq(resources.eventId, eventId)))
      .limit(1);

    const readPerm =
      source && Object.hasOwn(DISCLOSABLE_RESOURCE_PERMISSIONS, source.resourceType)
        ? DISCLOSABLE_RESOURCE_PERMISSIONS[source.resourceType as DisclosableResourceType]
        : undefined;
    const canReadSource =
      source && readPerm
        ? await this.resourceAccessService.canAccessResource(user, source.id, readPerm)
        : false;

    // Eliminate existence/visibility/identifier oracles: return identical 404 when caller
    // cannot read the underlying target resource.
    if (!source || !canReadSource) {
      throw new NotFoundException('Controlled disclosure not found in this court case');
    }

    if (source.visibility === ResourceVisibility.RESTRICTED || source.visibility === ResourceVisibility.UNIT) {
      const isOwner = source.ownerUserId === user.id;
      const isOriginalDiscloser = disclosure.disclosedByUserId === user.id;
      const isJudicialOrder = await this.resourceAccessService.canAccessResource(
        user,
        courtCaseId,
        Permissions.COURT_EXHIBIT_DECIDE
      );
      const isPlatformAdmin = await this.resourceAccessService.canAccessResource(
        user,
        courtCaseId,
        Permissions.PLATFORM_MANAGE
      );
      let isOwningUnitMember = false;
      if (
        source.visibility === ResourceVisibility.UNIT &&
        source.owningUnitId &&
        !isOwner &&
        !isOriginalDiscloser &&
        !isJudicialOrder &&
        !isPlatformAdmin
      ) {
        const [unitMember] = await this.db
          .select({ id: membershipUnitAssignments.id })
          .from(eventMemberships)
          .innerJoin(membershipUnitAssignments, eq(membershipUnitAssignments.membershipId, eventMemberships.id))
          .innerJoin(organizationalUnits, eq(organizationalUnits.id, membershipUnitAssignments.unitId))
          .where(
            and(
              eq(eventMemberships.eventId, eventId),
              eq(eventMemberships.userId, user.id),
              eq(eventMemberships.status, MembershipStatus.ACTIVE),
              eq(membershipUnitAssignments.unitId, source.owningUnitId),
              eq(organizationalUnits.eventId, eventId),
              isNull(organizationalUnits.archivedAt)
            )
          )
          .limit(1);
        isOwningUnitMember = Boolean(unitMember);
      }
      if (!isOwner && !isOriginalDiscloser && !isOwningUnitMember && !isJudicialOrder && !isPlatformAdmin) {
        throw new ForbiddenException(
          'Only the original discloser, resource owner, owning unit (for unit-scoped records), or judicial authority can revoke this disclosure'
        );
      }
    }

    if (courtCase.status === 'CLOSED') {
      throw new ConflictException('Closed legal matters cannot revoke disclosures');
    }
    if (disclosure.historyOnly) {
      throw new ConflictException('Historical disclosure has no independent grant to revoke');
    }
    if (disclosure.revokedAt) {
      throw new ConflictException('Controlled disclosure has already been revoked');
    }

    const provenance = await this.loadActorProvenance(eventId, user.id);
    const now = new Date();
    const actorDisplayName = user.displayName || user.email || 'Authorized Participant';

    const revoked = await this.db.transaction(async (tx) => {
      const [updatedRow] = await tx
        .update(courtDisclosures)
        .set({
          revokedAt: now,
          revokedByUserId: user.id,
          revokedByDisplayName: actorDisplayName,
          revokedActorRoles: provenance.roles,
          revokedActorUnits: provenance.units,
          revocationReason: dto.reason,
        })
        .where(
          and(
            eq(courtDisclosures.id, disclosureId),
            eq(courtDisclosures.eventId, eventId),
            eq(courtDisclosures.courtCaseId, courtCaseId),
            isNull(courtDisclosures.revokedAt), eq(courtDisclosures.historyOnly, false)
          )
        )
        .returning();

      if (!updatedRow) {
        throw new ConflictException('Controlled disclosure has already been revoked');
      }

      const [otherActiveDisclosures, independentDirectGrants] = await Promise.all([
        tx
          .select({ id: courtDisclosures.id })
          .from(courtDisclosures)
          .where(
            and(
              eq(courtDisclosures.eventId, eventId),
              eq(courtDisclosures.targetResourceId, updatedRow.targetResourceId),
              eq(courtDisclosures.principalType, updatedRow.principalType),
              eq(courtDisclosures.principalId, updatedRow.principalId),
              isNull(courtDisclosures.revokedAt), eq(courtDisclosures.historyOnly, false)
            )
          )
          .limit(1),
        tx
          .select({ id: resourceAccessControl.id })
          .from(resourceAccessControl)
          .where(
            and(
              eq(resourceAccessControl.resourceId, updatedRow.targetResourceId),
              eq(resourceAccessControl.principalType, updatedRow.principalType),
              eq(resourceAccessControl.principalId, updatedRow.principalId)
            )
          )
          .limit(1),
      ]);

      const accessRetainedByOtherSource =
        otherActiveDisclosures.length > 0 && independentDirectGrants.length > 0
          ? 'BOTH'
          : otherActiveDisclosures.length > 0
          ? 'OTHER_ACTIVE_DISCLOSURE'
          : independentDirectGrants.length > 0
          ? 'INDEPENDENT_GRANT'
          : 'NONE';

      const revokeAuditEventId = await this.auditService.record({
        txClient: tx,
        action: 'court.resource.disclosure_revoked',
        category: 'court',
        eventId,
        resourceType: 'court_case',
        resourceId: courtCaseId,
        actorUserId: user.id,
        metadata: {
          disclosureId: updatedRow.id,
          courtCaseNumber: courtCase.courtCaseNumber,
          targetResourceId: updatedRow.targetResourceId,
          targetResourceType: updatedRow.targetResourceType,
          targetIdentifier: updatedRow.targetIdentifier,
          targetTitle: updatedRow.targetTitle,
          principalType: updatedRow.principalType,
          principalId: updatedRow.principalId,
          principalLabel: updatedRow.principalLabel,
          actorRoles: provenance.roles,
          actorUnits: provenance.units,
          reason: dto.reason,
          accessRetainedByOtherSource,
        },
      });

      await tx
        .update(courtDisclosures)
        .set({ revokeAuditEventId })
        .where(eq(courtDisclosures.id, updatedRow.id));

      return updatedRow;
    });

    return {
      id: revoked.id,
      courtCaseId: revoked.courtCaseId,
      courtCaseNumber: courtCase.courtCaseNumber,
      targetResourceId: revoked.targetResourceId,
      targetResourceType: revoked.targetResourceType,
      targetIdentifier: revoked.targetIdentifier,
      targetTitle: revoked.targetTitle,
      targetHref: buildCourtResourceHref(eventId, revoked.targetResourceType, revoked.targetResourceId),
      principalType: revoked.principalType === 'UNIT' ? 'UNIT' : 'USER',
      principalId: revoked.principalId,
      principalLabel: revoked.principalLabel,
      reason: revoked.reason,
      actorUserId: revoked.disclosedByUserId,
      actorDisplayName: revoked.actorDisplayName,
      actorRoles: Array.isArray(revoked.actorRoles) ? revoked.actorRoles : [],
      actorUnits: Array.isArray(revoked.actorUnits) ? revoked.actorUnits : [],
      disclosedAt: revoked.disclosedAt.toISOString(),
      status: 'REVOKED',
      active: false,
      canRevoke: false,
      revokedAt: revoked.revokedAt ? revoked.revokedAt.toISOString() : now.toISOString(),
      revokedByUserId: revoked.revokedByUserId,
      revokedByDisplayName: revoked.revokedByDisplayName || actorDisplayName,
      revokedActorRoles: Array.isArray(revoked.revokedActorRoles) ? revoked.revokedActorRoles : provenance.roles,
      revokedActorUnits: Array.isArray(revoked.revokedActorUnits) ? revoked.revokedActorUnits : provenance.units,
      revocationReason: revoked.revocationReason || dto.reason,
    };
  }

  /**
   * Lists controlled disclosures recorded for a court case, strictly filtered to
   * target resources the current viewer is authorized to read.
   */
  async listDisclosures(
    eventId: string,
    courtCaseId: string,
    user: AuthenticatedUser
  ): Promise<CourtDisclosureItem[]> {
    await this.assertCaseInEvent(eventId, courtCaseId);
    await this.resourceAccessService.assertCanAccessResource(user, courtCaseId, Permissions.COURT_READ);

    const [courtCaseRows, rows] = await Promise.all([
      this.db
        .select({ courtCaseNumber: courtCases.courtCaseNumber, status: courtCases.status })
        .from(courtCases)
        .where(and(eq(courtCases.id, courtCaseId), eq(courtCases.eventId, eventId)))
        .limit(1),
      this.db
        .select({
          disclosure: courtDisclosures,
          sourceVisibility: resources.visibility,
          sourceOwnerUserId: resources.ownerUserId,
          sourceOwningUnitId: resources.owningUnitId,
        })
        .from(courtDisclosures)
        .innerJoin(resources, eq(resources.id, courtDisclosures.targetResourceId))
        .where(
          and(
            eq(courtDisclosures.eventId, eventId),
            eq(courtDisclosures.courtCaseId, courtCaseId),
            eq(resources.eventId, eventId)
          )
        )
        .orderBy(desc(courtDisclosures.disclosedAt), desc(courtDisclosures.id))
        .limit(200),
    ]);

    const courtCase = courtCaseRows[0];
    if (!courtCase || rows.length === 0) return [];

    // Group target resources by disclosable type for batched ACL verification
    const targetsByType = new Map<DisclosableResourceType, string[]>();
    for (const row of rows) {
      const targetType = row.disclosure.targetResourceType;
      if (!Object.hasOwn(DISCLOSABLE_RESOURCE_PERMISSIONS, targetType)) continue;
      const dt = targetType as DisclosableResourceType;
      const list = targetsByType.get(dt) ?? [];
      list.push(row.disclosure.targetResourceId);
      targetsByType.set(dt, list);
    }

    const [aclEntries, canRevokeInCourt, isJudicialOrder, isPlatformAdmin, callerUnits] = await Promise.all([
      Promise.all(
        Array.from(targetsByType.entries()).map(async ([type, ids]) => {
          const allowed = await this.resourceAccessService.filterAccessibleResourceIds(
            user,
            eventId,
            ids,
            DISCLOSABLE_RESOURCE_PERMISSIONS[type]
          );
          return [type, allowed] as const;
        })
      ),
      courtCase.status !== 'CLOSED'
        ? this.canAccessAny(user, courtCaseId, [
            Permissions.COURT_EXHIBIT_SUBMIT,
            Permissions.COURT_EXHIBIT_DECIDE,
            Permissions.COURT_UPDATE,
            Permissions.COURT_REQUEST_RESPOND,
          ])
        : Promise.resolve(false),
      courtCase.status !== 'CLOSED'
        ? this.resourceAccessService.canAccessResource(user, courtCaseId, Permissions.COURT_EXHIBIT_DECIDE)
        : Promise.resolve(false),
      courtCase.status !== 'CLOSED'
        ? this.resourceAccessService.canAccessResource(user, courtCaseId, Permissions.PLATFORM_MANAGE)
        : Promise.resolve(false),
      courtCase.status !== 'CLOSED'
        ? this.db
            .select({ unitId: membershipUnitAssignments.unitId })
            .from(eventMemberships)
            .innerJoin(membershipUnitAssignments, eq(membershipUnitAssignments.membershipId, eventMemberships.id))
            .innerJoin(organizationalUnits, eq(organizationalUnits.id, membershipUnitAssignments.unitId))
            .where(
              and(
                eq(eventMemberships.eventId, eventId),
                eq(eventMemberships.userId, user.id),
                eq(eventMemberships.status, MembershipStatus.ACTIVE),
                eq(organizationalUnits.eventId, eventId),
                isNull(organizationalUnits.archivedAt)
              )
            )
        : Promise.resolve([]),
    ]);

    const visibleTargets = new Set<string>();
    for (const [, allowed] of aclEntries) {
      for (const id of allowed) visibleTargets.add(id);
    }
    const callerUnitSet = new Set(callerUnits.map((u) => u.unitId));

    const items: CourtDisclosureItem[] = [];
    for (const { disclosure, sourceVisibility, sourceOwnerUserId, sourceOwningUnitId } of rows) {
      if (!visibleTargets.has(disclosure.targetResourceId)) continue;

      const isActive = !disclosure.historyOnly && disclosure.revokedAt === null;
      let canRevoke = false;
      if (isActive && canRevokeInCourt && courtCase.status !== 'CLOSED') {
        if (sourceVisibility === ResourceVisibility.RESTRICTED || sourceVisibility === ResourceVisibility.UNIT) {
          const isOwner = sourceOwnerUserId === user.id;
          const isOriginalDiscloser = disclosure.disclosedByUserId === user.id;
          const isOwningUnitMember =
            sourceVisibility === ResourceVisibility.UNIT &&
            Boolean(sourceOwningUnitId && callerUnitSet.has(sourceOwningUnitId));
          canRevoke = isOwner || isOriginalDiscloser || isOwningUnitMember || isJudicialOrder || isPlatformAdmin;
        } else {
          canRevoke = true;
        }
      }

      items.push({
        id: disclosure.id,
        courtCaseId,
        courtCaseNumber: courtCase.courtCaseNumber,
        targetResourceId: disclosure.targetResourceId,
        targetResourceType: disclosure.targetResourceType,
        targetIdentifier: disclosure.targetIdentifier,
        targetTitle: disclosure.targetTitle,
        targetHref: buildCourtResourceHref(eventId, disclosure.targetResourceType, disclosure.targetResourceId),
        principalType: disclosure.principalType === 'UNIT' ? 'UNIT' : 'USER',
        principalId: disclosure.principalId,
        principalLabel: disclosure.principalLabel,
        reason: disclosure.reason,
        actorUserId: disclosure.disclosedByUserId,
        actorDisplayName: disclosure.actorDisplayName || 'System',
        actorRoles: Array.isArray(disclosure.actorRoles) ? disclosure.actorRoles : [],
        actorUnits: Array.isArray(disclosure.actorUnits) ? disclosure.actorUnits : [],
        disclosedAt: disclosure.disclosedAt.toISOString(),
        status: disclosure.historyOnly ? 'HISTORICAL' : isActive ? 'ACTIVE' : 'REVOKED',
        active: isActive,
        canRevoke,
        revokedAt: disclosure.revokedAt ? disclosure.revokedAt.toISOString() : null,
        revokedByUserId: disclosure.revokedByUserId,
        revokedByDisplayName: disclosure.revokedByDisplayName,
        revokedActorRoles: Array.isArray(disclosure.revokedActorRoles) ? disclosure.revokedActorRoles : [],
        revokedActorUnits: Array.isArray(disclosure.revokedActorUnits) ? disclosure.revokedActorUnits : [],
        revocationReason: disclosure.revocationReason,
      });
    }
    return items;
  }

  /**
   * Retrieves chronological immutable audit history for a court case,
   * strictly ACL-filtered so restricted/undisclosed source records never leak.
   */
  async getCourtAuditHistory(
    eventId: string,
    courtCaseId: string,
    user: AuthenticatedUser
  ): Promise<CourtAuditEntry[]> {
    await this.assertCaseInEvent(eventId, courtCaseId);
    await this.resourceAccessService.assertCanAccessResource(user, courtCaseId, Permissions.COURT_READ);

    const [
      canReadExhibits,
      canReadFilings,
      canReadDecisions,
      partyRows,
      chargeRows,
      exhibitRows,
      hearingRows,
      filingRows,
      decisionRows,
      requestRows,
      authorizedRequestsResult,
    ] = await Promise.all([
      this.canAccessAny(user, courtCaseId, [
        Permissions.COURT_EXHIBIT_READ,
        Permissions.COURT_EXHIBIT_SUBMIT,
        Permissions.COURT_EXHIBIT_DECIDE,
      ]),
      this.canAccessAny(user, courtCaseId, [Permissions.COURT_FILING_READ, Permissions.COURT_FILING_CREATE]),
      this.canAccessAny(user, courtCaseId, [Permissions.COURT_DECISION_READ, Permissions.COURT_DECISION_CREATE]),
      this.db
        .select({ id: courtCaseParties.id, partyResourceId: courtCaseParties.partyResourceId })
        .from(courtCaseParties)
        .where(eq(courtCaseParties.courtCaseId, courtCaseId)),
      this.db
        .select({ id: charges.id })
        .from(charges)
        .where(eq(charges.courtCaseId, courtCaseId)),
      this.db
        .select({ id: courtExhibits.id, evidenceId: courtExhibits.evidenceId })
        .from(courtExhibits)
        .where(eq(courtExhibits.courtCaseId, courtCaseId)),
      this.db
        .select({ id: courtHearings.id })
        .from(courtHearings)
        .where(eq(courtHearings.courtCaseId, courtCaseId)),
      this.db
        .select({ id: courtFilings.id, documentId: courtFilings.documentId })
        .from(courtFilings)
        .where(eq(courtFilings.courtCaseId, courtCaseId)),
      this.db
        .select({ id: courtDecisions.id })
        .from(courtDecisions)
        .where(eq(courtDecisions.courtCaseId, courtCaseId)),
      this.db
        .select({ id: courtRequests.id })
        .from(courtRequests)
        .where(and(eq(courtRequests.courtCaseId, courtCaseId), eq(courtRequests.eventId, eventId))),
      this.courtRequestsService
        ? this.courtRequestsService.listIfAuthorized(eventId, courtCaseId, user)
        : Promise.resolve({ included: false, items: [] }),
    ]);

    // Batch-verify readable source IDs for child records
    const [visiblePartySources, visibleExhibitSources, visibleFilingSources] = await Promise.all([
      this.batchVisibleSources(
        eventId,
        partyRows.map((p) => p.partyResourceId),
        'party',
        user
      ),
      canReadExhibits
        ? this.batchVisibleSources(
            eventId,
            exhibitRows.map((e) => e.evidenceId),
            'evidence',
            user
          )
        : Promise.resolve(new Set<string>()),
      canReadFilings
        ? this.batchVisibleSources(
            eventId,
            filingRows.map((f) => f.documentId),
            'document',
            user
          )
        : Promise.resolve(new Set<string>()),
    ]);

    const visiblePartyIds = new Set(
      partyRows.filter((p) => visiblePartySources.has(p.partyResourceId)).map((p) => p.id)
    );
    const visibleExhibitIds = new Set(
      exhibitRows.filter((e) => visibleExhibitSources.has(e.evidenceId)).map((e) => e.id)
    );
    const visibleFilingIds = new Set(
      filingRows.filter((f) => visibleFilingSources.has(f.documentId)).map((f) => f.id)
    );
    const visibleRequestIds = new Set(
      authorizedRequestsResult.included ? authorizedRequestsResult.items.map((r) => r.id) : []
    );

    const trackedResourceIds = Array.from(
      new Set([
        courtCaseId,
        ...visiblePartyIds,
        ...chargeRows.map((c) => c.id),
        ...visibleExhibitIds,
        ...hearingRows.map((h) => h.id),
        ...visibleFilingIds,
        ...(canReadDecisions ? decisionRows.map((d) => d.id) : []),
        ...requestRows.filter((r) => visibleRequestIds.has(r.id)).map((r) => r.id),
      ])
    );

    if (trackedResourceIds.length === 0) return [];

    const rows = await this.db
      .select({
        audit: auditEvents,
        actorName: users.displayName,
      })
      .from(auditEvents)
      .leftJoin(users, eq(users.id, auditEvents.actorUserId))
      .where(
        and(
          eq(auditEvents.eventId, eventId),
          eq(auditEvents.category, 'court'),
          inArray(auditEvents.resourceId, trackedResourceIds)
        )
      )
      .orderBy(asc(auditEvents.occurredAt), asc(auditEvents.id))
      .limit(200);

    // Check disclosure targets in batch so restricted undisclosed or revoked records never appear in audit history
    const disclosureAuditActions = new Set(['court.resource.disclosed', 'court.resource.disclosure_revoked']);
    const disclosureTargetsByType = new Map<DisclosableResourceType, string[]>();
    for (const row of rows) {
      if (!disclosureAuditActions.has(row.audit.action)) continue;
      const meta = (row.audit.metadata || {}) as Record<string, unknown>;
      const targetId = typeof meta.targetResourceId === 'string' ? meta.targetResourceId : null;
      const targetType = typeof meta.targetResourceType === 'string' ? meta.targetResourceType : null;
      if (!targetId || !targetType || !Object.hasOwn(DISCLOSABLE_RESOURCE_PERMISSIONS, targetType)) continue;
      const dt = targetType as DisclosableResourceType;
      const list = disclosureTargetsByType.get(dt) ?? [];
      list.push(targetId);
      disclosureTargetsByType.set(dt, list);
    }

    const visibleDisclosureTargets = new Set<string>();
    if (disclosureTargetsByType.size > 0) {
      const checks = await Promise.all(
        Array.from(disclosureTargetsByType.entries()).map(([type, ids]) =>
          this.resourceAccessService.filterAccessibleResourceIds(
            user,
            eventId,
            ids,
            DISCLOSABLE_RESOURCE_PERMISSIONS[type]
          )
        )
      );
      for (const allowed of checks) {
        for (const id of allowed) visibleDisclosureTargets.add(id);
      }
    }

    const entries: CourtAuditEntry[] = [];
    for (const { audit, actorName } of rows) {
      const meta = (audit.metadata || {}) as Record<string, unknown>;

      if (disclosureAuditActions.has(audit.action)) {
        const targetId = typeof meta.targetResourceId === 'string' ? meta.targetResourceId : '';
        if (!targetId || !visibleDisclosureTargets.has(targetId)) continue;
      }

      const { targetLabel, summary, reason } = formatSafeAuditSummary(audit.action, meta);
      entries.push({
        id: audit.id,
        occurredAt: audit.occurredAt.toISOString(),
        action: audit.action,
        resourceType: audit.resourceType,
        actorDisplayName: actorName || 'System',
        actorRoles: Array.isArray(meta.actorRoles)
          ? meta.actorRoles.filter((x): x is string => typeof x === 'string')
          : [],
        actorUnits: Array.isArray(meta.actorUnits)
          ? meta.actorUnits.filter((x): x is string => typeof x === 'string')
          : [],
        targetLabel,
        summary,
        reason,
      });
    }

    return entries;
  }

  /**
   * Builds an authorized, ACL-filtered printable/structured case report.
   * Contains ONLY records the caller is authorized to read — never leaks restricted records.
   */
  async getPrintableReport(
    eventId: string,
    courtCaseId: string,
    user: AuthenticatedUser
  ): Promise<CourtPrintableReport> {
    await this.assertCaseInEvent(eventId, courtCaseId);
    const courtCase = await this.getCourtCaseDetail(courtCaseId, user);

    const [requestsResult, disclosures, auditHistory] = await Promise.all([
      this.courtRequestsService
        ? this.courtRequestsService.listIfAuthorized(eventId, courtCaseId, user)
        : Promise.resolve({ included: false, items: [] }),
      this.listDisclosures(eventId, courtCaseId, user),
      this.getCourtAuditHistory(eventId, courtCaseId, user),
    ]);

    return {
      simulationOnly: true,
      generatedAt: new Date().toISOString(),
      generatedBy: user.displayName || 'Authorized Participant',
      redactionNotice:
        'SIMULATION / EXERCISE ONLY — Contains strictly authorized records visible to the requesting role.',
      courtCase,
      requestsIncluded: requestsResult.included,
      requests: requestsResult.items,
      disclosures,
      auditHistory,
    };
  }

  /**
   * Retrieves bounded court case timeline.
   */
  async getCourtTimeline(courtCaseId: string, user: AuthenticatedUser): Promise<CourtTimelineEvent[]> {
    await this.resourceAccessService.assertCanAccessResource(user, courtCaseId, Permissions.COURT_READ);

    const [courtCase] = await this.db
      .select({
        eventId: courtCases.eventId,
        courtCaseNumber: courtCases.courtCaseNumber,
        originatingCaseId: courtCases.originatingCaseId,
      })
      .from(courtCases)
      .where(eq(courtCases.id, courtCaseId))
      .limit(1);

    if (!courtCase) {
      throw new NotFoundException(`Court case '${courtCaseId}' not found`);
    }

    // Court access is not a grant to read investigation or evidence activity.
    // Keep only direct, case-local lifecycle activity here without leaking source identifiers.
    const rows = await this.db
      .select()
      .from(activityEvents)
      .where(
        and(
          eq(activityEvents.eventId, courtCase.eventId),
          eq(activityEvents.resourceId, courtCaseId),
          eq(activityEvents.visibility, 'EVENT'),
          isNull(activityEvents.relatedResourceIds),
          isNull(activityEvents.metadata),
          inArray(activityEvents.activityType, [
            'court.case.created',
            'court.case.status_updated',
            'court.charge.added',
            'court.charge.status_updated',
            'court.hearing.scheduled',
            'court.hearing.started',
            'court.hearing.completed',
            'court.decision.issued',
          ])
        )
      )
      .orderBy(asc(activityEvents.occurredAt), asc(activityEvents.id))
      .limit(100);

    return rows.map((r) => ({
      id: r.id,
      occurredAt: r.occurredAt.toISOString(),
      eventType: r.activityType,
      title: r.title,
      summary: r.summary || undefined,
      actorUserId: r.actorUserId,
      metadata: (r.metadata as Record<string, any>) || undefined,
    }));
  }

  /**
   * Retrieves full Court Case detail including parties, charges, exhibits, hearings, filings, decisions.
   * Enforces sub-resource court permissions and batched source ACL filtering.
   */
  async getCourtCaseDetail(courtCaseId: string, user: AuthenticatedUser): Promise<CourtCaseDetail> {
    await this.resourceAccessService.assertCanAccessResource(user, courtCaseId, Permissions.COURT_READ);

    const [courtCase] = await this.db
      .select({
        c: courtCases,
        origNumber: cases.caseNumber,
      })
      .from(courtCases)
      .leftJoin(cases, eq(courtCases.originatingCaseId, cases.id))
      .where(eq(courtCases.id, courtCaseId))
      .limit(1);

    if (!courtCase) {
      throw new NotFoundException(`Court case '${courtCaseId}' not found`);
    }

    const eventId = courtCase.c.eventId;

    const [canReadExhibits, canReadFilings, canReadDecisions] = await Promise.all([
      this.canAccessAny(user, courtCaseId, [
        Permissions.COURT_EXHIBIT_READ,
        Permissions.COURT_EXHIBIT_SUBMIT,
        Permissions.COURT_EXHIBIT_DECIDE,
      ]),
      this.canAccessAny(user, courtCaseId, [Permissions.COURT_FILING_READ, Permissions.COURT_FILING_CREATE]),
      this.canAccessAny(user, courtCaseId, [Permissions.COURT_DECISION_READ, Permissions.COURT_DECISION_CREATE]),
    ]);

    const [partyRows, chargeRows, exhibitRows, hearingRows, filingRows, decisionRows] = await Promise.all([
      // 1. Parties
      this.db
        .select({
          p: courtCaseParties,
          personName: persons.displayName,
          orgName: organisations.name,
        })
        .from(courtCaseParties)
        .leftJoin(persons, eq(courtCaseParties.partyResourceId, persons.id))
        .leftJoin(organisations, eq(courtCaseParties.partyResourceId, organisations.id))
        .where(eq(courtCaseParties.courtCaseId, courtCaseId))
        .orderBy(asc(courtCaseParties.createdAt)),

      // 2. Charges
      this.db
        .select()
        .from(charges)
        .where(eq(charges.courtCaseId, courtCaseId))
        .orderBy(asc(charges.createdAt)),

      // 3. Exhibits (only queried if caller holds exhibit permission)
      canReadExhibits
        ? this.db
            .select({
              ex: courtExhibits,
              evidenceNumber: evidence.evidenceNumber,
              evidenceDescription: evidence.description,
              documentTitle: documents.title,
              custodyCount: sql<number>`(select count(*)::int from ${evidenceCustodyTransfers} where ${evidenceCustodyTransfers.evidenceId} = ${courtExhibits.evidenceId})`,
            })
            .from(courtExhibits)
            .innerJoin(evidence, eq(courtExhibits.evidenceId, evidence.id))
            .leftJoin(documents, eq(courtExhibits.documentId, documents.id))
            .where(eq(courtExhibits.courtCaseId, courtCaseId))
            .orderBy(asc(courtExhibits.exhibitNumber))
        : Promise.resolve([]),

      // 4. Hearings (with location name joined safely)
      this.db
        .select({
          h: courtHearings,
          locationName: locations.name,
        })
        .from(courtHearings)
        .leftJoin(locations, eq(courtHearings.locationResourceId, locations.id))
        .where(eq(courtHearings.courtCaseId, courtCaseId))
        .orderBy(asc(courtHearings.scheduledAt)),

      // 5. Filings (only queried if caller holds filing permission)
      canReadFilings
        ? this.db
            .select({
              f: courtFilings,
              documentTitle: documents.title,
              documentNumber: documents.documentNumber,
            })
            .from(courtFilings)
            .innerJoin(documents, eq(courtFilings.documentId, documents.id))
            .where(eq(courtFilings.courtCaseId, courtCaseId))
            .orderBy(desc(courtFilings.filedAt))
        : Promise.resolve([]),

      // 6. Decisions (only queried if caller holds decision permission)
      canReadDecisions
        ? this.db
            .select()
            .from(courtDecisions)
            .where(eq(courtDecisions.courtCaseId, courtCaseId))
            .orderBy(desc(courtDecisions.decidedAt))
        : Promise.resolve([]),
    ]);

    // Batch ACL filtering by source kind (eliminates N+1 source queries)
    const caseIdsToCheck = [
      ...(courtCase.c.originatingCaseId ? [courtCase.c.originatingCaseId] : []),
      ...chargeRows.map((ch) => ch.relatedCaseResourceId).filter((id): id is string => Boolean(id)),
    ];
    const partyIdsToCheck = partyRows.map((row) => row.p.partyResourceId);
    const locationIdsToCheck = hearingRows
      .map((row) => row.h.locationResourceId)
      .filter((id): id is string => Boolean(id));
    const evidenceIdsToCheck = exhibitRows.map((row) => row.ex.evidenceId);
    const documentIdsToCheck = [
      ...exhibitRows.map((row) => row.ex.documentId).filter((id): id is string => Boolean(id)),
      ...filingRows.map((row) => row.f.documentId),
      ...decisionRows.map((row) => row.documentId).filter((id): id is string => Boolean(id)),
    ];

    const [visibleCases, visiblePartiesSet, visibleLocations, visibleEvidence, visibleDocuments] =
      await Promise.all([
        this.batchVisibleSources(eventId, caseIdsToCheck, 'case', user),
        this.batchVisibleSources(eventId, partyIdsToCheck, 'party', user),
        this.batchVisibleSources(eventId, locationIdsToCheck, 'location', user),
        this.batchVisibleSources(eventId, evidenceIdsToCheck, 'evidence', user),
        this.batchVisibleSources(eventId, documentIdsToCheck, 'document', user),
      ]);

    const originVisible = Boolean(courtCase.c.originatingCaseId && visibleCases.has(courtCase.c.originatingCaseId));

    return {
      id: courtCase.c.id,
      eventId: courtCase.c.eventId,
      courtCaseNumber: courtCase.c.courtCaseNumber,
      title: courtCase.c.title,
      summary: courtCase.c.summary,
      status: courtCase.c.status,
      originatingCaseId: originVisible ? courtCase.c.originatingCaseId : null,
      originatingCaseNumber: originVisible ? courtCase.origNumber || undefined : undefined,
      openedAt: courtCase.c.openedAt.toISOString(),
      closedAt: courtCase.c.closedAt ? courtCase.c.closedAt.toISOString() : null,
      createdAt: courtCase.c.createdAt.toISOString(),
      updatedAt: courtCase.c.updatedAt.toISOString(),
      parties: partyRows
        .filter((row) => visiblePartiesSet.has(row.p.partyResourceId))
        .map((row) => ({
          id: row.p.id,
          courtCaseId: row.p.courtCaseId,
          partyResourceId: row.p.partyResourceId,
          partyRole: row.p.partyRole,
          partyName: row.personName?.trim() || row.orgName || undefined,
          partyType: row.personName ? 'person' : row.orgName ? 'organisation' : undefined,
          notes: row.p.notes,
          createdAt: row.p.createdAt.toISOString(),
        })),
      charges: chargeRows.map((ch) => ({
        id: ch.id,
        courtCaseId: ch.courtCaseId,
        code: ch.code,
        title: ch.title,
        description: ch.description,
        status: ch.status,
        relatedCaseResourceId:
          ch.relatedCaseResourceId && visibleCases.has(ch.relatedCaseResourceId) ? ch.relatedCaseResourceId : null,
        createdAt: ch.createdAt.toISOString(),
        updatedAt: ch.updatedAt.toISOString(),
      })),
      exhibits: exhibitRows
        .filter((row) => visibleEvidence.has(row.ex.evidenceId))
        .map((row) => {
          const documentVisible = Boolean(row.ex.documentId && visibleDocuments.has(row.ex.documentId));
          return {
            id: row.ex.id,
            courtCaseId: row.ex.courtCaseId,
            evidenceId: row.ex.evidenceId,
            evidenceNumber: row.evidenceNumber,
            evidenceDescription: row.evidenceDescription || undefined,
            documentId: documentVisible ? row.ex.documentId : null,
            documentTitle: documentVisible ? row.documentTitle || undefined : undefined,
            exhibitNumber: row.ex.exhibitNumber,
            status: row.ex.status,
            proposedByUserId: row.ex.proposedByUserId,
            proposedAt: row.ex.proposedAt.toISOString(),
            decisionByUserId: row.ex.decisionByUserId,
            decidedAt: row.ex.decidedAt ? row.ex.decidedAt.toISOString() : null,
            decisionReason: row.ex.decisionReason,
            chainOfCustodyCount: row.custodyCount,
            createdAt: row.ex.createdAt.toISOString(),
            updatedAt: row.ex.updatedAt.toISOString(),
          };
        }),
      hearings: hearingRows.map(({ h, locationName }) => {
        const locationVisible = Boolean(h.locationResourceId && visibleLocations.has(h.locationResourceId));
        return {
          id: h.id,
          courtCaseId: h.courtCaseId,
          title: h.title,
          scheduledAt: h.scheduledAt.toISOString(),
          startedAt: h.startedAt ? h.startedAt.toISOString() : null,
          endedAt: h.endedAt ? h.endedAt.toISOString() : null,
          status: h.status,
          locationResourceId: locationVisible ? h.locationResourceId : null,
          locationName: locationVisible ? locationName || undefined : undefined,
          notes: h.notes,
          createdAt: h.createdAt.toISOString(),
          updatedAt: h.updatedAt.toISOString(),
        };
      }),
      filings: filingRows
        .filter((row) => visibleDocuments.has(row.f.documentId))
        .map((row) => ({
          id: row.f.id,
          courtCaseId: row.f.courtCaseId,
          documentId: row.f.documentId,
          documentTitle: row.documentTitle,
          documentNumber: row.documentNumber || undefined,
          filingType: row.f.filingType,
          filedByUserId: row.f.filedByUserId,
          filedAt: row.f.filedAt.toISOString(),
          notes: row.f.notes,
          createdAt: row.f.createdAt.toISOString(),
        })),
      decisions: decisionRows.map((d) => ({
        id: d.id,
        courtCaseId: d.courtCaseId,
        decisionType: d.decisionType,
        summary: d.summary,
        reasoning: d.reasoning,
        decidedAt: d.decidedAt.toISOString(),
        decidedByUserId: d.decidedByUserId,
        documentId: d.documentId && visibleDocuments.has(d.documentId) ? d.documentId : null,
        createdAt: d.createdAt.toISOString(),
      })),
    };
  }

  /**
   * Lists court cases in an event with batched ACL filtering applied before pagination.
   */
  async listCourtCases(
    eventId: string,
    filters: CourtQueryFilters,
    user: AuthenticatedUser
  ): Promise<{ items: CourtCaseItem[]; total: number; page: number; limit: number }> {
    const page = Math.max(1, filters.page || 1);
    const limit = Math.min(100, Math.max(1, filters.limit || 20));
    const offset = (page - 1) * limit;

    const conditions = [eq(courtCases.eventId, eventId)];
    if (filters.status) conditions.push(eq(courtCases.status, filters.status));
    if (filters.originatingCaseId) {
      if (!(await this.canReadSource(eventId, filters.originatingCaseId, 'case', user))) {
        return { items: [], total: 0, page, limit };
      }
      conditions.push(eq(courtCases.originatingCaseId, filters.originatingCaseId));
    }
    if (filters.q?.trim()) {
      const term = filters.q.trim();
      conditions.push(
        sql`strpos(lower(concat_ws(' ', ${courtCases.courtCaseNumber}, ${courtCases.title}, coalesce(${courtCases.summary}, ''))), lower(${term})) > 0`
      );
    }

    const rows = await this.db
      .select({
        c: courtCases,
        origNumber: cases.caseNumber,
      })
      .from(courtCases)
      .leftJoin(cases, eq(courtCases.originatingCaseId, cases.id))
      .where(and(...conditions))
      .orderBy(desc(courtCases.createdAt), desc(courtCases.id))
      .limit(500);

    const accessibleCaseIds = await this.resourceAccessService.filterAccessibleResourceIds(
      user,
      eventId,
      rows.map((r) => r.c.id),
      Permissions.COURT_READ
    );
    const accessibleRows = rows.filter((r) => accessibleCaseIds.has(r.c.id));
    const total = accessibleRows.length;
    const pagedRows = accessibleRows.slice(offset, offset + limit);

    const originatingIds = Array.from(
      new Set(pagedRows.map((r) => r.c.originatingCaseId).filter((id): id is string => Boolean(id)))
    );
    const visibleOriginIds = await this.batchVisibleSources(eventId, originatingIds, 'case', user);

    const items: CourtCaseItem[] = pagedRows.map((r) => {
      const originVisible = Boolean(r.c.originatingCaseId && visibleOriginIds.has(r.c.originatingCaseId));
      return {
        id: r.c.id,
        eventId: r.c.eventId,
        courtCaseNumber: r.c.courtCaseNumber,
        title: r.c.title,
        summary: r.c.summary,
        status: r.c.status,
        originatingCaseId: originVisible ? r.c.originatingCaseId : null,
        originatingCaseNumber: originVisible ? r.origNumber || undefined : undefined,
        openedAt: r.c.openedAt.toISOString(),
        closedAt: r.c.closedAt ? r.c.closedAt.toISOString() : null,
        createdAt: r.c.createdAt.toISOString(),
        updatedAt: r.c.updatedAt.toISOString(),
      };
    });

    return {
      items,
      total,
      page,
      limit,
    };
  }
}

function formatSafeAuditSummary(
  action: string,
  meta: Record<string, unknown>
): { targetLabel: string | null; summary: string; reason: string | null } {
  const str = (key: string): string | null =>
    typeof meta[key] === 'string' && meta[key].trim().length > 0 ? meta[key].trim() : null;

  switch (action) {
    case 'court.case.created':
      return {
        targetLabel: str('courtCaseNumber'),
        summary: `Opened court case ${str('courtCaseNumber') || ''}${str('title') ? ` — ${str('title')}` : ''}`.trim(),
        reason: null,
      };
    case 'court.case.status_updated':
      return {
        targetLabel: str('courtCaseNumber'),
        summary: `Status changed: ${str('previousStatus') || '?'} -> ${str('newStatus') || '?'}`,
        reason: null,
      };
    case 'court.party.added':
      return {
        targetLabel: str('partyRole'),
        summary: `Added party role ${str('partyRole') || ''}`.trim(),
        reason: null,
      };
    case 'court.charge.added':
      return {
        targetLabel: str('code') || str('title'),
        summary: `Charge filed: ${str('code') ? `[${str('code')}] ` : ''}${str('title') || ''}`.trim(),
        reason: null,
      };
    case 'court.charge.status_updated':
      return {
        targetLabel: str('title'),
        summary: `Charge status: ${str('previousStatus') || '?'} -> ${str('newStatus') || '?'}`,
        reason: null,
      };
    case 'court.exhibit.submitted':
      return {
        targetLabel: [str('exhibitNumber'), str('evidenceNumber')].filter(Boolean).join(' · ') || null,
        summary: `Exhibit submitted: ${str('exhibitNumber') || ''}${str('evidenceNumber') ? ` (${str('evidenceNumber')})` : ''}`.trim(),
        reason: null,
      };
    case 'court.exhibit.admitted':
    case 'court.exhibit.excluded':
    case 'court.exhibit.withdrawn':
      return {
        targetLabel: str('exhibitNumber'),
        summary: `Exhibit ${action.split('.').pop()?.toUpperCase()}: ${str('exhibitNumber') || ''}`.trim(),
        reason: str('decisionReason'),
      };
    case 'court.hearing.scheduled':
      return {
        targetLabel: str('title'),
        summary: `Hearing scheduled: ${str('title') || ''}`.trim(),
        reason: null,
      };
    case 'court.hearing.started':
    case 'court.hearing.completed':
    case 'court.hearing.updated':
      return {
        targetLabel: str('courtCaseNumber'),
        summary: `Hearing status: ${str('previousStatus') || '?'} -> ${str('newStatus') || '?'}`,
        reason: null,
      };
    case 'court.filing.created':
      return {
        targetLabel: [str('documentNumber'), str('documentTitle')].filter(Boolean).join(' · ') || str('filingType'),
        summary: `Filing recorded (${str('filingType') || 'FILING'}): ${str('documentTitle') || ''}`.trim(),
        reason: null,
      };
    case 'court.decision.issued':
      return {
        targetLabel: str('decisionType'),
        summary: `Judicial decision issued: ${str('decisionType') || ''}`.trim(),
        reason: null,
      };
    case 'court.resource.disclosed': {
      const target = [str('targetIdentifier'), str('targetTitle')].filter(Boolean).join(' · ') || null;
      const principal = str('principalLabel') || str('principalType') || 'Recipient';
      return {
        targetLabel: target,
        summary: `Controlled disclosure of ${target || 'record'} to ${principal}`,
        reason: str('reason'),
      };
    }
    case 'court.resource.disclosure_revoked': {
      const target = [str('targetIdentifier'), str('targetTitle')].filter(Boolean).join(' · ') || null;
      const principal = str('principalLabel') || str('principalType') || 'Recipient';
      return {
        targetLabel: target,
        summary: `Revoked controlled disclosure of ${target || 'record'} for ${principal}`,
        reason: str('reason'),
      };
    }
    case 'court.request.created':
      return {
        targetLabel: str('kind'),
        summary: `Formal request created (${str('kind') || 'REQUEST'})`,
        reason: null,
      };
    case 'court.request.responded':
      return {
        targetLabel: str('status'),
        summary: `Formal request updated (${str('status') || 'UPDATED'})`,
        reason: null,
      };
    default:
      return {
        targetLabel: str('courtCaseNumber'),
        summary: action,
        reason: str('reason'),
      };
  }
}
