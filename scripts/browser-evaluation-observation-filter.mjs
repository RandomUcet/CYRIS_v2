import assert from 'node:assert/strict';

export async function checkEvaluationObservationFilter(browser, base, width = 390) {
  const event = '0edc0b10-2a56-45a1-8678-7d93c1e3be31';
  const user = '0edc0b10-2a56-45a1-8678-7d93c1e3be32';
  const operation = { id: event, name: 'Ukázková operace', status: 'ACTIVE', startsAt: '2026-12-10T12:00:00Z' };
  const observations = Array.from({length: 50}, (_, index) => ({
    id: 'observation-' + index, eventId: event, observedAt: operation.startsAt,
    note: 'Zkušební pozorování ' + index, ...(index === 0 ? {relatedResourceType: 'evidence', relatedResourceIdentifier: 'EV-105', relatedResourceTitle: 'Příloha měření'} : {}), result: index === 0 ? 'MET' : 'NOT_MET',
  }));
  const ctx = await browser.newContext({serviceWorkers: 'block', locale: 'cs-CZ', viewport: {width, height: 844}});
  const reads = [], writes = [], pickerReads = [];
  const evidence = '0edc0b10-2a56-45a1-8678-7d93c1e3be80';
  let pickerStatus = 503;
  const savedNote = 'Syntetické pozorování mimo filtr';
  try {
    await ctx.addCookies([{name: 'cyris_session', value: 'synthetic-evaluation-filter', url: base}]);
    await ctx.route(base + '/api/**', route => {
      const url = new URL(route.request().url()), path = url.pathname;
      if (route.request().method() !== 'GET') {
        writes.push({ path, method: route.request().method(), body: route.request().postDataJSON() });
        if (route.request().method() === 'POST' && path.endsWith('/evaluation/observations')) {
          return route.fulfill({status: 201, json: {
            id: 'observation-saved', eventId: event, observedAt: operation.startsAt,
            note: savedNote, result: 'NOT_MET', score: route.request().postDataJSON().score,
          }});
        }
        return route.abort();
      }
      if (path === '/api/auth/me') return route.fulfill({json: {
        user: {id: user, email: 'evaluation@example.invalid', displayName: 'Hodnotitel'},
        memberships: [{eventId: event, status: 'ACTIVE', permissions: ['evaluation.read', 'evaluation.observe'], roleNames: [], unitIds: []}],
        platformPermissions: [],
      }});
      if (path === '/api/search') {
        pickerReads.push([url.searchParams.get('q'),url.searchParams.get('eventId'),url.searchParams.get('types')]);
        if(pickerStatus!==200) return route.fulfill({status:pickerStatus,json:{message:'Synthetic read failure'}});
        return route.fulfill({json:{total:1,results:[{id:evidence,canonicalId:evidence,eventId:event,type:'evidence',title:'Doklad měření',highlights:[],tags:[]}]}});
      }
      if (path === '/api/events') return route.fulfill({json: [operation]});
      if (path === '/api/preferences/me') return route.fulfill({json: {locale: 'cs', timezone: 'Europe/Prague'}});
      if (path.endsWith('/evaluation/objectives')) return route.fulfill({json: []});
      if (path.endsWith('/evaluation/observations')) {
        reads.push(url.searchParams.get('limit'));
        return route.fulfill({json: observations});
      }
      return route.fulfill({status: 404, json: {message: 'Not mocked'}});
    });
    const page = await ctx.newPage();
    page.setDefaultTimeout(12000);
    await page.goto(base + '/events/' + event + '/evaluation/observations', {waitUntil: 'domcontentloaded', timeout: 55000});
    const filter = page.getByRole('combobox', {name: 'Filtrovat podle hodnocení'});
    const hint = page.getByText('Seznam zobrazuje posledních 50 pozorování, ne součet za celou operaci.');
    const first = page.getByText('Zkušební pozorování 0', {exact: true});
    const second = page.getByText('Zkušební pozorování 1', {exact: true});
    await hint.waitFor();
    await filter.selectOption('MET');
    await first.waitFor();
    await second.waitFor({state: 'hidden'});
    await page.getByRole('status').getByText('Zobrazeno: 1 / 50').waitFor();
    await filter.selectOption('UNOBSERVED');
    await page.getByText('Tomuto hodnocení neodpovídá žádné načtené pozorování.').waitFor();
    await page.getByRole('status').getByText('Zobrazeno: 0 / 50').waitFor();
    const search = page.getByRole('searchbox', {name: 'Hledat v poznámkách a připojených záznamech'});
    await search.fill('zkusebni EV-105 mereni');
    await page.getByText('Těmto filtrům neodpovídá žádné načtené pozorování.').waitFor();
    await filter.selectOption('MET');
    await first.waitFor();
    await second.waitFor({state: 'hidden'});
    await page.getByRole('status').getByText('Zobrazeno: 1 / 50').waitFor();
    await search.fill('nenalezeno');
    const reset = page.getByRole('button', {name: 'Zrušit filtry'});
    await reset.focus();
    await reset.press('Enter');
    await second.waitFor();
    assert.equal(await search.inputValue(), '');
    assert.equal(await filter.inputValue(), '');
    assert.equal(await search.evaluate(el => el === document.activeElement), true);
    assert.ok(reads.length > 0 && reads.every(x => x === '50'));
    assert.deepEqual(writes, []);
    await filter.selectOption('MET');
    await search.fill('zkusebni EV-105');
    await page.getByLabel('Hodnocení', {exact: true}).selectOption('NOT_MET');
    const note = page.getByLabel('Poznámka k pozorování');
    const score = page.getByRole('spinbutton',{name:'Body (nepovinné)'});
    const save = page.getByRole('button', {name: 'Uložit pozorování'});
    await note.fill(savedNote);
    const picker=page.getByRole('combobox',{name:'Související záznam (nepovinné)',exact:true});
    const retry=page.getByRole('button',{name:'Zkusit znovu',exact:true});
    await picker.fill('EV-105');
    await retry.waitFor();
    await picker.press('Tab');
    assert.equal(await retry.evaluate(el=>el===document.activeElement),true);
    pickerStatus=200;
    await retry.press('Enter');
    const evidenceOption=page.getByRole('option',{name:/Doklad měření/});
    await evidenceOption.waitFor();
    assert.equal(await picker.evaluate(el=>el===document.activeElement),true);
    assert.deepEqual(pickerReads,[['EV-105',event,'evidence'],['EV-105',event,'evidence']]);
    assert.equal(await note.inputValue(),savedNote);
    pickerStatus=403;
    await picker.fill('EV-106');
    await page.getByRole('alert').filter({hasText:'Synthetic read failure'}).waitFor();
    assert.equal(await retry.count(),0);
    assert.equal(await evidenceOption.count(),0);
    assert.deepEqual(writes,[]);
    await picker.clear();
    console.log('Record picker: a temporary search failure can be retried by keyboard without losing the query or note; access denial has no retry action.');
    await page.getByText('Celá čísla od 0 do 100.',{exact:true}).waitFor();
    for (const invalid of ['2.5','101']) {
      await score.fill(invalid);
      await save.click();
      await page.getByRole('alert').getByText('Zadejte celé číslo od 0 do 100, nebo nechte body prázdné.',{exact:true}).waitFor();
      assert.equal(await score.getAttribute('aria-invalid'),'true');
      assert.equal(await score.evaluate(el=>el===document.activeElement),true);
      assert.equal(await note.inputValue(),savedNote);
      assert.deepEqual(writes,[]);
    }
    await score.fill('0');
    assert.equal(await score.getAttribute('aria-invalid'),null);
    await save.click();
    await page.getByRole('status').getByText('Pozorování bylo uloženo. Aktuální filtr ho skrývá.').waitFor();
    assert.equal(await filter.inputValue(), 'MET');
    const savedRow = page.getByText(savedNote, {exact: true});
    assert.equal(await savedRow.count(), 0);
    const show = page.getByRole('button', {name: 'Zobrazit uložené pozorování'});
    await show.focus();
    await show.press('Enter');
    await savedRow.waitFor();
    assert.equal(await filter.inputValue(), 'NOT_MET');
    assert.equal(await search.inputValue(), '');
    assert.equal(await page.evaluate(text => document.activeElement?.textContent.includes(text), savedNote), true);
    assert.deepEqual(writes, [{path: '/api/events/' + event + '/evaluation/observations', method: 'POST',
      body: {observationType: 'NOTE', note: savedNote, result: 'NOT_MET', score: 0}}]);
    console.log('Evaluation score: decimals and out-of-range values are explained without a POST; zero saves the unchanged note.');
    console.log('Evaluation observations: search combines note and linked evidence without accents, resets on keyboard and reveals a saved row without another write.');
  } finally {
    await ctx.close();
  }
}
