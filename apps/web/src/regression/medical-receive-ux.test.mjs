import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import assert from 'node:assert/strict';

const source = readFileSync(new URL('../app/events/[eventId]/medical/[encounterId]/page.tsx', import.meta.url), 'utf8');
const api = readFileSync(new URL('../lib/api-client.ts', import.meta.url), 'utf8');

test('receiving teams see a single acknowledgement action instead of stabilization before receipt', () => {
  assert.match(source, /encounter\?\.status === 'TRANSFERRED'/);
  assert.match(source, /onClick=\{handleReceive\}/);
  assert.match(source, /apiClient\.receiveMedicalEncounter\(eventId, encounterId\)/);
  assert.match(source, /'RECEIVED', 'TRIAGED', 'UNDER_CARE'/);
  assert.match(source, /'TRANSFERRED', 'CLOSED', 'DECEASED'/);
  assert.match(source, /canIntervene &&/);
  assert.match(source, /setReceiveSuccess/);
  assert.match(source, /role="status"/);
  assert.match(source, /'medical\.transfer\.received'/);
  assert.match(source, /Historie předání a převzetí/);
});

test('client posts acknowledgement to the event-scoped medical endpoint', () => {
  assert.match(api, /async receiveMedicalEncounter\(/);
  assert.match(api, /\/medical\/\$\{encounterId\}\/receive/);
});


test('measurement and intervention actions reflect clinical state and permissions even in an open dialog', () => {
  assert.ok(source.includes("const clinicalActionsAvailable = !!encounter && !['TRANSFERRED', 'CLOSED', 'DECEASED'].includes(encounter.status)"));
  for (const permission of ['canObserve', 'canIntervene']) {
    assert.ok(source.includes('{' + permission + ' && clinicalActionsAvailable && ('));
    assert.ok(source.includes('if (actionPending || !' + permission + ' || !encounter || !clinicalActionsAvailable) return;'));
    assert.ok(source.includes('disabled={actionPending || !' + permission + ' || !clinicalActionsAvailable}'));
  }
  assert.ok(source.includes('Nejprve potvrďte převzetí pacienta.'));
  assert.ok(source.includes('Klinické záznamy jsou pouze ke čtení.'));
  assert.ok(source.includes('aria-labelledby="intervention-dialog-title" aria-busy={actionPending}'));
});


test('medical detail hides stale actions during failed or pending loads and resets state on route changes', () => {
  assert.ok(source.includes('const detailReady = !loading && !error && encounter?.id === encounterId && encounter?.eventId === eventId'));
  assert.ok(source.includes('revision !== fetchRevision.current'));
  assert.ok(source.includes('setEncounter(null)'));
  assert.ok(source.includes('key={`${params.eventId}:${params.encounterId}`}'));
  for (const modal of ['Triage','Observation','Intervention','Transfer']) assert.ok(source.includes('{detailReady && show' + modal + 'Modal && ('));
  assert.ok(source.includes('disabled={loading || actionPending}'));
});

test('every existing Czech medical dialog label has a German and Polish counterpart', () => {
  const cs = source.slice(source.indexOf('const medicalDialogTranslations'),source.indexOf('const medicalDialogAdditionalTranslations'));
  const extra = source.slice(source.indexOf('const medicalDialogAdditionalTranslations'),source.indexOf('export default function MedicalDetailPage'));
  const keys = [...cs.matchAll(/^\\s*"([^"]+)":/gm)].map(match=>match[1]);
  assert.ok(keys.length > 40);
  for (const key of keys) assert.ok(extra.includes(JSON.stringify(key) + ': {de:'),key);
  assert.ok(source.includes('medicalDialogAdditionalTranslations[value]?.[locale]'));
});
