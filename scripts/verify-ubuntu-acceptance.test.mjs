import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, chmodSync, symlinkSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';

const script = fileURLToPath(new URL('./verify-ubuntu-acceptance.sh', import.meta.url));
const run = (...args) => spawnSync('bash', args, { encoding: 'utf8' });
const helper = (name, ...args) => run('-c', 'source "$1"; shift; "$@"', '_', script, name, ...args);

function fixture(t) {
  const dir = mkdtempSync(join(tmpdir(), 'cyris-host-acceptance-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

test('host acceptance parses and help does not install', () => {
  assert.equal(run('-n', script).status, 0);
  const result = run(script, '--help');
  assert.equal(result.status, 0);
  assert.match(result.stdout, /--disposable-host/);
  assert.doesNotMatch(result.stdout, /ACCEPTANCE STEP/);
});

test('missing or invalid acknowledgement fails before installer', () => {
  for (const args of [[], ['--ignore-os'], ['--disposable-host', '--yes']]) {
    const result = run(script, ...args);
    assert.equal(result.status, 1);
    assert.match(result.stderr, /acknowledgement required/);
    assert.doesNotMatch(result.stdout, /ACCEPTANCE STEP/);
  }
});

test('OS preflight rejects absent or unsupported OS and accepts Ubuntu 24.04', t => {
  const dir = fixture(t);
  const os = join(dir, 'os-release');
  assert.equal(helper('verify_host_os', os).status, 1);
  writeFileSync(os, 'ID=debian\nVERSION_ID=12\n');
  assert.equal(helper('verify_host_os', os).status, 1);
  writeFileSync(os, 'ID=ubuntu\nVERSION_ID=22.04\n');
  assert.equal(helper('verify_host_os', os).status, 1);
  writeFileSync(os, 'ID=ubuntu\nVERSION_ID="24.04"\n');
  assert.equal(helper('verify_host_os', os).status, 0);
});

test('clean-path preflight rejects existing and dangling symlink paths', t => {
  const dir = fixture(t);
  const absent = join(dir, 'absent');
  assert.equal(helper('assert_clean_paths', absent).status, 0);
  const existing = join(dir, 'existing');
  writeFileSync(existing, 'fixture');
  assert.equal(helper('assert_clean_paths', absent, existing).status, 1);
  const dangling = join(dir, 'dangling');
  symlinkSync(absent, dangling);
  assert.equal(helper('assert_clean_paths', dangling).status, 1);
});

test('configuration check rejects missing, symlink and loose permissions', { skip: process.platform !== 'linux' }, t => {
  const dir = fixture(t);
  const config = join(dir, 'cyris.env');
  assert.equal(helper('verify_private_config', config).status, 1);
  writeFileSync(config, 'synthetic fixture');
  chmodSync(config, 0o644);
  const loose = helper('verify_private_config', config);
  assert.equal(loose.status, 1);
  assert.match(loose.stderr, /mode 0600 and root:root/);
  chmodSync(config, 0o600);
  const link = join(dir, 'link');
  symlinkSync(config, link);
  assert.equal(helper('verify_private_config', link).status, 1);
  // CI usually runs unprivileged; root-only positive case runs in a root test environment.
  const { uid, gid } = statSync(config);
  const expected = uid === 0 && gid === 0 ? 0 : 1;
  assert.equal(helper('verify_private_config', config).status, expected);
});
