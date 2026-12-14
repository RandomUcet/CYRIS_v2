import assert from 'node:assert/strict';

export async function checkLabPrintRetry(browser, base) {
  const event = 'ad577a03-3fe0-47ac-9276-3af97f662f31';
  const user = 'ad577a03-3fe0-47ac-9276-3af97f662f32';
  const id = 'ad577a03-3fe0-47ac-9276-3af97f662f33';
  const now = new Date().toISOString();
  const operation = { id: event, name: 'Isolated print fixture', status: 'ACTIVE', startsAt: now, endsAt: null, timezone: 'Europe/Prague' };
  const path = '/events/' + event + '/lab/' + id;
  const report = { id, eventId: event, analysisNumber: 'LAB-067', analysisType: 'Testovací srovnání vzorků', status: 'APPROVED', requestedAt: now, approvedAt: now, evidenceItems: [], reportAvailable: true, conclusion: 'Závěr schváleného testovacího protokolu' };
  const context = await browser.newContext({ serviceWorkers: 'block', locale: 'cs-CZ', viewport: { width: 390, height: 844 } });
  try {
    await context.addCookies([{ name: 'cyris_session', value: 'fixture-only', url: base }]);
    const page = await context.newPage();
    page.setDefaultTimeout(12000);
    let responseMode = 'temporary';
    let reads = 0;
    const errors = [];
    page.on('pageerror', err => errors.push(err.message));
    await page.route(base + '/api/**', route => {
      const url = new URL(route.request().url());
      if (route.request().method() !== 'GET') {
        errors.push('Unexpected request in the synthetic print fixture');
        return route.abort();
      }
      if (url.pathname === '/api/auth/me') return route.fulfill({ json: { user: { id: user, email: 'isolated@example.invalid', displayName: 'Fixture participant' }, memberships: [{ eventId: event, status: 'ACTIVE', permissions: ['lab.read'], roleNames: [], unitIds: [] }], platformPermissions: [] } });
      if (url.pathname === '/api/events') return route.fulfill({ json: [operation] });
      if (url.pathname === '/api/preferences/me') return route.fulfill({ json: { locale: 'cs', timezone: 'Europe/Prague' } });
      if (url.pathname === '/api' + path) {
        ++reads;
        if (responseMode === 'temporary') return route.fulfill({ status: 503, json: { message: 'Fixture internal diagnostics' } });
        if (responseMode === 'denied') return route.fulfill({ status: 403, json: { message: 'Fixture internal diagnostics' } });
        if (responseMode === 'draft') return route.fulfill({ json: { ...report, status: 'COMPLETED', reportAvailable: false } });
        if (responseMode === 'foreign') return route.fulfill({ json: { ...report, eventId: user } });
        return route.fulfill({ json: report });
      }
      return route.fulfill({ status: 404, json: { message: 'Not mocked' } });
    });
    const target = base + path + '/print';
    await page.goto(target, { timeout: 55000, waitUntil: 'domcontentloaded' });
    const retry = page.getByRole('button', { name: 'Zkusit znovu', exact: true });
    const conclusion = page.getByText(report.conclusion, { exact: true });
    const print = page.getByRole('button', { name: 'Tisknout / uložit jako PDF', exact: true });
    await retry.waitFor();
    assert.equal(await page.getByText('Fixture internal diagnostics', { exact: true }).count(), 0);
    assert.equal(await print.count(), 0);
    assert.equal(await page.getByRole('link', { name: 'Zpět na žádanku' }).getAttribute('href'), path);
    const readsBeforeRetry = reads;
    responseMode = 'approved';
    await retry.click();
    await conclusion.waitFor();
    assert.equal(reads, readsBeforeRetry + 1);
    assert.equal(page.url(), target);
    assert(await print.isVisible());
    await page.emulateMedia({ media: 'print' });
    assert.equal(await print.isVisible(), false, 'Print preview omits the on-screen controls');
    assert(await conclusion.isVisible());
    await page.emulateMedia({ media: 'screen' });
    for (const [mode, message] of [
      ['denied', 'Laboratorní protokol není dostupný.'],
      ['draft', 'Protokol zatím nebyl schválen.'],
      ['foreign', 'Laboratorní protokol není dostupný.'],
    ]) {
      responseMode = mode;
      await page.reload({ waitUntil: 'domcontentloaded' });
      await page.getByText(message, { exact: true }).waitFor();
      assert.equal(await retry.count(), 0);
      assert.equal(await conclusion.count(), 0);
      assert.equal(await print.count(), 0);
    }
    assert.deepEqual(errors, []);
    console.log('Lab print browser check passed: transient retry, approved print view, no report on denial, draft or different event.');
  } finally { await context.close(); }
}
