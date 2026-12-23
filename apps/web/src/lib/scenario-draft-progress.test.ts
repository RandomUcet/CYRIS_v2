import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createDraftPollHealth, draftProgress, estimateRemainingSeconds, assertDraftAdvance, formatElapsed, plannedInferenceCalls, scenarioBatchHistoryStatus, scenarioHistoryMatches } from './scenario-draft-progress.js';
test('progress reflects saved rows and stays bounded', () => {
  assert.deepEqual(draftProgress(12,108), {prepared:12,expected:108,percent:11});
  assert.deepEqual(draftProgress(108,108), {prepared:108,expected:108,percent:100});
  assert.deepEqual(draftProgress(200,108), {prepared:108,expected:108,percent:100});
  assert.deepEqual(draftProgress(NaN,0), {prepared:0,expected:0,percent:0});
  assert.equal(formatElapsed(125), '2:05');
});
test('draft advance rejects no progress, regressions, closed or mismatched drafts', () => {
  const current = {id:'a',eventId:'e',status:'DRAFT',prepared:12};
  assert.equal(assertDraftAdvance(current,{...current,prepared:24}),true);
  assert.equal(assertDraftAdvance(current,current),false);
  assert.equal(assertDraftAdvance(current,{...current,prepared:0}),false);
  assert.equal(assertDraftAdvance(current,{...current,id:'b',prepared:24}),false);
  assert.equal(assertDraftAdvance(current,{...current,eventId:'f',prepared:24}),false);
  assert.equal(assertDraftAdvance(current,{...current,status:'CLEANED',prepared:24}),false);
});
test('workspace isolates event state, protects generation and restores draft strategy', () => {
  const page = readFileSync(new URL('../app/events/[eventId]/scenario-data/page.tsx',import.meta.url),'utf8');
  assert.ok(page.includes("<ScenarioDataWorkspace key={eventId+':'+currentUser?.user.id}"));
  assert.ok(page.includes('if (operation.current || !alive.current) return;'));
  assert.ok(page.includes('apiClient.queueScenarioDraft(eventId,current.id)'));
  assert.ok(page.includes('requestId:pendingSubmission.current.id'));
  assert.ok(page.includes('old?.id===id?next:old'));
  assert.ok(page.includes('setSparkStrategy(r.data.strategy ?? \'DETAILED\')'));
  assert.ok(page.includes('request !== historyRequest.current'));
  assert.ok(page.includes('apiClient.pauseScenarioDraft(eventId,draft.id)'));
});

test('inference plan counts actual category pages, not just total records', () => {
  assert.equal(plannedInferenceCalls([40,6,12,20,25,5],'DETAILED'),12);
  assert.equal(plannedInferenceCalls([40,6,12,20,25,5],'FAST'),1);
  assert.equal(plannedInferenceCalls([1,1,0],'DETAILED'),2);
  assert.equal(plannedInferenceCalls([0,0],'FAST'),0);
  assert.equal(plannedInferenceCalls([-1,12],'DETAILED'),0);
});

test('poll health flags three consecutive failures once and resets on recovery', () => {
  const health = createDraftPollHealth();
  assert.equal(health.recordFailure(), false);
  assert.equal(health.recordFailure(), false);
  health.recordSuccess();
  assert.equal(health.recordFailure(), false);
  assert.equal(health.recordFailure(), false);
  assert.equal(health.recordFailure(), true);
  assert.equal(health.recordFailure(), false);
  health.recordSuccess();
  assert.deepEqual(Array.from({ length: 3 }, () => health.recordFailure()), [false, false, true]);
});

test('history groups queued and running drafts under Generating without hiding inactive drafts', () => {
  for (const state of ['QUEUED', 'RUNNING']) {
    assert.equal(scenarioBatchHistoryStatus({status:'DRAFT',generation:{state}}), 'GENERATING');
  }
  for (const state of ['PAUSED', 'INTERRUPTED', 'FAILED']) {
    assert.equal(scenarioBatchHistoryStatus({status:'DRAFT',generation:{state}}), 'DRAFT');
  }
  assert.equal(scenarioBatchHistoryStatus({status:'DRAFT'}), 'DRAFT');
  assert.equal(scenarioBatchHistoryStatus({status:'GENERATING'}), 'GENERATING');
  assert.equal(scenarioBatchHistoryStatus({status:'COMPLETED',generation:{state:'RUNNING'}}), 'COMPLETED');
});

test('history finds Czech and Polish briefs without accents across identifiers and sources', () => {
  const batch = { identifier:'DATA-12', brief:'Říční štáb · Łódź', source:'SPARK', seed:923 };
  assert.equal(scenarioHistoryMatches(batch,'  ricni    stab Spark '),true);
  assert.equal(scenarioHistoryMatches(batch,'lodz data-12 923'),true);
  assert.equal(scenarioHistoryMatches(batch,'spark 924'),false);
  assert.equal(scenarioHistoryMatches({ ...batch, brief:null },'ricni'),false);
  assert.equal(scenarioHistoryMatches({ identifier:'DATA-12' },'undefined'),false);
  assert.equal(scenarioHistoryMatches(batch,'   '),true);
});

test('estimateRemainingSeconds stays hidden until at least 2 detailed waves complete', () => {
  const baseMetrics = { inferenceMs: 2000, validationMs: 50, dbWriteMs: 50, queueWaitMs: 20, admissionMs: 10, waves: 2, peakConcurrency: 2 };
  assert.equal(estimateRemainingSeconds({ activeJob: false, strategy: 'DETAILED', prepared: 50, expected: 100, completedWaves: 2, metrics: baseMetrics }), null);
  assert.equal(estimateRemainingSeconds({ activeJob: true, strategy: 'FAST', prepared: 50, expected: 100, completedWaves: 2, metrics: baseMetrics }), null);
  assert.equal(estimateRemainingSeconds({ activeJob: true, strategy: 'DETAILED', prepared: 50, expected: 100, completedWaves: 1, metrics: { ...baseMetrics, waves: 1 } }), null);
  assert.equal(estimateRemainingSeconds({ activeJob: true, strategy: 'DETAILED', prepared: 0, expected: 100, completedWaves: 2, metrics: baseMetrics }), null);
  assert.equal(estimateRemainingSeconds({ activeJob: true, strategy: 'DETAILED', prepared: 100, expected: 100, completedWaves: 2, metrics: baseMetrics }), null);
  const eta = estimateRemainingSeconds({ activeJob: true, strategy: 'DETAILED', prepared: 50, expected: 150, completedWaves: 2, metrics: baseMetrics });
  assert.ok(typeof eta === 'number' && eta > 0);
});
