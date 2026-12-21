import { and, eq, ne, inArray, isNull, or } from 'drizzle-orm';
import {
  courtRequests,
  courtCases,
  resources,
  eventMemberships,
  membershipUnitAssignments,
  organizationalUnits,
  MembershipStatus,
  ResourceVisibility,
} from '@cyris/db';
import { Permissions } from '@cyris/shared';
import type { MyWorkItem, MyWorkView } from '@cyris/contracts';
import type { AuthenticatedUser } from '../auth/session.service.js';
import type { DatabaseService } from '../database/database.service.js';
import type { AuthorizationService } from '../authorization/authorization.service.js';
import type { ResourceAccessService } from '../resources/resource-access.service.js';
import { canRespondToUnit } from './court-recipient-policy.js';

/** Same event-level legal-request grant as the canonical court requests API.
 * A queue is a navigation aid, never an alternative authority to read the matter. */
export async function listCourtWork(
  db: DatabaseService['client'],
  auth: AuthorizationService,
  access: ResourceAccessService,
  eventId: string,
  user: AuthenticatedUser,
  view: MyWorkView
): Promise<MyWorkItem[]> {
  if (view !== 'personal' && view !== 'requested' && view !== 'completed') return [];
  if (!(await auth.authorize({ user, permission: Permissions.COURT_REQUEST_READ, context: { eventId } }))) {
    return [];
  }

  let targetFilter;
  if (view === 'personal') {
    if (!(await auth.authorize({ user, permission: Permissions.COURT_REQUEST_RESPOND, context: { eventId } }))) {
      return [];
    }
    const membership = await db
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
      );
    const eligible:string[]=[];
    for(const {unitId} of membership)if(await canRespondToUnit(auth,user,eventId,unitId))eligible.push(unitId);
    if(!eligible.length)return [];
    targetFilter = and(
      inArray(courtRequests.requestedFromUnitId,eligible),
      inArray(courtRequests.status, ['OPEN', 'IN_PROGRESS'])
    );
  } else if (view === 'completed') {
    targetFilter = and(
      or(eq(courtRequests.requestedByUserId, user.id), eq(courtRequests.respondedByUserId, user.id)),
      inArray(courtRequests.status, ['FULFILLED', 'DECLINED']),
    );
  } else {
    targetFilter = eq(courtRequests.requestedByUserId, user.id);
  }

  const rows = await db
    .select({ row: courtRequests, number: courtCases.courtCaseNumber })
    .from(courtRequests)
    .innerJoin(courtCases, eq(courtCases.id, courtRequests.courtCaseId))
    .innerJoin(resources, eq(resources.id, courtCases.id))
    .where(
      and(
        eq(courtRequests.eventId, eventId),
        eq(courtCases.eventId, eventId),
        eq(resources.eventId, eventId),
        eq(resources.resourceType, 'court_case'),
        targetFilter,
        view==='personal'?ne(resources.visibility,ResourceVisibility.SCENARIO):undefined
      )
    );

  if (!rows.length) return [];

  const uniqueCaseIds = Array.from(new Set(rows.map(({ row }) => row.courtCaseId)));
  let accessibleCaseIds: Set<string>;
  if (typeof access.filterAccessibleResourceIds === 'function') {
    accessibleCaseIds = await access.filterAccessibleResourceIds(
      user,
      eventId,
      uniqueCaseIds,
      Permissions.COURT_READ
    );
  } else {
    accessibleCaseIds = new Set<string>();
    for (const caseId of uniqueCaseIds) {
      if (await access.canAccessResource(user, caseId, Permissions.COURT_READ)) {
        accessibleCaseIds.add(caseId);
      }
    }
  }

  const result: MyWorkItem[] = [];
  for (const { row, number } of rows) {
    const canOpenCase=accessibleCaseIds.has(row.courtCaseId);
    if((view==='requested'||view==='completed')&&!canOpenCase)continue;
    result.push({
      id: row.id,
      eventId,
      kind: 'COURT_REQUEST',
      reportAvailable: row.status === 'FULFILLED',
      identifier: canOpenCase?number:'—',
      title: row.subject,
      status: row.status,
      dueAt: row.dueAt ? row.dueAt.toISOString() : undefined,
      assignedToUserId: null,
      assignedUnitId: row.requestedFromUnitId,
      updatedAt: row.updatedAt.toISOString(),
      href: view==='personal'?`/events/${eventId}/legal-requests?request=${row.id}`:`/events/${eventId}/court/${row.courtCaseId}?tab=requests&request=${row.id}`,
    });
  }
  return result;
}
