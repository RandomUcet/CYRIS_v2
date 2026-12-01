import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (rel) => readFileSync(new URL(rel, import.meta.url), 'utf8');

test('AG-UX11: PrintSheet supports 4-locale headers, institutional metadata, and A4 table pagination rules', () => {
  const tsx = read('../components/print/PrintSheet.tsx');
  const css = read('../components/print/PrintSheet.module.css');
  assert.ok(tsx.includes('usePreferences()'));
  assert.ok(tsx.includes('institution'));
  assert.ok(tsx.includes('documentStatus'));
  assert.ok(tsx.includes('metadata'));
  assert.ok(!tsx.includes("toLocaleString('cs-CZ')"));
  assert.ok(css.includes('@page'));
  assert.ok(css.includes('size: A4'));
  assert.ok(css.includes('display: table-header-group'));
  assert.ok(css.includes('break-after: avoid'));
});

test('AG-UX11: medical print views eliminate raw UUID leaks and exercise-ID fallbacks while keeping authorized API bounds', () => {
  const runSheet = read('../app/events/[eventId]/medical/print/page.tsx');
  assert.ok(!runSheet.includes('eventId.slice(0,8)'));
  assert.ok(!runSheet.includes('Cvičení'));
  assert.ok(runSheet.includes('useEvent()'));
  assert.ok(runSheet.includes('apiClient.listMedicalEncounters(eventId)'));
  assert.ok(!runSheet.includes('getMedicalSummary('));

  const encounterPrint = read('../app/events/[eventId]/medical/[encounterId]/print/page.tsx');
  assert.ok(!encounterPrint.includes('record.personId'));
  assert.ok(!encounterPrint.includes('record.assignedUnitId'));
  assert.ok(!encounterPrint.includes('record.locationId'));
  assert.ok(!encounterPrint.includes("toLocaleString('cs-CZ')"));
  assert.ok(encounterPrint.includes('getMedicalEncounter(eventId,id)'));
  assert.ok(encounterPrint.includes('record.observations.map'));
  assert.ok(encounterPrint.includes('record.interventions.map'));
});

test('AG-UX11: lab, forensics, court print views and AAR use 4-locale formatting, real metadata, and zero native confirm dialogs', () => {
  const labPrint = read('../app/events/[eventId]/lab/[analysisId]/print/page.tsx');
  assert.ok(!labPrint.includes("toLocaleString('cs-CZ')"));
  assert.ok(labPrint.includes('data.reportAvailable'));
  assert.ok(labPrint.includes('institution='));
  assert.ok(labPrint.includes('documentStatus='));

  const forensicsPrint = read('../app/events/[eventId]/forensics/[analysisId]/print/page.tsx');
  assert.ok(!forensicsPrint.includes("toLocaleString('cs-CZ')"));
  assert.ok(forensicsPrint.includes('data.reportAvailable'));
  assert.ok(forensicsPrint.includes('institution='));
  assert.ok(forensicsPrint.includes('documentStatus='));

  const courtPrint = read('../app/events/[eventId]/court/[courtCaseId]/print/page.tsx');
  assert.ok(courtPrint.includes('institution='));
  assert.ok(courtPrint.includes('documentStatus='));
  assert.ok(!courtPrint.includes('title="Soudní spis / Judicial case file"'));

  const aar = read('../app/events/[eventId]/evaluation/after-action/page.tsx');
  assert.doesNotMatch(aar, /\bconfirm\(/);
  assert.ok(aar.includes('useDialogAccessibility('));
  assert.ok(aar.includes('aria-labelledby="aar-publish-confirm-title"'));
  assert.ok(aar.includes('window.print()'));
});
