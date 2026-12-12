import assert from 'node:assert/strict';

export async function checkCaseListSearch(browser, base) {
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
  const context = await browser.newContext({ serviceWorkers: 'block', locale: 'cs-CZ', viewport: { width: 390, height: 844 } });
  try {
    await context.addCookies([{ name: 'cyris_session', value: 'fixture-only', url: base }]);
    const page = await context.newPage();
    page.setDefaultTimeout(12000);
    const errors = [];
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
      if (path === '/api/events/' + event + '/cases') return route.fulfill({ json: fixtures });
      return route.fulfill({ status: 404, json: { message: 'Not mocked' } });
    });
    const path = '/events/' + event + '/cases';
    await page.goto(base + path + '?q=lodz+cs-41&priority=HIGH', { timeout: 55000, waitUntil: 'domcontentloaded' });
    const search = page.getByRole('textbox', { name: 'Hledat číslo spisu, název nebo shrnutí…' });
    const cases = page.getByRole('list', { name: 'Operační případy', exact: true });
    const rehor = cases.getByRole('link', { name: /CS-41\/27.*Případ Řehoř/ });
    const sedlacek = cases.getByRole('link', { name: /CS-42\/27.*Případ Sedláček/ });
    await rehor.waitFor();
    assert.equal(await sedlacek.count(), 0);
    await search.fill('pripad lodz');
    await page.waitForURL(u => u.searchParams.get('q') === 'pripad lodz');
    assert(await rehor.isVisible());
    assert.equal(await sedlacek.count(), 0);
    await page.getByRole('combobox', { name: 'Priorita', exact: true }).selectOption('');
    await sedlacek.waitFor();
    await page.getByRole('combobox', { name: 'Stav', exact: true }).selectOption('CLOSED');
    await rehor.waitFor({ state: 'hidden' });
    assert(await sedlacek.isVisible());
    await search.fill('pripad lodz chybi');
    await page.getByText('Aktuálnímu filtru neodpovídají žádné případy.', { exact: true }).waitFor();
    await page.getByRole('button', { name: /\(2\)$/, exact: false }).filter({ hasText: /^(Clear|Vymazat) \(2\)$/ }).click();
    await rehor.waitFor();
    await sedlacek.waitFor();
    await page.waitForURL(u => u.pathname === path && u.search.length === 0);
    assert.deepEqual(errors, []);
    console.log('Case list browser check passed: Czech and Polish search, URL continuity, status/priority filters and reset at 390 px.');
  } finally {
    await context.close();
  }
}
