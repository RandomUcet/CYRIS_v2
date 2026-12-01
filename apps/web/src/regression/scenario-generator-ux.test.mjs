import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import ts from 'typescript';

const read = (rel) => readFileSync(new URL(rel, import.meta.url), 'utf8');

async function loadCopyModule() {
  const source = read('../app/events/[eventId]/scenario-data/scenario-data-copy.ts');
  const transpiled = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  return import('data:text/javascript;base64,' + Buffer.from(transpiled).toString('base64'));
}

test('AG-UX01 scenario-data copy provides complete cs, en, de, pl localization with zero raw enum leaks', async () => {
  const { getScenarioCopy, plannedWaveSummary } = await loadCopyModule();
  const locales = ['cs', 'en', 'de', 'pl'];
  const rawEnums = ['QUEUED', 'RUNNING', 'PAUSED', 'FAILED', 'INTERRUPTED', 'COMPLETED', 'CLEANED', 'DRAFT', 'PASS', 'WARN', 'FAIL'];

  for (const loc of locales) {
    const c = getScenarioCopy(loc);
    assert.ok(c.datasetHeading.length > 0, `${loc}: datasetHeading`);
    assert.ok(c.historyHeading.length > 0, `${loc}: historyHeading`);
    for (const state of ['QUEUED', 'RUNNING', 'PAUSED', 'FAILED', 'INTERRUPTED', 'COMPLETED']) {
      assert.ok(c.jobState[state], `${loc}: missing jobState.${state}`);
      assert.ok(!rawEnums.includes(c.jobState[state]), `${loc}: raw enum leaked in jobState.${state}`);
    }
    for (const status of ['DRAFT', 'GENERATING', 'COMPLETED', 'FAILED', 'CLEANED']) {
      assert.ok(c.batchStatus[status], `${loc}: missing batchStatus.${status}`);
      assert.ok(!rawEnums.includes(c.batchStatus[status]), `${loc}: raw enum leaked in batchStatus.${status}`);
    }
    for (const code of ['CAPACITY', 'TIMEOUT', 'TRUNCATED', 'LEASE_EXPIRED', 'ACCESS_REVOKED']) {
      assert.ok(c.generationErrors[code], `${loc}: missing generationErrors.${code}`);
    }
    for (const kind of ['persons', 'organisations', 'locations', 'vehicles', 'devices', 'weapons']) {
      assert.ok(c.kinds[kind], `${loc}: missing kinds.${kind}`);
    }
  }

  // Distinct translations across cs, en, de, pl
  assert.notEqual(getScenarioCopy('de').datasetHeading, getScenarioCopy('en').datasetHeading);
  assert.notEqual(getScenarioCopy('pl').datasetHeading, getScenarioCopy('en').datasetHeading);
  assert.notEqual(getScenarioCopy('cs').datasetHeading, getScenarioCopy('en').datasetHeading);

  // Wave summary matches AG-AI01 (#140) adaptive page sizes (SMALL = 7 calls / 4 stages)
  const small = { persons: 40, organisations: 6, locations: 12, vehicles: 20, devices: 25, weapons: 5 };
  assert.deepEqual(plannedWaveSummary(small, 'DETAILED'), { calls: 7, stages: 4 });
  assert.deepEqual(plannedWaveSummary(small, 'FAST'), { calls: 1, stages: 1 });
  assert.deepEqual(plannedWaveSummary({ persons: 0, organisations: 0, locations: 0, vehicles: 0, devices: 0, weapons: 0 }, 'DETAILED'), { calls: 0, stages: 0 });
});

test('AG-UX01 scenario-data workspace is valid TSX, keyboard-accessible, avoids raw UUIDs, and preserves permissions', () => {
  const files = [
    ['page.tsx', read('../app/events/[eventId]/scenario-data/page.tsx')],
    ['ScenarioBatchMediaManager.tsx', read('../app/events/[eventId]/scenario-data/ScenarioBatchMediaManager.tsx')],
    ['ScenarioDraftMediaManager.tsx', read('../app/events/[eventId]/scenario-data/ScenarioDraftMediaManager.tsx')],
  ];

  for (const [name, source] of files) {
    const sf = ts.createSourceFile(name, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
    assert.deepEqual(
      sf.parseDiagnostics.map((d) => ts.flattenDiagnosticMessageText(d.messageText, ' ')),
      [],
      `${name} syntax diagnostics`,
    );
  }

  const page = files[0][1];
  const batchMedia = files[1][1];
  // Keyboard tablist + arrow navigation
  assert.ok(page.includes('role="tablist"'));
  assert.ok(page.includes('ArrowRight') && page.includes('ArrowLeft'));
  // Permissions & viewAs guard intact
  assert.ok(page.includes("viewAs || !hasPermission('scenario.manage', eventId)"));
  // No raw UUID slicing in published media list
  assert.ok(!batchMedia.includes('record.id.slice(0,8)') && !batchMedia.includes('record.id.slice(0, 8)'));
  // No raw generation state enum rendered directly
  assert.ok(!page.includes("+' · '+b.generation.state"));
});
