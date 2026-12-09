import {test} from 'node:test';
import assert from 'node:assert/strict';
import {rolePermissionKeys,roleScopes,roleDisplayName,roleDisplayDescription,roleSearchText,permissionsWithinScope,filterRoleGrants,permissionDisplay} from './role-catalog.js';
test('empty roles are explicitly unprivileged, not mislabelled Standard',()=>{
  assert.deepEqual(roleScopes([]),[]);
  assert.deepEqual(rolePermissionKeys([]),[]);
});
test('roles show real scopes and deduplicate permissions',()=>{
  const r=[
    {permissionKey:'case.read',scope:'UNIT' as const},
    {permissionKey:'case.read',scope:'EVENT' as const},
    {permissionKey:'task.work',scope:'ASSIGNED' as const},
  ];
  assert.deepEqual(roleScopes(r),['EVENT','UNIT','ASSIGNED']);
  assert.deepEqual(rolePermissionKeys(r),['case.read','task.work']);
});

test('stock names and known permission labels localize without renaming custom roles',()=>{
 assert.equal(roleDisplayName('cs','team-member','Team Member'),'Člen týmu');
 assert.equal(roleDisplayName('cs','team-member','Custom role'),'Custom role');
 assert.equal(permissionDisplay('cs','court.request.respond'),'Vyřizovat právní žádanky');
 assert.equal(permissionDisplay('de','lab.read'),'Lesen · Labor');
 assert.equal(permissionDisplay('pl','unknown.action'),'unknown.action');
});

test('canonical role descriptions localize without touching custom labels or text', () => {
  const original = 'Processes laboratory work assigned to the member or unit';
  const display = (locale: string, slug = 'laboratory-worker', name = 'Laboratory Worker', text = original) =>
    roleDisplayDescription(locale, slug, name, text);
  assert.equal(display('en'), original);
  assert.match(display('cs')!, /laboratorní práci/);
  assert.match(display('de')!, /Laboraufträge/);
  assert.match(display('pl')!, /prace laboratoryjne/);
  assert.equal(display('cs', 'custom-lab'), original);
  assert.equal(display('cs', 'laboratory-worker', 'Local name'), original);
  assert.equal(display('cs', 'laboratory-worker', 'Laboratory Worker', 'Locally edited text'), 'Locally edited text');
  assert.equal(roleDisplayDescription('cs', 'laboratory-worker', 'Laboratory Worker', null), null);
  assert.equal(display('cs', '__proto__'), original);
});

test('role catalog search accepts unaccented input without rewriting display labels', () => {
  const label = 'Laboratorní pracovník';
  assert.equal(roleSearchText(label), roleSearchText('  LABORATORNI PRACOVNIK  '));
  assert.equal(roleSearchText('Łączność'), 'lacznosc');
  assert.equal(roleSearchText(''), '');
});

test('scope filter displays and counts only granted permissions at the selected scope', () => {
  const view = [
    {permissionKey:'lab.request',scope:'EVENT' as const},
    {permissionKey:'lab.read',scope:'OWN' as const},
  ];
  assert.deepEqual(rolePermissionKeys(permissionsWithinScope(view, 'EVENT')), ['lab.request']);
  assert.deepEqual(rolePermissionKeys(permissionsWithinScope(view, 'OWN')), ['lab.read']);
  assert.deepEqual(permissionsWithinScope(view, 'UNIT'), []);
  assert.equal(permissionsWithinScope(view, 'ALL'), view);
  assert.equal(view.length, 2);
});


test('a permission filter intersects exact grant and scope without adding or changing grants', () => {
  const entries = [
    {permissionKey:'case.read',scope:'UNIT' as const},
    {permissionKey:'case.read',scope:'OWN' as const},
    {permissionKey:'case.update',scope:'OWN' as const},
  ];
  assert.deepEqual(filterRoleGrants(entries,'OWN','case.read'),[entries[1]]);
  assert.deepEqual(filterRoleGrants(entries,'UNIT','case.update'),[]);
  assert.deepEqual(filterRoleGrants(entries,'ALL','case.read'),entries.slice(0,2));
  assert.equal(filterRoleGrants(entries,'ALL',''),entries);
});
