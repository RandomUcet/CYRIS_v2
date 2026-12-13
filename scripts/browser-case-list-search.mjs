import assert from 'node:assert/strict';

export async function checkCaseListSearch(browser, base, width = 390) {
  const event = '0edc0b10-2a56-45a1-8678-7d93c1e3be31';
  const user = '0edc0b10-2a56-45a1-8678-7d93c1e3be32';
  const now = new Date().toISOString();
  const operation = { id: event, name: 'Isolated case fixture', status: 'ACTIVE', startsAt: now, endsAt: null, timezone: 'Europe/Prague' };
  const makeCase = (key, caseNumber, title, summary, status, priority) => ({
    id: '0edc0b10-2a56-45a1-8678-7d93c1e3be' + key, eventId: event,
    caseNumber, title, summary, status, priority, createdAt: now,
  });
  const fixtures = [
    makeCase('34', 'CS-41/27', 'Případ Řehoř', 'Archiv Łódź', 'OPEN', 'HIGH'),
    makeCase('35', 'CS-42/27', 'Případ Sedláček', 'Archiv Łódź', 'CLOSED', 'LOW'),
  ];
  const context = await browser.newContext({ serviceWorkers: 'block', locale: 'cs-CZ', viewport: { width, height: 844 } });
  try {
    await context.addCookies([{ name: 'cyris_session', value: 'fixture-only', url: base }]);
    const page = await context.newPage();
    page.setDefaultTimeout(12000);
    const errors = [];
    let listStatus = 200;
    page.on('pageerror', err => errors.push(err.message));
    await page.route(base + '/api/**', async route => {
      const path = new URL(route.request().url()).pathname;
      if (route.request().method() !== 'GET') {
        errors.push('Unexpected request in the synthetic case list fixture');
        return route.abort();
      }
      if (path === '/api/auth/me') return route.fulfill({ json: { user: { id: user, email: 'isolated@example.invalid', displayName: 'Fixture participant' }, memberships: [{ eventId: event, status: 'ACTIVE', permissions: ['case.read'], roleNames: [], unitIds: [] }], platformPermissions: [] } });
      if (path === '/api/events') return route.fulfill({ json: [operation] });
      if (path === '/api/preferences/me') return route.fulfill({ json: { locale: 'cs', timezone: 'Europe/Prague' } });
      if (path === '/api/notifications') return route.fulfill({ json: { unreadCount: 0, newItems: [], earlierItems: [] } });
      if (path === '/api/events/' + event + '/operational-holds/current') return route.fulfill({ json: { eventId: event, generatedAt: now, holds: [] } });
      if (path === '/api/events/' + event + '/cases') return route.fulfill({
        status: listStatus, json: listStatus === 200 ? fixtures : { message: 'Synthetic list response' },
      });
      if (path === '/api/events/' + event + '/cases/' + fixtures[0].id + '/workspace') {
        return route.fulfill({ json: { case: { ...fixtures[0], openedAt: now }, related: {}, allowedTransitions: [] } });
      }
      return route.fulfill({ status: 404, json: { message: 'Not mocked' } });
    });
    const path = '/events/' + event + '/cases';
    await page.goto(base + path + '?q=lodz+cs-41&priority=HIGH', { timeout: 55000, waitUntil: 'domcontentloaded' });
    const search = page.getByRole('textbox', { name: 'Hledat číslo spisu, název nebo shrnutí…' });
    const matches = (title, identifier) => width < 720
      ? page.getByRole('list', { name: 'Operační případy', exact: true }).getByRole('link', { name: new RegExp(title) })
      : page.getByRole('table').getByRole('row').filter({ hasText: identifier });
    const rehor = matches('Případ Řehoř', 'CS-41/27');
    const sedlacek = matches('Případ Sedláček', 'CS-42/27');
    await rehor.waitFor();
    assert.equal(await sedlacek.count(), 0);
    const status = page.getByRole('combobox', { name: 'Stav', exact: true });
    const priority = page.getByRole('combobox', { name: 'Priorita', exact: true });
    await status.selectOption('OPEN');
    await search.fill('pripad lodz');
    await page.waitForURL(u => u.searchParams.get('q') === 'pripad lodz' && u.searchParams.get('status') === 'OPEN');
    await rehor.focus();
    await rehor.press('Enter');
    await page.waitForURL(u => u.pathname === path + '/' + fixtures[0].id && u.searchParams.get('from') === 'case-list');
    const back = page.getByRole('link', { name: 'Zpět na případy', exact: true });
    await back.click();
    await rehor.waitFor();
    assert.equal(await search.inputValue(), 'pripad lodz');
    assert.equal(await status.inputValue(), 'OPEN');
    assert.equal(await priority.inputValue(), 'HIGH');
    assert.equal(await sedlacek.count(), 0);
    await status.selectOption('');
    await priority.selectOption('');
    await sedlacek.waitFor();
    await status.selectOption('CLOSED');
    await sedlacek.waitFor();
    const refresh = page.getByRole('button', { name: 'Obnovit', exact: true });
    const quickCounts = page.getByRole('group', {name:'Stav', exact:true});
    await quickCounts.waitFor();
    await page.getByText('1 záznam', {exact:true}).waitFor();
    for (const [code, message] of [
      [503, 'Nepodařilo se načíst případy.'],
      [403, 'Seznam případů není pro tento přístup dostupný.'],
    ]) {
      listStatus = code;
      await refresh.click();
      await page.getByText(message, {exact:true}).waitFor();
      assert.equal(await quickCounts.count(), 0);
      assert.equal(await page.getByText(/^[012] záznam(y|ů)?$/).count(), 0);
      assert.equal(await sedlacek.count(), 0);
      assert.equal(await status.inputValue(), 'CLOSED');
      assert.equal(await search.inputValue(), 'pripad lodz');
      listStatus = 200;
      await refresh.click();
      await sedlacek.waitFor();
      await page.getByText('1 záznam', {exact:true}).waitFor();
    }
    await rehor.waitFor({ state: 'hidden' });
    assert(await sedlacek.isVisible());
    await search.fill('pripad lodz chybi');
    await page.getByText('Aktuálnímu filtru neodpovídají žádné případy.', { exact: true }).waitFor();
    await page.getByRole('button', { name: /\(2\)$/, exact: false }).filter({ hasText: /^(Clear|Vymazat) \(2\)$/ }).click();
    await rehor.waitFor();
    await sedlacek.waitFor();
    await page.waitForURL(u => u.pathname === path && u.search.length === 0);
    await page.goto(base + path + '/' + fixtures[0].id + '?q=ignore&returnTo=https://example.invalid');
    assert.equal(await back.getAttribute('href'), path, 'direct detail ignores filters unless opened from the list');
    assert.deepEqual(errors, []);
    console.log('Case list refresh: outage and list unavailability hide old totals; a successful retry preserves query and status.');
    console.log('Case list browser check passed: Czech and Polish search, keyboard detail entry, explicit return with all filters, direct-link fallback and reset.');
  } finally {
    await context.close();
  }
}
