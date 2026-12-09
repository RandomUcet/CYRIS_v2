import assert from 'node:assert/strict';

export async function checkOperationalHoldRecheck(browser, base) {
  const event = 'ad577a03-3fe0-47ac-9276-3af97f662f41';
  const user = 'ad577a03-3fe0-47ac-9276-3af97f662f42';
  const id = 'ad577a03-3fe0-47ac-9276-3af97f662f43';
  const now = new Date().toISOString();
  const operation = { id: event, name: 'Isolated hold fixture', status: 'ACTIVE', startsAt: now, endsAt: null, timezone: 'Europe/Prague' };
  const reason = 'Ukázkové omezení přístupu';
  const context = await browser.newContext({ serviceWorkers: 'block', locale: 'cs-CZ', viewport: { width: 390, height: 844 } });
  try {
    await context.addCookies([{ name: 'cyris_session', value: 'fixture-only', url: base }]);
    const page = await context.newPage();
    page.setDefaultTimeout(12000);
    const errors = [];
    let mode = 'active';
    page.on('pageerror', err => errors.push(err.message));
    await page.route(base + '/api/**', route => {
      const url = new URL(route.request().url());
      if (route.request().method() !== 'GET') {
        errors.push('Unexpected request in the synthetic hold fixture');
        return route.abort();
      }
      if (url.pathname === '/api/auth/me') return route.fulfill({ json: { user: { id: user, email: 'isolated@example.invalid', displayName: 'Fixture participant' }, memberships: [{ eventId: event, status: 'ACTIVE', permissions: ['case.read'], roleNames: [], unitIds: [] }], platformPermissions: [] } });
      if (url.pathname === '/api/events') return route.fulfill({ json: [operation] });
      if (url.pathname === '/api/preferences/me') return route.fulfill({ json: { locale: 'cs', timezone: 'Europe/Prague' } });
      if (url.pathname === '/api/events/' + event + '/operational-holds/current') {
        if (mode === 'temporary' || mode === 'denied') return route.fulfill({ status: mode === 'temporary' ? 503 : 403, json: { message: 'Synthetic list failure' } });
        return route.fulfill({ json: { eventId: event, generatedAt: now, holds: mode === 'active' ? [{ id, module: 'ALL', reason, expiresAt: null }] : [] } });
      }
      if (url.pathname.endsWith('/cases')) return route.fulfill({ json: [] });
      return route.fulfill({ status: 404, json: { message: 'Not mocked' } });
    });
    await page.goto(base + '/events/' + event + '/cases', { timeout: 55000, waitUntil: 'domcontentloaded' });
    const trigger = page.getByRole('button', { name: 'Provozní pauza', exact: true });
    const panel = page.getByRole('region', { name: 'Stav provozních pauz', exact: true });
    const retry = panel.getByRole('button', { name: 'Ověřit znovu', exact: true });
    const currentReason = panel.getByText(reason, { exact: true });
    await trigger.waitFor();
    const workspace = page.locator('#workspace-main');
    const before = await workspace.boundingBox();
    await trigger.click();
    await currentReason.waitFor();
    mode = 'temporary';
    await retry.click();
    await panel.getByText('Poslední známá omezení', { exact: true }).waitFor();
    assert(await currentReason.isVisible());
    mode = 'denied';
    await retry.click();
    await currentReason.waitFor({ state: 'hidden' });
    assert.equal(await panel.getByText('Poslední známá omezení', { exact: true }).count(), 0);
    assert(await page.getByRole('button', { name: 'Stav neověřen', exact: true }).isVisible());
    mode = 'clear';
    await retry.click();
    const clear = page.getByRole('button', { name: 'Bez pauzy', exact: true });
    await clear.waitFor();
    assert(await retry.evaluate(el => el === document.activeElement));
    const after = await workspace.boundingBox();
    assert(before && after && before.x === after.x && before.y === after.y);
    await page.keyboard.press('Escape');
    await panel.waitFor({ state: 'hidden' });
    assert(await clear.evaluate(el => el === document.activeElement));
    assert.deepEqual(errors, []);
    console.log('Operational hold browser check passed: manual recheck, stale warning, denied detail cleared, focus and stable layout.');
  } finally { await context.close(); }
}
