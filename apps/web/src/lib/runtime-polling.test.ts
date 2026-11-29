import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  arePayloadsStructurallyEqual,
  buildScopeKey,
  startScopedPoller,
  type PollingDocumentTarget,
  type PollingWindowTarget,
} from './runtime-polling.js';
import { canAccessAdminRoute, getAdminDenialCopy, isPlatformAdminOnlyRoute } from './admin-route-guard.js';

function createFakeEnvironment(initialHidden = false) {
  let hidden = initialHidden;
  let intervalCb: (() => void) | null = null;
  let intervalCleared = false;
  const windowListeners = new Map<string, Set<EventListener>>();
  const docListeners = new Map<string, Set<EventListener>>();

  const windowTarget: PollingWindowTarget = {
    setInterval(handler) {
      intervalCb = handler;
      intervalCleared = false;
      return 1;
    },
    clearInterval() {
      intervalCleared = true;
      intervalCb = null;
    },
    addEventListener(type, listener) {
      if (!windowListeners.has(type)) windowListeners.set(type, new Set());
      windowListeners.get(type)!.add(listener);
    },
    removeEventListener(type, listener) {
      windowListeners.get(type)?.delete(listener);
    },
  };

  const documentTarget: PollingDocumentTarget = {
    get hidden() {
      return hidden;
    },
    addEventListener(type, listener) {
      if (!docListeners.has(type)) docListeners.set(type, new Set());
      docListeners.get(type)!.add(listener);
    },
    removeEventListener(type, listener) {
      docListeners.get(type)?.delete(listener);
    },
  };

  return {
    windowTarget,
    documentTarget,
    setHidden(next: boolean) {
      hidden = next;
    },
    tick() {
      intervalCb?.();
    },
    dispatchWindow(type: string) {
      for (const listener of windowListeners.get(type) ?? []) {
        listener(new Event(type));
      }
    },
    dispatchVisibilityChange() {
      for (const listener of docListeners.get('visibilitychange') ?? []) {
        listener(new Event('visibilitychange'));
      }
    },
    isStopped() {
      const remainingWindow = Array.from(windowListeners.values()).reduce((acc, s) => acc + s.size, 0);
      const remainingDoc = Array.from(docListeners.values()).reduce((acc, s) => acc + s.size, 0);
      return intervalCleared && remainingWindow === 0 && remainingDoc === 0;
    },
  };
}

describe('startScopedPoller', () => {
  it('pauses polling while tab is hidden and resumes on visibilitychange', async () => {
    const env = createFakeEnvironment(true);
    let calls = 0;
    let clock = 1000;

    const poller = startScopedPoller({
      intervalMs: 5000,
      focusCooldownMs: 3000,
      now: () => clock,
      windowTarget: env.windowTarget,
      documentTarget: env.documentTarget,
      fetcher: async () => {
        calls += 1;
        return true;
      },
    });

    // Starts hidden: no initial fetch and no interval fetches
    env.tick();
    env.tick();
    env.dispatchWindow('focus');
    await Promise.resolve();
    assert.equal(calls, 0);

    // Tab becomes visible: fetches immediately
    env.setHidden(false);
    env.dispatchVisibilityChange();
    await Promise.resolve();
    assert.equal(calls, 1);

    // Hide again: interval ticks are paused
    env.setHidden(true);
    clock += 10_000;
    env.tick();
    env.tick();
    await Promise.resolve();
    assert.equal(calls, 1);

    poller.stop();
    assert.equal(env.isStopped(), true);
  });

  it('applies focus cooldown and deduplicates in-flight requests', async () => {
    const env = createFakeEnvironment(false);
    let clock = 10_000;
    let calls = 0;
    const pendingResolvers: Array<() => void> = [];

    const poller = startScopedPoller({
      intervalMs: 5000,
      focusCooldownMs: 3000,
      customEvents: ['cyris:defcon-updated'],
      now: () => clock,
      windowTarget: env.windowTarget,
      documentTarget: env.documentTarget,
      fetcher: async () => {
        calls += 1;
        await new Promise<void>((resolve) => {
          pendingResolvers.push(resolve);
        });
        return true;
      },
    });

    // Initial fetch is in flight; concurrent interval & focus are deduplicated
    assert.equal(calls, 1);
    env.tick();
    env.dispatchWindow('focus');
    env.dispatchVisibilityChange();
    assert.equal(calls, 1);

    // Resolve first request
    pendingResolvers.shift()?.();
    await new Promise((r) => setTimeout(r, 0));

    // Focus within 3s cooldown is skipped
    clock += 1500;
    env.dispatchWindow('focus');
    env.dispatchVisibilityChange();
    assert.equal(calls, 1);

    // Custom force event bypasses cooldown immediately
    env.dispatchWindow('cyris:defcon-updated');
    assert.equal(calls, 2);

    // Force event while in flight queues exactly one follow-up after completion
    env.dispatchWindow('cyris:defcon-updated');
    env.dispatchWindow('cyris:defcon-updated');
    assert.equal(calls, 2);

    pendingResolvers.shift()?.();
    await new Promise((r) => setTimeout(r, 0));
    assert.equal(calls, 3);

    // Finish queued follow-up, then advance past cooldown
    pendingResolvers.shift()?.();
    await new Promise((r) => setTimeout(r, 0));
    clock += 3500;
    env.dispatchWindow('focus');
    assert.equal(calls, 4);

    poller.stop();
    pendingResolvers.shift()?.();
    assert.equal(env.isStopped(), true);
  });

  it('aborts signal on stop and recovers after fetcher throws', async () => {
    const env = createFakeEnvironment(false);
    let attempts = 0;
    let capturedSignal: AbortSignal | null = null;

    const poller = startScopedPoller({
      intervalMs: 5000,
      windowTarget: env.windowTarget,
      documentTarget: env.documentTarget,
      fetcher: async (signal) => {
        capturedSignal = signal;
        attempts += 1;
        if (attempts === 1) throw new Error('transient network failure');
        return true;
      },
    });

    await new Promise((r) => setTimeout(r, 0));
    assert.equal(attempts, 1);
    assert.equal(capturedSignal!.aborted, false);

    // Subsequent tick still runs (inFlight was cleaned up in finally)
    env.tick();
    await new Promise((r) => setTimeout(r, 0));
    assert.equal(attempts, 2);

    poller.stop();
    assert.equal(capturedSignal!.aborted, true);

    // Triggers after stop are ignored
    await poller.trigger({ force: true });
    assert.equal(attempts, 2);
  });
});

describe('scope isolation and structural payload equality', () => {
  it('isolates scope keys across user, view-as preview, and event transitions', () => {
    const adminEventA = buildScopeKey('user-1', null, 'event-a');
    const previewEventA = buildScopeKey('user-1', 'preview-9', 'event-a');
    const adminEventB = buildScopeKey('user-1', null, 'event-b');
    const otherUserEventA = buildScopeKey('user-2', null, 'event-a');

    assert.notEqual(adminEventA, previewEventA);
    assert.notEqual(adminEventA, adminEventB);
    assert.notEqual(adminEventA, otherUserEventA);
  });

  it('detects structurally identical vs changed payloads', () => {
    assert.equal(
      arePayloadsStructurallyEqual({ eventId: 'e1', items: [{ service: 'cases', impact: 'NORMAL' }] }, { eventId: 'e1', items: [{ service: 'cases', impact: 'NORMAL' }] }),
      true
    );
    assert.equal(
      arePayloadsStructurallyEqual({ eventId: 'e1', items: [{ service: 'cases', impact: 'NORMAL' }] }, { eventId: 'e1', items: [{ service: 'cases', impact: 'READ_ONLY' }] }),
      false
    );
    assert.equal(arePayloadsStructurallyEqual(null, { holds: [] }), false);
  });
});

describe('admin route guard', () => {
  const permSet = (perms: string[]) => (permission: string) => perms.includes(permission);

  it('grants platform admins full access when not in View As', () => {
    const ctx = { isPlatformAdmin: true, viewAs: null, hasPermission: permSet([]) };
    assert.equal(canAccessAdminRoute('/admin', ctx), true);
    assert.equal(canAccessAdminRoute('/admin/health', ctx), true);
    assert.equal(canAccessAdminRoute('/admin/settings/identity', ctx), true);
    assert.equal(canAccessAdminRoute('/admin/events/e1/data', ctx), true);
    assert.equal(canAccessAdminRoute('/admin/events/e1/report', ctx), true);
  });

  it('blocks View As sessions across every admin route even for platform admins', () => {
    const ctx = { isPlatformAdmin: true, viewAs: { id: 'preview-1' }, hasPermission: permSet(['platform.manage', 'audit.read']) };
    assert.equal(canAccessAdminRoute('/admin', ctx), false);
    assert.equal(canAccessAdminRoute('/admin/users', ctx), false);
    assert.equal(canAccessAdminRoute('/admin/audit', ctx), false);
    assert.equal(canAccessAdminRoute('/admin/health', ctx), false);
  });

  it('blocks regular participants across all admin routes', () => {
    const ctx = { isPlatformAdmin: false, viewAs: null, hasPermission: permSet(['case.read', 'evidence.read', 'briefing.read']) };
    assert.equal(canAccessAdminRoute('/admin', ctx), false);
    assert.equal(canAccessAdminRoute('/admin/events', ctx), false);
    assert.equal(canAccessAdminRoute('/admin/units', ctx), false);
    assert.equal(canAccessAdminRoute('/admin/users', ctx), false);
    assert.equal(canAccessAdminRoute('/admin/roles', ctx), false);
    assert.equal(canAccessAdminRoute('/admin/audit', ctx), false);
    assert.equal(canAccessAdminRoute('/admin/health', ctx), false);
  });

  it('allows delegated exercise administrators on permitted routes while blocking platform-only routes', () => {
    const auditor = { isPlatformAdmin: false, viewAs: null, hasPermission: permSet(['audit.read']) };
    assert.equal(canAccessAdminRoute('/admin', auditor), true);
    assert.equal(canAccessAdminRoute('/admin/audit', auditor), true);
    assert.equal(canAccessAdminRoute('/admin/events', auditor), true);
    assert.equal(canAccessAdminRoute('/admin/users', auditor), false);
    assert.equal(canAccessAdminRoute('/admin/health', auditor), false);
    assert.equal(canAccessAdminRoute('/admin/settings/identity', auditor), false);
    assert.equal(canAccessAdminRoute('/admin/events/e1/data', auditor), false);
    assert.equal(canAccessAdminRoute('/admin/events/e1/report', auditor), false);

    const roleManager = { isPlatformAdmin: false, viewAs: null, hasPermission: permSet(['role.manage', 'role.read']) };
    assert.equal(canAccessAdminRoute('/admin/users', roleManager), true);
    assert.equal(canAccessAdminRoute('/admin/roles', roleManager), true);
    assert.equal(canAccessAdminRoute('/admin/units', roleManager), false);
  });

  it('uses exact platform administrator denial copy for platform-only admin routes', () => {
    const platformOnlyPaths = [
      '/admin/events/11111111-1111-1111-1111-111111111111/data',
      '/admin/events/11111111-1111-1111-1111-111111111111/report',
      '/admin/health',
      '/admin/settings/identity',
      '/admin/settings/modules',
      '/admin/settings/integrations/ai',
    ];
    for (const path of platformOnlyPaths) {
      assert.equal(isPlatformAdminOnlyRoute(path), true);
      assert.equal(
        getAdminDenialCopy(path, { viewAs: null, locale: 'en' }).title,
        'Platform administrator access required.'
      );
      assert.equal(
        getAdminDenialCopy(path, { viewAs: null, locale: 'cs' }).title,
        'Je vyžadován přístup správce platformy.'
      );
    }

    assert.equal(isPlatformAdminOnlyRoute('/admin/users'), false);
    assert.equal(
      getAdminDenialCopy('/admin/users', { viewAs: null, locale: 'en' }).title,
      'Administration access required'
    );
    assert.equal(
      getAdminDenialCopy('/admin/users', { viewAs: { id: 'p1' }, locale: 'en' }).title,
      'Administration is unavailable in participant preview'
    );
  });
});

describe('web runtime architecture invariants', () => {
  it('avoids keyed subtree remounts in ReadinessContext and EventServiceAvailability', () => {
    const readiness = readFileSync(new URL('../contexts/ReadinessContext.tsx', import.meta.url), 'utf8');
    const availability = readFileSync(new URL('../components/layout/EventServiceAvailability.tsx', import.meta.url), 'utf8');
    assert.doesNotMatch(readiness, /<Channel\s+key=/);
    assert.doesNotMatch(availability, /<ServiceStatusProvider\s+key=/);
  });

  it('contains no external Google Fonts CSS import and dynamically imports heavy client libraries', () => {
    const css = readFileSync(new URL('../app/globals.css', import.meta.url), 'utf8');
    const graph = readFileSync(new URL('../components/common/RelationshipGraph.tsx', import.meta.url), 'utf8');
    const label = readFileSync(new URL('../components/common/EvidenceLabel.tsx', import.meta.url), 'utf8');

    assert.doesNotMatch(css, /fonts\.googleapis\.com/);
    assert.match(graph, /import\(['"]cytoscape['"]\)/);
    assert.doesNotMatch(graph, /^import\s+cytoscape\s+from\s+['"]cytoscape['"]/m);
    assert.match(label, /import\(['"]qrcode['"]\)/);
    assert.match(label, /import\(['"]jsbarcode['"]\)/);
  });
});
