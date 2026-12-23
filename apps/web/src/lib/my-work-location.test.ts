import assert from 'node:assert/strict';
import test from 'node:test';
import { courtRequestFromMyWorkHref, detailFromMyWorkHref, myWorkDetailReturnHref, myWorkHref, readMyWorkLocation, taskFromMyWorkHref } from './my-work-location';

const eventId = 'c658b0d7-d6f5-4c3a-98ad-4158bed64fb8';
const unitId = '3b059a83-a73b-427e-aebc-3a4b5cbe33a5';
const taskId = '30e9d8b8-3baa-4d6e-a96c-0932389d0ea6';

test('a task link preserves the work queue view, unit, kind and page', () => {
  const search = new URLSearchParams({ view: 'unit', unitId, kind: 'TASK', page: '3' });
  const location = readMyWorkLocation(search);
  const taskUrl = new URL(taskFromMyWorkHref(eventId, taskId, location), 'https://cyris.example');

  assert.equal(taskUrl.pathname, `/events/${eventId}/tasks/${taskId}`);
  assert.equal(taskUrl.searchParams.get('from'), 'my-work');
  assert.equal(myWorkHref(eventId, readMyWorkLocation(taskUrl.searchParams)), `/events/${eventId}/my-work?${search}`);
});

test('the return URL is event-local and ignores unrecognized or invalid queue parameters', () => {
  const search = new URLSearchParams({
    from: 'my-work', returnTo: 'https://elsewhere.example', view: 'other', unitId, kind: 'unknown', page: '1.5',
  });
  const location = readMyWorkLocation(search);

  assert.deepEqual(location, { view: 'personal', unitId: '', kind: '', page: 1, sort: 'urgency', q: '', overdueOnly: false, awaitingReceiptOnly: false });
  assert.equal(myWorkHref(eventId, location), `/events/${eventId}/my-work`);
});

test('a unit view without a valid unit retains the team selector', () => {
  const location = readMyWorkLocation(new URLSearchParams({ view: 'unit', unitId: 'invalid' }));
  assert.equal(myWorkHref(eventId, location), `/events/${eventId}/my-work?view=unit`);
});

test('laboratory and forensics return to the same filtered My Work page', () => {
  for (const [section, kind] of [['lab', 'LAB_ANALYSIS'], ['forensics', 'FORENSIC_ANALYSIS']] as const) {
    const query = new URLSearchParams({ view: 'requested', kind, page: '2' });
    const details = new URL(detailFromMyWorkHref(eventId, section, taskId, readMyWorkLocation(query)), 'https://cyris.example');
    assert.equal(details.pathname, `/events/${eventId}/${section}/${taskId}`);
    details.searchParams.set('returnTo', 'https://elsewhere.example');
    assert.equal(myWorkDetailReturnHref(eventId, details.searchParams), `/events/${eventId}/my-work?${query}`);
  }
  assert.equal(myWorkDetailReturnHref(eventId, new URLSearchParams({ page: '2' })), null);
});

test('sort, search query, and overdue filter survive navigation including court requests', () => {
  const search = new URLSearchParams({ view: 'requested', kind: 'COURT_REQUEST', sort: 'updated', q: 'router', overdue: '1', page: '2' });
  const location = readMyWorkLocation(search);
  assert.deepEqual(location, { view: 'requested', unitId: '', kind: 'COURT_REQUEST', page: 2, sort: 'updated', q: 'router', overdueOnly: true, awaitingReceiptOnly: false });
  const courtHref = courtRequestFromMyWorkHref(`/events/${eventId}/court/${taskId}?tab=requests&request=req-1`, location);
  const url = new URL(courtHref, 'https://cyris.example');
  assert.equal(url.pathname, `/events/${eventId}/court/${taskId}`);
  assert.equal(url.searchParams.get('tab'), 'requests');
  assert.equal(url.searchParams.get('request'), 'req-1');
  assert.equal(url.searchParams.get('from'), 'my-work');
  assert.equal(myWorkDetailReturnHref(eventId, url.searchParams), `/events/${eventId}/my-work?${search}`);
});

test('awaitingReceipt filter survives navigation in requested view', () => {
  const search = new URLSearchParams({ view: 'requested', awaitingReceipt: '1', page: '1' });
  const loc = readMyWorkLocation(search);
  assert.equal(loc.awaitingReceiptOnly, true);
  assert.equal(myWorkHref(eventId, loc), `/events/${eventId}/my-work?view=requested&awaitingReceipt=1`);
  const detail = new URL(detailFromMyWorkHref(eventId, 'lab', taskId, loc), 'https://cyris.example');
  assert.equal(myWorkDetailReturnHref(eventId, detail.searchParams), `/events/${eventId}/my-work?view=requested&awaitingReceipt=1`);
});
