import test from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { mkdtemp, writeFile, chmod, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const execFileAsync = promisify(execFile);
const scriptPath = resolve(fileURLToPath(new URL('./load-benchmark.mjs', import.meta.url)));

async function runScript(env) {
  try {
    await execFileAsync(process.execPath, [scriptPath], {
      env: { PATH: process.env.PATH ?? '', ...env },
      timeout: 5000,
    });
    return { code: 0, stderr: '' };
  } catch (err) {
    return { code: err.code ?? 1, stderr: String(err.stderr ?? err.message ?? '') };
  }
}

test('refuses to run without CYRIS_LOAD_BENCHMARK_ISOLATED=true', async () => {
  const res = await runScript({
    CYRIS_LOAD_FIXTURE_PATH: '/tmp/nonexistent-fixture.json',
    CYRIS_LOAD_RESULT_PATH: '/tmp/nonexistent-result.json',
  });
  assert.notEqual(res.code, 0);
  assert.match(res.stderr, /Explicit isolated benchmark fixture and output required/);
});

test('refuses invalid CYRIS_LOAD_RUN_KIND value', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'cyris-load-guard-'));
  try {
    const fixture = join(dir, 'fixture.json');
    await writeFile(fixture, '{}', { mode: 0o600 });
    await chmod(fixture, 0o600);
    const res = await runScript({
      CYRIS_LOAD_BENCHMARK_ISOLATED: 'true',
      CYRIS_LOAD_FIXTURE_PATH: fixture,
      CYRIS_LOAD_RESULT_PATH: join(dir, 'result.json'),
      CYRIS_LOAD_RUN_KIND: 'production',
    });
    assert.notEqual(res.code, 0);
    assert.match(res.stderr, /CYRIS_LOAD_RUN_KIND must be cold or warm when set/);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('refuses fixture file with group/other permissions', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'cyris-load-guard-'));
  try {
    const fixture = join(dir, 'fixture.json');
    await writeFile(fixture, '{}', { mode: 0o644 });
    await chmod(fixture, 0o644);
    const res = await runScript({
      CYRIS_LOAD_BENCHMARK_ISOLATED: 'true',
      CYRIS_LOAD_FIXTURE_PATH: fixture,
      CYRIS_LOAD_RESULT_PATH: join(dir, 'result.json'),
      CYRIS_LOAD_RUN_KIND: 'cold',
    });
    assert.notEqual(res.code, 0);
    assert.match(res.stderr, /Fixture permissions must exclude group\/other access/);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('refuses invalid or expiring synthetic fixture payload even with 0600 permissions', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'cyris-load-guard-'));
  try {
    const fixture = join(dir, 'fixture.json');
    await writeFile(
      fixture,
      JSON.stringify({
        kind: 'cyris-isolated-load-v1',
        eventId: '00000000-0000-0000-0000-000000000001',
        foreignEventId: '00000000-0000-0000-0000-000000000002',
        eventName: 'CYRIS isolated load benchmark',
        expiresAt: new Date(Date.now() - 1000).toISOString(),
        actors: [],
      }),
      { mode: 0o600 }
    );
    await chmod(fixture, 0o600);
    const res = await runScript({
      CYRIS_LOAD_BENCHMARK_ISOLATED: 'true',
      CYRIS_LOAD_FIXTURE_PATH: fixture,
      CYRIS_LOAD_RESULT_PATH: join(dir, 'result.json'),
      CYRIS_LOAD_RUN_KIND: 'warm',
    });
    assert.notEqual(res.code, 0);
    assert.match(res.stderr, /Invalid or expiring synthetic fixture/);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
