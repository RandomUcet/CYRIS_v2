import assert from 'node:assert/strict';

export async function checkNotificationOutage(browser, base) {
  const event = '0edc0b10-2a56-45a1-8678-7d93c1e3be31';
  const user = '0edc0b10-2a56-45a1-8678-7d93c1e3be32';
  const now = new Date().toISOString();
  const operation = { id: event, name: 'Isolated notification fixture', status: 'ACTIVE', startsAt: now, endsAt: null, timezone: 'Europe/Prague' };
  const id = '0edc0b10-2a56-45a1-8678-7d93c1e3be33';
  const title = 'Oznámení testovací operace';
  const item = { id, userId: user, eventId: event, type: 'EXERCISE_INFO', severity: 'INFO', templateKey: 'exercise.broadcast', templateParams: { title }, createdAt: now, readAt: null, dismissedAt: null, actionUrl: null };
  const context = await browser.newContext({ serviceWorkers: 'block', locale: 'cs-CZ', viewport: { width: 390, height: 844 } });
  try {
    await context.addCookies([{ name: 'cyris_session', value: 'fixture-only', url: base }]);
    const page = await context.newPage();
    page.setDefaultTimeout(12000);
    const errors = [];
    let status = 200;
    page.on('pageerror', err => errors.push(err.message));
    await page.route(base + '/api/**', async route => {
      const url = new URL(route.request().url());
      if (route.request().method() !== 'GET') {
        errors.push('Unexpected request in the synthetic notification fixture');
        return route.abort();
      }
      if (url.pathname === '/api/auth/me') return route.fulfill({ json: { user: { id: user, email: 'isolated@example.invalid', displayName: 'Fixture participant' }, memberships: [{ eventId: event, status: 'ACTIVE', permissions: ['case.read'], roleNames: [], unitIds: [] }], platformPermissions: [] } });
      if (url.pathname === '/api/events') return route.fulfill({ json: [operation] });
      if (url.pathname === '/api/preferences/me') return route.fulfill({ json: { locale: 'cs', timezone: 'Europe/Prague' } });
      if (url.pathname === '/api/notifications') {
        if (status !== 200) return route.fulfill({ status, json: { message: 'Synthetic list failure' } });
        const allowed = url.searchParams.get('eventId') === event;
        return route.fulfill({ json: { unreadCount: allowed ? 1 : 0, newItems: allowed ? [item] : [], earlierItems: [] } });
      }
      if (url.pathname.endsWith('/operational-holds/current')) return route.fulfill({ json: { eventId: event, generatedAt: now, holds: [] } });
      if (url.pathname.endsWith('/cases')) return route.fulfill({ json: [] });
      return route.fulfill({ status: 404, json: { message: 'Not mocked' } });
    });
    await page.goto(base + '/events/' + event + '/cases', { timeout: 55000, waitUntil: 'domcontentloaded' });
    await page.getByRole('button', { name: 'Otevřít oznámení', exact: true }).click();
    const panel = page.getByRole('dialog', { name: 'NOTIFIKACE', exact: true });
    const row = panel.getByRole('listitem').filter({ hasText: title });
    const refresh = panel.getByRole('button', { name: 'Obnovit', exact: true });
    const mark = row.getByRole('button', { name: 'Označit přečtené', exact: true });
    const dismiss = row.getByRole('button', { name: 'Zavřít', exact: true });
    const all = panel.getByRole('button', { name: 'Označit vše jako přečtené', exact: true });
    const notice = panel.getByRole('alert').getByText(/Nepodařilo se načíst oznámení/);
    await row.waitFor();
    assert(await mark.isEnabled());
    status = 503;
    await refresh.click();
    await notice.waitFor();
    assert(await row.isVisible());
    assert(await mark.isDisabled());
    assert(await dismiss.isDisabled());
    assert(await all.isDisabled());
    status = 200;
    await panel.getByRole('button', { name: 'Zkusit znovu', exact: true }).click();
    await notice.waitFor({ state: 'hidden' });
    assert(await mark.isEnabled());
    status = 403;
    await refresh.click();
    await notice.waitFor();
    assert.equal(await row.count(), 0);
    assert.equal(await all.count(), 0);
    await panel.getByText('Ověřený seznam oznámení není dostupný.', { exact: true }).waitFor();
    status = 200;
    await panel.getByRole('button', { name: 'Zkusit znovu', exact: true }).click();
    await row.waitFor();
    assert(await mark.isEnabled());
    assert.deepEqual(errors, []);
    console.log('Notification browser check passed: transient read-only state, denial clears rows, retry reauthorizes actions at 390 px.');
  } finally { await context.close(); }
}
