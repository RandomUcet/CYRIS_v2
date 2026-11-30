import { eq, and, ne, sql } from 'drizzle-orm';
import type { SearchDocument } from '@cyris/contracts';
import { normalizeSearchText, Permissions } from '@cyris/shared';
import { labAnalyses, labAnalysisEvidence, resources } from '../../schema/index.js';
import type { CyrisDb, SearchProjectionProvider } from '../projection.interface.js';

export class LabAnalysisSearchProjectionProvider implements SearchProjectionProvider {
  getSupportedTypes(): string[] {
    return ['lab_analysis'];
  }

  async buildDocument(db: CyrisDb, _type: string, id: string): Promise<SearchDocument | null> {
    const [row] = await db
      .select({ lab: labAnalyses, resource: resources })
      .from(labAnalyses)
      .innerJoin(resources, eq(labAnalyses.id, resources.id))
      .where(eq(labAnalyses.id, id))
      .limit(1);

    if (!row) return null;
    if (row.resource.visibility !== 'EVENT') return null;
    const [privateInput] = await db
      .select({ id: resources.id })
      .from(labAnalysisEvidence)
      .innerJoin(resources, eq(resources.id, labAnalysisEvidence.evidenceId))
      .where(and(eq(labAnalysisEvidence.analysisId, id), ne(resources.visibility, 'EVENT')))
      .limit(1);
    if (privateInput) return null;

    return this.mapToDocument(row.lab, row.resource);
  }

  async listAllDocuments(db: CyrisDb, _type: string, eventId?: string): Promise<SearchDocument[]> {
    const noPrivateInput = sql`NOT EXISTS (
      SELECT 1 FROM ${labAnalysisEvidence} lae
      INNER JOIN ${resources} er ON er.id = lae.evidence_id
      WHERE lae.analysis_id = ${labAnalyses.id} AND er.visibility <> 'EVENT'
    )`;

    const conditions = [eq(resources.visibility, 'EVENT'), noPrivateInput];
    if (eventId) {
      conditions.push(eq(resources.eventId, eventId));
    }

    const rows = await db
      .select({ lab: labAnalyses, resource: resources })
      .from(labAnalyses)
      .innerJoin(resources, eq(labAnalyses.id, resources.id))
      .where(and(...conditions));

    return rows.map((r) => this.mapToDocument(r.lab, r.resource));
  }

  private mapToDocument(
    lab: typeof labAnalyses.$inferSelect,
    resource: typeof resources.$inferSelect
  ): SearchDocument {
    const assignedUserIds = lab.assignedToUserId ? [lab.assignedToUserId] : [];
    // Search is discovery, not a report distribution channel. Draft and final findings stay in authorized detail.
    const content = '';
    const searchable = `${lab.analysisNumber} ${lab.analysisType} ${lab.status} ${content}`;

    return {
      id: `lab_analysis:${lab.id}`,
      canonicalId: lab.id,
      resourceType: 'lab_analysis',
      eventId: resource.eventId,
      title: `${lab.analysisNumber}: ${lab.analysisType}`,
      subtitle: `Lab Analysis · ${lab.status}`,
      content,
      normalizedContent: normalizeSearchText(searchable),
      identifiers: [lab.id, lab.analysisNumber],
      tags: ['lab', 'analysis', lab.status.toLowerCase(), 'lab-safe-v1'],
      status: lab.status,
      requiredPermission: Permissions.LAB_READ,
      visibility: 'EVENT',
      unitIds: lab.assignedUnitId ? [lab.assignedUnitId] : (lab.requestedFromUnitId ? [lab.requestedFromUnitId] : []),
      ownerUserId: resource.ownerUserId || '',
      assignedUserIds,
      route: `/events/${resource.eventId}/lab/${lab.id}`,
      createdAt: lab.createdAt ? lab.createdAt.getTime() : 0,
      updatedAt: lab.updatedAt ? lab.updatedAt.getTime() : 0,
    };
  }
}
