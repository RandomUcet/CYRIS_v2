import assert from 'node:assert/strict';

export async function checkCombinedEvidencePrint(browser, base) {
  const event = 'ad577a03-3fe0-47ac-9276-3af97f662f21';
  const user = 'ad577a03-3fe0-47ac-9276-3af97f662f22';
  const id = 'ad577a03-3fe0-47ac-9276-3af97f662f23';
  const analysisId = 'ad577a03-3fe0-47ac-9276-3af97f662f24';
  const caseId = 'ad577a03-3fe0-47ac-9276-3af97f662f25';
  const now = new Date().toISOString();
  const operation = { id: event, name: 'Ukázková operace', status: 'ACTIVE', startsAt: now, endsAt: null, timezone: 'Europe/Prague' };
  const path = '/events/' + event + '/evidence/' + id;
  const evidence = { id, eventId: event, title: 'Testovací inventární položka', evidenceNumber: 'EVD-443', status: 'REGISTERED', evidenceType: 'DOCUMENT', createdAt: now, updatedAt: now, currentHolderName: 'Testovací držitel' };
  const labPath = '/events/' + event + '/lab/' + analysisId;
  const report = { requestedAt: now, approvedAt: now, createdAt: now, updatedAt: now, evidenceItems: [], actions: {}, id: analysisId, eventId: event, analysisNumber: 'LAB-448', evidenceIds: [id], analysisType: 'Testovací analýza', status: 'APPROVED', reportAvailable: true, conclusion: 'Schválený závěr testovací žádanky' };
  const context = await browser.newContext({ serviceWorkers: 'block', locale: 'cs-CZ', viewport: { width: 390, height: 844 } });
  try {
    await context.addCookies([{ name: 'cyris_session', value: 'fixture-only', url: base }]);
    const page = await context.newPage();
    page.setDefaultTimeout(12000);
    const errors = [];
    let caseAvailable = false;
    const writes = [];
    let printReads = 0;
    let printReady = false;
    page.on('pageerror', err => errors.push(err.message));
    await context.route(base + '/api/**', route => {
      const url = new URL(route.request().url());
      if (url.pathname === '/api/events/' + event + '/evidence' && route.request().method() === 'POST') {
        writes.push(route.request().postDataJSON());
        return route.fulfill({ status: 201, json: evidence });
      }
      if (route.request().method() !== 'GET') {
        errors.push('Unexpected request in the synthetic evidence fixture');
        return route.abort();
      }
      if (url.pathname === '/api/auth/me') return route.fulfill({ json: { user: { id: user, email: 'isolated@example.invalid', displayName: 'Fixture participant' }, memberships: [{ eventId: event, status: 'ACTIVE', permissions: ['evidence.read', 'evidence.create', 'case.read', 'lab.read'], roleNames: [], unitIds: [] }], platformPermissions: [] } });
      if (url.pathname === '/api/events') return route.fulfill({ json: [operation] });
      if (url.pathname === '/api/preferences/me') return route.fulfill({ json: { locale: 'cs', timezone: 'Europe/Prague' } });
      if (url.pathname === '/api/events/' + event + '/evidence') return route.fulfill({ json: [] });
      if (url.pathname === '/api/events/' + event + '/cases') return caseAvailable ? route.fulfill({ json: [{ id: caseId, eventId: event, caseNumber: 'CS-41', title: 'Testovací spis' }] }) : route.fulfill({ status: 503, json: { message: 'Temporary outage' } });
      if (url.pathname === '/api' + path) return route.fulfill({ json: { evidence, custodyHistory: [], relationships: [] } });
      if (url.pathname === '/api/events/' + event + '/lab') {
        assert.equal(url.searchParams.get('evidenceId'), id);
        return route.fulfill({ json: [report] });
      }
      if (url.pathname === '/api' + labPath) {
        ++printReads;
        if (!printReady) return route.fulfill({ status: 503, json: { message: 'Synthetic temporary outage' } });
        return route.fulfill({ json: report });
      }
      if (url.pathname.endsWith('/operational-holds/current')) return route.fulfill({ json: { eventId: event, generatedAt: now, holds: [] } });
      return route.fulfill({ status: 404, json: { message: 'Not mocked' } });
    });
    await page.goto(base + '/events/' + event + '/evidence?caseId=' + caseId, { timeout: 55000, waitUntil: 'domcontentloaded' });
    const registration = page.getByRole('dialog', { name: 'Zaregistrovat důkaz', exact: true });
    const title = registration.getByRole('textbox', { name: 'Název důkazu *', exact: true });
    const register = registration.getByRole('button', { name: 'Zaregistrovat důkaz', exact: true });
    await title.fill(evidence.title);
    for (const control of await registration.locator('select[id^="collection-"]').all()) await control.selectOption('DONE');
    await registration.getByText('Případy se nepodařilo načíst.', { exact: true }).waitFor();
    assert(await register.isDisabled());
    assert.equal(writes.length, 0);
    caseAvailable = true;
    await registration.getByRole('button', { name: 'Načíst případy znovu', exact: true }).click();
    await registration.getByRole('option', { name: 'CS-41 · Testovací spis', exact: true }).waitFor({ state: 'attached' });
    assert.equal(await title.inputValue(), evidence.title);
    await register.scrollIntoViewIfNeeded();
    await register.click();
    await page.waitForURL(base + path);
    assert.equal(writes.length, 1);
    assert.equal(writes[0].caseId, caseId);
    const sections = page.getByRole('group', { name: 'Části záznamu' });
    const lab = sections.getByRole('button', { name: 'Laboratorní rozbory' });
    await lab.click();
    const result = page.getByText(report.conclusion);
    await result.waitFor();
    assert.equal(await lab.getAttribute('aria-pressed'), 'true');
    await lab.scrollIntoViewIfNeeded();
    assert.equal(await page.getByRole('link', { name: 'Protokol / tisk' }).getAttribute('href'), '/events/' + event + '/lab/' + analysisId + '/print');
    const [preview] = await Promise.all([
      page.waitForEvent('popup'),
      page.getByRole('link', { name: 'Protokol / tisk' }).click(),
    ]);
    preview.setDefaultTimeout(20000);
    preview.on('pageerror', err => errors.push(err.message));
    const retry = preview.getByRole('button', { name: 'Zkusit znovu', exact: true });
    await preview.setViewportSize({width:390,height:844});
    await retry.waitFor();
    assert.equal(new URL(preview.url()).pathname, labPath + '/print');
    const initialReads = printReads;
    printReady = true;
    await retry.click();
    await preview.getByRole('heading', { name: 'Laboratorní protokol', exact: true }).waitFor();
    await preview.getByText(report.conclusion, { exact: true }).waitFor();
    assert.equal(printReads, initialReads + 1);
    assert.equal(page.url(), base + path + '?tab=lab');
    const back = preview.getByRole('button', { name: 'Zavřít náhled', exact: true });
    await Promise.all([preview.waitForEvent('close'), back.click()]);
    assert(await result.isVisible());
    assert.equal(writes.length, 1);
    assert.deepEqual(errors, []);
    console.log('Combined path passed at 390 px: evidence > approved report > print popup > retry > close > original evidence tab.');
  } finally { await context.close(); }
}
