import assert from 'node:assert/strict';

async function waitForFixture(work, label) {
  let timer;
  try {
    await Promise.race([work, new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error('Timed out waiting for ' + label)), 12000);
    })]);
  } finally { clearTimeout(timer); }
}

export async function checkAdminUnitScope(browser, base, width = 390) {
  const operationA = '69af7da9-de8a-455b-a247-96ea32de7b11';
  const operationB = '69af7da9-de8a-455b-a247-96ea32de7b12';
  const actor = '69af7da9-de8a-455b-a247-96ea32de7b13';
  const stamp = '2026-12-10T12:15:00Z';
  const ctx = await browser.newContext({serviceWorkers: 'block', locale: 'cs-CZ', viewport: {width, height: 844}});
  let slowA = false, denyB = false, releaseA, releaseB;
  const validateA = new Promise(resolve => { releaseA = resolve; });
  const validateB = new Promise(resolve => { releaseB = resolve; });
  const writes = [];
  let startedA, startedB;
  const pendingA = new Promise(resolve => {startedA = resolve;});
  const pendingB = new Promise(resolve => {startedB = resolve;});
  try {
    await ctx.addCookies([{name: 'cyris_session', value: 'synthetic-unit-scope', url: base}]);
    await ctx.addInitScript(event => localStorage.setItem('cyris_selected_event', event), operationA);
    await ctx.route(base + '/api/**', async route => {
      const current = new URL(route.request().url()).pathname;
      if (route.request().method() !== 'GET') {
        writes.push(current);
        return route.abort();
      }
      if (current === '/api/auth/me') return route.fulfill({json: {
        user: {id: actor, email: 'admin@example.invalid', displayName: 'Ukázkový správce'},
        memberships: [operationA, operationB].map(eventId => ({eventId, status: 'ACTIVE',
          permissions: ['event.read', 'unit.manage'], roleNames: [], unitIds: []})),
        platformPermissions: ['platform.manage'],
      }});
      if (current === '/api/events') return route.fulfill({json: [operationA, operationB].map((id, i) => ({
        id, name: i === 0 ? 'Ukázková operace A' : 'Ukázková operace B', status: 'ACTIVE', startsAt: stamp,
      }))});
      if (current === '/api/preferences/me') return route.fulfill({json: {locale: 'cs', timezone: 'Europe/Prague'}});
      if (current === '/api/events/' + operationA + '/units') {
        if (slowA) {
          startedA();
          await validateA;
        }
        try {
          await route.fulfill({json: [{id: '69af7da9-de8a-455b-a247-96ea32de7b14',
            name: 'Jednotka pouze A', slug: 'unit-a', kind: 'TEAM', capabilities: [], createdAt: stamp}]});
        } catch (error) {
          if (!slowA) throw error;
          // The old request may already have been canceled by switching scope.
        }
        return;
      }
      if (current === '/api/events/' + operationB + '/units') {
        startedB();
        await validateB;
        return denyB ? route.fulfill({status: 403, json: {message: 'Přístup k jednotkám byl odebrán.'}})
          : route.fulfill({json: [{id: '69af7da9-de8a-455b-a247-96ea32de7b15', name: 'Jednotka pouze B',
            slug: 'unit-b', kind: 'TEAM', capabilities: [], createdAt: stamp}]});
      }
      return route.fulfill({status: 404, json: {message: 'Fixture only'}});
    });
    const page = await ctx.newPage();
    page.setDefaultTimeout(12000);
    await page.goto(base + '/admin/units', {timeout: 55000, waitUntil: 'domcontentloaded'});
    const picker = page.getByRole('combobox', {name: 'Vybrat operaci'});
    const createLink = page.getByRole('link', {name: 'Nový tým', exact: true});
    const createDisabled = page.getByRole('button', {name: 'Nový tým', exact: true});
    const old = page.getByText('Jednotka pouze A', {exact: true});
    const current = page.getByText('Jednotka pouze B', {exact: true});
    const compactList = page.getByRole('list', {name: 'Týmy', exact: true});
    const oldCard = compactList.getByText('Jednotka pouze A', {exact: true});
    const currentCard = compactList.getByText('Jednotka pouze B', {exact: true});
    const refresh = page.getByRole('button', {name: 'Obnovit', exact: true});
    await oldCard.waitFor();
    assert.equal(await createLink.isVisible(), true);
    assert.equal(await createDisabled.count(), 0);
    slowA = true;
    await refresh.click();
    await waitForFixture(pendingA, 'original operation refresh');
    await picker.focus();
    await picker.selectOption(operationB);
    await waitForFixture(pendingB, 'new operation fetch');
    assert.equal(await old.count(), 0);
    assert.equal(await createLink.count(), 0);
    assert.equal(await createDisabled.isDisabled(), true);
    assert.equal(await picker.evaluate(el => el === document.activeElement), true);
    releaseB();
    await currentCard.waitFor();
    releaseA();
    await refresh.waitFor();
    assert.equal(await old.count(), 0);
    assert.equal(await createLink.isVisible(), true);
    denyB = true;
    await refresh.click();
    await page.getByRole('alert').getByText('Přístup k jednotkám byl odebrán.').waitFor();
    assert.equal(await current.count(), 0);
    assert.equal(await createLink.count(), 0);
    assert.equal(await createDisabled.isDisabled(), true);
    denyB = false;
    await refresh.click();
    await currentCard.waitFor();
    assert.equal(await old.count(), 0);
    assert.deepEqual(writes, []);
    console.log('Admin units: switching operations clears previous rows and disables edits until the selected operation loads.');
  } finally {
    releaseA?.();
    releaseB?.();
    await ctx.close();
  }
}
