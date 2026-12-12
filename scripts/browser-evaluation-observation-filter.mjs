import assert from 'node:assert/strict';

export async function checkEvaluationObservationFilter(browser, base) {
  const event = '0edc0b10-2a56-45a1-8678-7d93c1e3be31';
  const user = '0edc0b10-2a56-45a1-8678-7d93c1e3be32';
  const operation = { id: event, name: 'Ukázková operace', status: 'ACTIVE', startsAt: '2026-12-10T12:00:00Z' };
  const observations = Array.from({length: 50}, (_, index) => ({
    id: 'observation-' + index, eventId: event, observedAt: operation.startsAt,
    note: 'Zkušební pozorování ' + index, result: index === 0 ? 'MET' : 'NOT_MET',
  }));
  const ctx = await browser.newContext({serviceWorkers: 'block', locale: 'cs-CZ', viewport: {width: 390, height: 844}});
  const reads = [], writes = [];
  try {
    await ctx.addCookies([{name: 'cyris_session', value: 'synthetic-evaluation-filter', url: base}]);
    await ctx.route(base + '/api/**', route => {
      const url = new URL(route.request().url()), path = url.pathname;
      if (route.request().method() !== 'GET') {
        writes.push(path);
        return route.abort();
      }
      if (path === '/api/auth/me') return route.fulfill({json: {
        user: {id: user, email: 'evaluation@example.invalid', displayName: 'Hodnotitel'},
        memberships: [{eventId: event, status: 'ACTIVE', permissions: ['evaluation.read'], roleNames: [], unitIds: []}],
        platformPermissions: [],
      }});
      if (path === '/api/events') return route.fulfill({json: [operation]});
      if (path === '/api/preferences/me') return route.fulfill({json: {locale: 'cs', timezone: 'Europe/Prague'}});
      if (path.endsWith('/evaluation/objectives')) return route.fulfill({json: []});
      if (path.endsWith('/evaluation/observations')) {
        reads.push(url.searchParams.get('limit'));
        return route.fulfill({json: observations});
      }
      return route.fulfill({status: 404, json: {message: 'Not mocked'}});
    });
    const page = await ctx.newPage();
    page.setDefaultTimeout(12000);
    await page.goto(base + '/events/' + event + '/evaluation/observations', {waitUntil: 'domcontentloaded', timeout: 55000});
    const filter = page.getByRole('combobox', {name: 'Filtrovat podle hodnocení'});
    const hint = page.getByText('Seznam zobrazuje posledních 50 pozorování, ne součet za celou operaci.');
    const first = page.getByText('Zkušební pozorování 0', {exact: true});
    const second = page.getByText('Zkušební pozorování 1', {exact: true});
    await hint.waitFor();
    await filter.selectOption('MET');
    await first.waitFor();
    await second.waitFor({state: 'hidden'});
    await page.getByRole('status').getByText('Zobrazeno: 1 / 50').waitFor();
    await filter.selectOption('UNOBSERVED');
    await page.getByText('Tomuto hodnocení neodpovídá žádné načtené pozorování.').waitFor();
    await page.getByRole('status').getByText('Zobrazeno: 0 / 50').waitFor();
    await filter.selectOption('');
    await second.waitFor();
    assert.ok(reads.length > 0 && reads.every(x => x === '50'));
    assert.deepEqual(writes, []);
    console.log('Evaluation observations: filter preserves recent window and distinguishes zero matches from no observations.');
  } finally {
    await ctx.close();
  }
}
