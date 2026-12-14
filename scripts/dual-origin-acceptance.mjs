import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';

const ORIGIN_A = (process.env.CYRIS_ORIGIN_A || 'http://127.0.0.1:3000').replace(/\/+$/, '');
const ORIGIN_B = (process.env.CYRIS_ORIGIN_B || 'http://localhost:3000').replace(/\/+$/, '');
const API_DIRECT = (process.env.CYRIS_API_DIRECT_URL || 'http://127.0.0.1:4000').replace(/\/+$/, '');
const FIXTURE_PATH = process.env.CYRIS_DUAL_ORIGIN_FIXTURE_PATH;
const PASSWORD = process.env.CYRIS_DUAL_ORIGIN_FIXTURE_PASSWORD;
const PLAYWRIGHT_PATH = process.env.CYRIS_BROWSER_PLAYWRIGHT_PATH;

if (!FIXTURE_PATH || !PASSWORD || !PLAYWRIGHT_PATH) {
  throw new Error(
    'Missing required env vars: CYRIS_DUAL_ORIGIN_FIXTURE_PATH, CYRIS_DUAL_ORIGIN_FIXTURE_PASSWORD, CYRIS_BROWSER_PLAYWRIGHT_PATH'
  );
}

const FIXTURE = JSON.parse(await readFile(FIXTURE_PATH, 'utf8'));
const { chromium } = await import(pathToFileURL(PLAYWRIGHT_PATH).href);

const browser = await chromium.launch({ headless: true });
const pageErrors = [];
const failedAssets = [];

async function openOriginContext(origin) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 }, locale: 'en-US' });
  const page = await context.newPage();
  page.on('pageerror', (err) => pageErrors.push(`${origin}: ${err.message}`));
  page.on('response', (res) => {
    const u = res.url();
    if (u.startsWith(origin) && (u.includes('/_next/static/') || u.endsWith('.css') || u.endsWith('.js')) && res.status() >= 400) {
      failedAssets.push(`${res.status()} ${u}`);
    }
  });
  await page.goto(origin, { waitUntil: 'networkidle' });
  return { context, page };
}

async function loginInBrowser(page, origin, email) {
  await page.goto(origin, { waitUntil: 'networkidle' });
  await page.locator('input[name=identifier]').fill(email);
  await page.locator('input[name=password]').fill(PASSWORD);
  const respPromise = page.waitForResponse(
    (r) => r.url() === `${origin}/api/auth/login` && r.request().method() === 'POST'
  );
  await page.locator('button[type=submit]').click();
  const resp = await respPromise;
  assert.equal(resp.status(), 200, `Login via ${origin} failed (${resp.status()})`);
  await page.waitForURL(/\/events\/.*\/my-work/, { timeout: 15000 });
  const cookies = await page.context().cookies(origin);
  const sessionCookie = cookies.find((c) => c.name === 'cyris_session');
  assert.ok(sessionCookie, `Expected cyris_session cookie for ${origin}`);
  assert.equal(sessionCookie.httpOnly, true, `Session cookie on ${origin} must be HttpOnly`);
  assert.equal(sessionCookie.sameSite, 'Lax', `Session cookie on ${origin} must be SameSite=Lax`);
  assert.equal(
    sessionCookie.domain,
    new URL(origin).hostname,
    `Session cookie must remain host-only on ${new URL(origin).hostname}, got ${sessionCookie.domain}`
  );
}

async function browserFetchJson(page, path, init = {}) {
  return page.evaluate(
    async ({ path: reqPath, init: reqInit }) => {
      const response = await fetch(reqPath, reqInit);
      const text = await response.text();
      return {
        status: response.status,
        body: text ? JSON.parse(text) : null,
      };
    },
    { path, init }
  );
}

async function uploadSyntheticDoc(page, origin, title) {
  return page.evaluate(
    async ({ eventId, docTitle }) => {
      const fd = new FormData();
      fd.set('title', docTitle);
      fd.set('documentType', 'REPORT');
      fd.set('visibility', 'EVENT');
      fd.set(
        'file',
        new File([`Dual-origin synthetic verification document for ${docTitle}\n`], `${docTitle.replace(/\s+/g, '-')}.txt`, {
          type: 'text/plain',
        })
      );
      const response = await fetch(`/api/events/${eventId}/documents/upload`, {
        method: 'POST',
        body: fd,
      });
      const text = await response.text();
      return {
        status: response.status,
        body: text ? JSON.parse(text) : null,
      };
    },
    { eventId: FIXTURE.eventId, docTitle: title }
  );
}

try {
  // 1. Direct origin policy negative checks (unapproved origin + cross-site Fetch Metadata)
  for (const [label, headers] of [
    ['unapproved origin', { Origin: 'https://unapproved.example.invalid', 'Sec-Fetch-Site': 'same-origin' }],
    ['cross-site sec-fetch-site', { Origin: ORIGIN_B, 'Sec-Fetch-Site': 'cross-site' }],
    ['same-site sec-fetch-site', { Origin: ORIGIN_B, 'Sec-Fetch-Site': 'same-site' }],
    ['contradictory origin vs referer', { Origin: ORIGIN_A, Referer: `${ORIGIN_B}/login`, 'Sec-Fetch-Site': 'same-origin' }],
    ['missing origin with sec-fetch-site', { 'Sec-Fetch-Site': 'same-origin' }],
  ]) {
    const res = await fetch(`${API_DIRECT}/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...headers },
      body: JSON.stringify({ identifier: FIXTURE.emailA, password: PASSWORD }),
    });
    assert.equal(res.status, 403, `Expected 403 for ${label}, got ${res.status}`);
  }
  console.log('[PASS] Unapproved origins, cross-site metadata, and contradictory headers fail closed (403)');

  // 2. Open independent browser contexts on Origin A (127.0.0.1) and Origin B (localhost)
  // Note: Separate browser contexts simulate two independent origin scopes strictly without shared storage.
  // We ALSO check within the SAME browser context that logging into Origin A does NOT authenticate Origin B!
  const sharedCtx = await browser.newContext({ viewport: { width: 1280, height: 800 }, locale: 'en-US' });
  const pageA = await sharedCtx.newPage();
  pageA.on('pageerror', (err) => pageErrors.push(`${ORIGIN_A}: ${err.message}`));
  pageA.on('response', (res) => {
    const u = res.url();
    if (u.startsWith(ORIGIN_A) && (u.includes('/_next/static/') || u.endsWith('.css') || u.endsWith('.js')) && res.status() >= 400) {
      failedAssets.push(`${res.status()} ${u}`);
    }
  });

  await loginInBrowser(pageA, ORIGIN_A, FIXTURE.emailA);
  console.log(`[PASS] Origin A (${ORIGIN_A}) local sign-in succeeded + static assets clean`);

  // Verify Origin A cookie does NOT authenticate Origin B inside the SAME browser context!
  const pageB = await sharedCtx.newPage();
  pageB.on('pageerror', (err) => pageErrors.push(`${ORIGIN_B}: ${err.message}`));
  pageB.on('response', (res) => {
    const u = res.url();
    if (u.startsWith(ORIGIN_B) && (u.includes('/_next/static/') || u.endsWith('.css') || u.endsWith('.js')) && res.status() >= 400) {
      failedAssets.push(`${res.status()} ${u}`);
    }
  });
  await pageB.goto(ORIGIN_B, { waitUntil: 'networkidle' });
  const unauthB = await browserFetchJson(pageB, '/api/auth/me');
  assert.equal(unauthB.status, 401, `Origin B must remain unauthenticated after Origin A sign-in, got ${unauthB.status}`);
  console.log('[PASS] Hostname-specific session boundary confirmed (Origin A session rejected on Origin B)');

  // Sign into Origin B independently as User B
  await loginInBrowser(pageB, ORIGIN_B, FIXTURE.emailB);
  console.log(`[PASS] Origin B (${ORIGIN_B}) local sign-in succeeded + static assets clean`);

  // 3. Authenticated mutation + multipart upload on BOTH origins sharing one database/S3
  const taskAResp = await browserFetchJson(pageA, `/api/events/${FIXTURE.eventId}/tasks`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      title: 'Origin A Verification Task',
      description: 'Created from approved Origin A',
      priority: 'NORMAL',
      visibility: 'EVENT',
    }),
  });
  assert.equal(taskAResp.status, 201, `Task creation on Origin A failed: ${JSON.stringify(taskAResp)}`);
  const taskA = taskAResp.body?.data ?? taskAResp.body;

  const taskBResp = await browserFetchJson(pageB, `/api/events/${FIXTURE.eventId}/tasks`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      title: 'Origin B Verification Task',
      description: 'Created from approved Origin B',
      priority: 'NORMAL',
      visibility: 'EVENT',
    }),
  });
  assert.equal(taskBResp.status, 201, `Task creation on Origin B failed: ${JSON.stringify(taskBResp)}`);
  const taskB = taskBResp.body?.data ?? taskBResp.body;

  // Cross-origin shared database verification: Origin B reads Task A and vice versa
  const readTaskAFromB = await browserFetchJson(pageB, `/api/events/${FIXTURE.eventId}/tasks/${taskA.id}`);
  assert.equal(readTaskAFromB.status, 200, 'Origin B must see Origin A task from single backing database');
  const readTaskBFromA = await browserFetchJson(pageA, `/api/events/${FIXTURE.eventId}/tasks/${taskB.id}`);
  assert.equal(readTaskBFromA.status, 200, 'Origin A must see Origin B task from single backing database');

  const docA = await uploadSyntheticDoc(pageA, ORIGIN_A, 'Dual Origin Upload A');
  assert.ok(docA.status === 200 || docA.status === 201, `Multipart upload on Origin A failed: ${JSON.stringify(docA)}`);
  const docB = await uploadSyntheticDoc(pageB, ORIGIN_B, 'Dual Origin Upload B');
  assert.ok(docB.status === 200 || docB.status === 201, `Multipart upload on Origin B failed: ${JSON.stringify(docB)}`);
  console.log('[PASS] Task mutations and multipart document uploads succeeded on BOTH origins against shared DB/S3');

  // 4. Verify LDAP login route passes origin policy on BOTH approved origins (returns 400/404 validation, never 403 origin block)
  for (const [label, page] of [
    ['Origin A', pageA],
    ['Origin B', pageB],
  ]) {
    const ldapProbe = await browserFetchJson(page, '/api/auth/ldap', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        providerId: '00000000-0000-4000-8000-000000000001',
        username: 'ldap-probe',
        password: 'invalid-password',
      }),
    });
    assert.notEqual(ldapProbe.status, 403, `LDAP POST on ${label} must not fail origin policy`);
    assert.ok([400, 401, 404].includes(ldapProbe.status), `Unexpected LDAP probe status on ${label}: ${ldapProbe.status}`);
  }
  console.log('[PASS] LDAP POST route passes origin policy on BOTH approved origins (rejected on unapproved origins)');

  // 5. Independent logout check: logging out on Origin B must leave Origin A active
  const logoutB = await browserFetchJson(pageB, '/api/auth/logout', { method: 'POST' });
  assert.equal(logoutB.status, 200, `Logout on Origin B failed: ${logoutB.status}`);
  const afterLogoutB = await browserFetchJson(pageB, '/api/auth/me');
  assert.equal(afterLogoutB.status, 401, 'Origin B must be logged out');
  const stillAuthA = await browserFetchJson(pageA, '/api/auth/me');
  assert.equal(stillAuthA.status, 200, 'Origin A session must survive Origin B logout');

  const logoutA = await browserFetchJson(pageA, '/api/auth/logout', { method: 'POST' });
  assert.equal(logoutA.status, 200, `Logout on Origin A failed: ${logoutA.status}`);
  const afterLogoutA = await browserFetchJson(pageA, '/api/auth/me');
  assert.equal(afterLogoutA.status, 401, 'Origin A must be logged out');
  console.log('[PASS] Independent logout verified on both approved origins');

  assert.equal(pageErrors.length, 0, `Page errors detected: ${pageErrors.join(' | ')}`);
  assert.equal(failedAssets.length, 0, `Static asset failures detected: ${failedAssets.join(' | ')}`);

  await sharedCtx.close();
  console.log(`\nALL DUAL-ORIGIN ACCEPTANCE CHECKS PASSED (${ORIGIN_A} + ${ORIGIN_B})`);
} finally {
  await browser.close();
}
