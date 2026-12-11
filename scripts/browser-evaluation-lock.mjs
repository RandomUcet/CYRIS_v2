import assert from 'node:assert/strict';

export async function checkEvaluationLock(browser, base) {
  const event = 'ad577a03-3fe0-47ac-9276-3af97f662f81';
  const user = 'ad577a03-3fe0-47ac-9276-3af97f662f82';
  const id = 'ad577a03-3fe0-47ac-9276-3af97f662f83';
  const now = new Date().toISOString();
  const operation = { id: event, name: 'Ukázková operace', status: 'ACTIVE', startsAt: now, endsAt: null, timezone: 'Europe/Prague' };
  const path = '/events/' + event + '/evaluation';
  const context = await browser.newContext({ serviceWorkers: 'block', locale: 'cs-CZ', viewport: { width: 390, height: 844 } });
  try {
    await context.addCookies([{ name: 'cyris_session', value: 'fixture-only', url: base }]);
    const page = await context.newPage();
    page.setDefaultTimeout(12000);
    const errors = [];
    let mayLock = true;
    let readOutage = false;
    let state = 'ACTIVE';
    let writes = 0;
    let hasObservation = true;
    page.on('pageerror', err => errors.push(err.message));
    await context.route(base + '/api/**', route => {
      const url = new URL(route.request().url());
      const method = route.request().method();
      if (url.pathname === '/api' + path + '/lock' && method === 'POST') {
        ++writes;
        state = 'LOCKED';
        readOutage = true;
        return route.fulfill({ status: 503, json: { message: 'Synthetic interruption after acknowledged server-side change' } });
      }
      if (method !== 'GET') {
        errors.push('Unexpected request in the synthetic evaluation-lock fixture');
        return route.abort();
      }
      if (url.pathname === '/api/auth/me') return route.fulfill({ json: { user: { id: user, email: 'isolated@example.invalid', displayName: 'Testovací hodnotitel' }, memberships: [{ eventId: event, status: 'ACTIVE', permissions: ['evaluation.read', ...(mayLock ? ['evaluation.lock', 'evaluation.manage', 'evaluation.observe'] : [])], roleNames: [], unitIds: [] }], platformPermissions: [] } });
      if (url.pathname === '/api/events') return route.fulfill({ json: [operation] });
      if (url.pathname === '/api/preferences/me') return route.fulfill({ json: { locale: 'cs', timezone: 'Europe/Prague' } });
      if (url.pathname === '/api' + path + '/objectives') return readOutage
        ? route.fulfill({ status: 503, json: { message: 'Synthetic read outage' } })
        : route.fulfill({ json: [{ id, eventId: event, code: 'OBJ-1', title: 'Testovací cíl', status: state, weight: 1, criteria: [] }] });
      if (url.pathname === '/api' + path + '/observations') return route.fulfill({ json: hasObservation ? [{ id: 'fixture-note', eventId: event, observedAt: now, note: 'Uložené testovací pozorování' }] : [] });
      return route.fulfill({ status: 404, json: { message: 'Not mocked' } });
    });
    await page.goto(base + path, { timeout: 55000, waitUntil: 'domcontentloaded' });
    const trigger = page.getByRole('button', { name: 'Uzamknout hodnocení', exact: true });
    const dialog = page.getByRole('dialog', { name: 'Uzamknout hodnocení této operace?', exact: true });
    const cancel = dialog.getByRole('button', { name: 'Zrušit', exact: true });
    const confirm = dialog.getByRole('button', { name: 'Potvrdit uzamčení', exact: true });
    const refresh = page.getByRole('button', { name: 'Obnovit', exact: true });
    const addObjective = page.getByRole('button', { name: 'Nový cíl', exact: true });
    await addObjective.waitFor();
    await trigger.press('Enter');
    await dialog.waitFor();
    await page.waitForFunction(() => document.activeElement?.textContent?.trim() === 'Zrušit');
    assert(await cancel.isVisible());
    await page.keyboard.press('Escape');
    await dialog.waitFor({ state: 'hidden' });
    assert.equal(writes, 0);
    await trigger.press('Enter');
    await dialog.waitFor();
    await page.waitForFunction(() => document.activeElement?.textContent?.trim() === 'Zrušit');
    await confirm.press('Enter');
    await page.getByRole('alert').getByText(/Uzamčení se nepodařilo potvrdit/).waitFor();
    await dialog.waitFor({ state: 'hidden' });
    assert.equal(await trigger.count(), 0);
    assert.equal(writes, 1);
    readOutage = false;
    await refresh.click();
    await page.getByRole('status').getByText('Hodnocení je uzamčeno.', { exact: true }).waitFor();
    assert.equal(await trigger.count(), 0);
    assert.equal(writes, 1);
    assert.equal(await addObjective.count(), 0, 'Locked evaluations do not offer adding an objective');

    const authorObservation = page.getByRole('heading', { name: 'Zaznamenat pozorování', exact: true });
    const emptyReadOnly = page.getByText('Nejsou zaznamenána žádná pozorování.', { exact: true });
    await page.goto(base + path + '/observations', { timeout: 55000, waitUntil: 'domcontentloaded' });
    await page.getByText('Hodnocení je uzamčeno.', { exact: true }).waitFor();
    await page.getByText('Uložené testovací pozorování', { exact: true }).waitFor();
    assert.equal(await authorObservation.count(), 0);

    state = 'PUBLISHED';
    hasObservation = false;
    await refresh.click();
    await page.getByRole('status').getByText('Hodnocení je zveřejněno.', { exact: true }).waitFor();
    await emptyReadOnly.waitFor();
    assert.equal(await trigger.count(), 0);
    assert.equal(await addObjective.count(), 0);
    assert.equal(await authorObservation.count(), 0);
    state = 'ACTIVE';
    await refresh.click();
    await authorObservation.waitFor();
    await addObjective.waitFor();
    assert.equal(await emptyReadOnly.count(), 0);
    mayLock = false;
    await page.goto(base + path, { timeout: 55000, waitUntil: 'domcontentloaded' });
    await page.getByText('Testovací cíl', { exact: true }).waitFor();
    assert.equal(await trigger.count(), 0);
    assert.equal(writes, 1);
    assert.deepEqual(errors, []);
    console.log('Evaluation lock at 390px: keyboard cancel, one explicit write, fresh verification after outage, no action when locked, published or read-only; finalized state hides authoring without hiding observations.');
  } finally { await context.close(); }
}
