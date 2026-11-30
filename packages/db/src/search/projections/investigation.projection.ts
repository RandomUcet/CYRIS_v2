import { and, eq, inArray } from 'drizzle-orm';
import type { SearchDocument } from '@cyris/contracts';
import { normalizeSearchText, Permissions } from '@cyris/shared';
import {
  incidents,
  cases,
  resources,
  resourceAssignments,
} from '../../schema/index.js';
import type { CyrisDb, SearchProjectionProvider } from '../projection.interface.js';

const INDEXABLE_VISIBILITIES = ['EVENT', 'UNIT'] as const;
const ASSIGNMENT_BATCH_SIZE = 500;

async function fetchAssignmentsByResourceId(
  db: CyrisDb,
  resourceIds: string[]
): Promise<Map<string, string[]>> {
  const map = new Map<string, string[]>();
  if (resourceIds.length === 0) return map;

  for (let i = 0; i < resourceIds.length; i += ASSIGNMENT_BATCH_SIZE) {
    const chunk = resourceIds.slice(i, i + ASSIGNMENT_BATCH_SIZE);
    const rows = await db
      .select({
        resourceId: resourceAssignments.resourceId,
        userId: resourceAssignments.userId,
      })
      .from(resourceAssignments)
      .where(inArray(resourceAssignments.resourceId, chunk));

    for (const row of rows) {
      if (!row.userId) continue;
      let list = map.get(row.resourceId);
      if (!list) {
        list = [];
        map.set(row.resourceId, list);
      }
      if (!list.includes(row.userId)) {
        list.push(row.userId);
      }
    }
  }

  return map;
}

export class IncidentSearchProjectionProvider implements SearchProjectionProvider {
  getSupportedTypes(): string[] {
    return ['incident'];
  }

  async buildDocument(db: CyrisDb, _type: string, id: string): Promise<SearchDocument | null> {
    const [row] = await db
      .select({ incident: incidents, resource: resources })
      .from(incidents)
      .innerJoin(resources, eq(incidents.id, resources.id))
      .where(eq(incidents.id, id))
      .limit(1);

    if (!row) return null;
    if (row.resource.visibility === 'RESTRICTED' || row.resource.visibility === 'SCENARIO') {
      return null;
    }

    const assignments = await db
      .select({ userId: resourceAssignments.userId })
      .from(resourceAssignments)
      .where(eq(resourceAssignments.resourceId, id));

    const assignedUserIds = assignments
      .map((a) => a.userId)
      .filter((u): u is string => Boolean(u));

    return this.mapToDocument(row.incident, row.resource, assignedUserIds);
  }

  async listAllDocuments(db: CyrisDb, _type: string, eventId?: string): Promise<SearchDocument[]> {
    const visibilityFilter = inArray(resources.visibility, [...INDEXABLE_VISIBILITIES]);
    const whereClause = eventId
      ? and(eq(resources.eventId, eventId), visibilityFilter)
      : visibilityFilter;

    const rows = await db
      .select({ incident: incidents, resource: resources })
      .from(incidents)
      .innerJoin(resources, eq(incidents.id, resources.id))
      .where(whereClause);

    if (rows.length === 0) return [];

    const assignmentsMap = await fetchAssignmentsByResourceId(
      db,
      rows.map((r) => r.incident.id)
    );

    return rows.map((r) =>
      this.mapToDocument(r.incident, r.resource, [...(assignmentsMap.get(r.incident.id) ?? [])])
    );
  }

  private mapToDocument(
    incident: typeof incidents.$inferSelect,
    resource: typeof resources.$inferSelect,
    assignedUserIds: string[]
  ): SearchDocument {
    if (incident.leadUserId && !assignedUserIds.includes(incident.leadUserId)) {
      assignedUserIds.push(incident.leadUserId);
    }

    const desc = incident.description || '';
    const searchable = `${incident.incidentNumber} ${incident.title} ${desc} ${incident.priority} ${incident.status}`;

    return {
      id: `incident:${incident.id}`,
      canonicalId: incident.id,
      resourceType: 'incident',
      eventId: resource.eventId,
      title: `${incident.incidentNumber}: ${incident.title}`,
      subtitle: `Incident · ${incident.status} · Priority: ${incident.priority}`,
      content: desc,
      normalizedContent: normalizeSearchText(searchable),
      identifiers: [incident.id, incident.incidentNumber],
      tags: ['incident', incident.status.toLowerCase(), incident.priority.toLowerCase()],
      status: incident.status,
      requiredPermission: Permissions.INCIDENT_READ,
      visibility: resource.visibility === 'UNIT' ? 'UNIT' : 'EVENT',
      unitIds: incident.owningUnitId ? [incident.owningUnitId] : [],
      ownerUserId: resource.ownerUserId || '',
      assignedUserIds,
      route: `/events/${resource.eventId}/incidents/${incident.id}`,
      createdAt: incident.createdAt ? incident.createdAt.getTime() : 0,
      updatedAt: incident.updatedAt ? incident.updatedAt.getTime() : 0,
    };
  }
}

export class CaseSearchProjectionProvider implements SearchProjectionProvider {
  getSupportedTypes(): string[] {
    return ['case'];
  }

  async buildDocument(db: CyrisDb, _type: string, id: string): Promise<SearchDocument | null> {
    const [row] = await db
      .select({ caseRow: cases, resource: resources })
      .from(cases)
      .innerJoin(resources, eq(cases.id, resources.id))
      .where(eq(cases.id, id))
      .limit(1);

    if (!row) return null;
    if (row.resource.visibility === 'RESTRICTED' || row.resource.visibility === 'SCENARIO') {
      return null;
    }

    const assignments = await db
      .select({ userId: resourceAssignments.userId })
      .from(resourceAssignments)
      .where(eq(resourceAssignments.resourceId, id));

    const assignedUserIds = assignments
      .map((a) => a.userId)
      .filter((u): u is string => Boolean(u));

    return this.mapToDocument(row.caseRow, row.resource, assignedUserIds);
  }

  async listAllDocuments(db: CyrisDb, _type: string, eventId?: string): Promise<SearchDocument[]> {
    const visibilityFilter = inArray(resources.visibility, [...INDEXABLE_VISIBILITIES]);
    const whereClause = eventId
      ? and(eq(resources.eventId, eventId), visibilityFilter)
      : visibilityFilter;

    const rows = await db
      .select({ caseRow: cases, resource: resources })
      .from(cases)
      .innerJoin(resources, eq(cases.id, resources.id))
      .where(whereClause);

    if (rows.length === 0) return [];

    const assignmentsMap = await fetchAssignmentsByResourceId(
      db,
      rows.map((r) => r.caseRow.id)
    );

    return rows.map((r) =>
      this.mapToDocument(r.caseRow, r.resource, [...(assignmentsMap.get(r.caseRow.id) ?? [])])
    );
  }

  private mapToDocument(
    caseRow: typeof cases.$inferSelect,
    resource: typeof resources.$inferSelect,
    assignedUserIds: string[]
  ): SearchDocument {
    if (caseRow.leadUserId && !assignedUserIds.includes(caseRow.leadUserId)) {
      assignedUserIds.push(caseRow.leadUserId);
    }

    const summary = caseRow.summary || '';
    const searchable = `${caseRow.caseNumber} ${caseRow.title} ${summary} ${caseRow.priority} ${caseRow.status}`;

    return {
      id: `case:${caseRow.id}`,
      canonicalId: caseRow.id,
      resourceType: 'case',
      eventId: resource.eventId,
      title: `${caseRow.caseNumber}: ${caseRow.title}`,
      subtitle: `Case · ${caseRow.status} · Priority: ${caseRow.priority}`,
      content: summary,
      normalizedContent: normalizeSearchText(searchable),
      identifiers: [caseRow.id, caseRow.caseNumber],
      tags: ['case', caseRow.status.toLowerCase(), caseRow.priority.toLowerCase()],
      status: caseRow.status,
      requiredPermission: Permissions.CASE_READ,
      visibility: resource.visibility === 'UNIT' ? 'UNIT' : 'EVENT',
      unitIds: caseRow.owningUnitId ? [caseRow.owningUnitId] : [],
      ownerUserId: resource.ownerUserId || '',
      assignedUserIds,
      route: `/events/${resource.eventId}/cases/${caseRow.id}`,
      createdAt: caseRow.createdAt ? caseRow.createdAt.getTime() : 0,
      updatedAt: caseRow.updatedAt ? caseRow.updatedAt.getTime() : 0,
    };
  }
}
