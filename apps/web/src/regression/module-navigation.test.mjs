import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const read = p => readFileSync(new URL('../'+p, import.meta.url), 'utf8');
test('admin and EXCON use shared section navigation without sidebar changes', () => {
  const users=read('app/admin/users/page.tsx'), intel=read('app/events/[eventId]/excon/intelligence/page.tsx'), css=read('app/globals.css');
  for(const s of [users,intel]) { assert.match(s,/module-section-nav/); assert.match(s,/aria-pressed=/); }
  assert.match(css,/\.module-section-nav button:focus-visible/);
  assert.match(css,/\.module-section-nav button\{min-height:44px/);
});
test('central operation navigation is rendered once in AppShell; platform access remains guarded', () => {
  const shell=read('components/layout/AppShell.tsx'), nav=read('components/layout/OperationControlNav.tsx'), admin=read('app/admin/page.tsx');
  assert.equal((shell.match(/<OperationControlNav \/>/g)||[]).length,1);
  assert.match(nav,/operationControlLinks\(eventId,access\)/);
  assert.match(admin,/canAccessAdminRoute\(link.href/);
});
test('new workspace translation keys exist in every supported locale', () => {
  const dict=read('lib/i18n.ts');
  for(const key of ["workspace.access.sections","workspace.access.participants","workspace.access.directory","workspace.access.admins","workspace.access.heading","workspace.access.description","workspace.excon.title","workspace.excon.areas","workspace.excon.operations","workspace.excon.preparation","workspace.excon.intelligence","workspace.excon.runSheet","workspace.excon.broadcast","workspace.excon.command","workspace.excon.data","workspace.excon.support","workspace.excon.review","workspace.intel.areas","workspace.intel.plan","workspace.intel.review","workspace.intel.observe","workspace.intel.health","workspace.intel.denied","workspace.intel.private","workspace.intel.presentation","workspace.intel.back","workspace.intel.refresh","workspace.intel.loading","workspace.admin.identity","workspace.admin.integrations","workspace.admin.health","workspace.admin.healthDescription"]) assert.equal(dict.split("'"+key+"':").length-1,4,key);
});
