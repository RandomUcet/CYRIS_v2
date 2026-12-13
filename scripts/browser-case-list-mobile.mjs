import assert from 'node:assert/strict';

export async function checkMobileCaseList(browser, base) {
  const event = '0edc0b10-2a56-45a1-8678-7d93c1e3be31';
  const user = '0edc0b10-2a56-45a1-8678-7d93c1e3be32';
  const operation = {id: event, name: 'Ukázková operace', status: 'ACTIVE', startsAt: '2026-12-10T12:00:00Z'};
  const listPath = '/events/' + event + '/cases';
  const records = Array.from({length: 51}, (_, i) => ({
    id: 'case-' + (i + 1), caseNumber: 'SP-' + (i + 1),
    title: i === 50 ? 'Ověření přesahu na druhou stránku' : 'Zkušební případ ' + (i + 1),
    summary: i === 0 ? 'Dlouhý řetězec: ' + 'SYNTHETIC'.repeat(14) : 'Zkušební shrnutí',
    status: i === 50 ? 'CLOSED' : 'OPEN',
    priority: i === 50 ? 'HIGH' : 'LOW',
    createdAt: operation.startsAt,
  }));
  const detailPath = listPath + '/' + records[50].id;
  const ctx = await browser.newContext({serviceWorkers: 'block', locale: 'cs-CZ', viewport: {width: 390, height: 844}});
  const writes = [], workspaceReads = [];
  try {
    await ctx.addCookies([{name: 'cyris_session', value: 'synthetic-case-list', url: base}]);
    await ctx.route(base + '/api/**', route => {
      const path = new URL(route.request().url()).pathname;
      if (route.request().method() !== 'GET') {
        writes.push(path);
        return route.abort();
      }
      if (path === '/api/auth/me') return route.fulfill({json: {
        user: {id: user, email: 'investigator@example.invalid', displayName: 'Vyšetřovatel'},
        memberships: [{eventId: event, status: 'ACTIVE', permissions: ['case.read'], roleNames: [], unitIds: []}],
        platformPermissions: [],
      }});
      if (path === '/api/events') return route.fulfill({json: [operation]});
      if (path === '/api/preferences/me') return route.fulfill({json: {locale: 'cs', timezone: 'Europe/Prague'}});
      if (path === '/api' + listPath) return route.fulfill({json: records});
      if (path === '/api' + detailPath + '/workspace') {
        workspaceReads.push(path);
        return route.fulfill({json: {case: records[50], related: {}, allowedTransitions: []}});
      }
      return route.fulfill({status: 404, json: {message: 'Not mocked'}});
    });
    const page = await ctx.newPage();
    page.setDefaultTimeout(12000);
    await page.goto(base + listPath, {waitUntil: 'domcontentloaded', timeout: 55000});
    const list = page.getByRole('list', {name: 'Operační případy', exact: true});
    const table = page.locator('.data-table');
    await list.waitFor();
    assert.equal(await list.getByRole('listitem').count(), 50);
    assert.equal(await table.isVisible(), false);
    await page.setViewportSize({width: 320, height: 844});
    assert.ok(await list.evaluate(el => [...el.querySelectorAll('li')].every(row => row.scrollWidth <= row.clientWidth + 1)));
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1));
    await page.setViewportSize({width: 390, height: 844});
    await page.getByRole('button', {name: 'Další', exact: true}).click();
    const card = list.getByRole('listitem');
    const link = card.getByRole('link', {name: /SP-51.*Ověření přesahu/});
    await link.waitFor();
    assert.equal(await card.count(), 1);
    assert.deepEqual(await card.locator('.badge').allTextContents(), ['Uzavřeno', 'Vysoká']);
    assert.equal(await card.locator('time').getAttribute('datetime'), operation.startsAt);

    // Desktop renders the same page in the existing sortable table, not a separate list.
    await page.setViewportSize({width: 1440, height: 900});
    await table.getByText('SP-51', {exact: true}).waitFor();
    assert.equal(await list.isVisible(), false);
    await page.setViewportSize({width: 390, height: 844});
    await page.getByRole('combobox', {name: 'Priorita', exact: true}).selectOption('HIGH');
    await link.waitFor();
    assert.equal(await page.getByRole('navigation', {name: 'Stránkování tabulky'}).count(), 0);
    await link.focus();
    await link.press('Enter');
    await page.waitForURL(url =>
      url.origin === new URL(base).origin && url.pathname === detailPath &&
      url.searchParams.get('from') === 'case-list' && url.searchParams.get('priority') === 'HIGH');
    const returnLink = page.getByRole('link', {name: 'Zpět na případy', exact: true});
    assert.equal(await returnLink.getAttribute('href'), listPath + '?priority=HIGH');
    await page.getByRole('heading', {name: records[50].title, exact: true}).waitFor();
    assert.ok(workspaceReads.length > 0);
    assert.deepEqual(writes, []);
    console.log('Case list: mobile cards, shared pagination, desktop table and keyboard entry to the selected case.');
  } finally {
    await ctx.close();
  }
}
