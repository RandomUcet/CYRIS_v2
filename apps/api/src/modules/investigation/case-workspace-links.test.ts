import assert from 'node:assert/strict';
import test from 'node:test';
import { caseWorkspaceLinks } from './case-workspace-links.js';

test('workspace keeps only exact stored outgoing edges to readable records in this event', () => {
  const source = {id: 'case', title: 'Case', type: 'case', identifier: 'SP-001'};
  const target = {id: 'evidence', title: 'Evidence', type: 'evidence', identifier: 'EV-001'};
  const row = {id: 'edge', sourceResourceId: 'case', targetResourceId: 'evidence', eventId: 'event', removedAt: null, relationshipType: 'ATTACHED_TO'};
  assert.deepEqual(caseWorkspaceLinks('event', source, [
    row,
    {...row, id: 'different-relation', relationshipType: 'RELATED_TO'},
    {...row, id: 'not-readable', targetResourceId: 'restricted'},
    {...row, id: 'wrong-event', eventId: 'another-event'},
    {...row, id: 'wrong-source', sourceResourceId: 'another-case'},
    {...row, id: 'removed', removedAt: new Date(0)},
  ], [target]).map(({id, relationshipType, target: resolved}) => [id, relationshipType, resolved.identifier]), [
    ['edge', 'ATTACHED_TO', 'EV-001'],
    ['different-relation', 'RELATED_TO', 'EV-001'],
  ]);
});
