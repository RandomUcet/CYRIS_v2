import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

test('AG-UX07: Relationships workspace exposes cluster, entity-type, focus depth, and docked entity inspector without raw UUIDs', () => {
  const relPage = readFileSync(new URL('../app/events/[eventId]/relationships/page.tsx', import.meta.url), 'utf8');
  const graph = readFileSync(new URL('../components/common/RelationshipGraph.tsx', import.meta.url), 'utf8');
  const copy = readFileSync(new URL('../lib/investigation-copy.ts', import.meta.url), 'utf8');

  assert.ok(relPage.includes('relationshipComponents('), 'clusters computation missing');
  assert.ok(relPage.includes('filterRelationshipsByCluster('), 'cluster filter missing');
  assert.ok(relPage.includes('filterRelationshipsByEntityType('), 'entity type filter missing');
  assert.ok(relPage.includes('nodeConnections('), 'docked inspector connections missing');
  assert.ok(relPage.includes('hideFloatingInspector={true}'), 'workspace must use docked inspector');
  assert.ok(!graph.includes('UUID:'), 'RelationshipGraph must not leak raw UUID');
  assert.ok(graph.includes('import(\'cytoscape\')'), 'Cytoscape must remain dynamically imported');
  assert.ok(graph.includes('highlightNeighbors'), 'Neighbor highlighting toggle missing');
  assert.ok(graph.includes('handleResetView'), 'Reset view control missing');

  for (const loc of ['cs:', 'en:', 'de:', 'pl:']) {
    assert.ok(copy.includes(loc), `Missing locale ${loc} in investigation-copy.ts`);
  }
});

test('AG-UX07: Cases, Incidents and Registry avoid participant immersion leaks and support 4-locale copy', () => {
  const casesPage = readFileSync(new URL('../app/events/[eventId]/cases/page.tsx', import.meta.url), 'utf8');
  const incidentsPage = readFileSync(new URL('../app/events/[eventId]/incidents/page.tsx', import.meta.url), 'utf8');
  const registryPage = readFileSync(new URL('../app/events/[eventId]/registry/page.tsx', import.meta.url), 'utf8');

  assert.ok(!casesPage.includes('exercise event'), 'cases/page.tsx must not expose exercise wording');
  assert.ok(!registryPage.includes('exercise event'), 'registry/page.tsx must not expose exercise wording');
  assert.ok(!registryPage.includes('>Synthetic<'), 'registry/page.tsx must not expose raw Synthetic label');
  assert.ok(casesPage.includes('getCasesCopy('), 'cases/page.tsx must use 4-locale copy');
  assert.ok(incidentsPage.includes('getIncidentsCopy('), 'incidents/page.tsx must use 4-locale copy');
  assert.ok(registryPage.includes('getRegistryCopy('), 'registry/page.tsx must use 4-locale copy');
});
