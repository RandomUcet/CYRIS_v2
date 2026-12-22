import assert from 'node:assert/strict';

export async function checkExconInfrastructure(browser, base) {
  const ctx = await browser.newContext({serviceWorkers: 'block', locale: 'cs-CZ', viewport: {width: 390, height: 844}});
  const event = 'cd57f421-0b69-4c64-bc80-cd924a5cdb01';
  const user = 'cd57f421-0b69-4c64-bc80-cd924a5cdb02';
  const now = '2026-12-10T12:00:00.000Z';
  let health = 'up';
  const unexpectedWrites = [];
  try {
    await ctx.addCookies([{name: 'cyris_session', value: 'synthetic-excon-health', url: base}]);
    await ctx.route(base + '/api/**', async route => {
      const path = new URL(route.request().url()).pathname;
      if (route.request().method() !== 'GET') {
        unexpectedWrites.push(path);
        return route.abort();
      }
      if (path === '/api/auth/me') return route.fulfill({json: {
        user: {id: user, email: 'excon@example.invalid', displayName: 'Testovací organizátor'},
        memberships: [], platformPermissions: ['platform.manage'],
      }});
      if (path === '/api/events') return route.fulfill({json: [{id: event, name: 'Fiktivní cvičení', status: 'ACTIVE', startsAt: now, timezone: 'Europe/Prague'}]});
      if (path === '/api/preferences/me') return route.fulfill({json: {locale: 'cs', timezone: 'Europe/Prague'}});
      if (path === '/api/health/ready') {
        if (health === 'unknown') return route.fulfill({status: 503, json: {message: 'Synthetic health check timeout'}});
        const dependencies = Object.fromEntries(['postgres', 'redis', 'typesense', 'storage'].map(key => [key, {status: 'up'}]));
        dependencies.smtp = {status: 'down'};
        if (health === 'down') dependencies.storage.status = 'down';
        return route.fulfill({status: health === 'down' ? 503 : 200, json: {status: health === 'down' ? 'down' : 'ok', dependencies}});
      }
      return route.fulfill({status: 404, json: {message: 'Not mocked'}});
    });
    const page = await ctx.newPage();
    page.setDefaultTimeout(10000);
    await page.clock.install();
    await page.goto(base + '/events/' + event + '/excon', {waitUntil: 'domcontentloaded', timeout: 55000});
    const badge = page.locator('a[href="/admin/health"][data-infra]');
    await badge.getByText('Provozní', {exact: true}).waitFor();
    assert.equal(await badge.getAttribute('data-infra'), 'operational', 'Optional mail outage does not degrade core health');
    health = 'unknown';
    await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
    await badge.getByText('Stav nelze ověřit', {exact: true}).waitFor();
    health = 'down';
    await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
    await badge.getByText('Omezený provoz', {exact: true}).waitFor();
    health = 'up';
    await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
    await badge.getByText('Provozní', {exact: true}).waitFor();
    const refresh = page.getByRole('switch', {name: 'Živá aktualizace', exact: true});
    assert.equal(await refresh.getAttribute('aria-checked'), 'true');
    await refresh.click();
    assert.equal(await refresh.getAttribute('aria-checked'), 'false');
    await page.clock.fastForward(70000);
    await badge.getByText('Stav už není aktuální', {exact: true}).waitFor();
    assert.deepEqual(unexpectedWrites, []);
    console.log('EXCON: platform health verifies separately, recovers on return, and expires when paused.');
  } finally {
    await ctx.close();
  }
}
