import {test} from 'node:test';import assert from 'node:assert/strict';import {
  snapshotFreshness,
  exconAttention,
  exconInfrastructureStatus,
  evaluateQuickReleaseGate,
  isScenarioOperationalHoldActive,
  isUncertainReleaseOutcome,
  type ExconQuickReleaseGateInput,
} from './excon-workspace';
import type { ExconDashboardResponse, ReadinessResponse } from '@cyris/contracts';
test('freshness never presents failed or expired snapshots as current',()=>{
 const now=Date.parse('2026-11-24T18:00:00Z');const asOf=new Date(now-20000).toISOString();
 assert.equal(snapshotFreshness(asOf,now,true,false),'fresh');assert.equal(snapshotFreshness(asOf,now,false,false),'paused');assert.equal(snapshotFreshness(asOf,now,true,true),'stale');assert.equal(snapshotFreshness(asOf,now+70000,true,false),'stale');assert.equal(snapshotFreshness(undefined,now,true,false),'stale');
});
test('EXCON shows nonzero actionable categories in operational order',()=>{
 const rows=exconAttention({holds:{active:1,modules:[]},broadcasts:{draft:0,scheduled:0,failed:2,sent:0},participation:{activeUsers:2,activeTeams:1,briefingReceipts:0,briefingsRead:0,briefingsAcknowledged:0,broadcastReceipts:3,broadcastsRead:0,urgentUnread:3},injects:{total:5,ready:5,blocked:0,scheduled:0,released:0,draft:0}});
 assert.deepEqual(rows.map(x=>x.key),['holds','failed','urgent','ready']);
});

const up = { status: 'up' } as const;
const down = { status: 'down' } as const;
const ready: ReadinessResponse = {
 status: 'ok', timestamp: '2026-12-06T09:00:00.000Z',
 dependencies: { postgres: up, redis: up, typesense: up, storage: up },
};

test('EXCON readiness follows only the four core dependencies', () => {
 const legacyMailDown = { ...ready, dependencies: { ...ready.dependencies, mail: down } };
 const optionalIntegrationDown = { ...ready, optionalIntegrations: { smtp: down } };
 assert.equal(exconInfrastructureStatus({ ok: true, data: legacyMailDown }), 'operational');
 assert.equal(exconInfrastructureStatus({ ok: true, data: optionalIntegrationDown }), 'operational');
 for (const core of Object.keys(ready.dependencies)) {
  const dependencies = { ...ready.dependencies, [core]: down };
  assert.equal(exconInfrastructureStatus({ ok: false, data: { ...ready, status: 'down', dependencies } }), 'degraded');
 }
});

test('EXCON treats absent, incomplete and inconsistent success responses as unverified', () => {
 const incomplete = { ...ready, dependencies: { postgres: up } } as ReadinessResponse;
 assert.equal(exconInfrastructureStatus({ ok: false }), 'unavailable');
 assert.equal(exconInfrastructureStatus({ ok: true, data: incomplete }), 'unavailable');
 assert.equal(exconInfrastructureStatus({ ok: false, data: ready }), 'unavailable');
});

const eventId = '11111111-1111-4111-8111-111111111111';
const injectId = '22222222-2222-4222-8222-222222222222';
const baseNow = Date.parse('2026-12-20T12:00:00.000Z');

function makeDashboard(overrides?: Partial<ExconDashboardResponse>): ExconDashboardResponse {
  return {
    asOf: new Date(baseNow - 5000).toISOString(),
    event: { id: eventId, name: 'Test Exercise', status: 'ACTIVE', timezone: 'Europe/Prague' },
    defcon: { level: 3, updatedAt: null },
    activePhase: null,
    phaseTimeline: [],
    scenarioClock: { paused: false, mode: 'REAL_TIME', scenarioTime: new Date(baseNow).toISOString(), speedMultiplier: 1 },
    phases: { total: 1, completed: 0 },
    injects: { total: 1, blocked: 0, ready: 1, scheduled: 0, released: 0, draft: 0 },
    upcomingInjects: [{ id: injectId, number: 'INJ-001', title: 'Synthetic alert', priority: 'HIGH', status: 'READY', scheduledAt: null }],
    broadcasts: { draft: 0, scheduled: 0, failed: 0, sent: 0 },
    upcomingBroadcasts: [],
    recentBroadcasts: [],
    participation: { activeUsers: 2, activeTeams: 1, briefingReceipts: 0, briefingsRead: 0, briefingsAcknowledged: 0, broadcastReceipts: 0, broadcastsRead: 0, urgentUnread: 0 },
    holds: { active: 0, modules: [] },
    ...overrides,
  };
}

function makeGateInput(overrides?: Partial<ExconQuickReleaseGateInput>): ExconQuickReleaseGateInput {
  return {
    eventId,
    allowed: true,
    hasReleasePermission: true,
    viewAs: false,
    isPlatformAdmin: false,
    serviceReadOnly: false,
    serviceUnavailable: false,
    snapshot: makeDashboard(),
    now: baseNow,
    autoRefresh: true,
    hasError: false,
    refreshing: false,
    releasing: false,
    targetInjectId: injectId,
    ...overrides,
  };
}

test('isScenarioOperationalHoldActive respects ALL/scenario holds and admin break-glass', () => {
  assert.equal(isScenarioOperationalHoldActive({ active: 1, modules: ['scenario'] }, false), true);
  assert.equal(isScenarioOperationalHoldActive({ active: 1, modules: ['ALL'] }, false), true);
  assert.equal(isScenarioOperationalHoldActive({ active: 1, modules: ['medical'] }, false), false);
  assert.equal(isScenarioOperationalHoldActive({ active: 0, modules: ['scenario'] }, false), false);
  assert.equal(isScenarioOperationalHoldActive({ active: 1, modules: ['scenario'] }, true), false);
});

test('evaluateQuickReleaseGate allows valid READY release including paused scenario clock and manual fresh snapshot', () => {
  const fresh = evaluateQuickReleaseGate(makeGateInput());
  assert.equal(fresh.allowed, true);

  // Auto-refresh off with fresh (<60s) snapshot stays 'paused' and remains allowed after manual refresh
  const manualFresh = evaluateQuickReleaseGate(makeGateInput({ autoRefresh: false }));
  assert.equal(manualFresh.allowed, true);

  // Paused scenario clock halts auto-release, not manual release of a READY inject
  const pausedClock = evaluateQuickReleaseGate(
    makeGateInput({
      snapshot: makeDashboard({
        scenarioClock: { paused: true, mode: 'REAL_TIME', scenarioTime: new Date(baseNow).toISOString(), speedMultiplier: 1 },
      }),
    }),
  );
  assert.equal(pausedClock.allowed, true);
});

test('evaluateQuickReleaseGate blocks invalid scope, permissions, holds, stale data, outage and changed targets', () => {
  assert.deepEqual(evaluateQuickReleaseGate(makeGateInput({ viewAs: true })), { allowed: false, reason: 'view_as', canRefresh: false });
  assert.deepEqual(evaluateQuickReleaseGate(makeGateInput({ hasReleasePermission: false })), { allowed: false, reason: 'permission', canRefresh: false });
  assert.deepEqual(evaluateQuickReleaseGate(makeGateInput({ snapshot: null })), { allowed: false, reason: 'no_snapshot', canRefresh: true });
  assert.deepEqual(evaluateQuickReleaseGate(makeGateInput({ snapshot: null, hasError: true })), { allowed: false, reason: 'outage', canRefresh: true });
  assert.deepEqual(evaluateQuickReleaseGate(makeGateInput({ snapshot: makeDashboard({ event: { id: '33333333-3333-4333-8333-333333333333', name: 'Other', status: 'ACTIVE', timezone: 'Europe/Prague' } }) })), { allowed: false, reason: 'wrong_event', canRefresh: true });
  assert.deepEqual(evaluateQuickReleaseGate(makeGateInput({ snapshot: makeDashboard({ event: { id: eventId, name: 'Closed', status: 'CLOSED', timezone: 'Europe/Prague' } }) })), { allowed: false, reason: 'event_closed', canRefresh: false });
  assert.deepEqual(evaluateQuickReleaseGate(makeGateInput({ serviceUnavailable: true })), { allowed: false, reason: 'service_unavailable', canRefresh: true });
  assert.deepEqual(evaluateQuickReleaseGate(makeGateInput({ serviceReadOnly: true })), { allowed: false, reason: 'service_read_only', canRefresh: true });
  assert.deepEqual(evaluateQuickReleaseGate(makeGateInput({ snapshot: makeDashboard({ holds: { active: 1, modules: ['scenario'] } }) })), { allowed: false, reason: 'operational_hold', canRefresh: true });
  assert.deepEqual(evaluateQuickReleaseGate(makeGateInput({ hasError: true })), { allowed: false, reason: 'outage', canRefresh: true });
  assert.deepEqual(evaluateQuickReleaseGate(makeGateInput({ autoRefresh: false, snapshot: makeDashboard({ asOf: new Date(baseNow - 65000).toISOString() }) })), { allowed: false, reason: 'stale', canRefresh: true });
  assert.deepEqual(evaluateQuickReleaseGate(makeGateInput({ refreshing: true })), { allowed: false, reason: 'refreshing', canRefresh: false });
  assert.deepEqual(evaluateQuickReleaseGate(makeGateInput({ releasing: true })), { allowed: false, reason: 'releasing', canRefresh: false });
  assert.deepEqual(evaluateQuickReleaseGate(makeGateInput({ snapshot: makeDashboard({ upcomingInjects: [] }) })), { allowed: false, reason: 'target_missing', canRefresh: true });
  const blockedTarget = evaluateQuickReleaseGate(
    makeGateInput({ snapshot: makeDashboard({ upcomingInjects: [{ id: injectId, number: 'INJ-001', title: 'Synthetic', priority: 'HIGH', status: 'BLOCKED', scheduledAt: null }] }) }),
  );
  assert.equal(blockedTarget.allowed, false);
  if (!blockedTarget.allowed) assert.equal(blockedTarget.reason, 'target_not_ready');
});

test('isUncertainReleaseOutcome treats timeouts, network errors and 5xx as ambiguous without retrying', () => {
  assert.equal(isUncertainReleaseOutcome({ ok: true }), false);
  assert.equal(isUncertainReleaseOutcome({ ok: false, timedOut: true }), true);
  assert.equal(isUncertainReleaseOutcome({ ok: false }), true);
  assert.equal(isUncertainReleaseOutcome({ ok: false, status: 408 }), true);
  assert.equal(isUncertainReleaseOutcome({ ok: false, status: 500 }), true);
  assert.equal(isUncertainReleaseOutcome({ ok: false, status: 504 }), true);
  assert.equal(isUncertainReleaseOutcome({ ok: false, status: 403 }), false);
  assert.equal(isUncertainReleaseOutcome({ ok: false, status: 409 }), false);
});
