import { and, eq, inArray } from 'drizzle-orm';
import type { SearchDocument } from '@cyris/contracts';
import { normalizeSearchText, Permissions } from '@cyris/shared';
import { documents, resources } from '../../schema/index.js';
import type { CyrisDb, SearchProjectionProvider } from '../projection.interface.js';

const INDEXABLE_VISIBILITIES = ['EVENT', 'UNIT'] as const;

export class DocumentSearchProjectionProvider implements SearchProjectionProvider {
  getSupportedTypes(): string[] {
    return ['document'];
  }

  async buildDocument(db: CyrisDb, _type: string, id: string): Promise<SearchDocument | null> {
    const [row] = await db
      .select({ doc: documents, resource: resources })
      .from(documents)
      .innerJoin(resources, eq(documents.id, resources.id))
      .where(eq(documents.id, id))
      .limit(1);

    if (!row) return null;
    if (row.resource.visibility === 'RESTRICTED' || row.resource.visibility === 'SCENARIO') {
      return null;
    }

    return this.mapToDocument(row.doc, row.resource);
  }

  async listAllDocuments(db: CyrisDb, _type: string, eventId?: string): Promise<SearchDocument[]> {
    const visibilityFilter = inArray(resources.visibility, [...INDEXABLE_VISIBILITIES]);
    const whereClause = eventId
      ? and(eq(resources.eventId, eventId), visibilityFilter)
      : visibilityFilter;

    const rows = await db
      .select({ doc: documents, resource: resources })
      .from(documents)
      .innerJoin(resources, eq(documents.id, resources.id))
      .where(whereClause);

    return rows.map((r) => this.mapToDocument(r.doc, r.resource));
  }

  private mapToDocument(
    doc: typeof documents.$inferSelect,
    resource: typeof resources.$inferSelect
  ): SearchDocument {
    const content = [doc.description, doc.extractedText].filter(Boolean).join(' ');
    const searchable = `${doc.documentNumber || ''} ${doc.title} ${doc.originalFilename} ${doc.documentType} ${content}`;
    const identifiers = [doc.id];
    if (doc.documentNumber) {
      identifiers.push(doc.documentNumber);
    }

    return {
      id: `document:${doc.id}`,
      canonicalId: doc.id,
      resourceType: 'document',
      eventId: resource.eventId,
      title: doc.documentNumber ? `${doc.documentNumber}: ${doc.title}` : doc.title,
      subtitle: `${doc.documentType} · ${doc.originalFilename}`,
      content,
      normalizedContent: normalizeSearchText(searchable),
      identifiers,
      tags: ['document', doc.documentType.toLowerCase(), doc.status.toLowerCase()],
      status: doc.status,
      requiredPermission: Permissions.DOCUMENT_READ,
      visibility: resource.visibility === 'UNIT' ? 'UNIT' : 'EVENT',
      unitIds: resource.owningUnitId ? [resource.owningUnitId] : [],
      ownerUserId: resource.ownerUserId || '',
      assignedUserIds: [],
      route: `/events/${resource.eventId}/documents/${doc.id}`,
      createdAt: doc.createdAt ? doc.createdAt.getTime() : 0,
      updatedAt: doc.updatedAt ? doc.updatedAt.getTime() : 0,
    };
  }
}
