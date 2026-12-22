import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildDetailHrefWithReturn,
  listScrollStorageKey,
  resolveSafeReturnHref,
  serializeListState,
} from './list-location';

test('serializeListState keeps only whitelisted bounded parameters and omits page=1 or sensitive tokens', () => {
  const params = serializeListState({
    q: '  CAS-014  ',
    status: 'OPEN',
    page: 1,
    sort: 'updatedAt',
    dir: 'desc',
  });
  assert.equal(params.toString(), 'q=CAS-014&status=OPEN&sort=updatedAt&dir=desc');

  const blocked = serializeListState({ q: 'password=secret123', status: 'OPEN', page: '3' });
  assert.equal(blocked.toString(), 'status=OPEN&page=3');

  const overlong = serializeListState({ q: 'a'.repeat(500) });
  assert.equal(overlong.get('q')?.length, 160);
});

test('buildDetailHrefWithReturn and resolveSafeReturnHref preserve filters without leaking unrelated keys', () => {
  const detail = buildDetailHrefWithReturn(
    '/events/e1/incidents/i1',
    'incident-list',
    { q: 'router', status: 'ACTIVE', page: 2 },
    ['q', 'status', 'page'],
  );
  assert.equal(detail, '/events/e1/incidents/i1?q=router&status=ACTIVE&page=2&from=incident-list');

  const search = new URLSearchParams('q=router&status=ACTIVE&page=2&from=incident-list&draft=secret');
  assert.equal(
    resolveSafeReturnHref('/events/e1/incidents', 'incident-list', search, ['q', 'status', 'page']),
    '/events/e1/incidents?q=router&status=ACTIVE&page=2',
  );
  assert.equal(
    resolveSafeReturnHref('/events/e1/incidents', 'other-list', search, ['q', 'status', 'page']),
    '/events/e1/incidents',
  );
});

test('listScrollStorageKey isolates scroll memory by user, viewAs, event, list, and query', () => {
  const a = listScrollStorageKey({ userId: 'u1', viewAsId: null, eventId: 'e1', listKey: 'cases', query: 'status=OPEN' });
  const b = listScrollStorageKey({ userId: 'u2', viewAsId: null, eventId: 'e1', listKey: 'cases', query: 'status=OPEN' });
  const c = listScrollStorageKey({ userId: 'u1', viewAsId: 'va1', eventId: 'e1', listKey: 'cases', query: 'status=OPEN' });
  const d = listScrollStorageKey({ userId: 'u1', viewAsId: null, eventId: 'e2', listKey: 'cases', query: 'status=OPEN' });
  assert.equal(new Set([a, b, c, d]).size, 4);
});
