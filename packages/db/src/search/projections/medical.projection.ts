import { and, eq, inArray } from 'drizzle-orm';
import type { SearchDocument } from '@cyris/contracts';
import { normalizeSearchText, Permissions } from '@cyris/shared';
import { medicalEncounters, resources } from '../../schema/index.js';
import type { CyrisDb, SearchProjectionProvider } from '../projection.interface.js';

const INDEXABLE_VISIBILITIES = ['EVENT', 'UNIT'] as const;

/**
 * Medical Encounter Search Projection Provider
 * STRICT CONFIDENTIALITY: Projects ONLY operational metadata (number, triage, status, chief complaint).
 * Excludes all sensitive clinical measurements, vital signs, or intervention details.
 */
export class MedicalSearchProjectionProvider implements SearchProjectionProvider {
  getSupportedTypes(): string[] {
    return ['medical_encounter', 'medical'];
  }

  async buildDocument(db: CyrisDb, _type: string, id: string): Promise<SearchDocument | null> {
    const [row] = await db
      .select({ encounter: medicalEncounters, resource: resources })
      .from(medicalEncounters)
      .innerJoin(resources, eq(medicalEncounters.id, resources.id))
      .where(eq(medicalEncounters.id, id))
      .limit(1);

    if (!row) return null;
    if (row.resource.visibility === 'RESTRICTED' || row.resource.visibility === 'SCENARIO') {
      return null;
    }

    return this.mapToDocument(row.encounter, row.resource);
  }

  async listAllDocuments(db: CyrisDb, _type: string, eventId?: string): Promise<SearchDocument[]> {
    const visibilityFilter = inArray(resources.visibility, [...INDEXABLE_VISIBILITIES]);
    const whereClause = eventId
      ? and(eq(resources.eventId, eventId), visibilityFilter)
      : visibilityFilter;

    const rows = await db
      .select({ encounter: medicalEncounters, resource: resources })
      .from(medicalEncounters)
      .innerJoin(resources, eq(medicalEncounters.id, resources.id))
      .where(whereClause);

    return rows.map((r) => this.mapToDocument(r.encounter, r.resource));
  }

  private mapToDocument(
    encounter: typeof medicalEncounters.$inferSelect,
    resource: typeof resources.$inferSelect
  ): SearchDocument {
    const content = encounter.chiefComplaint || '';
    const searchable = `${encounter.medicalNumber} ${encounter.triageCategory} ${encounter.status} ${content}`;

    return {
      id: `medical_encounter:${encounter.id}`,
      canonicalId: encounter.id,
      resourceType: 'medical_encounter',
      eventId: resource.eventId,
      title: `${encounter.medicalNumber}: Casualty (${encounter.triageCategory})`,
      subtitle: `Medical · ${encounter.status} · ${encounter.triageCategory}`,
      content,
      normalizedContent: normalizeSearchText(searchable),
      identifiers: [encounter.id, encounter.medicalNumber],
      tags: ['medical', 'casualty', encounter.triageCategory.toLowerCase(), encounter.status.toLowerCase()],
      status: encounter.status,
      requiredPermission: Permissions.MEDICAL_READ,
      visibility: resource.visibility === 'UNIT' ? 'UNIT' : 'EVENT',
      unitIds: [encounter.assignedUnitId, resource.owningUnitId].filter(
        (u): u is string => Boolean(u)
      ),
      ownerUserId: resource.ownerUserId || '',
      assignedUserIds: encounter.assignedUserId ? [encounter.assignedUserId] : [],
      route: `/events/${resource.eventId}/medical/${encounter.id}`,
      createdAt: encounter.createdAt ? encounter.createdAt.getTime() : 0,
      updatedAt: encounter.updatedAt ? encounter.updatedAt.getTime() : 0,
    };
  }
}
