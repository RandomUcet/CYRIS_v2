import assert from 'node:assert/strict';

export async function checkEvidenceReportTabs(browser, base) {
  const event = 'ad577a03-3fe0-47ac-9276-3af97f662f21';
  const user = 'ad577a03-3fe0-47ac-9276-3af97f662f22';
  const id = 'ad577a03-3fe0-47ac-9276-3af97f662f23';
  const analysisId = 'ad577a03-3fe0-47ac-9276-3af97f662f24';
  const now = new Date().toISOString();
  const operation = { id: event, name: 'Isolated evidence fixture', status: 'ACTIVE', startsAt: now, endsAt: null, timezone: 'Europe/Prague' };
  const path = '/events/' + event + '/evidence/' + id;
  const securedAt = '2026-12-10T02:23:00.000Z';
  const evidence = { id, eventId: event, title: 'Testovací inventární položka', evidenceNumber: 'EVD-443', status: 'REGISTERED', evidenceType: 'DOCUMENT', createdAt: now, updatedAt: now, currentHolderName: 'Fixture custody' };
  const report = { id: analysisId, eventId: event, analysisNumber: 'LAB-448', evidenceIds: [id], analysisType: 'Fixture analysis', status: 'APPROVED', reportAvailable: true, conclusion: 'Schválený závěr testovací žádanky' };
  const context = await browser.newContext({ serviceWorkers: 'block', locale: 'cs-CZ', viewport: { width: 390, height: 844 } });
  try {
    await context.addCookies([{ name: 'cyris_session', value: 'fixture-only', url: base }]);
    const page = await context.newPage();
    page.setDefaultTimeout(12000);
    const errors = [];
    let mayReadLab = true;
    let mayReadForensics = false;
    let evidenceSecuredAt = securedAt;
    let locale = 'cs';
    let labReads = 0;
    let forensicReads = 0;
    page.on('pageerror', err => errors.push(err.message));
    await page.route(base + '/api/**', route => {
      const url = new URL(route.request().url());
      if (route.request().method() !== 'GET') {
        errors.push('Unexpected request in the synthetic evidence fixture');
        return route.abort();
      }
      if (url.pathname === '/api/auth/me') return route.fulfill({ json: { user: { id: user, email: 'isolated@example.invalid', displayName: 'Fixture participant' }, memberships: [{ eventId: event, status: 'ACTIVE', permissions: ['evidence.read', ...(mayReadLab ? ['lab.read'] : []), ...(mayReadForensics ? ['forensics.read'] : [])], roleNames: [], unitIds: [] }], platformPermissions: [] } });
      if (url.pathname === '/api/events') return route.fulfill({ json: [operation] });
      if (url.pathname === '/api/preferences/me') return route.fulfill({ json: { locale, timezone: 'Europe/Prague' } });
      if (url.pathname === '/api' + path) return route.fulfill({ json: { ...evidence, securedAt: evidenceSecuredAt, custodyHistory: [], relationships: [] } });
      if (url.pathname === '/api/events/' + event + '/lab') {
        ++labReads;
        assert.equal(url.searchParams.get('evidenceId'), id);
        return route.fulfill({ json: [report] });
      }
      if (url.pathname === '/api/events/' + event + '/forensics') ++forensicReads;
      if (url.pathname.endsWith('/operational-holds/current')) return route.fulfill({ json: { eventId: event, generatedAt: now, holds: [] } });
      return route.fulfill({ status: 404, json: { message: 'Not mocked' } });
    });
    const direct = base + path + '?from=fixture&tab=lab';
    await page.goto(direct, { timeout: 55000, waitUntil: 'domcontentloaded' });
    const sections = page.getByRole('group', { name: 'Části záznamu' });
    const lab = sections.getByRole('button', { name: 'Laboratorní rozbory' });
    const overview = sections.getByRole('button', { name: 'Přehled', exact: true });
    const result = page.getByText(report.conclusion);
    await result.waitFor();
    assert.equal(await lab.getAttribute('aria-pressed'), 'true');
    assert.equal(await page.getByRole('link', { name: 'Protokol / tisk' }).getAttribute('href'), '/events/' + event + '/lab/' + analysisId + '/print');
    await overview.click();
    await result.waitFor({ state: 'hidden' });
    assert.equal(new URL(page.url()).search, '?from=fixture');
    await page.goBack();
    await result.waitFor();
    await page.goForward();
    await result.waitFor({ state: 'hidden' });
    await lab.click();
    await result.waitFor();
    assert.equal(page.url(), direct);
    const readsBeforeDenial = labReads;
    mayReadLab = false;
    await page.reload({ waitUntil: 'domcontentloaded' });
    await overview.waitFor();
    assert.equal(await overview.getAttribute('aria-pressed'), 'true');
    assert.equal(await lab.count(), 0);
    assert.equal(await result.count(), 0);
    assert.equal(labReads, readsBeforeDenial, 'Restricted tab must not load reports');
    await page.goto(base + path + '?tab=forensics', { waitUntil: 'domcontentloaded' });
    await overview.waitFor();
    assert.equal(await overview.getAttribute('aria-pressed'), 'true');
    assert.equal(forensicReads, 0);
    await page.goto(base + path + '?tab=unknown', { waitUntil: 'domcontentloaded' });
    await overview.waitFor();
    assert.equal(await overview.getAttribute('aria-pressed'), 'true');
    mayReadLab = true;
    mayReadForensics = true;
    for (const [language, name, labels] of [
      ['cs', 'Části záznamu', ['Přehled', 'Řetězec předání 0', 'Časová osa 0', 'Vazby 0', 'Digitální forenzní analýzy', 'Laboratorní rozbory']],
      ['en', 'Record sections', ['Overview', 'Chain of Custody 0', 'Timeline 0', 'Relations 0', 'Digital forensic requests', 'Lab requests']],
      ['de', 'Abschnitte des Eintrags', ['Übersicht', 'Beweismittelkette 0', 'Zeitleiste 0', 'Verknüpfungen 0', 'Digitale Forensik', 'Laboranalysen']],
      ['pl', 'Sekcje rekordu', ['Przegląd', 'Łańcuch przekazania 0', 'Oś czasu 0', 'Powiązania 0', 'Analizy informatyki śledczej', 'Analizy laboratoryjne']],
    ]) {
      locale = language;
      await page.goto(direct, { waitUntil: 'domcontentloaded' });
      await result.waitFor();
      const translated = page.getByRole('group', { name, exact: true });
      const expected = [...labels];
      // The timeline can include a registration event. Verify its label independently from the count.
      expected[2] = expected[2].replace(/ 0$/, '');
      for (const [index, label] of expected.entries()) {
        const button = index === 2 ? translated.getByRole('button', { name: new RegExp('^' + label + ' [0-9]+$') }) : translated.getByRole('button', { name: label, exact: true });
        await button.waitFor();
        assert.equal(await button.getAttribute('aria-pressed'), String(index === 5));
      }
      assert.equal(await translated.getByRole('button').count(), labels.length);
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
      assert.equal(page.url(), direct);
    }
    assert.equal(forensicReads, 0, 'Showing a translated tab must not fetch it');

    locale = 'cs';
    await page.goto(direct, { waitUntil: 'domcontentloaded' });
    const header = page.locator('.record-header');
    await header.getByText('Dokument', { exact: true }).waitFor();
    await header.getByRole('button', { name: 'Podrobnosti záznamu', exact: true }).click();
    const inspector = page.getByRole('complementary', { name: 'Podrobnosti důkazu' });
    await inspector.getByText('Dokument', { exact: true }).waitFor();
    assert.equal(await inspector.locator('time').getAttribute('datetime'), securedAt);
    await page.keyboard.press('Escape');
    await inspector.waitFor({ state: 'hidden' });
    const openLabel = header.getByRole('button', { name: 'Vytisknout štítek důkazu', exact: true });
    const sticker = page.getByRole('dialog', { name: 'Identifikační štítek důkazu' });
    await openLabel.click();
    await sticker.getByText('Typ: Dokument', { exact: true }).waitFor();
    assert.equal(await sticker.locator('[class~="evidence-label-box"] time').getAttribute('datetime'), securedAt);
    assert.equal(await sticker.getByText('ID:', { exact: true }).count(), 0);
    evidenceSecuredAt = null;
    await page.reload({ waitUntil: 'domcontentloaded' });
    await openLabel.click();
    await sticker.getByText('Typ: Dokument', { exact: true }).waitFor();
    assert.equal(await sticker.locator('[class~="evidence-label-box"] time').count(), 0, 'Registration time is not a fallback for an unsecured item');
    assert.deepEqual(errors, []);
    console.log('Evidence browser check passed: navigable lab deep link and print target, scoped fallback, history at 390 px.');
  } finally { await context.close(); }
}
