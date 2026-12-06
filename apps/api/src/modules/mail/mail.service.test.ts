import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { createServer, type Socket } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test, { type TestContext } from 'node:test';
import { createSecureContext, createServer as createTlsServer, getCACertificates, setDefaultCACertificates, TLSSocket } from 'node:tls';
import { EnvSchema } from '@cyris/config';
import type { ConfigService } from '../config/config.service.js';
import { MailService } from './mail.service.js';

function mailer(values: Record<string, string>) {
  const env = EnvSchema.parse({
    DATABASE_URL: 'postgresql://test:test@localhost:5432/test',
    POSTGRES_PASSWORD: 'disposable',
    TYPESENSE_API_KEY: 'disposable',
    S3_ACCESS_KEY: 'disposable',
    S3_SECRET_KEY: 'disposable',
    CYRIS_MASTER_KEY: 'disposable-schema-test-key-0123456789',
    ...values,
  });
  return new MailService({ values: env } as ConfigService);
}

type TestRelayOptions = {
  acceptMessages: boolean;
  tls?: { mode: 'starttls' | 'smtps'; key: Buffer; cert: Buffer; password: string };
};

async function startRelay(t: TestContext, { acceptMessages, tls }: TestRelayOptions) {
  const transcript: string[] = [];
  const sockets = new Set<Socket>();
  const secureContext = tls && createSecureContext({ key: tls.key, cert: tls.cert });
  function speakSmtp(socket: Socket, encrypted: boolean, greet: boolean) {
    sockets.add(socket);
    socket.on('close', () => sockets.delete(socket));
    socket.on('error', () => socket.destroy());
    socket.setEncoding('utf8');
    if (greet) socket.write('220 local-mail.test\r\n');
    let pending = '';
    let readingMessage = false;
    let authenticated = false;

    const read = (data: string) => {
      pending += data;
      let end: number;
      while ((end = pending.indexOf('\r\n')) >= 0) {
        const line = pending.slice(0, end);
        pending = pending.slice(end + 2);
        transcript.push(line);
        if (readingMessage) {
          if (line === '.') {
            readingMessage = false;
            socket.write('250 captured\r\n');
          }
        } else if (line.startsWith('EHLO')) {
          socket.write(tls?.mode === 'starttls' && !encrypted
            ? '250-local-mail.test\r\n250 STARTTLS\r\n'
            : '250-local-mail.test\r\n250 AUTH PLAIN\r\n');
        } else if (line === 'STARTTLS' && secureContext && !encrypted) {
          socket.removeListener('data', read);
          socket.write('220 Begin TLS\r\n');
          const upgraded = new TLSSocket(socket, { isServer: true, secureContext });
          speakSmtp(upgraded, true, false);
          return;
        } else if (line === 'STARTTLS') {
          socket.write('454 TLS unavailable, disposable-server-marker\r\n');
        } else if (line.startsWith('AUTH PLAIN ') && encrypted && tls) {
          authenticated = Buffer.from(line.slice('AUTH PLAIN '.length), 'base64').toString() === `\0configured-auth-id\0${tls.password}`;
          socket.write(authenticated ? '235 Authenticated\r\n' : '535 Invalid credentials, disposable-server-marker\r\n');
        } else if (line === 'QUIT') {
          socket.end('221 Closing\r\n');
        } else if (acceptMessages && (!tls || authenticated) && line === 'DATA') {
          readingMessage = true;
          socket.write('354 Continue with message data\r\n');
        } else if (acceptMessages && (!tls || authenticated) && /^(MAIL FROM|RCPT TO):/.test(line)) {
          socket.write('250 OK\r\n');
        } else {
          socket.write('550 Command refused\r\n');
        }
      }
    };
    socket.on('data', read);
  }

  const server = tls?.mode === 'smtps'
    ? createTlsServer({ key: tls.key, cert: tls.cert }, (socket) => speakSmtp(socket, true, true))
    : createServer((socket) => speakSmtp(socket, false, true));
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  t.after(() => {
    for (const socket of sockets) socket.destroy();
    return new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  });
  const boundAddress = server.address();
  assert.ok(boundAddress && typeof boundAddress !== 'string');
  return { port: String(boundAddress.port), transcript };
}

test('disabled SMTP leaves public readiness untouched and test sends perform no network operation', async () => {
  const service = mailer({ NODE_ENV: 'production', SMTP_MODE: 'disabled' });
  assert.equal(await service.checkHealth(), undefined);
  assert.equal((await service.verifyConnection()).status, 'disabled');
  assert.equal((await service.sendTestMessage()).status, 'disabled');
});

test('readiness shares a handshake and an isolated diagnostic message uses only the configured mailbox', async (t) => {
  const { port, transcript } = await startRelay(t, { acceptMessages: true });
  const service = mailer({
    NODE_ENV: 'test',
    SMTP_MODE: 'capture',
    SMTP_HOST: '127.0.0.1',
    SMTP_PORT: port,
    SMTP_FROM: 'sender@example.test',
    SMTP_FROM_NAME: 'CYRIS Capture',
    SMTP_TEST_RECIPIENT: 'operator@example.test',
    SMTP_NOTIFICATIONS_ENABLED: 'false',
  });
  const [first, second] = await Promise.all([service.checkHealth(), service.verifyConnection()]);
  assert.equal(first?.status, 'up');
  assert.equal(second.status, 'connected');
  assert.equal(transcript.filter((line) => line.startsWith('EHLO')).length, 1);
  assert.equal(await service.sendMail({ to: 'participant@example.test', subject: 'Do not send', text: 'Do not send' }), false);

  const result = await service.sendTestMessage();
  assert.equal(result.status, 'accepted');
  assert.equal(result.notificationsEnabled, false);
  assert.equal(transcript.filter((line) => line.startsWith('RCPT TO:')).join(), 'RCPT TO:<operator@example.test>');
  assert.ok(transcript.includes('MAIL FROM:<sender@example.test>'));
  assert.ok(transcript.includes('From: CYRIS Capture <sender@example.test>'));
  assert.equal(JSON.stringify(result).includes('operator@example.test'), false);
});

test('STARTTLS refusal never sends credentials, message data, or raw relay diagnostics', async (t) => {
  const { port, transcript } = await startRelay(t, { acceptMessages: false });
  const service = mailer({
    NODE_ENV: 'production',
    SMTP_MODE: 'starttls',
    SMTP_HOST: '127.0.0.1',
    SMTP_PORT: port,
    SMTP_FROM: 'sender@example.test',
    SMTP_USER: 'configured-auth-id',
    SMTP_PASSWORD: 'disposable-smtp-password',
    SMTP_TEST_RECIPIENT: 'operator@example.test',
  });

  for (const attempt of [await service.verifyConnection(), await service.sendTestMessage()]) {
    assert.equal(attempt.status, 'failed');
    assert.equal(attempt.reason, 'tls');
    assert.equal(JSON.stringify(attempt).includes('disposable-server-marker'), false);
  }
  assert.ok(transcript.includes('STARTTLS'));
  assert.ok(transcript.every((line) => !/^(?:AUTH|MAIL FROM:|RCPT TO:|DATA)/.test(line)));
});

test('test email requires an independently configured approved recipient', async () => {
  const service = mailer({ SMTP_MODE: 'capture', SMTP_PORT: '1' });
  const result = await service.sendTestMessage();
  assert.equal(result.status, 'failed');
  assert.equal(result.reason, 'test_recipient_missing');
});

test('notification delivery rejects a malformed stored mailbox before opening SMTP', async (t) => {
  const { port, transcript } = await startRelay(t, { acceptMessages: true });
  const service = mailer({ SMTP_MODE: 'capture', SMTP_HOST: '127.0.0.1', SMTP_PORT: port });
  const sent = await service.sendMail({ to: 'one@example.test,two@example.test', subject: 'Notice', text: 'Notice' });
  assert.equal(sent, false);
  assert.deepEqual(transcript, []);
});

test('isolated SMTP relays require trusted TLS and accept authenticated sends in both modes', async (t) => {
  const directory = mkdtempSync(join(tmpdir(), 'cyris-smtp-test-'));
  const keyPath = join(directory, 'key.pem');
  const certPath = join(directory, 'certificate.pem');
  t.after(() => rmSync(directory, { recursive: true, force: true }));

  try {
    execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '1',
      '-subj', '/CN=localhost', '-addext', 'subjectAltName=DNS:localhost,IP:127.0.0.1',
      '-keyout', keyPath, '-out', certPath], { stdio: 'ignore' });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    t.skip('OpenSSL is required to generate a disposable relay certificate');
    return;
  }

  const key = readFileSync(keyPath);
  const cert = readFileSync(certPath);
  const previousTrust = getCACertificates();
  t.after(() => setDefaultCACertificates(previousTrust));

  for (const mode of ['starttls', 'smtps'] as const) {
    await t.test(mode, async (caseContext) => {
      setDefaultCACertificates(previousTrust);
      const password = 'disposable-smtp-password';
      const { port, transcript } = await startRelay(caseContext, { acceptMessages: true, tls: { mode, key, cert, password } });
      const config = {
        NODE_ENV: 'production',
        SMTP_MODE: mode,
        SMTP_HOST: 'localhost',
        SMTP_PORT: port,
        SMTP_FROM: 'sender@example.test',
        SMTP_USER: 'configured-auth-id',
        SMTP_PASSWORD: password,
        SMTP_TEST_RECIPIENT: 'operator@example.test',
      };

      const untrusted = await mailer(config).verifyConnection();
      assert.equal(untrusted.status, 'failed');
      assert.equal(untrusted.reason, 'tls');
      assert.ok(transcript.every((line) => !line.startsWith('AUTH')));

      setDefaultCACertificates([...previousTrust, cert.toString()]);
      const badCredentials = await mailer({ ...config, SMTP_PASSWORD: 'wrong-password' }).sendTestMessage();
      assert.equal(badCredentials.reason, 'authentication');
      assert.ok(transcript.every((line) => !line.startsWith('MAIL FROM')));

      const service = mailer(config);
      assert.equal((await service.verifyConnection()).status, 'connected');
      assert.equal((await service.sendTestMessage()).status, 'accepted');
      assert.ok(transcript.includes('RCPT TO:<operator@example.test>'));
    });
  }
});
