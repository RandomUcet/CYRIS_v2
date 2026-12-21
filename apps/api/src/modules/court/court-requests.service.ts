import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { and, asc, desc, eq, ne, inArray, isNotNull, isNull, or } from 'drizzle-orm';
import {
  courtCases,
  courtRequests,
  courtRequestUpdates,
  membershipUnitAssignments,
  eventMemberships,
  organizationalUnits,
  resources,
  events,
  MembershipStatus,
  ResourceVisibility,
  roleAssignments,
  rolePermissions,
  roles,
  notifications,
  users,
  evidence,
  documents,
  labAnalyses,
  forensicAnalyses,
  medicalEncounters,
} from '@cyris/db';
import { generateId, Permissions, PermissionScopes, type PermissionKey } from '@cyris/shared';
import type {
  CourtRequestItem,
  CourtRequestUpdate,
  CreateCourtRequest,
  ReplyCourtRequest,
} from '@cyris/contracts';
import type { AuthenticatedUser } from '../auth/session.service.js';
import { DatabaseService } from '../database/database.service.js';
import { AuthorizationService } from '../authorization/authorization.service.js';
import { ResourceAccessService } from '../resources/resource-access.service.js';
import { AuditService } from '../audit/audit.service.js';
import { canRespondToUnit } from './court-recipient-policy.js';
import {
  buildCourtResourceHref,
  type EnrichedCourtRequestItem,
  type ResolvedLinkedResource,
} from './court-disclosure.schemas.js';

const linkPermissions: Readonly<Record<string, PermissionKey>> = {
  evidence: Permissions.EVIDENCE_READ,
  document: Permissions.DOCUMENT_READ,
  lab_analysis: Permissions.LAB_READ,
  forensic_analysis: Permissions.FORENSICS_READ,
  medical_encounter: Permissions.MEDICAL_READ,
};

const requestedLinkTypes: Readonly<Record<string, string>> = {
  EVIDENCE: 'evidence',
  DOCUMENT: 'document',
  LAB_REPORT: 'lab_analysis',
  FORENSIC_REPORT: 'forensic_analysis',
  MEDICAL_REPORT: 'medical_encounter',
};

@Injectable()
export class CourtRequestsService {
  constructor(
    private readonly database: DatabaseService,
    private readonly authz: AuthorizationService,
    private readonly access: ResourceAccessService,
    private readonly audit: AuditService
  ) {}

  private get db() {
    return this.database.client;
  }

  private async batchAccessible(
    user: AuthenticatedUser,
    eventId: string,
    ids: string[],
    permission: PermissionKey
  ): Promise<Set<string>> {
    const unique = Array.from(new Set(ids));
    if (unique.length === 0) return new Set();
    if (typeof this.access.filterAccessibleResourceIds === 'function') {
      return this.access.filterAccessibleResourceIds(user, eventId, unique, permission);
    }
    const allowed = new Set<string>();
    for (const id of unique) {
      if (await this.access.canAccessResource(user, id, permission)) {
        allowed.add(id);
      }
    }
    return allowed;
  }

  private async assertCase(eventId: string, courtCaseId: string, user: AuthenticatedUser) {
    const [court] = await this.db
      .select({ id: courtCases.id, eventId: courtCases.eventId, status: courtCases.status })
      .from(courtCases)
      .innerJoin(resources, eq(resources.id, courtCases.id))
      .where(
        and(
          eq(courtCases.id, courtCaseId),
          eq(courtCases.eventId, eventId),
          eq(resources.eventId, eventId),
          eq(resources.resourceType, 'court_case')
        )
      )
      .limit(1);
    if (!court) throw new NotFoundException('Legal matter not found in this exercise');
    await this.access.assertCanAccessResource(user, courtCaseId, Permissions.COURT_READ);
    return court;
  }

  private async assertPermission(eventId: string, user: AuthenticatedUser, permission: PermissionKey) {
    await this.authz.assertAuthorized({ user, permission, context: { eventId } });
  }

  private view(row: typeof courtRequests.$inferSelect): CourtRequestItem {
    return {
      id: row.id,
      eventId: row.eventId,
      courtCaseId: row.courtCaseId,
      kind: row.kind as CourtRequestItem['kind'],
      subject: row.subject,
      details: row.details,
      requestedFromUnitId: row.requestedFromUnitId,
      requestedByUserId: row.requestedByUserId,
      status: row.status as CourtRequestItem['status'],
      revision: row.revision,
      dueAt: row.dueAt?.toISOString() ?? null,
      response: row.response,
      linkedResourceId: row.linkedResourceId,
      respondedByUserId: row.respondedByUserId,
      respondedAt: row.respondedAt?.toISOString() ?? null,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
      history: [],
    };
  }

  private viewUpdate(row: typeof courtRequestUpdates.$inferSelect): CourtRequestUpdate {
    return {
      id: row.id,
      requestId: row.requestId,
      revision: row.revision,
      status: row.status as CourtRequestUpdate['status'],
      response: row.response,
      linkedResourceId: row.linkedResourceId,
      actorUserId: row.actorUserId,
      createdAt: row.createdAt.toISOString(),
    };
  }

  /** Attach only authorized request histories, in one bounded database query. */
  private async withHistory(rows: CourtRequestItem[]): Promise<CourtRequestItem[]> {
    if (rows.length === 0) return rows;
    const updates = await this.db
      .select()
      .from(courtRequestUpdates)
      .where(inArray(courtRequestUpdates.requestId, rows.map((row) => row.id)))
      .orderBy(asc(courtRequestUpdates.revision));
    const byId = new Map<string, CourtRequestUpdate[]>();
    for (const row of updates) {
      const history = byId.get(row.requestId) ?? [];
      history.push(this.viewUpdate(row));
      byId.set(row.requestId, history);
    }
    return rows.map((row) => ({ ...row, history: byId.get(row.id) ?? [] }));
  }

  private async approvedReport(eventId: string, id: string, type: string): Promise<boolean> {
    if (type === 'lab_analysis') {
      const [row] = await this.db
        .select({ status: labAnalyses.status, approvedAt: labAnalyses.approvedAt })
        .from(labAnalyses)
        .innerJoin(resources, eq(resources.id, labAnalyses.id))
        .where(and(eq(labAnalyses.id, id), eq(resources.eventId, eventId)))
        .limit(1);
      return row?.status === 'APPROVED' && !!row.approvedAt;
    }
    if (type === 'forensic_analysis') {
      const [row] = await this.db
        .select({ status: forensicAnalyses.status, approvedAt: forensicAnalyses.approvedAt })
        .from(forensicAnalyses)
        .where(and(eq(forensicAnalyses.id, id), eq(forensicAnalyses.eventId, eventId)))
        .limit(1);
      return row?.status === 'APPROVED' && !!row.approvedAt;
    }
    return true;
  }

  private async resolveAuthorizedLinkMetadata(
    eventId: string,
    authorizedByType: Map<string, string[]>
  ): Promise<Map<string, ResolvedLinkedResource>> {
    const resolved = new Map<string, ResolvedLinkedResource>();
    const queries: Promise<void>[] = [];

    const evIds = authorizedByType.get('evidence');
    if (evIds?.length) {
      queries.push(
        this.db
          .select({ id: evidence.id, num: evidence.evidenceNumber, title: evidence.title })
          .from(evidence)
          .where(inArray(evidence.id, evIds))
          .then((rows) => {
            for (const r of rows) {
              resolved.set(r.id, {
                id: r.id,
                type: 'evidence',
                identifier: r.num,
                title: r.title,
                href: buildCourtResourceHref(eventId, 'evidence', r.id),
              });
            }
          })
      );
    }

    const docIds = authorizedByType.get('document');
    if (docIds?.length) {
      queries.push(
        this.db
          .select({ id: documents.id, num: documents.documentNumber, title: documents.title })
          .from(documents)
          .where(inArray(documents.id, docIds))
          .then((rows) => {
            for (const r of rows) {
              resolved.set(r.id, {
                id: r.id,
                type: 'document',
                identifier: r.num || 'DOC',
                title: r.title,
                href: buildCourtResourceHref(eventId, 'document', r.id),
              });
            }
          })
      );
    }

    const labIds = authorizedByType.get('lab_analysis');
    if (labIds?.length) {
      queries.push(
        this.db
          .select({ id: labAnalyses.id, num: labAnalyses.analysisNumber, title: labAnalyses.analysisType })
          .from(labAnalyses)
          .where(inArray(labAnalyses.id, labIds))
          .then((rows) => {
            for (const r of rows) {
              resolved.set(r.id, {
                id: r.id,
                type: 'lab_analysis',
                identifier: r.num,
                title: r.title,
                href: buildCourtResourceHref(eventId, 'lab_analysis', r.id),
              });
            }
          })
      );
    }

    const forensicIds = authorizedByType.get('forensic_analysis');
    if (forensicIds?.length) {
      queries.push(
        this.db
          .select({ id: forensicAnalyses.id, num: forensicAnalyses.analysisNumber })
          .from(forensicAnalyses)
          .where(and(inArray(forensicAnalyses.id, forensicIds), eq(forensicAnalyses.eventId, eventId)))
          .then((rows) => {
            for (const r of rows) {
              resolved.set(r.id, {
                id: r.id,
                type: 'forensic_analysis',
                identifier: r.num,
                title: r.num,
                href: buildCourtResourceHref(eventId, 'forensic_analysis', r.id),
              });
            }
          })
      );
    }

    const medIds = authorizedByType.get('medical_encounter');
    if (medIds?.length) {
      queries.push(
        this.db
          .select({ id: medicalEncounters.id, num: medicalEncounters.medicalNumber })
          .from(medicalEncounters)
          .where(and(inArray(medicalEncounters.id, medIds), eq(medicalEncounters.eventId, eventId)))
          .then((rows) => {
            for (const r of rows) {
              resolved.set(r.id, {
                id: r.id,
                type: 'medical_encounter',
                identifier: r.num,
                title: r.num,
                href: buildCourtResourceHref(eventId, 'medical_encounter', r.id),
              });
            }
          })
      );
    }

    await Promise.all(queries);
    return resolved;
  }

  /** A historical link is not a disclosure grant. Recheck in batch on every read. */
  private async visibleLinks(
    eventId: string,
    user: AuthenticatedUser,
    items: CourtRequestItem[]
  ): Promise<EnrichedCourtRequestItem[]> {
    if (items.length === 0) return [];

    const allLinkIds = new Set<string>();
    const allUserIds = new Set<string>();
    const allUnitIds = new Set<string>();

    for (const item of items) {
      if (item.linkedResourceId) allLinkIds.add(item.linkedResourceId);
      if (item.requestedByUserId) allUserIds.add(item.requestedByUserId);
      if (item.respondedByUserId) allUserIds.add(item.respondedByUserId);
      if (item.requestedFromUnitId) allUnitIds.add(item.requestedFromUnitId);
      for (const update of item.history) {
        if (update.linkedResourceId) allLinkIds.add(update.linkedResourceId);
        if (update.actorUserId) allUserIds.add(update.actorUserId);
      }
    }

    const [resourceRows, userRows, unitRows] = await Promise.all([
      allLinkIds.size > 0
        ? this.db
            .select({
              id: resources.id,
              type: resources.resourceType,
              eventId: resources.eventId,
              visibility: resources.visibility,
            })
            .from(resources)
            .where(inArray(resources.id, Array.from(allLinkIds)))
        : Promise.resolve([]),
      allUserIds.size > 0
        ? this.db
            .select({ id: users.id, displayName: users.displayName })
            .from(users)
            .where(inArray(users.id, Array.from(allUserIds)))
        : Promise.resolve([]),
      allUnitIds.size > 0
        ? this.db
            .select({ id: organizationalUnits.id, name: organizationalUnits.name })
            .from(organizationalUnits)
            .where(
              and(
                inArray(organizationalUnits.id, Array.from(allUnitIds)),
                eq(organizationalUnits.eventId, eventId)
              )
            )
        : Promise.resolve([]),
    ]);

    const userNames = new Map(userRows.map((u) => [u.id, u.displayName]));
    const unitNames = new Map(unitRows.map((u) => [u.id, u.name]));

    // Group candidate link IDs by resource type (same event, valid type, never SCENARIO)
    const candidatesByType = new Map<string, string[]>();
    for (const r of resourceRows) {
      if (r.eventId !== eventId) continue;
      if (r.visibility === ResourceVisibility.SCENARIO) continue;
      if (!Object.hasOwn(linkPermissions, r.type)) continue;
      const list = candidatesByType.get(r.type) ?? [];
      list.push(r.id);
      candidatesByType.set(r.type, list);
    }

    // Batch ACL check per permission type & batch approval check for lab/forensic reports
    const labCandidateIds = candidatesByType.get('lab_analysis') ?? [];
    const forensicCandidateIds = candidatesByType.get('forensic_analysis') ?? [];

    const [approvedLabs, approvedForensics, ...aclSets] = await Promise.all([
      labCandidateIds.length > 0
        ? this.db
            .select({ id: labAnalyses.id })
            .from(labAnalyses)
            .where(
              and(
                inArray(labAnalyses.id, labCandidateIds),
                eq(labAnalyses.status, 'APPROVED'),
                isNotNull(labAnalyses.approvedAt)
              )
            )
        : Promise.resolve([]),
      forensicCandidateIds.length > 0
        ? this.db
            .select({ id: forensicAnalyses.id })
            .from(forensicAnalyses)
            .where(
              and(
                inArray(forensicAnalyses.id, forensicCandidateIds),
                eq(forensicAnalyses.eventId, eventId),
                eq(forensicAnalyses.status, 'APPROVED'),
                isNotNull(forensicAnalyses.approvedAt)
              )
            )
        : Promise.resolve([]),
      ...Array.from(candidatesByType.entries()).map(async ([type, ids]) => {
        const permission = linkPermissions[type]!;
        const allowed = await this.batchAccessible(user, eventId, ids, permission);
        return [type, allowed] as const;
      }),
    ]);

    const approvedLabSet = new Set(approvedLabs.map((r) => r.id));
    const approvedForensicSet = new Set(approvedForensics.map((r) => r.id));

    const visibleIds = new Set<string>();
    const authorizedByType = new Map<string, string[]>();
    for (const [type, allowedSet] of aclSets) {
      const passed: string[] = [];
      for (const id of allowedSet) {
        if (type === 'lab_analysis' && !approvedLabSet.has(id)) continue;
        if (type === 'forensic_analysis' && !approvedForensicSet.has(id)) continue;
        visibleIds.add(id);
        passed.push(id);
      }
      if (passed.length > 0) authorizedByType.set(type, passed);
    }

    const resolvedLinks = await this.resolveAuthorizedLinkMetadata(eventId, authorizedByType);

    return items.map((item) => {
      const visibleId = item.linkedResourceId && visibleIds.has(item.linkedResourceId) ? item.linkedResourceId : null;
      return {
        ...item,
        linkedResourceId: visibleId,
        linkedResource: visibleId ? resolvedLinks.get(visibleId) ?? null : null,
        requestedFromUnitName: item.requestedFromUnitId ? unitNames.get(item.requestedFromUnitId) ?? null : null,
        requestedByDisplayName: userNames.get(item.requestedByUserId) ?? null,
        respondedByDisplayName: item.respondedByUserId ? userNames.get(item.respondedByUserId) ?? null : null,
        history: item.history.map((update) => {
          const updateVisibleId =
            update.linkedResourceId && visibleIds.has(update.linkedResourceId) ? update.linkedResourceId : null;
          return {
            ...update,
            linkedResourceId: updateVisibleId,
            linkedResource: updateVisibleId ? resolvedLinks.get(updateVisibleId) ?? null : null,
            actorDisplayName: update.actorUserId ? userNames.get(update.actorUserId) ?? null : null,
          };
        }),
      };
    });
  }

  private async visibleRequests(eventId: string, user: AuthenticatedUser,
    rows: (typeof courtRequests.$inferSelect)[], allowAssigned=false) {
    const isAdministrator = await this.authz.authorize({ user, permission: Permissions.PLATFORM_MANAGE });
    const mayRespond=await this.authz.authorize({user,permission:Permissions.COURT_REQUEST_RESPOND,context:{eventId}});
    const isLegalRequester = await this.authz.authorize({
      user, permission: Permissions.COURT_REQUEST_CREATE, context: { eventId },
    });
    const memberships = await this.db.select({ unitId: membershipUnitAssignments.unitId })
      .from(eventMemberships).innerJoin(membershipUnitAssignments,
        eq(membershipUnitAssignments.membershipId, eventMemberships.id))
      .innerJoin(organizationalUnits,eq(organizationalUnits.id,membershipUnitAssignments.unitId))
      .where(and(eq(eventMemberships.eventId,eventId),eq(eventMemberships.userId,user.id),
        eq(eventMemberships.status,MembershipStatus.ACTIVE),eq(organizationalUnits.eventId,eventId),isNull(organizationalUnits.archivedAt)));
    const unitIds = new Set(memberships.map(x=>x.unitId));
    const eligibleUnits=new Set<string>();
    for(const unitId of unitIds)if(await canRespondToUnit(this.authz,user,eventId,unitId))eligibleUnits.add(unitId);
    const caseIds=await this.batchAccessible(user,eventId,rows.map(row=>row.courtCaseId),Permissions.COURT_READ);
    const accessible: CourtRequestItem[] = [];
    for (const row of rows) {
      const canSeeRecipient = isAdministrator || isLegalRequester ||
        row.requestedByUserId === user.id ||
        !row.requestedFromUnitId || unitIds.has(row.requestedFromUnitId);
      // Addressed requests disclose their own contents, never the underlying case.
      const assigned=Boolean(row.requestedFromUnitId&&eligibleUnits.has(row.requestedFromUnitId));
      if(!canSeeRecipient)continue;
      const canOpenCase=caseIds.has(row.courtCaseId);
      if(canOpenCase||(allowAssigned&&assigned)){
        accessible.push({...this.view(row),canOpenCase,canRespond:['OPEN','IN_PROGRESS'].includes(row.status)&&(assigned||(!allowAssigned&&canOpenCase&&mayRespond&&(isAdministrator||!row.requestedFromUnitId)))});
      }
    }
    return this.visibleLinks(eventId,user,await this.withHistory(accessible));
  }
  async listEvent(eventId: string, user: AuthenticatedUser, requestId?: string): Promise<EnrichedCourtRequestItem[]> {
    await this.assertPermission(eventId, user, Permissions.COURT_REQUEST_READ);
    const inbox = (id?: string) => this.db.select({ row: courtRequests }).from(courtRequests)
      .innerJoin(courtCases, eq(courtCases.id, courtRequests.courtCaseId))
      .innerJoin(resources, eq(resources.id, courtCases.id))
      .where(and(
        eq(courtRequests.eventId, eventId), eq(courtCases.eventId, eventId),
        eq(resources.eventId, eventId), eq(resources.resourceType, 'court_case'),
        ne(resources.visibility, ResourceVisibility.SCENARIO),
        id ? eq(courtRequests.id, id) : undefined,
      )).orderBy(desc(courtRequests.createdAt)).limit(id ? 1 : 300);
    const rows = await inbox();
    // An older addressed request can fall outside the recent window. It must
    // pass the same visibility check and must never displace another row.
    if (requestId && !rows.some(({ row }) => row.id === requestId)) {
      rows.push(...await inbox(requestId));
    }
    return this.visibleRequests(eventId, user, rows.map(item => item.row), true);
  }

  async list(eventId: string, courtCaseId: string, user: AuthenticatedUser): Promise<EnrichedCourtRequestItem[]> {
    await this.assertCase(eventId, courtCaseId, user);
    await this.assertPermission(eventId, user, Permissions.COURT_REQUEST_READ);
    const records = await this.db.select().from(courtRequests)
      .where(and(eq(courtRequests.eventId, eventId), eq(courtRequests.courtCaseId, courtCaseId)))
      .orderBy(desc(courtRequests.createdAt)).limit(300);
    return this.visibleRequests(eventId,user,records);
  }

  async listIfAuthorized(
    eventId: string,
    courtCaseId: string,
    user: AuthenticatedUser
  ): Promise<{ included: boolean; items: EnrichedCourtRequestItem[] }> {
    const canRead = await this.authz.authorize({
      user,
      permission: Permissions.COURT_REQUEST_READ,
      context: { eventId },
    });
    if (!canRead) return { included: false, items: [] };
    const items = await this.list(eventId, courtCaseId, user);
    return { included: true, items };
  }

  async create(eventId: string, courtCaseId: string, input: CreateCourtRequest, user: AuthenticatedUser) {
    const court = await this.assertCase(eventId, courtCaseId, user);
    await this.assertPermission(eventId, user, Permissions.COURT_REQUEST_CREATE);
    if (court.status === 'CLOSED') throw new ConflictException('Closed legal matters cannot accept requests');
    if (input.requestedFromUnitId) {
      const [unit] = await this.db.select({ id: organizationalUnits.id }).from(organizationalUnits)
        .where(and(eq(organizationalUnits.id, input.requestedFromUnitId),
          eq(organizationalUnits.eventId, eventId), isNull(organizationalUnits.archivedAt))).limit(1);
      if (!unit) throw new BadRequestException('Receiving team must belong to this exercise');
    }
    const dueAt = input.dueAt ? new Date(input.dueAt) : null;
    if (dueAt && dueAt <= new Date()) throw new BadRequestException('Deadline must be in the future');
    return this.db.transaction(async tx => {
      const [operation]=await tx.select({status:events.status}).from(events).where(eq(events.id,eventId)).for('update').limit(1);
      const [matter]=await tx.select({status:courtCases.status}).from(courtCases).where(and(eq(courtCases.id,courtCaseId),eq(courtCases.eventId,eventId))).for('update').limit(1);
      if(!operation||!matter)throw new NotFoundException('Legal matter not found');
      if(['CLOSED','ARCHIVED'].includes(operation.status)||matter.status==='CLOSED')throw new ConflictException('Operation or legal matter is read-only');
      const [created] = await tx.insert(courtRequests).values({
        id: generateId(), eventId, courtCaseId,
        kind: input.kind, subject: input.subject, details: input.details,
        requestedByUserId: user.id, requestedFromUnitId: input.requestedFromUnitId ?? null, dueAt,
      }).returning();
      await this.audit.record({
        action: 'court.request.created', category: 'court', eventId, actorUserId: user.id,
        resourceType: 'court_request', resourceId: created!.id,
        metadata: { courtCaseId, kind: input.kind, requestedFromUnitId: input.requestedFromUnitId ?? null },
        txClient: tx,
      });
      // Notification contains NO freeform case text or classified evidence metadata.
      // A unit-targeted request should appear in eligible active responders' in-app queues.
      if (input.requestedFromUnitId) {
        const eligible = await tx.selectDistinct({ userId: eventMemberships.userId })
          .from(eventMemberships)
          .innerJoin(membershipUnitAssignments,
            eq(membershipUnitAssignments.membershipId, eventMemberships.id))
          .innerJoin(roleAssignments,
            eq(roleAssignments.membershipId, eventMemberships.id))
          .innerJoin(roles, eq(roles.id, roleAssignments.roleId))
          .innerJoin(rolePermissions, eq(rolePermissions.roleId, roles.id))
          .where(and(
            eq(eventMemberships.eventId, eventId),
            eq(eventMemberships.status, MembershipStatus.ACTIVE),
            eq(membershipUnitAssignments.unitId, input.requestedFromUnitId),
            eq(roles.eventId, eventId),
            eq(rolePermissions.permissionKey, Permissions.COURT_REQUEST_RESPOND),
            eq(rolePermissions.scope, PermissionScopes.EVENT),
            or(isNull(roleAssignments.unitId), eq(roleAssignments.unitId, input.requestedFromUnitId)),
          ));
        const recipients = eligible.filter(row => row.userId !== user.id);
        if (recipients.length) {
          await tx.insert(notifications).values(recipients
            .map(row => ({
              id: generateId(), userId: row.userId, eventId, type: 'COURT_REQUEST_CREATED',
              severity: 'ACTION', templateKey: 'court.request.created',
              templateParams: {}, resourceId: courtCaseId,
              actionUrl: '/events/' + eventId + '/legal-requests?request=' + created!.id,
              sourceEventId: created!.id,
            }))).onConflictDoNothing();
        }
      }
      return this.view(created!);
    });
  }

  async replyAssigned(eventId:string,requestId:string,input:ReplyCourtRequest,user:AuthenticatedUser):Promise<EnrichedCourtRequestItem>{
    await this.assertPermission(eventId,user,Permissions.COURT_REQUEST_READ);
    await this.assertPermission(eventId,user,Permissions.COURT_REQUEST_RESPOND);
    const [target]=await this.db.select({caseId:courtRequests.courtCaseId,unitId:courtRequests.requestedFromUnitId,eventStatus:events.status}).from(courtRequests)
      .innerJoin(courtCases,eq(courtCases.id,courtRequests.courtCaseId)).innerJoin(resources,eq(resources.id,courtCases.id)).innerJoin(events,eq(events.id,courtRequests.eventId))
      .where(and(eq(courtRequests.id,requestId),eq(courtRequests.eventId,eventId),eq(courtCases.eventId,eventId),eq(resources.eventId,eventId),eq(resources.resourceType,'court_case'),ne(resources.visibility,ResourceVisibility.SCENARIO))).limit(1);
    if(!target||!await canRespondToUnit(this.authz,user,eventId,target.unitId))throw new NotFoundException('Addressed request not found');
    if(['CLOSED','ARCHIVED'].includes(target.eventStatus))throw new ConflictException('Operation is read-only');
    return this.applyReply(eventId,target.caseId,requestId,input,user,true);
  }
  async reply(eventId: string, courtCaseId: string, requestId: string,
    input: ReplyCourtRequest, user: AuthenticatedUser): Promise<EnrichedCourtRequestItem> {
    await this.assertCase(eventId, courtCaseId, user);
    return this.applyReply(eventId,courtCaseId,requestId,input,user,false);
  }
  private async applyReply(eventId:string,courtCaseId:string,requestId:string,input:ReplyCourtRequest,user:AuthenticatedUser,assignedOnly:boolean):Promise<EnrichedCourtRequestItem>{
    await this.assertPermission(eventId, user, Permissions.COURT_REQUEST_RESPOND);
    if(assignedOnly)await this.assertPermission(eventId,user,Permissions.COURT_REQUEST_READ);
    const [request] = await this.db.select().from(courtRequests).where(and(
      eq(courtRequests.id, requestId), eq(courtRequests.courtCaseId, courtCaseId),
      eq(courtRequests.eventId, eventId),
    )).limit(1);
    if (!request) throw new NotFoundException('Legal request not found');
    if(assignedOnly&&!request.requestedFromUnitId)throw new NotFoundException('Addressed request not found');
    if (request.requestedFromUnitId && (assignedOnly||!(await this.authz.authorize({
      user, permission: Permissions.PLATFORM_MANAGE,
    })))) {
      if(!await canRespondToUnit(this.authz,user,eventId,request.requestedFromUnitId)){
        if(assignedOnly)throw new NotFoundException('Addressed request not found');
        throw new ForbiddenException('Only the addressed team can respond');
      }
    }
    if (input.linkedResourceId) {
      const [linked] = await this.db.select({ eventId: resources.eventId,
        type: resources.resourceType,visibility:resources.visibility }).from(resources)
        .where(eq(resources.id, input.linkedResourceId)).limit(1);
      const required=linked&&Object.hasOwn(linkPermissions,linked.type)?linkPermissions[linked.type]:undefined;
      if(!linked||linked.eventId!==eventId||!required||!await this.access.canAccessResource(user,input.linkedResourceId,required)){
        throw new NotFoundException('Linked record not found');
      }
      if(linked.visibility===ResourceVisibility.SCENARIO)throw new ForbiddenException('Scenario-only records cannot be disclosed via legal requests');
      const expectedType=Object.hasOwn(requestedLinkTypes,request.kind)?requestedLinkTypes[request.kind]:undefined;
      if(expectedType&&linked.type!==expectedType)throw new BadRequestException('Linked record does not match the requested type');
      if(!await this.approvedReport(eventId,input.linkedResourceId,linked.type))throw new BadRequestException('Only approved specialist reports can be linked');
      const [recipient]=await this.db.select({id:users.id,email:users.email,displayName:users.displayName,status:users.status,testExpiresAt:users.testExpiresAt})
        .from(users).where(eq(users.id,request.requestedByUserId)).limit(1);
      if(!recipient||recipient.status!=='ACTIVE'||(recipient.testExpiresAt&&recipient.testExpiresAt<=new Date())||
        !await this.access.canAccessResource(recipient,input.linkedResourceId,required)){
        throw new ForbiddenException('Requester cannot access this record; arrange authorized disclosure first');
      }
    }
    const updatedRow = await this.db.transaction(async tx => {
      const [operation]=await tx.select({status:events.status}).from(events).where(eq(events.id,eventId)).for('update').limit(1);
      const [matter]=await tx.select({status:courtCases.status}).from(courtCases).where(and(eq(courtCases.id,courtCaseId),eq(courtCases.eventId,eventId))).for('update').limit(1);
      if(!operation||!matter)throw new NotFoundException('Legal request not found');
      if(request.requestedFromUnitId&&(assignedOnly||!await this.authz.authorize({user,permission:Permissions.PLATFORM_MANAGE}))){
        if(!await canRespondToUnit(this.authz,user,eventId,request.requestedFromUnitId,tx)){
          if(assignedOnly)throw new NotFoundException('Addressed request not found');
          throw new ForbiddenException('Only the addressed team can respond');
        }
      }
      if(['CLOSED','ARCHIVED'].includes(operation.status)||matter.status==='CLOSED')throw new ConflictException('Operation or legal matter is read-only');
      const [updated] = await tx.update(courtRequests).set({
        status: input.status, response: input.response,
        linkedResourceId: input.linkedResourceId ?? null,
        respondedByUserId: user.id, respondedAt: new Date(),
        revision: input.expectedRevision + 1, updatedAt: new Date(),
      }).where(and(eq(courtRequests.id, requestId), eq(courtRequests.eventId, eventId),
        eq(courtRequests.courtCaseId, courtCaseId), eq(courtRequests.revision, input.expectedRevision),
        // Requests may be amended while pending, never after final delivery.
        inArray(courtRequests.status, ['OPEN', 'IN_PROGRESS']),
      )).returning();
      if (!updated) throw new ConflictException('Request changed or was already answered; refresh before responding');
      await tx.insert(courtRequestUpdates).values({
        id: generateId(), requestId, revision: input.expectedRevision + 1,
        status: input.status, response: input.response, linkedResourceId: input.linkedResourceId ?? null,
        actorUserId: user.id,
      });
      await this.audit.record({
        action: 'court.request.responded', category: 'court', eventId, actorUserId: user.id,
        resourceType: 'court_request', resourceId: requestId,
        metadata: { status: input.status, courtCaseId, linkedResourceId: input.linkedResourceId ?? null },
        txClient: tx,
      });
      // Tell the request author and authorized owning legal team that the addressed team answered.
      const responderExcluded = new Set([user.id]);
      const notifiedRecipients = new Set<string>();
      if (!responderExcluded.has(request.requestedByUserId)) {
        notifiedRecipients.add(request.requestedByUserId);
      }
      const [caseResource] = await tx.select({ owningUnitId: resources.owningUnitId })
        .from(resources).where(and(eq(resources.id, courtCaseId), eq(resources.eventId, eventId))).limit(1);
      if (caseResource?.owningUnitId && caseResource.owningUnitId !== request.requestedFromUnitId) {
        const teamRows = await tx.selectDistinct({ userId: eventMemberships.userId })
          .from(eventMemberships)
          .innerJoin(membershipUnitAssignments, eq(membershipUnitAssignments.membershipId, eventMemberships.id))
          .innerJoin(roleAssignments, eq(roleAssignments.membershipId, eventMemberships.id))
          .innerJoin(roles, eq(roles.id, roleAssignments.roleId))
          .innerJoin(rolePermissions, eq(rolePermissions.roleId, roles.id))
          .where(and(
            eq(eventMemberships.eventId, eventId),
            eq(eventMemberships.status, MembershipStatus.ACTIVE),
            eq(membershipUnitAssignments.unitId, caseResource.owningUnitId),
            eq(roles.eventId, eventId),
            eq(rolePermissions.permissionKey, Permissions.COURT_REQUEST_READ),
            or(isNull(roleAssignments.unitId), eq(roleAssignments.unitId, caseResource.owningUnitId)),
          ));
        for (const r of teamRows) {
          if (!responderExcluded.has(r.userId)) notifiedRecipients.add(r.userId);
        }
      }
      if (notifiedRecipients.size > 0) {
        await tx.insert(notifications).values([...notifiedRecipients].map((userId) => ({
          id: generateId(), userId, eventId,
          type: 'COURT_REQUEST_RESPONDED', severity: 'ACTION',
          templateKey: 'court.request.responded', templateParams: {},
          resourceId: courtCaseId,
          actionUrl: '/events/' + eventId + '/court/' + courtCaseId + '?tab=requests&request=' + requestId,
          sourceEventId: requestId + ':' + (input.expectedRevision + 1),
        }))).onConflictDoNothing();
      }
      return updated;
    });
    return (await this.visibleLinks(eventId,user,await this.withHistory([this.view(updatedRow)])))[0]!;
  }
}
