import {test} from 'node:test';
import assert from 'node:assert/strict';
import {rolePermissionKeys,roleScopes,roleDisplayName,permissionDisplay} from './role-catalog.js';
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
