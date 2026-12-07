import assert from 'node:assert/strict';
import { test } from 'node:test';
import { diagnoseRun, formatAnnotations, inspectReleaseAssets, inspectPublishedRelease, REQUIRED_RELEASE_ASSETS } from './release-doctor.mjs';

const run = (conclusion = 'failure', status = 'completed', name = 'CI') => ({ conclusion, status, name });
const job = (conclusion, runner_name = '', steps = []) => ({ name: 'validate', conclusion, runner_name, steps });

test('never misdiagnose runner allocation as application compilation failure', () => {
  const result = diagnoseRun(run(), [job('failure')]);
  assert.equal(result.code, 'RUNNER_NOT_ALLOCATED');
  assert.match(result.message, /before allocating a runner/);
  assert.match(result.message, /not evidence of an application build failure/);
});

test('report genuine step-level failure separately', () => {
  assert.equal(diagnoseRun(run(), [job('failure', 'ubuntu-runner', [{
    name: 'Typecheck', status: 'completed', conclusion: 'failure',
  }])]).code, 'JOB_FAILED');
});

const successfulJob = name => ({ ...job('success', 'ubuntu-runner', [
  { name: 'Build', conclusion: 'success' },
]), name });
const successfulCI = () => ['validate', 'upgrade-images', 'independent-recovery'].map(successfulJob);

test('success requires all three executed mandatory jobs, not merely a green workflow label', () => {
  assert.equal(diagnoseRun(run('success'), successfulCI()).code, 'PASSED');
  assert.equal(diagnoseRun(run('success'), [successfulJob('validate')]).code, 'UNVERIFIED');
  assert.equal(diagnoseRun(run('success'), [job('success')]).code, 'UNVERIFIED');
  assert.equal(diagnoseRun(run('success'), [...successfulCI(), successfulJob('validate')]).code, 'UNVERIFIED');
  const skipped = successfulCI();
  skipped[1].steps = [{ conclusion: 'skipped' }];
  assert.equal(diagnoseRun(run('success'), skipped).code, 'UNVERIFIED');
  const failed = successfulCI();
  failed[1].steps.push({ conclusion: 'failure' });
  assert.equal(diagnoseRun(run('success'), failed).code, 'UNVERIFIED');
});

test('release diagnosis requires reusable CI jobs and actual publish job', () => {
  const ci = successfulCI().map(entry => ({ ...entry, name: 'validate / ' + entry.name }));
  assert.equal(diagnoseRun(run('success', 'completed', 'Release'), ci).code, 'UNVERIFIED');
  assert.equal(diagnoseRun(run('success', 'completed', 'Release'), [...ci, successfulJob('publish')]).code, 'PASSED');
  assert.equal(diagnoseRun(run('success', 'completed', 'Other'), successfulCI()).code, 'UNVERIFIED');
});

test('do not infer success from queued, incomplete or step-free runs', () => {
  assert.equal(diagnoseRun(run(null, 'queued'), []).code, 'PENDING');
  assert.equal(diagnoseRun(run(), []).code, 'UNVERIFIED');
});

test('release assets must contain every Ubuntu package required by cyrisctl update', () => {
  const complete = inspectReleaseAssets({
    assets: REQUIRED_RELEASE_ASSETS.map(name => ({ name })),
  });
  assert.equal(complete.complete, true);
  const missing = inspectReleaseAssets({ assets: [{ name: 'release-manifest.json' }] });
  assert.equal(missing.complete, false);
  assert.ok(missing.missing.includes('cyris-ubuntu.tar.gz'));
  assert.ok(missing.missing.includes('cyrisctl'));
});

test('GitHub Actions pre-run annotations are shown even when the job has no logs', () => {
  const annotations = formatAnnotations([
    { annotation_level: 'failure', title: 'Job not started', message: 'GitHub reported a pre-run error', path: '.github/workflows/ci.yml' },
  ]);
  assert.equal(annotations.length,1);
  assert.equal(annotations[0].level,'failure');
  assert.equal(annotations[0].title,'Job not started');
  assert.match(annotations[0].message,/pre-run error/);
  assert.deepEqual(formatAnnotations(null),[]);
});

test('release doctor caps external annotation lengths before printing', () => {
  const huge = Array.from({length:12}, () => ({
    annotation_level:'failure',title:'t'.repeat(500), message:'m'.repeat(5000), path:'ci.yml'
  }));
  const formatted = formatAnnotations(huge);
  assert.equal(formatted.length,10);
  assert.equal(formatted[0].title.length,200);
  assert.equal(formatted[0].message.length,2000);
});

test('explicit release audit checks exact stable identity, uploaded sizes and SHA-256 metadata', () => {
  const complete = {
    tag_name: 'v2.7.0', draft: false, prerelease: false,
    assets: REQUIRED_RELEASE_ASSETS.map(name => ({
      name, state: 'uploaded', size: 100, digest: 'sha256:' + 'a'.repeat(64),
    })),
  };
  assert.deepEqual(inspectPublishedRelease(complete, 'v2.7.0'), {
    complete: true, identityMatches: true, missing: [], invalid: [],
  });
  for (const bad of [{...complete, draft: true}, {...complete, prerelease: true}, {...complete, tag_name: 'v2.6.0'}]) {
    assert.equal(inspectPublishedRelease(bad, 'v2.7.0').complete, false);
  }
  for (const changes of [{digest: null}, {digest: 'sha256:bad'}, {size: 0}, {state: 'new'}]) {
    const bad = {...complete, assets: [{...complete.assets[0], ...changes}, ...complete.assets.slice(1)]};
    assert.deepEqual(inspectPublishedRelease(bad, 'v2.7.0').invalid, ['release-manifest.json']);
    assert.equal(inspectPublishedRelease(bad, 'v2.7.0').complete, false);
  }
  assert.equal(inspectPublishedRelease({...complete, assets: [...complete.assets, complete.assets[0]]}, 'v2.7.0').complete, false);
  assert.deepEqual(inspectPublishedRelease({...complete, assets: complete.assets.slice(1)}, 'v2.7.0').missing, ['release-manifest.json']);
  assert.equal(inspectPublishedRelease(null, 'v2.7.0').complete, false);
});
