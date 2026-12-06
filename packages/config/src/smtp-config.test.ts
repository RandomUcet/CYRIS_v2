import assert from 'node:assert/strict';
import test from 'node:test';
import { EnvSchema, getSanitizedConfig } from './index.js';

const required = {
  DATABASE_URL: 'postgresql://test:test@localhost:5432/test',
  POSTGRES_PASSWORD: 'disposable',
  TYPESENSE_API_KEY: 'disposable',
  S3_ACCESS_KEY: 'disposable',
  S3_SECRET_KEY: 'disposable',
  CYRIS_MASTER_KEY: 'disposable-schema-test-key-0123456789',
};

test('defaults to local capture in development and disables SMTP on production upgrade', () => {
  const local = EnvSchema.parse(required);
  assert.equal(local.SMTP_MODE, 'capture');
  assert.equal(local.SMTP_HOST, 'localhost');
  assert.equal(local.SMTP_PORT, 1025);
  assert.equal(local.SMTP_FROM, 'no-reply@cyris.local');
  assert.equal(local.SMTP_NOTIFICATIONS_ENABLED, true);

  const legacyProduction = EnvSchema.parse({
    ...required,
    NODE_ENV: 'production',
    SMTP_HOST: 'localhost',
    SMTP_PORT: '25',
  });
  assert.equal(legacyProduction.SMTP_MODE, 'disabled');
  assert.equal(legacyProduction.SMTP_NOTIFICATIONS_ENABLED, false);
});

test('sets encrypted relay defaults and omits SMTP credentials and addresses from sanitized config', () => {
  const input = {
    ...required,
    NODE_ENV: 'production',
    SMTP_HOST: 'relay.example.org',
    SMTP_FROM: 'alerts@example.org',
    SMTP_USER: 'configured-auth-id',
    SMTP_PASSWORD: 'disposable-smtp-password',
    SMTP_TEST_RECIPIENT: 'operator@example.org',
  };
  const starttls = EnvSchema.parse({ ...input, SMTP_MODE: 'starttls', SMTP_PORT: '' });
  assert.equal(starttls.SMTP_PORT, 587);
  assert.equal(starttls.SMTP_NOTIFICATIONS_ENABLED, false);
  assert.equal(starttls.SMTP_PASSWORD, input.SMTP_PASSWORD);
  const smtps = EnvSchema.parse({ ...input, SMTP_MODE: 'smtps', SMTP_NOTIFICATIONS_ENABLED: 'true' });
  assert.equal(smtps.SMTP_PORT, 465);
  assert.equal(smtps.SMTP_NOTIFICATIONS_ENABLED, true);
  const sanitized = JSON.stringify(getSanitizedConfig(smtps));
  for (const value of [input.SMTP_HOST, input.SMTP_FROM, input.SMTP_USER, input.SMTP_PASSWORD, input.SMTP_TEST_RECIPIENT]) {
    assert.equal(sanitized.includes(value), false);
  }
});

test('rejects unsafe capture, partial authentication and malformed SMTP settings', () => {
  const relay = { SMTP_MODE: 'smtps', SMTP_HOST: 'relay.example.org', SMTP_FROM: 'alerts@example.org' };
  const invalid = [
    { NODE_ENV: 'production', SMTP_MODE: 'capture' },
    { SMTP_MODE: 'capture', SMTP_HOST: 'relay.example.org' },
    { SMTP_MODE: 'capture', SMTP_USER: 'test', SMTP_PASSWORD: 'test' },
    { ...relay, SMTP_USER: 'test' },
    { ...relay, SMTP_PASSWORD: 'test' },
    { ...relay, SMTP_PORT: '0' },
    { ...relay, SMTP_PORT: '65536' },
    { ...relay, SMTP_HOST: 'smtp://relay.example.org' },
    { ...relay, SMTP_HOST: '' },
    { ...relay, SMTP_FROM: 'Alerts <alerts@example.org>' },
    { ...relay, SMTP_TEST_RECIPIENT: 'a@example.org,b@example.org' },
    { SMTP_MODE: 'disabled', SMTP_NOTIFICATIONS_ENABLED: 'true' },
  ];
  for (const options of invalid) {
    assert.equal(EnvSchema.safeParse({ ...required, ...options }).success, false, JSON.stringify(options));
  }
});
