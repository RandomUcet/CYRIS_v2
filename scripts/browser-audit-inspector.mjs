import assert from 'node:assert/strict';

export async function checkAuditInspector(browser, base) {
  const user = '0edc0b10-2a56-45a1-8678-7d93c1e3be32';
  const account = '0edc0b10-2a56-45a1-8678-7d93c1e3be33';
  const displayName = 'Testovací správce';
  const payload = 'X'.repeat(240);
  const item = {
    id: '0edc0b10-2a56-45a1-8678-7d93c1e3be34',
    actorUserId: user, actorType: 'USER', actorDisplayName: displayName,
    occurredAt: new Date().toISOString(), action: 'account.test_fixture',
    category: 'identity', outcome: 'SUCCESS', resourceId: account,
    resourceType: 'account', resourceDisplayName: 'Testovací účet', metadata: { note: payload },
  };
  const context = await browser.newContext({ serviceWorkers: 'block', locale: 'cs-CZ', viewport: { width: 320, height: 844 } });
  try {
    await context.addCookies([{ name: 'cyris_session', value: 'fixture-only', url: base }]);
    const page = await context.newPage();
    page.setDefaultTimeout(12000);
    const errors = [], scopes = [];
    page.on('pageerror', err => errors.push(err.message));
    await page.route(base + '/api/**', async route => {
      const url = new URL(route.request().url());
      if (route.request().method() !== 'GET') {
        errors.push('Unexpected request in the synthetic audit fixture');
        return route.abort();
      }
      if (url.pathname === '/api/auth/me') return route.fulfill({ json: { user: { id: user, email: 'isolated@example.invalid', displayName }, memberships: [], platformPermissions: ['platform.manage', 'audit.read'] } });
      if (url.pathname === '/api/events') return route.fulfill({ json: [] });
      if (url.pathname === '/api/preferences/me') return route.fulfill({ json: { locale: 'cs', timezone: 'Europe/Prague' } });
      if (url.pathname === '/api/notifications') return route.fulfill({ json: { unreadCount: 0, newItems: [], earlierItems: [] } });
      if (url.pathname === '/api/audit') {
        scopes.push(url.searchParams.get('resourceId'));
        return route.fulfill({ json: { items: [item], total: 1, page: 1, limit: 100 } });
      }
      return route.fulfill({ status: 404, json: { message: 'Not mocked' } });
    });
    await page.goto(base + '/admin/audit?resourceId=' + account, { timeout: 55000, waitUntil: 'domcontentloaded' });
    const row = page.getByRole('row').filter({ hasText: 'Testovací účet' });
    await row.waitFor();
    await row.focus();
    await page.keyboard.press('Enter');
    const dialog = page.getByRole('dialog', { name: 'Detail auditní události', exact: true });
    const close = dialog.getByRole('button', { name: 'Zavřít', exact: true });
    await dialog.waitFor();
    assert(await close.evaluate(el => document.activeElement === el));
    assert((await dialog.locator('pre').textContent()).includes(payload));
    const box = await dialog.boundingBox();
    assert(box && box.x >= 0 && box.x + box.width <= 321, 'Inspector fits a 320 px viewport');
    assert(await dialog.evaluate(el => el.scrollWidth <= el.clientWidth + 1), 'Payload scroll must stay inside the inspector');
    await page.keyboard.press('Escape');
    await dialog.waitFor({ state: 'hidden' });
    assert(await row.evaluate(el => document.activeElement === el));
    assert.deepEqual(scopes, [account], 'No unscoped audit read or reload when inspecting');
    assert.deepEqual(errors, []);
    console.log('Audit inspector browser check passed: scoped results, focus and narrow drawer at 320 px.');
  } finally { await context.close(); }
}
