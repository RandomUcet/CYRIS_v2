import { and, eq, inArray } from 'drizzle-orm';
import type { SearchDocument } from '@cyris/contracts';
import { normalizeSearchText, Permissions } from '@cyris/shared';
import { technicalIndicators, resources } from '../../schema/index.js';
import type { CyrisDb, SearchProjectionProvider } from '../projection.interface.js';

const INDEXABLE_VISIBILITIES = ['EVENT', 'UNIT'] as const;

export class TechnicalIndicatorSearchProjectionProvider implements SearchProjectionProvider {
  getSupportedTypes(): string[] {
    return ['technical_indicator', 'indicator'];
  }

  async buildDocument(db: CyrisDb, _type: string, id: string): Promise<SearchDocument | null> {
    const [row] = await db
      .select({ indicator: technicalIndicators, resource: resources })
      .from(technicalIndicators)
      .innerJoin(resources, eq(technicalIndicators.id, resources.id))
      .where(eq(technicalIndicators.id, id))
      .limit(1);

    if (!row) return null;
    if (row.resource.visibility === 'RESTRICTED' || row.resource.visibility === 'SCENARIO') {
      return null;
    }

    return this.mapToDocument(row.indicator, row.resource);
  }

  async listAllDocuments(db: CyrisDb, _type: string, eventId?: string): Promise<SearchDocument[]> {
    const visibilityFilter = inArray(resources.visibility, [...INDEXABLE_VISIBILITIES]);
    const whereClause = eventId
      ? and(eq(resources.eventId, eventId), visibilityFilter)
      : visibilityFilter;

    const rows = await db
      .select({ indicator: technicalIndicators, resource: resources })
      .from(technicalIndicators)
      .innerJoin(resources, eq(technicalIndicators.id, resources.id))
      .where(whereClause);

    return rows.map((r) => this.mapToDocument(r.indicator, r.resource));
  }

  private mapToDocument(
    indicator: typeof technicalIndicators.$inferSelect,
    resource: typeof resources.$inferSelect
  ): SearchDocument {
    const content = indicator.description || '';
    const searchable = `${indicator.value} ${indicator.normalizedValue} ${indicator.indicatorType} ${indicator.verificationState} ${content}`;

    return {
      id: `technical_indicator:${indicator.id}`,
      canonicalId: indicator.id,
      resourceType: 'technical_indicator',
      eventId: resource.eventId,
      title: `${indicator.indicatorType}: ${indicator.value}`,
      subtitle: `Indicator · ${indicator.verificationState}`,
      content,
      normalizedContent: normalizeSearchText(searchable),
      identifiers: [indicator.id, indicator.value, indicator.normalizedValue],
      tags: ['indicator', 'technical', indicator.indicatorType.toLowerCase(), indicator.verificationState.toLowerCase()],
      status: indicator.verificationState,
      requiredPermission: Permissions.INDICATOR_READ,
      visibility: resource.visibility === 'UNIT' ? 'UNIT' : 'EVENT',
      unitIds: resource.owningUnitId ? [resource.owningUnitId] : [],
      ownerUserId: resource.ownerUserId || '',
      assignedUserIds: [],
      route: `/events/${resource.eventId}/forensics/indicators?id=${indicator.id}`,
      createdAt: indicator.createdAt ? indicator.createdAt.getTime() : 0,
      updatedAt: indicator.updatedAt ? indicator.updatedAt.getTime() : 0,
    };
  }
}
