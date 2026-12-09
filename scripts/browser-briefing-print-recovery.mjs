import assert from 'node:assert/strict';

export async function checkBriefingPrintRecovery(browser, base) {
  const eventId = '9c04273b-2f35-4478-8617-db2061ab60b1';
  const user = '9c04273b-2f35-4478-8617-db2061ab60b2';
  const now = new Date().toISOString();
  const operation = { id: eventId, name: 'Isolated briefing fixture', status: 'ACTIVE', startsAt: now, endsAt: null, timezone: 'Europe/Prague' };
  const path = '/events/' + eventId + '/briefings';
  const briefing = { deliveryId: '9c04273b-2f35-4478-8617-db2061ab60b3', eventId, injectNumber: 'BR-067', title: 'Připomenutí organizační porady', content: 'Testovací připomenutí bez provozních dat.', locale: 'cs', deliveredAt: now, readAt: null, acknowledgedAt: null, requiresAcknowledgement: true, disclosedResources: [] };
  const context = await browser.newContext({ serviceWorkers: 'block', locale: 'cs-CZ', viewport: { width: 390, height: 844 } });
  try {
    await context.addCookies([{ name: 'cyris_session', value: 'fixture-only', url: base }]);
    const page = await context.newPage(), errors = [];
    let mode = 'temporary', reads = 0;
    page.setDefaultTimeout(12000);
    page.on('pageerror', err => errors.push(err.message));
    await context.route(base + '/api/**', route => {
      const url = new URL(route.request().url());
      if (route.request().method() !== 'GET') {
        errors.push('Unexpected request in the synthetic print fixture');
        return route.abort();
      }
      if (url.pathname === '/api/auth/me') return route.fulfill({ json: { user: { id: user, email: 'isolated@example.invalid', displayName: 'Fixture participant' }, memberships: [{ eventId, status: 'ACTIVE', permissions: ['scenario.briefings.read'], roleNames: [], unitIds: [] }], platformPermissions: [] } });
      if (url.pathname === '/api/events') return route.fulfill({ json: [operation] });
      if (url.pathname === '/api/preferences/me') return route.fulfill({ json: { locale: 'cs', timezone: 'Europe/Prague' } });
      if (url.pathname === '/api' + path) {
        ++reads;
        if (mode === 'temporary' || mode === 'denied') return route.fulfill({ status: mode === 'denied' ? 403 : 503, json: { message: 'Fixture internal diagnostics' } });
        if (mode === 'malformed') return route.fulfill({ json: { unexpected: true } });
        return route.fulfill({ json: { newBriefings: [briefing], earlierBriefings: mode === 'foreign' ? [{ ...briefing, eventId: user, title: 'Jiná operace' }] : [], unreadCount: 1, pendingAcknowledgementCount: 1 } });
      }
      return route.fulfill({ status: 404, json: { message: 'Not mocked' } });
    });
    const target = base + path + '/print';
    await page.goto(target, { timeout: 55000, waitUntil: 'domcontentloaded' });
    const retry = page.getByRole('button', { name: 'Zkusit znovu', exact: true });
    const print = page.getByRole('button', { name: 'Tisknout / uložit jako PDF', exact: true });
    const title = page.getByText(briefing.title, { exact: true });
    await retry.waitFor();
    assert.equal(await print.count(), 0);
    assert.equal(await page.getByText('Fixture internal diagnostics', { exact: false }).count(), 0);
    assert.equal(await page.getByRole('link', { name: 'Zpět na briefingy' }).getAttribute('href'), path);
    const before = reads;
    mode = 'good';
    await retry.click();
    await title.waitFor();
    assert.equal(reads, before + 1);
    assert.equal(page.url(), target);
    assert(await print.isVisible());
    await page.emulateMedia({ media: 'print' });
    assert.equal(await print.isVisible(), false);
    assert(await title.isVisible());
    await page.emulateMedia({ media: 'screen' });
    for (mode of ['denied', 'foreign', 'malformed']) {
      await page.reload({ waitUntil: 'domcontentloaded' });
      await page.getByRole('alert').filter({ hasText: 'Tiskový náhled briefingů není dostupný.' }).waitFor();
      assert.equal(await print.count(), 0);
      assert.equal(await retry.count(), 0);
      assert.equal(await title.count(), 0);
      assert.equal(await page.getByText('Jiná operace', { exact: true }).count(), 0);
      assert.equal(await page.getByText('Fixture internal diagnostics', { exact: false }).count(), 0);
    }
    assert.deepEqual(errors, []);
    console.log('Briefing print recovery passed: 503 retry; participant-only print; no briefings on denial or invalid scope.');
  } finally { await context.close(); }
}
