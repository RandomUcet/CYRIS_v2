#!/usr/bin/env node
/**
 * Non-destructive GitHub Actions / CYRIS Release doctor.
 *
 * Requires GitHub CLI authenticated with read access to the private repo:
 *   gh auth login
 *   node scripts/release-doctor.mjs --run 45232999107
 *
 * Never prints credentials or changes GitHub, packages or server state.
 */
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';

export const REQUIRED_RELEASE_ASSETS = Object.freeze([
  'release-manifest.json', 'cyris-ubuntu.tar.gz', 'cyrisctl',
  'install.sh', 'compose.prod.yml',
]);

export const REQUIRED_CI_JOBS = Object.freeze(['validate', 'upgrade-images', 'independent-recovery']);

function requiredJobsForRun(run) {
  if (run?.name === 'CI') return REQUIRED_CI_JOBS;
  if (run?.name === 'Release') return [
    ...REQUIRED_CI_JOBS.map(name => 'validate / ' + name), 'publish',
  ];
  return null;
}

export function diagnoseRun(run, jobs) {
  if (run?.status !== 'completed') return {
    code: 'PENDING',
    message: 'The workflow has not completed. No release result can be inferred yet.',
  };
  const list = Array.isArray(jobs) ? jobs : [];
  const required = requiredJobsForRun(run);
  const complete = required !== null && required.every(name =>
    list.filter(job => job.name === name).length === 1
  );
  if (run.conclusion === 'success' && complete && list.every(job =>
    job.conclusion === 'success' && Array.isArray(job.steps) &&
    job.steps.some(step => step.conclusion === 'success') &&
    !job.steps.some(step => ['failure', 'cancelled'].includes(step.conclusion))
  )) return {
    code: 'PASSED',
    message: 'All mandatory jobs are present and succeeded after executing steps.',
  };
  const blocked = list.filter(job =>
    job.conclusion === 'failure' &&
    !job.runner_name && (!Array.isArray(job.steps) || job.steps.length === 0)
  );
  if (blocked.length > 0) return {
    code: 'RUNNER_NOT_ALLOCATED',
    message: 'GitHub failed one or more jobs before allocating a runner or executing a single step. ' +
      'This is not evidence of an application build failure. Inspect the job annotation and repository/org Actions ' +
      'settings. Check billing/budget only if the GitHub message indicates it. Never bypass CI checks.',
  };
  if (list.some(job => job.conclusion === 'failure' && Array.isArray(job.steps) && job.steps.length)) return {
    code: 'JOB_FAILED',
    message: 'At least one job started and executed steps, then failed. Read the failed step logs.',
  };
  return {
    code: 'UNVERIFIED',
    message: 'GitHub did not provide enough successful steps to prove a verified release gate.',
  };
}

/**
 * Pre-run scheduling failures appear as check-run annotations, while job
 * logs and job steps can both be empty. Return bounded, nonsecret metadata.
 */
export function formatAnnotations(annotations) {
  const entries = Array.isArray(annotations) ? annotations : [];
  return entries.slice(0, 10).map(entry => ({
    level: ['failure','warning','notice'].includes(entry.annotation_level) ? entry.annotation_level : 'notice',
    file: typeof entry.path === 'string' ? entry.path : '',
    title: typeof entry.title === 'string' ? entry.title.slice(0, 200) : '',
    message: typeof entry.message === 'string' ? entry.message.slice(0, 2000) : '',
  }));
}

export function inspectReleaseAssets(release) {
  const names = new Set((release?.assets ?? []).map(asset => asset.name));
  const missing = REQUIRED_RELEASE_ASSETS.filter(name => !names.has(name));
  return { complete: missing.length === 0, missing };
}

/** Validate metadata for the exact stable release requested by an operator.
 * This verifies metadata availability, not downloaded artifact bytes or signatures.
 * The deployment CLI separately verifies downloaded asset bytes against GH metadata.
 */
export function inspectPublishedRelease(release, tag) {
  const identityMatches = release?.tag_name === tag && release.draft === false && release.prerelease === false;
  const assets = Array.isArray(release?.assets) ? release.assets : [];
  const missing = REQUIRED_RELEASE_ASSETS.filter(name => !assets.some(asset => asset.name === name));
  const invalid = REQUIRED_RELEASE_ASSETS.filter(name => {
    const matches = assets.filter(asset => asset.name === name);
    return matches.length > 1 || (matches.length === 1 && (
      matches[0].state !== 'uploaded' ||
      !Number.isSafeInteger(matches[0].size) || matches[0].size <= 0 ||
      !/^sha256:[0-9a-f]{64}$/.test(matches[0].digest ?? '')
    ));
  });
  return { complete: identityMatches && missing.length === 0 && invalid.length === 0, identityMatches, missing, invalid };
}

function githubApi(path) {
  return JSON.parse(execFileSync('gh', ['api', path], {
    encoding: 'utf8', timeout: 30000, stdio: ['ignore', 'pipe', 'pipe'],
  }));
}

function options(argv) {
  let repo = 'RandomUcet/CYRIS_v2', runId = null, releaseTag = null;
  for (let i = 0; i < argv.length; i++) {
    const item = argv[i];
    if (item === '--repo' && argv[i + 1]) repo = argv[++i];
    else if (item === '--run' && argv[i + 1]) runId = argv[++i];
    else if (item === '--release' && argv[i + 1]) releaseTag = argv[++i];
    else if (item === '--help' || item === '-h') {
      process.stdout.write('Usage: node scripts/release-doctor.mjs [--repo owner/repo] [--run GitHubActionsRunId] [--release vX.Y.Z]\n');
      return null;
    } else throw new Error('Unknown or incomplete argument: ' + item);
  }
  if (!/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(repo)) throw new Error('Invalid GitHub repository name');
  if (runId !== null && !/^[1-9][0-9]*$/.test(runId)) throw new Error('Invalid GitHub Actions run ID');
  if (releaseTag !== null && !/^v(?:0|[1-9][0-9]*)\.(?:0|[1-9][0-9]*)\.(?:0|[1-9][0-9]*)$/.test(releaseTag)) throw new Error('Invalid stable release tag');
  return { repo, runId, releaseTag };
}

async function main() {
  const opts = options(process.argv.slice(2));
  if (!opts) return;
  const { repo } = opts;
  const runId = opts.runId ?? githubApi('repos/' + repo + '/actions/runs?per_page=30')
    .workflow_runs.find(run => run.name === 'CI')?.id;
  if (!runId) throw new Error('Could not find a recent CI workflow run');
  const run = githubApi('repos/' + repo + '/actions/runs/' + runId);
  const jobs = githubApi('repos/' + repo + '/actions/runs/' + runId + '/jobs').jobs ?? [];
  const diagnosis = diagnoseRun(run, jobs);
  process.stdout.write('CYRIS RELEASE DOCTOR\n');
  process.stdout.write('GitHub run: https://github.com/' + repo + '/actions/runs/' + runId + '\n');
  process.stdout.write('Head SHA: ' + (run.head_sha ?? 'unknown') + '\n');
  process.stdout.write('Result: ' + diagnosis.code + '\n' + diagnosis.message + '\n');
  for (const job of jobs) {
    process.stdout.write('  ' + job.name + ': ' + job.conclusion + ', runner=' +
      (job.runner_name || 'not allocated') + ', steps=' + (job.steps?.length ?? 0) + '\n');
    if (job.conclusion === 'failure') {
      try {
        const annotations = formatAnnotations(
          githubApi('repos/' + repo + '/check-runs/' + job.id + '/annotations')
        );
        if (!annotations.length) process.stdout.write('    No GitHub check-run annotations available.\n');
        for (const note of annotations) {
          process.stdout.write('    GitHub annotation [' + note.level + '] ' +
            note.title + (note.file ? ' (' + note.file + ')' : '') + '\n');
          process.stdout.write('    ' + note.message + '\n');
        }
      } catch {
        process.stdout.write('    Check-run annotation not readable with current GitHub permissions.\n');
      }
    }
  }
  try {
    const release = githubApi('repos/' + repo + '/releases/latest');
    const assets = inspectReleaseAssets(release);
    process.stdout.write('Latest published GitHub Release: ' + release.tag_name + '\n');
    process.stdout.write('Release assets: ' + (assets.complete ? 'complete' : 'MISSING: ' + assets.missing.join(', ')) + '\n');
  } catch {
    process.stdout.write('Latest release: inaccessible (check permissions, do not assume it is absent).\n');
  }
  if (opts.releaseTag) {
    try {
      const published = githubApi('repos/' + repo + '/releases/tags/' + opts.releaseTag);
      const audit = inspectPublishedRelease(published, opts.releaseTag);
      process.stdout.write('Requested stable release: ' + opts.releaseTag + '\n');
      process.stdout.write('Published asset metadata: ' + (audit.complete ? 'complete (SHA-256 metadata present; bytes not downloaded)' : 'UNVERIFIED') + '\n');
      if (!audit.identityMatches) process.stdout.write('  Release identity or publication state does not match.\n');
      if (audit.missing.length) process.stdout.write('  Missing: ' + audit.missing.join(', ') + '\n');
      if (audit.invalid.length) process.stdout.write('  Invalid or duplicate metadata: ' + audit.invalid.join(', ') + '\n');
      if (!audit.complete) process.exitCode = 2;
    } catch {
      process.stdout.write('Requested release inaccessible or unpublished; publication is not verified.\n');
      process.exitCode = 2;
    }
  }
  if (diagnosis.code !== 'PASSED') process.exitCode = 2;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch(() => {
    console.error('Unable to read GitHub Actions. Install gh and authenticate with repo read access (gh auth login).');
    process.exitCode = 3;
  });
}
