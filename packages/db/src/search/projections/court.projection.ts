import { and, eq, inArray } from 'drizzle-orm';
import type { SearchDocument } from '@cyris/contracts';
import { normalizeSearchText, Permissions } from '@cyris/shared';
import { courtCases, resources } from '../../schema/index.js';
import type { CyrisDb, SearchProjectionProvider } from '../projection.interface.js';

const INDEXABLE_VISIBILITIES = ['EVENT', 'UNIT'] as const;

export class CourtCaseSearchProjectionProvider implements SearchProjectionProvider {
  getSupportedTypes(): string[] {
    return ['court_case'];
  }

  async buildDocument(db: CyrisDb, _type: string, id: string): Promise<SearchDocument | null> {
    const [row] = await db
      .select({ court: courtCases, resource: resources })
      .from(courtCases)
      .innerJoin(resources, eq(courtCases.id, resources.id))
      .where(eq(courtCases.id, id))
      .limit(1);

    if (!row) return null;
    if (row.resource.visibility === 'RESTRICTED' || row.resource.visibility === 'SCENARIO') {
      return null;
    }

    return this.mapToDocument(row.court, row.resource);
  }

  async listAllDocuments(db: CyrisDb, _type: string, eventId?: string): Promise<SearchDocument[]> {
    const visibilityFilter = inArray(resources.visibility, [...INDEXABLE_VISIBILITIES]);
    const whereClause = eventId
      ? and(eq(resources.eventId, eventId), visibilityFilter)
      : visibilityFilter;

    const rows = await db
      .select({ court: courtCases, resource: resources })
      .from(courtCases)
      .innerJoin(resources, eq(courtCases.id, resources.id))
      .where(whereClause);

    return rows.map((r) => this.mapToDocument(r.court, r.resource));
  }

  private mapToDocument(
    court: typeof courtCases.$inferSelect,
    resource: typeof resources.$inferSelect
  ): SearchDocument {
    const content = court.summary || '';
    const searchable = `${court.courtCaseNumber} ${court.title} ${court.status} ${content}`;

    return {
      id: `court_case:${court.id}`,
      canonicalId: court.id,
      resourceType: 'court_case',
      eventId: resource.eventId,
      title: `${court.courtCaseNumber}: ${court.title}`,
      subtitle: `Court Case · ${court.status}`,
      content,
      normalizedContent: normalizeSearchText(searchable),
      identifiers: [court.id, court.courtCaseNumber],
      tags: ['court', 'legal', court.status.toLowerCase()],
      status: court.status,
      requiredPermission: Permissions.COURT_READ,
      visibility: resource.visibility === 'UNIT' ? 'UNIT' : 'EVENT',
      unitIds: resource.owningUnitId ? [resource.owningUnitId] : [],
      ownerUserId: resource.ownerUserId || '',
      assignedUserIds: [],
      route: `/events/${resource.eventId}/court/${court.id}`,
      createdAt: court.createdAt ? court.createdAt.getTime() : 0,
      updatedAt: court.updatedAt ? court.updatedAt.getTime() : 0,
    };
  }
}
