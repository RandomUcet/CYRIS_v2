import assert from 'node:assert/strict';

export async function checkServiceStatusRecovery(browser, base, width = 390) {
  const event = 'ad577a03-3fe0-47ac-9276-3af97f662f21';
  const user = 'ad577a03-3fe0-47ac-9276-3af97f662f22';
  const now = new Date().toISOString();
  const operation = { id: event, name: 'Isolated operations fixture', status: 'ACTIVE', startsAt: now, endsAt: null, timezone: 'Europe/Prague' };
  const path = '/events/' + event + '/service-status';
  const context = await browser.newContext({ serviceWorkers: 'block', locale: 'cs-CZ', viewport: { width, height: 844 } });
  try {
    await context.addCookies([{ name: 'cyris_session', value: 'synthetic-only', url: base }]);
    const page = await context.newPage();
    page.setDefaultTimeout(12000);
    const errors = [];
    let mode = 'restricted';
    page.on('pageerror', err => errors.push(err.message));
    await page.route(base + '/api/**', route => {
      const url = new URL(route.request().url());
      if (route.request().method() !== 'GET') {
        errors.push('Unexpected request in the synthetic service status fixture');
        return route.abort();
      }
      if (url.pathname === '/api/auth/me') return route.fulfill({ json: {
        user: { id: user, email: 'isolated@example.invalid', displayName: 'Fixture participant' },
        memberships: [{ eventId: event, status: 'ACTIVE', permissions: ['case.read'], roleNames: [], unitIds: [] }],
        platformPermissions: [],
      } });
      if (url.pathname === '/api/events') return route.fulfill({ json: [operation] });
      if (url.pathname === '/api/preferences/me') return route.fulfill({ json: { locale: 'cs', timezone: 'Europe/Prague' } });
      if (url.pathname === '/api' + path) {
        if (mode === 'denied' || mode === 'outage') return route.fulfill({
          status: mode === 'denied' ? 403 : 503, json: { message: 'Fixture detail not for display' },
        });
        if (mode === 'malformed') return route.fulfill({ json: { eventId: event, generatedAt: now, scope: 'PERSONAL' } });
        const items = mode === 'healthy' || mode === 'foreign' ? [] : [{ service: 'cases', impact: 'READ_ONLY' }];
        return route.fulfill({ json: {
          eventId: mode === 'foreign' ? user : event, generatedAt: now, scope: 'PERSONAL',
          current: { impact: items.length ? 'READ_ONLY' : 'NONE', activeCount: items.length }, items,
        } });
      }
      if (url.pathname.endsWith('/operational-holds/current')) return route.fulfill({ json: { eventId: event, generatedAt: now, holds: [] } });
      return route.fulfill({ status: 404, json: { message: 'Not mocked' } });
    });
    await page.goto(base + path, { waitUntil: 'domcontentloaded', timeout: 55000 });
    const row = page.getByText('Záznamy můžete prohlížet. Ukládání změn je dočasně nedostupné.', { exact: true });
    const available = page.getByRole('heading', { name: 'Všechny vaše služby jsou dostupné' });
    const stale = page.getByRole('heading', { name: 'Poslední známý stav (neověřeno)' });
    const refresh = page.getByRole('button', { name: 'Obnovit', exact: true });
    await row.waitFor();
    for (const badMode of ['malformed', 'foreign', 'outage']) {
      mode = badMode;
      await refresh.click();
      await stale.waitFor();
      assert(await row.isVisible());
      assert.equal(await available.count(), 0);
      mode = 'restricted';
      await refresh.click();
      await page.getByRole('heading', { name: 'Služby s omezenou dostupností' }).waitFor();
    }
    mode = 'denied';
    await refresh.click();
    await page.getByText('Stav služeb pro tuto operaci nemáte oprávnění zobrazit.', { exact: true }).waitFor();
    assert.equal(await row.count(), 0);
    assert.equal(await stale.count(), 0);
    assert.equal(await page.getByText('Fixture detail not for display', { exact: true }).count(), 0);
    mode = 'outage';
    await refresh.click();
    await page.getByText('Aktuální stav služeb se nepodařilo načíst.', { exact: true }).waitFor();
    assert.equal(await row.count(), 0, 'an outage after denial must not restore the old snapshot');
    mode = 'healthy';
    await refresh.click();
    await available.waitFor();
    assert.equal(await row.count(), 0);
    assert.deepEqual(errors, []);
    console.log('Participant service status: retains only last valid scoped data, clears on denial and verifies recovery.');
  } finally { await context.close(); }
}
