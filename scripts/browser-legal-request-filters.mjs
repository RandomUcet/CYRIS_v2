import {join} from 'node:path';
import assert from 'node:assert/strict';

export async function checkLegalRequestFilters(browser, base, width = 320) {
  const event = 'ad577a03-3fe0-47ac-9276-3af97f662f11';
  const user = 'ad577a03-3fe0-47ac-9276-3af97f662f12';
  const now = new Date().toISOString();
  const operation = { id: event, name: 'Isolated legal fixture', status: 'ACTIVE', startsAt: now, endsAt: null, timezone: 'Europe/Prague' };
  const makeRequest = (id, status, subject, dueAt, kind = 'DOCUMENT', eventId = event) => ({
    id, eventId, status, subject, dueAt, kind, createdAt: now, revision: 1, details: 'Synthetic fixture only',
    history: [], canOpenCase: false, canRespond: false,
  });
  const overdue = makeRequest('overdue', 'OPEN', 'Neuzavřená žádost', '2020-01-01T00:00:00.000Z');
  const completed = {
    ...makeRequest('complete', 'FULFILLED', 'Vyřízený posudek', null, 'LAB_REPORT'),
    response: 'Závěr laboratoře', linkedResource: { id:'lab-14', type:'lab_analysis', identifier:'LAB-014', title:'Rozbor' },
    history: [
      {id:'item-1',status:'IN_PROGRESS',createdAt:now,response:'Příloha',linkedResource:{id:'for-1',type:'forensic_analysis',identifier:'FOR-001',title:'Nález'}},
      {id:'item-2',status:'IN_PROGRESS',createdAt:now,response:'Bez přístupu',linkedResourceId:'private-id'},
    ],
  };
  const pending = { ...makeRequest('ad577a03-3fe0-47ac-9276-3af97f662f13', 'IN_PROGRESS', 'Rozpracovaná žádost', null), canRespond: true };
  const foreign = makeRequest('ad577a03-3fe0-47ac-9276-3af97f662f14', 'OPEN', 'Jiná operace', overdue.dueAt, 'DOCUMENT', user);
  const long = makeRequest('long', 'OPEN', 'Nezalomený'.repeat(20), null);
  const context = await browser.newContext({ serviceWorkers: 'block', locale: 'cs-CZ', viewport: { width, height: 844 } });
  try {
    await context.addCookies([{ name: 'cyris_session', value: 'fixture-only', url: base }]);
    const page = await context.newPage();
    page.setDefaultTimeout(12000);
    const errors = [];
    let listReads = 0;
    let mode = 'normal';
    let pendingRevision = 1;
    const replies = [];
    let releaseRead;
    let noticeRead;
    page.on('pageerror', err => errors.push(err.message));
    await page.route(base + '/api/**', async route => {
      const url = new URL(route.request().url());
      if (route.request().method() === 'POST' && url.pathname === '/api/events/' + event + '/legal-requests/' + pending.id + '/reply') {
        replies.push(route.request().postDataJSON());
        pendingRevision++;
        return route.fulfill({ status: 201, json: { ...pending, revision: pendingRevision } });
      }
      if (route.request().method() !== 'GET') {
        errors.push('Unexpected request in the synthetic legal fixture');
        return route.abort();
      }
      if (url.pathname === '/api/auth/me') return route.fulfill({ json: { user: { id: user, email: 'isolated@example.invalid', displayName: 'Fixture participant' }, memberships: [{ eventId: event, status: 'ACTIVE', permissions: ['court.request.read', 'court.request.create', 'court.request.respond', 'court.read'], roleNames: [], unitIds: [] }], platformPermissions: [] } });
      if (url.pathname === '/api/events') return route.fulfill({ json: [operation] });
      if (url.pathname === '/api/preferences/me') return route.fulfill({ json: { locale: 'cs', timezone: 'Europe/Prague' } });
      if (url.pathname === '/api/events/' + event + '/legal-requests') {
        ++listReads;
        if (mode === 'held-outage') await new Promise(resolve => { releaseRead = resolve; noticeRead?.(); });
        if (mode === 'held-outage' || mode === 'outage' || mode === 'denied') return route.fulfill({
          status: mode === 'denied' ? 403 : 503, json: { message: 'Fixture implementation detail (not for display)' },
        });
        if (mode === 'malformed') return route.fulfill({ json: { unexpected: true } });
        return route.fulfill({ json: mode === 'empty' ? [] : [{ ...pending, revision: pendingRevision }, overdue, completed, foreign, long] });
      }
      if (url.pathname.endsWith('/operational-holds/current')) return route.fulfill({ json: { eventId: event, generatedAt: now, holds: [] } });
      return route.fulfill({ status: 404, json: { message: 'Not mocked' } });
    });
    await page.goto(base + '/events/' + event + '/legal-requests', { timeout: 55000, waitUntil: 'domcontentloaded' });
    const main = page.locator('.legal-inbox-workspace');
    const status = main.getByLabel('Stav', { exact: true });
    const deadline = main.getByLabel('Termín', { exact: true });
    const search = main.getByRole('searchbox', { name: 'Hledat' });
    const lateRow = main.getByRole('article').filter({ hasText: overdue.subject });
    const doneRow = main.getByRole('article').filter({ hasText: completed.subject });
    const lateShortcut = main.getByRole('button', { name: 'Po termínu · 1', exact: true });
    await lateRow.waitFor();
    assert.equal(await main.getByRole('article').count(), 4);
    assert(await main.evaluate(el => el.scrollWidth <= el.clientWidth + 1), 'Inbox fits the viewport despite an unbroken subject');
    const settledReads = listReads;
    await lateShortcut.click();
    assert.equal(await lateShortcut.getAttribute('aria-pressed'), 'true');
    assert(await lateRow.isVisible());
    assert.equal(await doneRow.count(), 0);
    await status.selectOption('FULFILLED');
    assert.equal(await deadline.inputValue(), 'ALL');
    await doneRow.waitFor();
    assert.equal(await lateRow.count(), 0);
    await deadline.selectOption('OVERDUE');
    assert.equal(await status.inputValue(), 'PENDING');
    await lateRow.waitFor();
    await status.selectOption('OPEN');
    assert.equal(await deadline.inputValue(), 'OVERDUE');
    assert.equal(await lateShortcut.getAttribute('aria-pressed'), 'false', 'Open plus overdue is narrower than the shortcut');
    await main.getByRole('button', { name: 'Vymazat filtry', exact: true }).click();
    assert.equal(await deadline.inputValue(), 'ALL');
    assert.equal(await status.inputValue(), 'ALL');
    assert(await search.evaluate(el => document.activeElement === el));
    assert.equal(await main.getByText('Jiná operace', { exact: true }).count(), 0);
    assert.equal(listReads, settledReads, 'Local filters must not refetch or mutate requests');
    const refresh = main.getByRole('button', { name: 'Obnovit', exact: true });
    const retry = main.getByRole('button', { name: 'Zkusit znovu', exact: true });
    const create = main.getByRole('button', { name: 'Nová žádost', exact: true });
    await create.waitFor();
    const activeRow = main.getByRole('article').filter({ hasText: pending.subject });
    const detail = main.locator('#legal-request-detail');
    await search.fill('Rozpracovaná');
    await activeRow.waitFor();
    await detail.getByRole('button', { name: 'Vyřídit žádost', exact: true }).click();
    const draft = detail.getByRole('textbox', { name: 'Odpověď / závěr', exact: true });
    const send = detail.getByRole('button', { name: 'Odeslat odpověď', exact: true });
    await draft.fill('Rozepsaná syntetická odpověď');
    assert(await send.isEnabled());
    await search.fill('žádná shoda');
    assert(await detail.isHidden());
    await search.fill('');
    const activeButton = activeRow.getByRole('button');
    await activeButton.click();
    assert(await detail.evaluate(el => el === document.activeElement));
    await detail.press('Escape');
    assert(await activeButton.evaluate(el => el === document.activeElement));
    await activeButton.press('End');
    const doneButton = doneRow.getByRole('button');
    assert(await doneButton.evaluate(el => el === document.activeElement));
    assert.equal(await doneButton.getAttribute('aria-current'),'true');
    assert(await draft.isHidden());
    assert.equal(await detail.getByRole('link').count(),1);
    const result = detail.getByRole('link',{name:/LAB-014/});
    assert.equal(await result.getAttribute('href'),'/events/'+event+'/lab/lab-14');
    assert.equal(await result.getAttribute('target'),'_blank');
    await detail.locator('summary').click();
    assert.equal(await detail.getByRole('link',{name:/FOR-001/}).getAttribute('href'),'/events/'+event+'/forensics/for-1');
    assert.equal(await detail.getByRole('link').count(),2);
    for(const size of [width,1440]){
      await page.setViewportSize({width:size,height:900});
      assert(await main.evaluate(el => el.scrollWidth <= el.clientWidth + 1));
      if(process.env.CYRIS_BROWSER_ARTIFACTS) await page.screenshot({path:join(process.env.CYRIS_BROWSER_ARTIFACTS,'legal-queue-'+size+'.png'),fullPage:true});
    }
    await page.setViewportSize({width,height:844});
    await activeButton.click();
    await detail.getByRole('button',{name:'Zpět na seznam'}).click();
    assert(await activeButton.evaluate(el => el === document.activeElement));
    assert.equal(await draft.inputValue(), 'Rozepsaná syntetická odpověď');
    assert.deepEqual(replies, []);
    assert.equal(listReads,settledReads);
    await search.fill('Rozpracovaná');
    mode = 'held-outage';
    const requestHeld = new Promise(resolve => { noticeRead = resolve; });
    await refresh.click();
    try {
      await main.getByText('Načítám žádosti…', { exact: true }).waitFor();
      await Promise.race([requestHeld, new Promise(resolve => setTimeout(resolve, 2000))]);
      assert(releaseRead, 'refresh reached the held synthetic request');
      assert(await activeRow.isVisible());
      assert(await send.isDisabled());
      assert.equal(await draft.inputValue(), 'Rozepsaná syntetická odpověď');
    } finally {
      if (releaseRead) releaseRead();
    }
    await main.getByText('Žádosti se nepodařilo načíst.', { exact: true }).waitFor();
    await main.getByText('Zobrazuji naposledy načtené žádosti.', { exact: false }).waitFor();
    assert(await activeRow.isVisible());
    assert(await send.isDisabled());
    assert(await create.isDisabled());
    assert.equal(await draft.inputValue(), 'Rozepsaná syntetická odpověď');
    assert.equal(await main.getByText('Fixture implementation detail (not for display)', { exact: true }).count(), 0);
    assert.equal(await main.getByText('Zatím žádné žádosti', { exact: true }).count(), 0);

    mode = 'normal';
    await retry.click();
    await main.getByText('1 / 4 žádostí', { exact: true }).waitFor();
    assert(await send.isEnabled());
    assert.equal(await draft.inputValue(), 'Rozepsaná syntetická odpověď');
    assert.equal(await search.inputValue(), 'Rozpracovaná');
    assert.equal(await main.getByRole('article').count(), 1);
    pendingRevision = 2;
    await refresh.click();
    await detail.getByRole('alert').filter({hasText:'Žádost se mezitím změnila'}).waitFor();
    assert.equal(await draft.inputValue(), 'Rozepsaná syntetická odpověď');
    assert(await send.isDisabled());
    assert.deepEqual(replies, []);
    const review = detail.getByRole('button', { name: 'Pokračovat s aktuální verzí', exact: true });
    await review.press('Enter');
    assert(await draft.evaluate(el => el === document.activeElement));
    assert(await send.isEnabled());
    assert.deepEqual(replies, []);
    await send.click();
    await detail.getByRole('button', { name: 'Vyřídit žádost', exact: true }).waitFor();
    assert.deepEqual(replies, [{ expectedRevision: 2, status: 'FULFILLED', response: 'Rozepsaná syntetická odpověď' }]);
    // Start another draft to keep the separate revoked-access check meaningful.
    await detail.getByRole('button', { name: 'Vyřídit žádost', exact: true }).click();
    await draft.fill('Jiná rozepsaná odpověď');
    mode = 'denied';
    await refresh.click();
    await main.getByText('Přístup k žádostem není povolen.', { exact: true }).waitFor();
    assert.equal(await retry.count(), 0);
    assert.equal(await create.count(), 0);
    assert.equal(await activeRow.count(), 0);
    assert.equal(await draft.count(), 0);
    mode = 'malformed';
    await refresh.click();
    await main.getByText('Žádosti se nepodařilo načíst.', { exact: true }).waitFor();
    assert.equal(await main.getByText('Zatím žádné žádosti', { exact: true }).count(), 0);
    mode = 'empty';
    await retry.click();
    await main.getByText('Zatím žádné žádosti', { exact: true }).waitFor();
    assert.equal(await search.inputValue(), 'Rozpracovaná');

    // A personal task must select the addressed request, never the first overdue row.
    mode = 'normal';
    const inbox = base + '/events/' + event + '/legal-requests';
    await page.goto(inbox + '?request=' + pending.id + '&from=my-work&kind=COURT_REQUEST&page=2', { waitUntil: 'domcontentloaded' });
    await detail.getByRole('heading', { name: /Rozpracovaná žádost/ }).waitFor();
    assert.equal(await activeButton.getAttribute('aria-current'), 'true');
    assert.equal(await main.getByRole('link', { name: 'Zpět do přehledu Moje práce' }).getAttribute('href'),
      '/events/' + event + '/my-work?kind=COURT_REQUEST&page=2');
    assert.equal(await detail.getByRole('link').count(), 0, 'No whole-case grant');
    await page.goto(inbox + '?request=' + foreign.id, { waitUntil: 'domcontentloaded' });
    await main.getByText('Odkazovaná žádost není dostupná.', { exact: true }).waitFor();
    assert.equal(await main.locator('[aria-current="true"]').count(), 0);
    assert.equal(await detail.locator('#legal-request-title').count(), 0);
    await activeButton.click();
    await detail.getByRole('heading', { name: /Rozpracovaná žádost/ }).waitFor();
    assert.equal(replies.length, 1, 'Following a link never sends a reply');
    assert.deepEqual(errors, []);
    console.log('Legal reply revision: a refresh keeps the draft, blocks the old revision, and only explicit review followed by submit sends the new revision.');
    console.log('Legal inbox browser check passed: status/deadline consistency, mobile, focus, event scope, outage recovery with retained disabled draft, denial, and confirmed empty.');
  } finally { await context.close(); }
  await checkLegalRequestLocales(browser, base);
}

// Keep the populated inbox and assigned reply in the chosen language.
async function checkLegalRequestLocales(browser, base) {
  const event='ad577a03-3fe0-47ac-9276-3af97f662f11', user='ad577a03-3fe0-47ac-9276-3af97f662f12';
  const now='2020-01-02T16:20:00Z';
  const operation={id:event,name:'Ukázkové cvičení',status:'ACTIVE',startsAt:now,endsAt:null,timezone:'Europe/Prague'};
  const request={id:'pending',eventId:event,status:'IN_PROGRESS',subject:'REQ-014 · Podklad ke spisu',dueAt:'2020-02-01T10:00:00Z',kind:'DOCUMENT',createdAt:now,revision:2,details:'Pouze syntetická data.',history:[],canOpenCase:true,courtCaseId:'c-test',canRespond:true};
  for(const [locale, width, copy] of [
   ['de',390,['Anfragen','Version 2','Antworten','Frist','Überfällig','In der Gerichtsakte öffnen','Auf Anfrage antworten','Antwortstatus','Antwort / Ergebnis','Verfügbare Unterlage anhängen','Antwort senden','Abbrechen']],
   ['pl',1440,['wniosków','Wersja 2','Odpowiedzi','Termin','Po terminie','Otwórz w sprawie sądowej','Odpowiedz na wniosek','Status odpowiedzi','Odpowiedź / wnioski','Dołącz dostępny materiał','Wyślij odpowiedź','Anuluj']],
  ]){
   const context=await browser.newContext({locale,viewport:{width,height:844},serviceWorkers:'block'});
   await context.addCookies([{name:'cyris_session', value:'fixture-only', url:base}]);
   try {
   const page=await context.newPage(); const writes=[];
   page.setDefaultTimeout(12000);
   await page.route(base+'/api/**',async route=>{
    const path=new URL(route.request().url()).pathname;
    if(route.request().method()!=='GET'){writes.push(path);return route.abort();}
    if(path==='/api/auth/me')return route.fulfill({json:{user:{id:user,email:'legal@example.invalid',displayName:'Test'},memberships:[{eventId:event,status:'ACTIVE',permissions:['court.request.read','court.request.create','court.request.respond','court.read'],roleNames:[],unitIds:[]}],platformPermissions:[]}});
    if(path==='/api/events')return route.fulfill({json:[operation]});
    if(path==='/api/preferences/me')return route.fulfill({json:{locale,timezone:'Europe/Prague'}});
    if(path.endsWith('/legal-requests'))return route.fulfill({json:[request]});
    if(path.endsWith('/operational-holds/current'))return route.fulfill({json:{eventId:event,generatedAt:now,holds:[]}});
    return route.fulfill({status:404,json:{message:'Only isolated fixture data'}});
   });
   await page.goto(base+'/events/'+event+'/legal-requests',{waitUntil:'domcontentloaded',timeout:55000});
   const main=page.locator('.legal-inbox-workspace'), row=main.getByRole('article').filter({hasText:request.subject});
   await row.waitFor({timeout:30000});
   await main.getByRole('status').filter({hasText:'1 / 1 '+copy[0]}).waitFor();
   const detail = main.locator('#legal-request-detail');
   for(const label of copy.slice(1,5))await detail.getByText(label,{exact:false}).first().waitFor();
   const caseLink=detail.getByRole('link',{name:copy[5],exact:true});
   await caseLink.waitFor();
   assert.equal(await caseLink.getAttribute('href'),'/events/'+event+'/court/c-test?tab=requests&request=pending');
   assert.equal(await caseLink.getAttribute('target'),'_blank');
   await detail.getByRole('button',{name:copy[6],exact:true}).click();
   await detail.locator('label').filter({hasText:copy[7]}).locator('select').waitFor();
   await detail.getByRole('textbox',{name:copy[8],exact:true}).fill('Syntetická odpověď.');
   await detail.getByText(copy[9],{exact:true}).first().waitFor();
   assert(await detail.getByRole('button',{name:copy[10],exact:true}).isEnabled());
   await detail.getByRole('button',{name:copy[11],exact:true}).click();
   assert.deepEqual(writes,[]);
   console.log(locale,width,'Populated queue and reply controls localized; no writes');
   } finally {
     await context.close();
   }
  }
}
