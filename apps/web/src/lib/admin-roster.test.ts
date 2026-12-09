import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import type { MembershipResponse } from '@cyris/contracts';
import { filterRoster, rosterCounts, rosterIdentityLabel, rosterRoleLabels, rosterStatus } from './admin-roster.js';

function member(id: string, status: string, accountStatus: string | null, teams: string[]): MembershipResponse {
  return { id, status, user: accountStatus ? { status: accountStatus, displayName: 'Jiří Novák', email: id + '@example.test' } : null,
    units: teams.map(team => ({ id: team, name: 'Krizový štáb' })), roles: [{ name: 'Vyšetřovatel' }] } as unknown as MembershipResponse;
}

test('roster search is Czech-accent insensitive and matches multiple words across fields', () => {
  const members = [member('alpha', 'ACTIVE', 'ACTIVE', ['a']), member('beta', 'ACTIVE', 'ACTIVE', [])];
  assert.deepEqual(filterRoster(members, 'JIRI  krizovy vysetrovatel', 'ALL', 'ALL').map(row => row.id), ['alpha']);
  assert.deepEqual(filterRoster(members, 'beta@', 'ALL', 'NONE').map(row => row.id), ['beta']);
  assert.deepEqual(filterRoster(members, 'jiri', 'ALL', 'b'), []);
});

test('roster distinguishes disabled or missing accounts from inactive exercise memberships', () => {
  const members = [member('active', 'ACTIVE', 'ACTIVE', ['a']), member('inactive', 'INACTIVE', 'ACTIVE', ['a']), member('disabled', 'ACTIVE', 'DISABLED', []), member('missing', 'ACTIVE', null, [])];
  assert.equal(rosterStatus(members[2]!), 'ACCOUNT_UNAVAILABLE');
  assert.deepEqual(rosterCounts(members), { active: 1, inactive: 1, unavailable: 2, withoutTeam: 2 });
  assert.deepEqual(filterRoster(members, '', 'INACTIVE', 'ALL').map(row => row.id), ['inactive']);
  assert.deepEqual(filterRoster(members, '', 'ACCOUNT_UNAVAILABLE', 'NONE').map(row => row.id), ['disabled', 'missing']);
});

test('participant page gates list, preview and async operations by current exercise scope', () => {
  const page = readFileSync(new URL('../app/admin/users/page.tsx', import.meta.url), 'utf8');
  assert.ok(page.includes('snapshot?.scope === scope'));
  assert.ok(page.includes('settled?.scope === scope && settled.revision === revision'));
  assert.ok(page.includes('Boolean(result && !error && scopedSnapshot)'));
  assert.ok(page.includes('if (!rosterReady) return null;'));
  assert.ok(page.includes("hasPermission('membership.read', currentEvent.id)"));
  assert.ok(page.includes('member.eventId === currentEvent.id'));
  assert.ok(page.includes('target&&rosterReady&&target.eventId===eventId'));
  assert.ok(page.includes('eventId: member.eventId, targetUserId: member.userId'));
  assert.ok(page.includes('if (scopeRef.current !== scope) return;'));
  assert.ok(page.includes('if (operationRef.current) return null;'));
  assert.ok(page.includes('disabled={loadingEvents || mutationBusy}'));
});

test('mutation and preview labels distinguish same-name participants using known email', () => {
  const first = member('alpha', 'ACTIVE', 'ACTIVE', []);
  const second = member('beta', 'ACTIVE', 'ACTIVE', []);
  assert.equal(rosterIdentityLabel(first.user, 'Unnamed'), 'Jiří Novák (alpha@example.test)');
  assert.equal(rosterIdentityLabel(second.user, 'Unnamed'), 'Jiří Novák (beta@example.test)');
  const user = first.user!;
  assert.equal(rosterIdentityLabel({...user, displayName: '  '}, 'Unnamed'), 'alpha@example.test');
  assert.equal(rosterIdentityLabel({...user, displayName: 'ALPHA@example.test'}, 'Unnamed'), 'ALPHA@example.test');
  assert.equal(rosterIdentityLabel(undefined, 'Unnamed'), 'Unnamed');
});

test('sensitive roster actions show the same account label without displaying raw IDs', () => {
  const page = readFileSync(new URL('../app/admin/users/page.tsx', import.meta.url), 'utf8');
  assert.equal(page.split('rosterIdentityLabel(member.user, copy.unnamedAccount)').length - 1, 4);
  assert.ok(page.includes('rosterIdentityLabel(roleTarget.user, copy.unnamedAccount)'));
  assert.ok(page.includes('rosterIdentityLabel(target.user, copy.unnamedAccount)'));
});

test('localizes roster grants by same-event catalog ID and searches original and localized labels', () => {
  const existing = member('alpha', 'ACTIVE', 'ACTIVE', []);
  const stock = { id: 'template', name: 'Laboratory Worker', unitId: null };
  const custom = { id: 'custom', name: 'Laboratory Worker', unitId: null };
  const catalog = [{ id: 'template', slug: 'laboratory-worker', eventId: 'current' }];
  const labelRole = rosterRoleLabels('cs', 'current', catalog);
  const a = { ...existing, roles: [stock] };
  const b = { ...existing, roles: [custom] };
  assert.equal(labelRole(stock), 'Laboratorní pracovník');
  assert.equal(labelRole(custom), 'Laboratory Worker');
  assert.equal(labelRole({ ...stock, name: 'Local shift lead' }), 'Local shift lead');
  assert.equal(rosterRoleLabels('cs', 'other', catalog)(stock), 'Laboratory Worker');
  assert.equal(rosterRoleLabels('cs', undefined, catalog)(stock), 'Laboratory Worker');
  assert.deepEqual(filterRoster([a, b], 'laboratorni pracovnik', 'ALL', 'ALL', labelRole), [a]);
  assert.deepEqual(filterRoster([a, b], 'laboratory worker', 'ALL', 'ALL', labelRole), [a, b]);
});

test('role names, team and account state combine with accent-insensitive Polish search', () => {
  const active = member('alpha', 'ACTIVE', 'ACTIVE', ['a']);
  active.user!.displayName = 'Łukasz Żółć';
  active.roles = [{ ...active.roles[0]!, id: 'translator', name: 'Łącznik' }];
  const inactive = { ...active, id: 'inactive', status: 'INACTIVE' } as MembershipResponse;
  const other = { ...active, id: 'other', roles: [{ ...active.roles[0]!, id: 'training', name: 'Lacznik pomocniczy' }] };
  const roles = (role: MembershipResponse['roles'][number]) => role.name;
  assert.deepEqual(filterRoster([active, inactive, other], 'lukasz zolc', 'ACTIVE', 'a', roles, 'Łącznik'), [active]);
  assert.deepEqual(filterRoster([active, inactive], 'lukasz lacznik', 'ALL', 'NONE', roles, 'Łącznik'), []);
  assert.deepEqual(filterRoster([active, inactive], 'lukasz lacznik', 'INACTIVE', 'a', roles, 'Łącznik'), [inactive]);
});
