import assert from 'node:assert/strict';
import test from 'node:test';
import { EnvSchema, trustedWebOrigins } from './schema.js';

const required = {
  DATABASE_URL: 'postgresql://test:test@localhost:5432/test',
  POSTGRES_PASSWORD: 'disposable',
  TYPESENSE_API_KEY: 'disposable',
  S3_ACCESS_KEY: 'disposable',
  S3_SECRET_KEY: 'disposable',
  CYRIS_MASTER_KEY: 'disposable-schema-test-key-0123456789',
  NODE_ENV: 'production',
  PUBLIC_WEB_URL: 'https://internal.example.invalid',
};
const inside = required.PUBLIC_WEB_URL;
const outside = 'https://external.example.invalid';

test('single-origin upgrade is unchanged; explicit secondary origin is deduplicated', () => {
  for (const additional of [undefined, '']) {
    const config = EnvSchema.parse({ ...required, CYRIS_ALLOWED_ORIGINS: additional });
    assert.deepEqual(trustedWebOrigins(config.PUBLIC_WEB_URL, config.CYRIS_ALLOWED_ORIGINS, true), [inside]);
  }
  const config = EnvSchema.parse({ ...required, CYRIS_ALLOWED_ORIGINS: inside + ', ' + outside + ',' + outside });
  assert.deepEqual(trustedWebOrigins(config.PUBLIC_WEB_URL, config.CYRIS_ALLOWED_ORIGINS, true), [inside, outside]);
});
test('malformed, broad or non-HTTPS production origins fail startup validation', () => {
  for (const additional of ['*', 'https://*.example.invalid', outside + '/', outside + '/path', outside + '?q=1',
    'https://user:pass@external.example.invalid', outside + '#fragment', 'http://external.example.invalid',
    'null', outside + ',', ' ', 'https://external.example.invalid:443']) {
    assert.equal(EnvSchema.safeParse({ ...required, CYRIS_ALLOWED_ORIGINS: additional }).success, false, additional);
  }
  assert.equal(EnvSchema.safeParse({ ...required, PUBLIC_WEB_URL: 'http://internal.example.invalid', CYRIS_ALLOWED_ORIGINS: outside }).success, false);
});
