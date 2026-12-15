import assert from 'node:assert/strict';

export async function checkDocumentDetailRetry(browser, base, width = 390) {
  const event = '0edc0b10-2a56-45a1-8678-7d93c1e3be31';
  const user = '0edc0b10-2a56-45a1-8678-7d93c1e3be32';
  const now = new Date().toISOString();
  const operation = { id: event, name: 'Isolated document fixture', status: 'ACTIVE', startsAt: now, endsAt: null, timezone: 'Europe/Prague' };
  const makeDocument = (key, title) => ({
    id: '0edc0b10-2a56-45a1-8678-7d93c1e3be' + key, eventId: event,
    documentNumber: 'DOC-' + key, title, originalFilename: 'fixture.pdf', documentType: 'REPORT',
    status: 'FINAL', visibility: 'EVENT', byteSize: 1024, sha256: '0'.repeat(64),
    textExtractionStatus: 'NO_TEXT', createdAt: now, versions: [],
  });
  const a = makeDocument('34', 'Testovací zpráva');
  const b = makeDocument('35', 'Druhý dokument');
  const uploaded = makeDocument('36', 'Nový podklad mimo filtr');
  const path = '/api/events/' + event + '/documents';
  const context = await browser.newContext({ serviceWorkers: 'block', locale: 'cs-CZ', viewport: { width, height: 844 } });
  try {
    await context.addCookies([{ name: 'cyris_session', value: 'fixture-only', url: base }]);
    const page = await context.newPage();
    page.setDefaultTimeout(12000);
    const errors = [];
    let listReads = 0, detailReads = 0;
    let listStatus = 200, uploadedReads = 0;
    const uploads = [];
    page.on('pageerror', err => errors.push(err.message));
    await page.route(base + '/api/**', async route => {
      const url = new URL(route.request().url());
      if (route.request().method() === 'POST' && url.pathname === path + '/upload') {
        uploads.push(route.request().postDataJSON());
        return route.fulfill({ status: 201, json: uploaded });
      }
      if (route.request().method() !== 'GET') {
        errors.push('Unexpected request in the synthetic document fixture');
        return route.abort();
      }
      if (url.pathname === '/api/auth/me') return route.fulfill({ json: { user: { id: user, email: 'isolated@example.invalid', displayName: 'Fixture participant' }, memberships: [{ eventId: event, status: 'ACTIVE', permissions: ['document.read', 'document.create'], roleNames: [], unitIds: [] }], platformPermissions: [] } });
      if (url.pathname === '/api/events') return route.fulfill({ json: [operation] });
      if (url.pathname === '/api/preferences/me') return route.fulfill({ json: { locale: 'cs', timezone: 'Europe/Prague' } });
      if (url.pathname === '/api/notifications') return route.fulfill({ json: { unreadCount: 0, newItems: [], earlierItems: [] } });
      if (url.pathname === '/api/events/' + event + '/operational-holds/current') return route.fulfill({ json: { eventId: event, generatedAt: now, holds: [] } });
      if (url.pathname === path) {
        listReads++;
        if (listStatus !== 200) return route.fulfill({status: listStatus, json: {message: 'Zkušební seznam není dostupný.'}});
        const items = url.searchParams.get('q') ? [b] : [a, b];
        return route.fulfill({ json: { items, total: items.length, page: 1, limit: 20 } });
      }
      if (url.pathname === path + '/' + a.id) {
        detailReads++;
        if (detailReads === 1) return route.fulfill({ status: 503, json: { message: 'Synthetic temporary failure' } });
        return route.fulfill({ json: a });
      }
      if (url.pathname === path + '/' + uploaded.id) {
        if (++uploadedReads === 1) return route.fulfill({ status: 503, json: { message: 'Fixture detail outage' } });
        return route.fulfill({ json: uploaded });
      }
      if (url.pathname === path + '/' + b.id) {
        return route.fulfill({ status: 403, json: { message: 'Synthetic denial' } });
      }
      return route.fulfill({ status: 404, json: { message: 'Not mocked' } });
    });
    await page.goto(base + '/events/' + event + '/documents', { timeout: 55000, waitUntil: 'domcontentloaded' });
    const first = page.getByText(a.title, { exact: true });
    const second = page.getByText(b.title, { exact: true });
    const notice = page.getByRole('alert').getByText('Detail dokumentu není dostupný.', { exact: true });
    const retry = page.getByRole('button', { name: 'Zkusit znovu', exact: true });
    const firstRow=page.getByRole('row').filter({hasText:a.title});
    await firstRow.press('Enter');
    await notice.waitFor();
    assert(await retry.evaluate(el=>el===document.activeElement));
    assert(await first.isVisible());
    assert(await second.isVisible());
    assert(await page.getByText('Odpovídající dokumenty: 2', { exact: true }).isVisible());
    const beforeRetry = listReads;
    await retry.press('Enter');
    const detail = page.getByRole('dialog', { name: a.title, exact: true });
    await detail.waitFor();
    assert.equal(detailReads, 2);
    assert.equal(listReads, beforeRetry);
    await page.keyboard.press('Escape');
    await detail.waitFor({state:'hidden'});
    assert(await firstRow.evaluate(el=>el===document.activeElement));
    await second.click();
    await notice.waitFor();
    assert.equal(await retry.count(), 0);
    assert(await first.isVisible());
    assert(await second.isVisible());
    assert.equal(await page.getByRole('dialog').count(), 0);
    listStatus = 503;
    const refresh = page.getByRole('button', {name: 'Obnovit', exact: true});
    await refresh.click();
    const stale = page.getByRole('alert').getByText(/Zobrazeny jsou dokumenty z posledního úspěšného načtení/);
    await stale.waitFor();
    assert.equal(await first.isVisible(), true);
    assert.equal(await second.isVisible(), true);
    await first.click();
    assert.equal(await page.getByRole('dialog').count(), 0);
    assert.equal(detailReads, 2);
    const search = page.getByRole('searchbox');
    await search.fill('druhy');
    await search.press('Enter');
    await page.getByRole('alert').getByText('Zkušební seznam není dostupný.').waitFor();
    assert.equal(await stale.count(), 0);
    assert.equal(await first.count(), 0);
    assert.equal(await second.count(), 0);
    listStatus = 200;
    await refresh.click();
    await second.waitFor();
    assert.equal(await first.count(), 0);
    listStatus = 403;
    await refresh.click();
    await page.getByRole('alert').getByText('Zkušební seznam není dostupný.').waitFor();
    assert.equal(await second.count(), 0);
    listStatus = 503;
    await refresh.click();
    await page.getByRole('alert').getByText('Zkušební seznam není dostupný.').waitFor();
    assert.equal(await second.count(), 0);
    listStatus = 200;
    await refresh.click();
    await second.waitFor();
    assert.equal(await search.inputValue(), 'druhy');
    await page.getByRole('button', { name: 'Nahrát soubor', exact: true }).click();
    const uploader = page.getByRole('dialog', { name: 'Nahrát dokument', exact: true });
    await uploader.locator('input[type=file]').setInputFiles({
      name: 'fixture-upload.txt', mimeType: 'text/plain', buffer: Buffer.from('synthetic document'),
    });
    await uploader.getByRole('button', { name: 'Nahrát soubor', exact: true }).click();
    const openUploaded = page.getByRole('button', { name: 'Otevřít nahraný dokument', exact: true });
    await openUploaded.waitFor();
    assert.equal(await openUploaded.evaluate(el => el === document.activeElement), true);
    assert.equal(await page.getByText(uploaded.title, { exact: true }).count(), 0, 'Catalog does not match the new document');
    assert.equal(await search.inputValue(), 'druhy');
    await openUploaded.press('Enter');
    await notice.waitFor();
    await retry.press('Enter');
    const uploadedDetail = page.getByRole('dialog', { name: uploaded.title, exact: true });
    await uploadedDetail.waitFor();
    await page.keyboard.press('Escape');
    await uploadedDetail.waitFor({ state: 'hidden' });
    assert.equal(await openUploaded.evaluate(el => el === document.activeElement), true);
    assert.equal(await search.inputValue(), 'druhy');
    assert.equal(uploadedReads, 2);
    assert.equal(uploads.length, 1, 'A detail retry must not upload again');
    assert.equal(uploads[0].filename, 'fixture-upload.txt');
    await page.goto(base+path.slice(4)+'?document='+b.id,{waitUntil:'domcontentloaded'});
    await notice.waitFor();
    assert.equal(await retry.count(),0,'A linked document still requires access; denial is not retryable');
    assert.equal(await page.getByRole('dialog').count(),0);
    assert.deepEqual(errors, []);
    console.log('Document detail: keyboard retry focuses the retry button; Escape returns to the original document row.');
    console.log(`Document browser check passed at ${width}px: detail retry is independent; catalog outages retain only the current read-only filter, and denied reads clear it.`);
  } finally {
    await context.close();
  }
}
