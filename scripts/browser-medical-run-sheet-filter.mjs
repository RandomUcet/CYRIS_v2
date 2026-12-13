import assert from 'node:assert/strict';

export async function checkMedicalRunSheetFilter(browser, base, width = 390) {
  const event = '6caa7d31-b911-491d-8cb6-29ac70bcde11';
  const user = '6caa7d31-b911-491d-8cb6-29ac70bcde12';
  const stamp = '2026-12-10T12:15:00Z';
  const path = '/events/' + event + '/medical';
  const baseRow = {eventId: event, status: 'TRANSFERRED', transferredAt: stamp,
    openedAt: stamp, updatedAt: stamp, triageCategory: 'MINOR', visibility: 'UNIT'};
  const record = {...baseRow, id: '6caa7d31-b911-491d-8cb6-29ac70bcde13',
    medicalNumber: 'MED-FILTER-01', personDisplayName: 'Zkušební figurant', assignedUnitName: 'Łódź'};
  const other = {...baseRow, id: '6caa7d31-b911-491d-8cb6-29ac70bcde14',
    medicalNumber: 'MED-FILTER-02', personDisplayName: 'Druhý figurant', assignedUnitName: 'Syntetický tým', triageCategory: 'DELAYED'};
  const ctx = await browser.newContext({serviceWorkers: 'block', locale: 'cs-CZ', viewport: {width, height: 844}});
  const writes = [];
  try {
    await ctx.addCookies([{name: 'cyris_session', value: 'synthetic-medical-filter', url: base}]);
    await ctx.route(base + '/api/**', route => {
      const current = new URL(route.request().url()).pathname;
      if (route.request().method() !== 'GET') {
        writes.push(current);
        return route.abort();
      }
      if (current === '/api/auth/me') return route.fulfill({json: {
        user: {id: user, email: 'medical@example.invalid', displayName: 'Ukázkový zdravotník'},
        memberships: [{eventId: event, status: 'ACTIVE', permissions: ['event.read', 'medical.read'], roleNames: [], unitIds: []}],
        platformPermissions: [],
      }});
      if (current === '/api/events') return route.fulfill({json: [{id: event, name: 'Ukázková operace', status: 'ACTIVE', startsAt: stamp}]});
      if (current === '/api/preferences/me') return route.fulfill({json: {locale: 'cs', timezone: 'Europe/Prague'}});
      if (current === '/api' + path) return route.fulfill({json: [record, other]});
      return route.fulfill({status: 404, json: {message: 'Fixture only'}});
    });
    const page = await ctx.newPage();
    page.setDefaultTimeout(12000);
    await page.goto(base + path + '?view=transfers', {timeout: 55000, waitUntil: 'domcontentloaded'});
    const matching = page.getByText('MED-FILTER-01', {exact: true});
    const excluded = page.getByText('MED-FILTER-02', {exact: true});
    const search = page.getByRole('searchbox', {name: 'Vyhledat zdravotnický záznam'});
    const triage = page.getByRole('combobox', {name: 'Filtrovat podle triáže'});
    await matching.waitFor();
    await excluded.waitFor();
    await triage.selectOption('MINOR');
    await search.fill('lodz med-filter-01 zkusebni');
    await excluded.waitFor({state: 'hidden'});
    await matching.waitFor();
    const [print] = await Promise.all([
      ctx.waitForEvent('page'), page.getByRole('button', {name: 'Tisk přehledu / PDF'}).click(),
    ]);
    await print.getByText('MED-FILTER-01', {exact: true}).waitFor({timeout: 30000});
    assert.equal(await print.getByText('MED-FILTER-02', {exact: true}).count(), 0);
    assert.equal(new URL(print.url()).searchParams.get('view'), 'transfers');
    assert.equal(new URL(print.url()).searchParams.get('triage'), 'MINOR');
    await print.close();
    await search.fill('nenalezeny zaznam');
    await page.getByText('Žádné odpovídající zdravotnické záznamy', {exact: true}).waitFor();
    await page.getByRole('button', {name: 'Zrušit filtry', exact: true}).press('Enter');
    await matching.waitFor();
    await excluded.waitFor();
    assert.equal(new URL(page.url()).searchParams.get('view'), 'transfers');
    assert.equal(await search.inputValue(), '');
    assert.equal(await triage.inputValue(), '');
    assert.equal(await search.evaluate(el => el === document.activeElement), true);
    assert.deepEqual(writes, []);
    console.log('Medical run sheet: the same scoped diacritic-insensitive search is used on screen and in print; clearing filters keeps the current view.');
  } finally {
    await ctx.close();
  }
}
