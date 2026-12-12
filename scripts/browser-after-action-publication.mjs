import assert from 'node:assert/strict';

export async function checkAfterActionPublication(browser, base) {
  const event = 'ad577a03-3fe0-47ac-9276-3af97f662f51';
  const user = 'ad577a03-3fe0-47ac-9276-3af97f662f52';
  const now = new Date().toISOString();
  const operation = { id: event, name: 'Isolated after-action fixture', status: 'ACTIVE', startsAt: now, endsAt: null, timezone: 'Europe/Prague' };
  const path = '/events/' + event + '/evaluation/after-action';
  const report = { eventId: event, status: 'LOCKED', generatedAt: now, objectivesCount: 0, observationsCount: 0, objectives: [], recentObservations: [], unitSummaries: [] };
  const prePublicationTasks = { completed: 1, eligible: 4, cancelled: 0 };
  const publishedTasks = { completed: 3, eligible: 4, cancelled: 0 };
  const context = await browser.newContext({ serviceWorkers: 'block', locale: 'cs-CZ', viewport: { width: 390, height: 844 } });
  try {
    await context.addCookies([{ name: 'cyris_session', value: 'fixture-only', url: base }]);
    const page = await context.newPage();
    page.setDefaultTimeout(12000);
    const errors = [];
    let mode = 'verified';
    let publishAttempts = 0;
    page.on('pageerror', err => errors.push(err.message));
    await page.route(base + '/api/**', route => {
      const url = new URL(route.request().url());
      if (url.pathname === '/api/events/' + event + '/evaluation/publish' && route.request().method() === 'POST') {
        ++publishAttempts;
        mode = 'already-published';
        return route.fulfill({ status: 503, json: { message: 'Synthetic outcome unavailable' } });
      }
      if (route.request().method() !== 'GET') {
        errors.push('Unexpected request in the synthetic after-action fixture');
        return route.abort();
      }
      if (url.pathname === '/api/auth/me') return route.fulfill({ json: { user: { id: user, email: 'isolated@example.invalid', displayName: 'Fixture evaluator' }, memberships: [{ eventId: event, status: 'ACTIVE', permissions: ['evaluation.read', 'evaluation.publish'], roleNames: [], unitIds: [] }], platformPermissions: [] } });
      if (url.pathname === '/api/events') return route.fulfill({ json: [operation] });
      if (url.pathname === '/api/preferences/me') return route.fulfill({ json: { locale: 'cs', timezone: 'Europe/Prague' } });
      if (url.pathname === '/api' + path) {
        if (mode === 'temporary') return route.fulfill({ status: 503, json: { message: 'Synthetic list failure' } });
        if (mode === 'foreign') return route.fulfill({ json: { ...report, eventId: user } });
        const published = mode === 'already-published';
        return route.fulfill({ json: { ...report, status: published ? 'PUBLISHED' : 'LOCKED', taskCompletion: published ? publishedTasks : prePublicationTasks } });
      }
      if (url.pathname.endsWith('/operational-holds/current')) return route.fulfill({ json: { eventId: event, generatedAt: now, holds: [] } });
      return route.fulfill({ status: 404, json: { message: 'Not mocked' } });
    });
    await page.goto(base + path, { timeout: 55000, waitUntil: 'domcontentloaded' });
    const main = page.locator('#workspace-main');
    const publish = main.getByRole('button', { name: 'Zveřejnit výsledky', exact: true });
    const print = main.getByRole('button', { name: 'Tisknout A4', exact: true });
    const refresh = main.getByRole('button', { name: 'Obnovit', exact: true });
    const summary = main.getByRole('heading', { name: 'Souhrn operace', exact: true });
    await summary.waitFor();
    const tasks = main.getByRole('region', { name: 'Plnění operačních úkolů', exact: true });
    await tasks.getByText(/^25\s*%$/).waitFor();
    assert(await publish.isEnabled());
    mode = 'temporary';
    await refresh.click();
    await main.getByText('Vyhodnocení se nepodařilo načíst.', { exact: true }).waitFor();
    assert(await publish.isDisabled());
    assert(await print.isDisabled());
    assert.equal(await summary.count(), 0);
    mode = 'foreign';
    await refresh.click();
    await main.getByText('Vyhodnocení není dostupné.', { exact: true }).waitFor();
    assert(await publish.isDisabled());
    assert(await print.isDisabled());
    mode = 'verified';
    await refresh.click();
    await summary.waitFor();
    await publish.click();
    const dialog = main.getByRole('dialog', { name: 'Zveřejnit závěrečné vyhodnocení?' });
    await dialog.getByRole('button', { name: 'Potvrdit zveřejnění', exact: true }).click();
    await main.getByText(/Zveřejnění se nepodařilo potvrdit/).waitFor();
    assert.equal(publishAttempts, 1);
    assert(await publish.isDisabled());
    assert.equal(await dialog.count(), 0);
    assert(await print.isDisabled());
    await refresh.click();
    await summary.waitFor();
    assert(await publish.isDisabled(), 'The current report is already published; do not send a second request');
    assert(await print.isEnabled());
    await tasks.getByText(/^75\s*%$/).waitFor();
    await page.emulateMedia({ media: 'print' });
    const printed = page.locator('.cyris-print-root');
    await printed.getByText(/^75\s*%$/).waitFor();
    assert.equal(await printed.getByText(/^25\s*%$/).count(), 0, 'Print must use the fresh, verified result');
    assert.equal(publishAttempts, 1);
    assert.deepEqual(errors, []);
    console.log('After-action browser check passed: transient and wrong-scope state, intentional confirmation, reconciliation without repeat publish.');
  } finally { await context.close(); }
}
