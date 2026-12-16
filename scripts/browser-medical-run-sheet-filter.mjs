import assert from 'node:assert/strict';

export async function checkMedicalRunSheetFilter(browser, base, width = 390) {
  const event = '6caa7d31-b911-491d-8cb6-29ac70bcde11';
  const user = '6caa7d31-b911-491d-8cb6-29ac70bcde12';
  const stamp = '2026-12-10T12:15:00Z';
  const path = '/events/' + event + '/medical';
  const baseRow = {eventId: event, status: 'TRANSFERRED', transferredAt: stamp,
    openedAt: stamp, createdAt: stamp, updatedAt: stamp, triageCategory: 'MINOR', visibility: 'UNIT'};
  const record = {...baseRow, id: '6caa7d31-b911-491d-8cb6-29ac70bcde13',
    medicalNumber: 'MED-FILTER-01', personDisplayName: 'Zkušební figurant', assignedUnitName: 'Łódź'};
  const other = {...baseRow, id: '6caa7d31-b911-491d-8cb6-29ac70bcde14',
    medicalNumber: 'MED-FILTER-02', personDisplayName: 'Druhý figurant', assignedUnitName: 'Syntetický tým', triageCategory: 'DELAYED'};
  const ctx = await browser.newContext({serviceWorkers: 'block', locale: 'cs-CZ', viewport: {width, height: 844}});
  const writes = [];
  let printFailure = 0;
  let responseMode = 'records';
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
      if (current === '/api' + path + '/' + record.id) return route.fulfill({json: {...record, observations:[], interventions:[], timeline:[]}});
      if (current === '/api' + path) return printFailure
        ? route.fulfill({status: printFailure, json: {message: 'Fixture implementation detail'}})
        : route.fulfill({json: responseMode === 'unverified' ? [record, {...other,eventId: other.id}] : responseMode === 'empty' ? [] : [record, other]});
      return route.fulfill({status: 404, json: {message: 'Fixture only'}});
    });
    const page = await ctx.newPage();
    page.setDefaultTimeout(12000);
    await page.goto(base + path + '?view=transfers', {timeout: 55000, waitUntil: 'domcontentloaded'});
    const workspace = page.locator('#workspace-main');
    const matching = workspace.getByText('MED-FILTER-01', {exact: true});
    const excluded = workspace.getByText('MED-FILTER-02', {exact: true});
    const search = page.getByRole('searchbox', {name: 'Vyhledat zdravotnický záznam'});
    const triage = page.getByRole('combobox', {name: 'Filtrovat podle triáže'});
    await matching.waitFor();
    await excluded.waitFor();
    await triage.selectOption('MINOR');
    await search.fill('lodz med-filter-01 zkusebni');
    await excluded.waitFor({state: 'hidden'});
    await matching.waitFor();
    const open=workspace.getByRole('link',{name:/MED-FILTER-01/});
    await open.press('Enter');
    await page.waitForURL(base+path+'/'+record.id);
    await page.getByRole('heading',{name:/MED-FILTER-01/}).waitFor();
    assert.equal(new URL(page.url()).search,'','The search text must not appear in the detail URL');
    const back=page.getByRole('link',{name:'Zpět na přehled',exact:true});
    assert.equal(await back.getAttribute('href'),path+'?view=transfers');
    await back.press('Enter');
    await matching.waitFor();
    assert.equal(await excluded.count(),0);
    assert.equal(await search.inputValue(),'lodz med-filter-01 zkusebni');
    assert.equal(await triage.inputValue(),'MINOR');
    assert.equal(new URL(page.url()).search,'?view=transfers','The list return also keeps the search term off the URL');
    printFailure = 503;
    const [print] = await Promise.all([
      ctx.waitForEvent('page'), page.getByRole('button', {name: 'Tisk přehledu / PDF'}).click(),
    ]);
    const printError = print.getByRole('alert').getByText('Zdravotnický přehled se nepodařilo načíst.', {exact: true});
    await printError.waitFor({timeout: 30000});
    assert.equal(await print.getByText('MED-FILTER-01', {exact: true}).count(), 0);
    const printUrl = print.url();
    printFailure = 0;
    await print.getByRole('button', {name: 'Zkusit znovu', exact: true}).press('Enter');
    assert.equal(print.url(), printUrl);
    await print.getByText('MED-FILTER-01', {exact: true}).waitFor({timeout: 30000});
    assert.equal(await print.getByText('MED-FILTER-02', {exact: true}).count(), 0);
    assert.equal(new URL(print.url()).searchParams.get('view'), 'transfers');
    assert.equal(new URL(print.url()).searchParams.get('triage'), 'MINOR');
    await print.close();
    printFailure = 403;
    const [denied] = await Promise.all([
      ctx.waitForEvent('page'), page.getByRole('button', {name: 'Tisk přehledu / PDF'}).click(),
    ]);
    await denied.getByRole('alert').getByText('Zdravotnické záznamy nejsou přístupné.', {exact: true}).waitFor();
    assert.equal(await denied.getByRole('button', {name: 'Zkusit znovu'}).count(), 0);
    assert.equal(await denied.getByText('MED-FILTER-01', {exact: true}).count(), 0);
    await denied.close();
    const allRecords = page.getByRole('button', {name: /^Všechny záznamy/});
    const printButton = page.getByRole('button', {name: 'Tisk přehledu / PDF'});
    const refresh = page.getByRole('button', {name:'Obnovit', exact:true});
    const retryList = page.getByRole('button', {name:'Zkusit znovu', exact:true});
    await refresh.click();
    await page.getByRole('alert').getByText('Zdravotnické záznamy nejsou přístupné.',{exact:true}).waitFor();
    assert.equal(await allRecords.textContent(),'Všechny záznamy');
    assert(await printButton.isDisabled());
    assert.equal(await retryList.count(),0);
    assert.equal(await matching.count(),0);
    printFailure=0;
    responseMode='unverified';
    await refresh.click();
    await page.getByRole('alert').getByText('Zdravotnický přehled se nepodařilo načíst.',{exact:true}).waitFor();
    assert.equal(await allRecords.textContent(),'Všechny záznamy');
    assert.equal(await matching.count(),0);
    responseMode='empty';
    await retryList.click();
    await page.getByRole('button', {name:'Všechny záznamy (0)',exact:true}).waitFor();
    assert(await printButton.isEnabled());
    assert.equal(await search.inputValue(),'lodz med-filter-01 zkusebni');
    assert.equal(await triage.inputValue(),'MINOR');
    responseMode='records';
    await refresh.click();
    await matching.waitFor();
    assert.equal(await excluded.count(),0);
    await search.fill('nenalezeny zaznam');
    await page.getByText('Žádné odpovídající zdravotnické záznamy', {exact: true}).waitFor();
    await page.getByRole('button', {name: 'Zrušit filtry', exact: true}).press('Enter');
    await matching.waitFor();
    await excluded.waitFor();
    assert.equal(new URL(page.url()).searchParams.get('view'), 'transfers');
    assert.equal(await search.inputValue(), '');
    assert.equal(await triage.inputValue(), '');
    assert.equal(await search.evaluate(el => el === document.activeElement), true);
    await page.goto(base+path+'/'+record.id,{waitUntil:'domcontentloaded'});
    await back.waitFor();
    assert.equal(await back.getAttribute('href'),path,'Direct entry must not inherit another list view');
    assert.deepEqual(writes, []);
    console.log('Medical run sheet: detail return preserves the transfer view and filters without exposing the search in the URL; retry preserves filtered print in the same tab, a declined read shows no records, and clearing filters keeps the current view.');
  } finally {
    await ctx.close();
  }
}
