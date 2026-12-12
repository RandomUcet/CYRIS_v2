import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';

const file = new URL('../deploy/tests/load-smoke.compose.json', import.meta.url);

test('the disposable load stack uses only its internal network and the three required loopback ports', async () => {
  const { services, networks, volumes } = JSON.parse(await readFile(file, 'utf8'));
  assert.deepEqual(networks, { 'load-smoke': { internal: true } });
  assert.deepEqual(Object.keys(services).sort(), ['api','postgres','redis','storage','storage-init','typesense','worker']);
  assert.deepEqual(Object.fromEntries(Object.entries(services).filter(([, service]) => service.ports)
    .map(([name, service]) => [name, service.ports])), {
    api: ['127.0.0.1:4400:4000'],
    postgres: ['127.0.0.1:5449:5432'],
    redis: ['127.0.0.1:6389:6379'],
  });
  for (const service of Object.values(services)) {
    assert.deepEqual(service.networks, ['load-smoke']);
    for (const key of ['network_mode','privileged','container_name','env_file','external_links','extra_hosts','devices','pid']) {
      assert.equal(service[key], undefined, key);
    }
    for (const mount of service.volumes ?? []) {
      assert.ok(Object.hasOwn(volumes, mount.split(':')[0]), 'no host or existing volume mounts');
    }
  }
  assert.ok(Object.values(volumes).every(volume => Object.keys(volume).length === 0));
  for (const service of [services.api, services.worker]) {
    assert.equal(service.pull_policy, 'never');
    assert.match(service.image, /^\$\{CYRIS_LOAD_\w+_IMAGE:\?/);
    assert.equal(service.environment.SMTP_MODE, 'disabled');
    assert.equal(service.environment.SMTP_NOTIFICATIONS_ENABLED, 'false');
    assert.equal(service.environment.REDIS_URL, 'redis://redis:6379/14');
    assert.equal(service.environment.S3_ENDPOINT, 'http://storage:9000');
    assert.match(service.environment.DATABASE_URL, /@postgres:5432\/cyris_load_benchmark$/);
    assert.equal(service.depends_on['storage-init'].condition, 'service_completed_successfully');
  }
});
