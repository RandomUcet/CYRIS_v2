import type { CaseWorkspaceLink } from '@cyris/contracts';

type StoredLink = Pick<CaseWorkspaceLink, 'id' | 'sourceResourceId' | 'targetResourceId' | 'relationshipType'> & {
  eventId: string;
  removedAt: Date | null;
};

export function caseWorkspaceLinks(
  eventId: string,
  source: CaseWorkspaceLink['source'],
  rows: readonly StoredLink[],
  readableTargets: readonly CaseWorkspaceLink['target'][]
): CaseWorkspaceLink[] {
  const targets = new Map(readableTargets.map(target => [target.id, target]));
  return rows.flatMap(row => {
    if (row.eventId !== eventId || row.sourceResourceId !== source.id || row.removedAt) return [];
    const target = targets.get(row.targetResourceId);
    if (!target) return [];
    return [{
      id: row.id,
      sourceResourceId: source.id,
      targetResourceId: target.id,
      relationshipType: row.relationshipType,
      source,
      target,
    }];
  });
}
