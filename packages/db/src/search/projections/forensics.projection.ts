import { eq, and, ne, sql } from 'drizzle-orm';
import type { SearchDocument } from '@cyris/contracts';
import { normalizeSearchText, Permissions } from '@cyris/shared';
import { forensicAnalyses, forensicAnalysisEvidence, forensicAnalysisDevices, resources } from '../../schema/index.js';
import type { CyrisDb, SearchProjectionProvider } from '../projection.interface.js';

export class ForensicAnalysisSearchProjectionProvider implements SearchProjectionProvider {
  getSupportedTypes(): string[] {
    return ['forensic_analysis'];
  }

  async buildDocument(db: CyrisDb, _type: string, id: string): Promise<SearchDocument | null> {
    const [row] = await db
      .select({ analysis: forensicAnalyses, resource: resources })
      .from(forensicAnalyses)
      .innerJoin(resources, eq(forensicAnalyses.id, resources.id))
      .where(eq(forensicAnalyses.id, id))
      .limit(1);

    if (!row) return null;
    if (row.resource.visibility !== 'EVENT' || row.resource.eventId !== row.analysis.eventId) return null;
    const [privateEvidence] = await db
      .select({ id: resources.id })
      .from(forensicAnalysisEvidence)
      .innerJoin(resources, eq(resources.id, forensicAnalysisEvidence.evidenceId))
      .where(and(eq(forensicAnalysisEvidence.analysisId, id), ne(resources.visibility, 'EVENT')))
      .limit(1);
    const [privateDevice] = await db
      .select({ id: resources.id })
      .from(forensicAnalysisDevices)
      .innerJoin(resources, eq(resources.id, forensicAnalysisDevices.deviceId))
      .where(and(eq(forensicAnalysisDevices.analysisId, id), ne(resources.visibility, 'EVENT')))
      .limit(1);
    if (privateEvidence || privateDevice) return null;

    return this.mapToDocument(row.analysis, row.resource);
  }

  async listAllDocuments(db: CyrisDb, _type: string, eventId?: string): Promise<SearchDocument[]> {
    const noPrivateEvidence = sql`NOT EXISTS (
      SELECT 1 FROM ${forensicAnalysisEvidence} fae
      INNER JOIN ${resources} er ON er.id = fae.evidence_id
      WHERE fae.analysis_id = ${forensicAnalyses.id} AND er.visibility <> 'EVENT'
    )`;
    const noPrivateDevice = sql`NOT EXISTS (
      SELECT 1 FROM ${forensicAnalysisDevices} fad
      INNER JOIN ${resources} dr ON dr.id = fad.device_id
      WHERE fad.analysis_id = ${forensicAnalyses.id} AND dr.visibility <> 'EVENT'
    )`;

    const conditions = [
      eq(resources.visibility, 'EVENT'),
      eq(resources.eventId, forensicAnalyses.eventId),
      noPrivateEvidence,
      noPrivateDevice,
    ];
    if (eventId) {
      conditions.push(eq(resources.eventId, eventId));
    }

    const rows = await db
      .select({ analysis: forensicAnalyses, resource: resources })
      .from(forensicAnalyses)
      .innerJoin(resources, eq(forensicAnalyses.id, resources.id))
      .where(and(...conditions));

    return rows.map((r) => this.mapToDocument(r.analysis, r.resource));
  }

  private mapToDocument(
    analysis: typeof forensicAnalyses.$inferSelect,
    resource: typeof resources.$inferSelect
  ): SearchDocument {
    const assignedUserIds = analysis.assignedToUserId ? [analysis.assignedToUserId] : [];
    const content = ''; // Search never distributes report text.

    const searchable = `${analysis.analysisNumber} ${analysis.analysisType} ${analysis.status} ${content}`;

    return {
      id: `forensic_analysis:${analysis.id}`,
      canonicalId: analysis.id,
      resourceType: 'forensic_analysis',
      eventId: resource.eventId,
      title: `${analysis.analysisNumber}: ${analysis.analysisType}`,
      subtitle: `Forensic Analysis · ${analysis.status}`,
      content,
      normalizedContent: normalizeSearchText(searchable),
      identifiers: [analysis.id, analysis.analysisNumber],
      tags: ['forensics', 'digital', analysis.analysisType.toLowerCase(), analysis.status.toLowerCase(), 'forensics-safe-v1'],
      status: analysis.status,
      requiredPermission: Permissions.FORENSICS_READ,
      visibility: 'EVENT',
      unitIds: analysis.assignedUnitId
        ? [analysis.assignedUnitId]
        : analysis.requestedFromUnitId
        ? [analysis.requestedFromUnitId]
        : [],
      ownerUserId: resource.ownerUserId || '',
      assignedUserIds,
      route: `/events/${resource.eventId}/forensics/${analysis.id}`,
      createdAt: analysis.createdAt ? analysis.createdAt.getTime() : 0,
      updatedAt: analysis.updatedAt ? analysis.updatedAt.getTime() : 0,
    };
  }
}
