import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (rel) => readFileSync(new URL(rel, import.meta.url), 'utf8');

test('AG-UX10: medical encounter detail removes hardcoded dark Tailwind and preserves handoff/triage/receive workflows', () => {
  const src = read('../app/events/[eventId]/medical/[encounterId]/page.tsx');
  assert.doesNotMatch(src, /\bbg-slate-(950|900|800)\b/);
  assert.doesNotMatch(src, /\btext-slate-(100|200|300)\b/);
  assert.ok(src.includes("import styles from './MedicalDetail.module.css'"));
  assert.ok(src.includes('role="tablist"'));
  assert.ok(src.includes('role="alert"'));
  assert.ok(src.includes('Back to Medical'));
});

test('AG-UX10: case detail resolves human unit/lead names, passes eventId to RelationshipGraph, and gates/secures modals', () => {
  const src = read('../app/events/[eventId]/cases/[caseId]/page.tsx');
  assert.ok(!src.includes('Canonical Resource ID'));
  assert.ok(!src.includes('owningUnitId.slice(0, 8)'));
  assert.ok(!src.includes('leadUserId.slice(0, 8)'));
  assert.ok(!src.includes("console.log('Selected node in graph:'"));
  assert.match(src, /<RelationshipGraph[\s\S]{0,200}eventId=\{eventId\}/);
  assert.ok(src.includes("const canUpdate = !viewAs && hasPermission('case.update', eventId);"));
  assert.ok(src.includes("const canLink = !viewAs && hasPermission('registry.relationship.manage', eventId);"));
  assert.ok(src.includes('useDialogAccessibility('));
  assert.ok(src.includes('role="dialog"'));
  assert.ok(src.includes('role="alert"'));
});

test('AG-UX10: registry detail removes raw UUIDs and native window.confirm dialogs while preserving list tab context', () => {
  const src = read('../app/events/[eventId]/registry/[entityType]/[id]/page.tsx');
  assert.ok(!src.includes('Canonical Resource UUID'));
  assert.ok(!src.includes('otherId.slice(0, 8)'));
  assert.ok(!src.includes('window.confirm('));
  assert.match(src, /<RelationshipGraph[\s\S]{0,200}eventId=\{eventId\}/);
  const listReturn = read('../lib/registry-list-return.ts');
  assert.ok(src.includes('href={returnHref}'));
  assert.ok(listReturn.includes("params.set('tab', origin.entityType)"));
  assert.ok(src.includes('aria-labelledby="registry-confirm-title"'));
});

test('AG-UX10: evidence, forensics, and lab detail workspaces eliminate native alerts, pass RelationshipGraph eventId, and avoid exercise wording leaks', () => {
  const ev = read('../app/events/[eventId]/evidence/[evidenceId]/page.tsx');
  assert.doesNotMatch(ev, /\balert\(/);
  assert.match(ev, /<RelationshipGraph[\s\S]{0,200}eventId=\{eventId\}/);
  assert.ok(ev.includes('useDialogAccessibility('));
  assert.ok(ev.includes('role="dialog"'));

  const forensics = read('../app/events/[eventId]/forensics/[analysisId]/page.tsx');
  assert.doesNotMatch(forensics, /\balert\(/);
  assert.ok(forensics.includes('findingError'));
  assert.ok(forensics.includes('acqError'));

  const lab = read('../app/events/[eventId]/lab/[analysisId]/page.tsx');
  assert.ok(!lab.includes('approved exercise analysis method'));
});
