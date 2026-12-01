import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

test('Incident detail uses ResourcePicker instead of raw Resource UUID input, passes eventId to graph, and avoids native alert()', () => {
  const inc = readFileSync(new URL('../app/events/[eventId]/incidents/[incidentId]/page.tsx', import.meta.url), 'utf8');
  assert.ok(inc.includes('<ResourcePicker'), 'Incident link modal must use canonical ResourcePicker');
  assert.ok(!inc.includes('Resource UUID'), 'Incident detail must not expose raw Resource UUID');
  assert.ok(!inc.includes('alert('), 'Incident detail must not use blocking native alert()');
  assert.ok(inc.includes('useDialogAccessibility('), 'Incident modals must trap keyboard focus');
  assert.match(inc, /<RelationshipGraph[\s\S]*?eventId=\{eventId\}/, 'Incident RelationshipGraph must pass eventId for record links');
  assert.ok(inc.includes("!viewAs && hasPermission('registry.relationship.manage'"), 'Link mutation must check viewAs and permission');
});

test('Tasks workspace uses semantic theme tokens without hardcoded dark bg-slate-900/950', () => {
  const tasks = readFileSync(new URL('../app/events/[eventId]/tasks/page.tsx', import.meta.url), 'utf8');
  assert.ok(!tasks.includes('bg-slate-900'), 'tasks/page.tsx must not hardcode dark bg-slate-900');
  assert.ok(!tasks.includes('bg-slate-950'), 'tasks/page.tsx must not hardcode dark bg-slate-950');
  assert.ok(tasks.includes('dialog-overlay dialog-overlay-top'), 'tasks dialog overlay class preserved');
  assert.ok(tasks.includes('dialog-body form-dialog-body'), 'tasks dialog body class preserved');
});

test('Service status, Event error boundary, and Team displays support 4 locales without participant exercise leaks', () => {
  const svc = readFileSync(new URL('../app/events/[eventId]/service-status/page.tsx', import.meta.url), 'utf8');
  const err = readFileSync(new URL('../app/events/[eventId]/error.tsx', import.meta.url), 'utf8');
  const boards = readFileSync(new URL('../app/events/[eventId]/boards/page.tsx', import.meta.url), 'utf8');

  for (const file of [svc, err, boards]) {
    for (const loc of ['cs:', 'en:', 'de:', 'pl:']) {
      assert.ok(file.includes(loc), `Missing locale ${loc}`);
    }
  }
  assert.ok(!err.includes('pracovního prostoru cvičení'), 'error.tsx must avoid exercise wording');
  assert.ok(!boards.includes('obrazovka cvičení'), 'boards/page.tsx must avoid exercise wording');
});
