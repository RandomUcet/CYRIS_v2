import { and, eq, inArray } from 'drizzle-orm';
import type { SearchDocument } from '@cyris/contracts';
import { normalizeSearchText, Permissions } from '@cyris/shared';
import { evidence, resources } from '../../schema/index.js';
import type { CyrisDb, SearchProjectionProvider } from '../projection.interface.js';

const INDEXABLE_VISIBILITIES = ['EVENT', 'UNIT'] as const;

export class EvidenceSearchProjectionProvider implements SearchProjectionProvider {
  getSupportedTypes(): string[] {
    return ['evidence'];
  }

  async buildDocument(db: CyrisDb, _type: string, id: string): Promise<SearchDocument | null> {
    const [row] = await db
      .select({ ev: evidence, resource: resources })
      .from(evidence)
      .innerJoin(resources, eq(evidence.id, resources.id))
      .where(eq(evidence.id, id))
      .limit(1);

    if (!row) return null;
    if (row.resource.visibility === 'RESTRICTED' || row.resource.visibility === 'SCENARIO') {
      return null;
    }

    return this.mapToDocument(row.ev, row.resource);
  }

  async listAllDocuments(db: CyrisDb, _type: string, eventId?: string): Promise<SearchDocument[]> {
    const visibilityFilter = inArray(resources.visibility, [...INDEXABLE_VISIBILITIES]);
    const whereClause = eventId
      ? and(eq(resources.eventId, eventId), visibilityFilter)
      : visibilityFilter;

    const rows = await db
      .select({ ev: evidence, resource: resources })
      .from(evidence)
      .innerJoin(resources, eq(evidence.id, resources.id))
      .where(whereClause);

    return rows.map((r) => this.mapToDocument(r.ev, r.resource));
  }

  private mapToDocument(
    ev: typeof evidence.$inferSelect,
    resource: typeof resources.$inferSelect
  ): SearchDocument {
    const desc = ev.description || '';
    const searchable = `${ev.evidenceNumber} ${ev.title} ${ev.evidenceType} ${ev.status} ${ev.condition || ''} ${desc}`;

    return {
      id: `evidence:${ev.id}`,
      canonicalId: ev.id,
      resourceType: 'evidence',
      eventId: resource.eventId,
      title: `${ev.evidenceNumber}: ${ev.title}`,
      subtitle: `Evidence · ${ev.evidenceType} · Status: ${ev.status} (Holder: ${ev.currentHolderType})`,
      content: `${desc}${ev.condition ? ` Condition: ${ev.condition}` : ''}`,
      normalizedContent: normalizeSearchText(searchable),
      identifiers: [ev.id, ev.evidenceNumber],
      tags: ['evidence', ev.status.toLowerCase(), ev.evidenceType.toLowerCase()],
      status: ev.status,
      requiredPermission: Permissions.EVIDENCE_READ,
      visibility: resource.visibility === 'UNIT' ? 'UNIT' : 'EVENT',
      unitIds: ev.owningUnitId ? [ev.owningUnitId] : [],
      ownerUserId: resource.ownerUserId || '',
      assignedUserIds: [],
      route: `/events/${resource.eventId}/evidence/${ev.id}`,
      createdAt: ev.createdAt ? ev.createdAt.getTime() : 0,
      updatedAt: ev.updatedAt ? ev.updatedAt.getTime() : 0,
    };
  }
}
