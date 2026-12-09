import assert from 'node:assert/strict';

export async function checkServiceAvailabilityLocales(browser, base) {
  const event = '0edc0b10-2a56-45a1-8678-7d93c1e3be31';
  const user = '0edc0b10-2a56-45a1-8678-7d93c1e3be32';
  const now = new Date().toISOString();
  const operation = { id: event, name: 'Isolated status fixture', status: 'ACTIVE', startsAt: now, endsAt: null, timezone: 'Europe/Prague' };
  const path = '/events/' + event;
  const dictionaries = [
    { locale: 'pl', module: 'Sprawy', report: 'Stan usług', down: 'Usługa jest tymczasowo niedostępna', support: 'Skontaktuj się ze wsparciem', retry: 'Spróbuj ponownie' },
    { locale: 'de', module: 'Fälle', report: 'Dienststatus', down: 'Der Dienst ist vorübergehend nicht verfügbar', support: 'Support kontaktieren', retry: 'Erneut versuchen' },
  ];
  for (const labels of dictionaries) {
    const context = await browser.newContext({ serviceWorkers: 'block', locale: labels.locale, viewport: { width: 390, height: 844 } });
    try {
      await context.addCookies([{ name: 'cyris_session', value: 'fixture-only', url: base }]);
      const page = await context.newPage();
      page.setDefaultTimeout(12000);
      const errors = [];
      page.on('pageerror', err => errors.push(err.message));
      await page.route(base + '/api/**', async route => {
        const url = new URL(route.request().url());
        if (route.request().method() !== 'GET') {
          errors.push('Unexpected request in the synthetic service status fixture');
          return route.abort();
        }
        if (url.pathname === '/api/auth/me') return route.fulfill({ json: { user: { id: user, email: 'isolated@example.invalid', displayName: 'Fixture participant' }, memberships: [{ eventId: event, status: 'ACTIVE', permissions: ['case.read'], roleNames: [], unitIds: [] }], platformPermissions: [] } });
        if (url.pathname === '/api/events') return route.fulfill({ json: [operation] });
        if (url.pathname === '/api/preferences/me') return route.fulfill({ json: { locale: labels.locale, timezone: 'Europe/Prague' } });
        if (url.pathname === '/api/notifications') return route.fulfill({ json: { unreadCount: 0, newItems: [], earlierItems: [] } });
        if (url.pathname === '/api' + path + '/operational-holds/current') return route.fulfill({ json: { eventId: event, generatedAt: now, holds: [] } });
        if (url.pathname === '/api' + path + '/service-status') return route.fulfill({ json: { eventId: event, generatedAt: now, items: [{ service: 'cases', impact: 'UNAVAILABLE' }] } });
        if (url.pathname === '/api' + path + '/cases') return route.fulfill({ json: [] });
        return route.fulfill({ status: 404, json: { message: 'Not mocked' } });
      });
      await page.goto(base + path + '/service-status', { timeout: 55000, waitUntil: 'domcontentloaded' });
      await page.getByRole('heading', { level: 1, name: labels.report, exact: true }).waitFor();
      const status = page.locator('article').filter({ hasText: labels.module });
      await status.getByText(labels.module, { exact: true }).waitFor();
      assert.equal(await status.getByText('Cases', { exact: true }).count(), 0);
      await page.goto(base + path + '/cases', { timeout: 55000, waitUntil: 'domcontentloaded' });
      const heading = page.getByRole('heading', { level: 2, name: labels.down, exact: true });
      await heading.waitFor();
      await page.getByRole('heading', { level: 1, name: labels.module, exact: true }).waitFor();
      const fallback = heading.locator('xpath=ancestor::section[1]');
      assert.equal(await fallback.getByRole('link', { name: labels.support, exact: true }).getAttribute('href'), path + '/support');
      assert.equal(await fallback.getByRole('link', { name: labels.report, exact: true }).getAttribute('href'), path + '/service-status');
      assert(await fallback.getByRole('button', { name: labels.retry, exact: true }).isVisible());
      assert.equal(await fallback.getByText('Service temporarily unavailable', { exact: true }).count(), 0);
      assert.deepEqual(errors, []);
    } finally {
      await context.close();
    }
  }
  console.log('Service availability browser check passed: status and unavailable screen agree in German and Polish at 390 px.');
}
