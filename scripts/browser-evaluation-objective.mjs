import assert from 'node:assert/strict';

export async function checkEvaluationObjective(browser, base) {
  const event = '0edc0b10-2a56-45a1-8678-7d93c1e3be31';
  const user = '0edc0b10-2a56-45a1-8678-7d93c1e3be32';
  const id = '0edc0b10-2a56-45a1-8678-7d93c1e3be34';
  const now = new Date().toISOString();
  const operation = { id: event, name: 'Isolated evaluation fixture', status: 'ACTIVE', startsAt: now, endsAt: null, timezone: 'Europe/Prague' };
  const ctx = await browser.newContext({ serviceWorkers: 'block', locale: 'cs-CZ', viewport: { width: 390, height: 844 } });
  const errors = [], posted = [];
  let saved = null, status = 422, canManage = true, releaseSend;
  let observationsStatus = 200, failRefreshAfterSave = false;
  const waitSend = new Promise(resolve => { releaseSend = resolve; });
  try {
    await ctx.addCookies([{ name: 'cyris_session', value: 'fixture-only', url: base }]);
    const page = await ctx.newPage();
    page.setDefaultTimeout(12000);
    page.on('pageerror', err => errors.push(err.message));
    await page.route(base + '/api/**', async route => {
      const path = new URL(route.request().url()).pathname;
      const method = route.request().method();
      if (path === '/api/events/' + event + '/evaluation/objectives' && method === 'POST') {
        const payload = route.request().postDataJSON();
        posted.push(payload);
        await waitSend;
        if (status !== 201) return route.fulfill({ status, json: { message: 'Synthetic rejection' } });
        saved = { ...payload, id, eventId: event, criteria: [] };
        if (failRefreshAfterSave) observationsStatus = 503;
        return route.fulfill({ status, json: saved });
      }
      if (method !== 'GET') {
        errors.push('Unexpected request in the synthetic objective fixture');
        return route.abort();
      }
      if (path === '/api/auth/me') return route.fulfill({ json: { user: { id: user, email: 'isolated@example.invalid', displayName: 'Hodnotitel' }, memberships: [{ eventId: event, status: 'ACTIVE', permissions: ['evaluation.read', ...(canManage ? ['evaluation.manage'] : [])], roleNames: [], unitIds: [] }], platformPermissions: [] } });
      if (path === '/api/events') return route.fulfill({ json: [operation] });
      if (path === '/api/preferences/me') return route.fulfill({ json: { locale: 'cs', timezone: 'Europe/Prague' } });
      if (path === '/api/notifications') return route.fulfill({ json: { unreadCount: 0, newItems: [], earlierItems: [] } });
      if (path.endsWith('/evaluation/objectives')) return route.fulfill({ json: saved ? [saved] : [] });
      if (path.endsWith('/evaluation/observations')) return route.fulfill({
        status: observationsStatus, json: observationsStatus === 200 ? [] : { message: 'Synthetic refresh failure' },
      });
      return route.fulfill({ status: 404, json: { message: 'Not mocked' } });
    });
    const path = '/events/' + event + '/evaluation';
    await page.goto(base + path, { timeout: 55000, waitUntil: 'domcontentloaded' });
    const open = page.getByRole('button', { name: 'Nový cíl', exact: true });
    const dialog = page.getByRole('dialog', { name: 'Přidat cíl hodnocení', exact: true });
    const code = dialog.getByLabel('Kód cíle');
    const title = dialog.getByLabel('Název');
    const desc = dialog.getByLabel('Popis');
    const weight = dialog.getByLabel('Váha');
    const create = dialog.getByRole('button', { name: 'Vytvořit cíl', exact: true });
    await open.click();
    await code.waitFor();
    await page.waitForFunction(() => document.activeElement?.id.endsWith('-obj-code'));
    await code.fill('OBJ-42');
    await title.fill('Kontrola evidence');
    await weight.fill('1.5');
    await create.click();
    assert.equal(await desc.evaluate(el => el.validity.valueMissing), true);
    assert.equal(await weight.evaluate(el => el.validity.stepMismatch), true);
    assert.equal(posted.length, 0);
    await desc.fill('Ověřit úplnost záznamu.');
    await weight.fill('3');
    await create.click();
    await dialog.getByRole('button', { name: 'Vytvářím cíl…', exact: true }).waitFor();
    assert(await code.isDisabled());
    await page.keyboard.press('Escape');
    assert(await dialog.isVisible());
    releaseSend();
    await dialog.getByRole('alert').getByText('Cíl se nepodařilo uložit. Zkontrolujte zadané údaje.', { exact: true }).waitFor();
    assert.equal(posted.length, 1);
    assert.equal(await desc.inputValue(), 'Ověřit úplnost záznamu.');
    status = 503;
    await create.click();
    await dialog.getByRole('alert').getByText(/Uložení se nepodařilo ověřit/).waitFor();
    assert.equal(posted.length, 2);
    assert.equal(await code.inputValue(), 'OBJ-42');
    await dialog.getByRole('button', { name: 'Zavřít', exact: true }).click();
    await dialog.waitFor({ state: 'hidden' });
    await open.click();
    assert.equal(await desc.inputValue(), 'Ověřit úplnost záznamu.');
    status = 201;
    await create.click();
    await page.getByText('Kontrola evidence', { exact: true }).waitFor();
    await dialog.waitFor({ state: 'hidden' });
    assert.equal(posted.length, 3);
    assert.deepEqual(posted[2], { code: 'OBJ-42', title: 'Kontrola evidence', description: 'Ověřit úplnost záznamu.', weight: 3, status: 'ACTIVE' });
    assert(await open.evaluate(node => document.activeElement === node));

    failRefreshAfterSave = true;
    await open.click();
    await page.waitForFunction(() => document.activeElement?.id.endsWith('-obj-code'));
    await code.fill('OBJ-43');
    await title.fill('Kontrola druhého cíle');
    await desc.fill('Ověřit uložení po výpadku čtení.');
    await weight.fill('2');
    assert(await create.evaluate(button => button.form?.checkValidity()), 'Second objective form must be valid before submission');
    const [savedResponse] = await Promise.all([
      page.waitForResponse(response => response.request().method() === 'POST'
        && new URL(response.url()).pathname === '/api/events/' + event + '/evaluation/objectives'),
      create.press('Enter'),
    ]);
    assert.equal(savedResponse.status(), 201, 'Mutation succeeds before the subsequent read outage');
    await dialog.waitFor({ state: 'hidden' });
    const refresh = page.getByRole('button', { name: 'Obnovit', exact: true });
    await page.waitForFunction(() => document.activeElement?.textContent?.trim() === 'Obnovit');
    assert(await refresh.isVisible());
    assert.equal(await open.count(), 0);
    assert.equal(await page.getByText('Kontrola druhého cíle', { exact: true }).count(), 0);
    assert.equal(posted.length, 4);
    observationsStatus = 200;
    await refresh.click();
    await page.getByText('Kontrola druhého cíle', { exact: true }).waitFor();
    assert.equal(posted.length, 4);

    canManage = false;
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.getByText('Kontrola druhého cíle', { exact: true }).waitFor();
    assert.equal(await open.count(), 0);

    await page.setViewportSize({ width: 320, height: 844 });
    const main = page.locator('#workspace-main');
    const navigation = main.getByRole('navigation', { name: 'Pohledy hodnocení' });
    const observations = navigation.getByRole('link', { name: 'Pozorování (0)', exact: true });
    const objectives = navigation.getByRole('link', { name: 'Cíle (1)', exact: true });
    const afterAction = main.getByRole('link', { name: 'Vyhodnocení cvičení', exact: true });
    assert.equal(await objectives.getAttribute('aria-current'), 'page');
    assert.equal(await afterAction.getAttribute('href'), path + '/after-action');
    for (const link of [afterAction, observations, objectives]) {
      const box = await link.boundingBox();
      assert(box && box.x >= 0 && box.x + box.width <= 320, 'Evaluation link fits at 320 px');
    }
    await observations.focus();
    await page.keyboard.press('Enter');
    await page.waitForURL(base + path + '/observations');
    await main.getByText('Nejsou zaznamenána žádná pozorování.', { exact: true }).waitFor();
    assert.equal(await observations.getAttribute('aria-current'), 'page');
    await page.goBack();
    await main.getByText('Kontrola druhého cíle', { exact: true }).waitFor();
    assert.equal(await objectives.getAttribute('aria-current'), 'page');
    const table = main.getByRole('table', { name: 'Cíle', exact: true });
    const row = table.getByRole('row').filter({ hasText: 'Kontrola druhého cíle' });
    const cells = row.getByRole('cell');
    assert.equal(await cells.count(), 5);
    assert.deepEqual(await cells.allTextContents(), [
      'OBJ-43', 'Kontrola druhého cíleOvěřit uložení po výpadku čtení.Pozorování', 'KategorieObecná', 'Váha2', 'Kritéria0',
    ]);
    const scopedLink = row.getByRole('link', { name: 'Pozorování: OBJ-43 — Kontrola druhého cíle', exact: true });
    assert.equal(await scopedLink.getAttribute('href'), path + '/observations?objective=' + id);
    const scopedBox = await scopedLink.boundingBox();
    assert(scopedBox && scopedBox.x >= 0 && scopedBox.x + scopedBox.width <= 320, 'Objective-specific observations link fits at 320 px');
    const visibleCells = await Promise.all((await cells.all()).map(cell => cell.boundingBox()));
    assert(visibleCells.every(box => box && box.x >= 0 && box.x + box.width <= 320), 'All objective values fit on mobile');
    const [mobileCode, mobileName] = visibleCells;
    assert(mobileName.y > mobileCode.y, 'On mobile, name and description stack under the code');
    await page.setViewportSize({ width: 1440, height: 900 });
    const [desktopCode, desktopName] = await Promise.all([cells.nth(0).boundingBox(), cells.nth(1).boundingBox()]);
    assert(desktopCode && desktopName && desktopCode.y === desktopName.y && desktopName.x > desktopCode.x,
      'On desktop, name and code stay on the same table row');
    assert.equal(await table.getByRole('columnheader', { name: 'Kritéria', exact: true }).count(), 1);
    assert.equal(posted.length, 4);
    assert.deepEqual(errors, []);
    console.log('Evaluation objective at 390 px: labels and keyboard focus, required description and whole-number weight, refusal preserves draft; reader has no create action.');
  } finally {
    releaseSend();
    await ctx.close();
  }
}
