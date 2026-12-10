import assert from 'node:assert/strict';

export async function checkLabQueueSearch(browser, base) {
  const event = '0edc0b10-2a56-45a1-8678-7d93c1e3be31';
  const user = '0edc0b10-2a56-45a1-8678-7d93c1e3be32';
  const now = new Date().toISOString();
  const operation = { id: event, name: 'Isolated laboratory fixture', status: 'ACTIVE', startsAt: now, endsAt: null, timezone: 'Europe/Prague' };
  const makeAnalysis = (key, analysisNumber, analysisType, purpose, status, assignedToUserId) => ({
    id: '0edc0b10-2a56-45a1-8678-7d93c1e3be' + key, eventId: event,
    analysisNumber, analysisType, purpose, status, assignedToUserId, createdAt: now,
  });
  const fixtures = [
    makeAnalysis('34', 'LAB-41/27', 'Měření vzorku', 'Kontrola Łódź', 'COMPLETED', user),
    makeAnalysis('35', 'LAB-42/27', 'Porovnání vzorku', 'Kontrola Łódź', 'REQUESTED', null),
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
        errors.push('Unexpected request in the synthetic laboratory queue fixture');
        return route.abort();
      }
      if (path === '/api/auth/me') return route.fulfill({ json: { user: { id: user, email: 'isolated@example.invalid', displayName: 'Fixture participant' }, memberships: [{ eventId: event, status: 'ACTIVE', permissions: ['lab.read'], roleNames: [], unitIds: [] }], platformPermissions: [] } });
      if (path === '/api/events') return route.fulfill({ json: [operation] });
      if (path === '/api/preferences/me') return route.fulfill({ json: { locale: 'cs', timezone: 'Europe/Prague' } });
      if (path === '/api/notifications') return route.fulfill({ json: { unreadCount: 0, newItems: [], earlierItems: [] } });
      if (path === '/api/events/' + event + '/operational-holds/current') return route.fulfill({ json: { eventId: event, generatedAt: now, holds: [] } });
      if (path === '/api/events/' + event + '/lab') return route.fulfill({ json: fixtures });
      if (path === '/api/events/' + event + '/lab/units') return route.fulfill({ json: [] });
      return route.fulfill({ status: 404, json: { message: 'Not mocked' } });
    });
    const path = '/events/' + event + '/lab';
    await page.goto(base + path, { timeout: 55000, waitUntil: 'domcontentloaded' });
    const search = page.getByRole('textbox', { name: 'Hledat identifikátor, typ rozboru nebo účel…' });
    const first = page.getByText('Měření vzorku', { exact: true });
    const second = page.getByText('Porovnání vzorku', { exact: true });
    const stage = page.getByRole('combobox', { name: 'Fáze zpracování', exact: true });
    const empty = page.getByText('Aktuálnímu filtru neodpovídají žádné laboratorní rozbory.', { exact: true });
    await first.waitFor();
    await second.waitFor();
    await search.fill('lodz lab-41 mereni');
    await second.waitFor({ state: 'hidden' });
    assert(await first.isVisible());
    await stage.selectOption('REQUESTED');
    await empty.waitFor();
    await search.fill('lodz vzorku');
    await second.waitFor();
    assert.equal(await first.count(), 0);
    await stage.selectOption('');
    await first.waitFor();
    await page.getByRole('button', { name: 'Moje práce (1)', exact: true }).click();
    await second.waitFor({ state: 'hidden' });
    assert(await first.isVisible());
    assert.deepEqual(errors, []);
    console.log('Lab queue browser check passed: Czech and Polish matches, multi-field search, stage and assigned-work filters at 390 px.');
  } finally {
    await context.close();
  }
}
