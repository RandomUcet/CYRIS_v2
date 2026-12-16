import assert from 'node:assert/strict';

export async function checkEvidenceReportTabs(browser, base) {
  const event = 'ad577a03-3fe0-47ac-9276-3af97f662f21';
  const user = 'ad577a03-3fe0-47ac-9276-3af97f662f22';
  const id = 'ad577a03-3fe0-47ac-9276-3af97f662f23';
  const analysisId = 'ad577a03-3fe0-47ac-9276-3af97f662f24';
  const now = new Date().toISOString();
  const operation = { id: event, name: 'Isolated evidence fixture', status: 'ACTIVE', startsAt: now, endsAt: null, timezone: 'Europe/Prague' };
  const path = '/events/' + event + '/evidence/' + id;
  const securedAt = '2026-12-10T02:23:00.000Z';
  const evidence = { id, eventId: event, title: 'Testovací inventární položka', evidenceNumber: 'EVD-443', status: 'REGISTERED', evidenceType: 'DOCUMENT', createdAt: now, updatedAt: now, currentHolderName: 'Fixture custody' };
  const report = { id: analysisId, eventId: event, analysisNumber: 'LAB-448', evidenceIds: [id], analysisType: 'Fixture analysis', status: 'APPROVED', reportAvailable: true, conclusion: 'Schválený závěr testovací žádanky' };
  const context = await browser.newContext({ serviceWorkers: 'block', locale: 'cs-CZ', viewport: { width: 390, height: 844 } });
  try {
    await context.addCookies([{ name: 'cyris_session', value: 'fixture-only', url: base }]);
    const page = await context.newPage();
    page.setDefaultTimeout(12000);
    const errors = [];
    let mayReadLab = true;
    let mayReadForensics = false;
    let evidenceSecuredAt = securedAt;
    let locale = 'cs';
    let labReads = 0;
    let historyMode = 'outage';
    let detailReads = 0;
    let forensicReads = 0;
    page.on('pageerror', err => errors.push(err.message));
    await page.route(base + '/api/**', route => {
      const url = new URL(route.request().url());
      if (route.request().method() !== 'GET') {
        errors.push('Unexpected request in the synthetic evidence fixture');
        return route.abort();
      }
      if (url.pathname === '/api/auth/me') return route.fulfill({ json: { user: { id: user, email: 'isolated@example.invalid', displayName: 'Fixture participant' }, memberships: [{ eventId: event, status: 'ACTIVE', permissions: ['evidence.read', 'timeline.read', ...(mayReadLab ? ['lab.read'] : []), ...(mayReadForensics ? ['forensics.read'] : [])], roleNames: [], unitIds: [] }], platformPermissions: [] } });
      if (url.pathname === '/api/events') return route.fulfill({ json: [operation] });
      if (url.pathname === '/api/preferences/me') return route.fulfill({ json: { locale, timezone: 'Europe/Prague' } });
      if (url.pathname === '/api' + path) {
        ++detailReads;
        return route.fulfill({ json: { ...evidence, securedAt: evidenceSecuredAt, custodyHistory: [], relationships: [] } });
      }
      if (url.pathname === '/api/resources/' + id + '/timeline') {
        if (historyMode === 'outage' || historyMode === 'denied') return route.fulfill({status: historyMode === 'outage' ? 503 : 403, json: {message: 'Fixture detail'}});
        return route.fulfill({json: {items: historyMode === 'empty' ? [] : [{
          id: analysisId, eventId: event, resourceId: id, title: 'Převzetí syntetického dokumentu',
          occurredAt: now, activityType: 'evidence.received', visibility: 'EVENT',
        }], nextCursor: null}});
      }
      if (url.pathname === '/api/events/' + event + '/lab') {
        ++labReads;
        assert.equal(url.searchParams.get('evidenceId'), id);
        return route.fulfill({ json: [report] });
      }
      if (url.pathname === '/api/events/' + event + '/forensics') ++forensicReads;
      if (url.pathname.endsWith('/operational-holds/current')) return route.fulfill({ json: { eventId: event, generatedAt: now, holds: [] } });
      return route.fulfill({ status: 404, json: { message: 'Not mocked' } });
    });
    const direct = base + path + '?from=fixture&tab=lab';
    await page.goto(direct, { timeout: 55000, waitUntil: 'domcontentloaded' });
    const sections = page.getByRole('group', { name: 'Části záznamu' });
    const lab = sections.getByRole('button', { name: 'Laboratorní rozbory' });
    const overview = sections.getByRole('button', { name: 'Přehled', exact: true });
    const result = page.getByText(report.conclusion);
    await result.waitFor();
    assert.equal(await lab.getAttribute('aria-pressed'), 'true');
    assert.equal(await page.getByRole('link', { name: 'Protokol / tisk' }).getAttribute('href'), '/events/' + event + '/lab/' + analysisId + '/print');
    await overview.click();
    await result.waitFor({ state: 'hidden' });
    assert.equal(new URL(page.url()).search, '?from=fixture');
    await page.goBack();
    await result.waitFor();
    await page.goForward();
    await result.waitFor({ state: 'hidden' });
    await lab.click();
    await result.waitFor();
    assert.equal(page.url(), direct);
    const readsBeforeDenial = labReads;
    mayReadLab = false;
    await page.reload({ waitUntil: 'domcontentloaded' });
    await overview.waitFor();
    assert.equal(await overview.getAttribute('aria-pressed'), 'true');
    assert.equal(await lab.count(), 0);
    assert.equal(await result.count(), 0);
    assert.equal(labReads, readsBeforeDenial, 'Restricted tab must not load reports');
    await page.goto(base + path + '?tab=forensics', { waitUntil: 'domcontentloaded' });
    await overview.waitFor();
    assert.equal(await overview.getAttribute('aria-pressed'), 'true');
    assert.equal(forensicReads, 0);
    await page.goto(base + path + '?tab=unknown', { waitUntil: 'domcontentloaded' });
    await overview.waitFor();
    assert.equal(await overview.getAttribute('aria-pressed'), 'true');
    mayReadLab = true;
    mayReadForensics = true;
    for (const [language, name, labels] of [
      ['cs', 'Části záznamu', ['Přehled', 'Řetězec předání 0', 'Časová osa 0', 'Vazby 0', 'Digitální forenzní analýzy', 'Laboratorní rozbory']],
      ['en', 'Record sections', ['Overview', 'Chain of Custody 0', 'Timeline 0', 'Relations 0', 'Digital forensic requests', 'Lab requests']],
      ['de', 'Abschnitte des Eintrags', ['Übersicht', 'Beweismittelkette 0', 'Zeitleiste 0', 'Verknüpfungen 0', 'Digitale Forensik', 'Laboranalysen']],
      ['pl', 'Sekcje rekordu', ['Przegląd', 'Łańcuch przekazania 0', 'Oś czasu 0', 'Powiązania 0', 'Analizy informatyki śledczej', 'Analizy laboratoryjne']],
    ]) {
      locale = language;
      await page.goto(direct, { waitUntil: 'domcontentloaded' });
      await result.waitFor();
      const translated = page.getByRole('group', { name, exact: true });
      const expected = [...labels];
      // The timeline can include a registration event. Verify its label independently from the count.
      expected[2] = expected[2].replace(/ 0$/, '');
      for (const [index, label] of expected.entries()) {
        const button = index === 2 ? translated.getByRole('button', { name: new RegExp('^' + label + '$') }) : translated.getByRole('button', { name: label, exact: true });
        await button.waitFor();
        assert.equal(await button.getAttribute('aria-pressed'), String(index === 5));
      }
      assert.equal(await translated.getByRole('button').count(), labels.length);
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
      assert.equal(page.url(), direct);
    }
    assert.equal(forensicReads, 0, 'Showing a translated tab must not fetch it');

    locale = 'cs';
    await page.goto(direct, { waitUntil: 'domcontentloaded' });
    const header = page.locator('.record-header');
    await header.getByText('Dokument', { exact: true }).waitFor();
    await header.getByRole('button', { name: 'Podrobnosti záznamu', exact: true }).click();
    const inspector = page.getByRole('complementary', { name: 'Podrobnosti důkazu' });
    await inspector.getByText('Dokument', { exact: true }).waitFor();
    assert.equal(await inspector.locator('time').getAttribute('datetime'), securedAt);
    await page.keyboard.press('Escape');
    await inspector.waitFor({ state: 'hidden' });
    const openLabel = header.getByRole('button', { name: 'Vytisknout štítek důkazu', exact: true });
    const sticker = page.getByRole('dialog', { name: 'Identifikační štítek důkazu' });
    await openLabel.click();
    await sticker.getByText('Typ: Dokument', { exact: true }).waitFor();
    assert.equal(await sticker.locator('[class~="evidence-label-box"] time').getAttribute('datetime'), securedAt);
    assert.equal(await sticker.getByText('ID:', { exact: true }).count(), 0);
    evidenceSecuredAt = null;
    await page.reload({ waitUntil: 'domcontentloaded' });
    await openLabel.click();
    await sticker.getByText('Typ: Dokument', { exact: true }).waitFor();
    assert.equal(await sticker.locator('[class~="evidence-label-box"] time').count(), 0, 'Registration time is not a fallback for an unsecured item');
    locale = 'cs';
    for (const width of [390, 1440]) {
      await page.setViewportSize({width, height: 844});
      historyMode = 'outage';
      await page.goto(base + path + '?from=fixture&tab=timeline', {waitUntil:'domcontentloaded'});
      const failure = page.getByRole('alert').getByText('Historii důkazu se nepodařilo načíst.', {exact: true});
      const empty = page.getByText('Žádné události v historii důkazu', {exact: true});
      const entry = page.getByText('Převzetí syntetického dokumentu', {exact: true});
      const retry = page.getByRole('button', {name:'Zkusit znovu', exact:true});
      await failure.waitFor();
      assert.equal(await empty.count(), 0);
      historyMode = 'ready';
      const originalDetails = detailReads;
      await retry.press('Enter');
      await entry.waitFor();
      assert.equal(detailReads, originalDetails, 'Retry history only, without reloading the evidence');
      assert.equal(page.url(), base + path + '?from=fixture&tab=timeline');
      await overview.click();
      historyMode = 'denied';
      await sections.getByRole('button', {name:'Časová osa', exact:true}).click();
      await page.getByRole('alert').getByText('Historie důkazu není přístupná.', {exact:true}).waitFor();
      assert.equal(await retry.count(), 0);
      assert.equal(await entry.count(), 0);
      await overview.click();
      historyMode = 'empty';
      await sections.getByRole('button', {name:'Časová osa', exact:true}).click();
      await empty.waitFor();
    }
    console.log('Evidence history: the API envelope shows recorded events, retry stays on the same item, and denial is not an empty history.');
    assert.deepEqual(errors, []);
    console.log('Evidence browser check passed: navigable lab deep link and print target, scoped fallback, history at 390 px.');
  } finally { await context.close(); }
  await checkResourceHistoryScreens(browser, base);
}

async function checkResourceHistoryScreens(browser, base) {
  const event='ad577a03-3fe0-47ac-9276-3af97f662f21',id='ad577a03-3fe0-47ac-9276-3af97f662f23',user='ad577a03-3fe0-47ac-9276-3af97f662f22',other='ad577a03-3fe0-47ac-9276-3af97f662f24',stamp='2026-12-14T08:41:00Z';
  let ctx;
  try {
   ctx=await browser.newContext({locale:'cs',viewport:{width:1440,height:900},serviceWorkers:'block'});
   await ctx.addCookies([{name:'cyris_session',value:'fixture-only',url:base}]);
   const writes=[];
   let historyMode = 'entries', incidentListMode = 'ready', examinerLocale = 'cs', forensicEditable = false;
   const firstIncident={id,eventId:event,title:'Výpadek přehledu',description:'Předání měření na severu',incidentNumber:'INC-41',status:'NEW',priority:'HIGH',visibility:'EVENT',createdAt:stamp,updatedAt:stamp};
   const secondIncident={...firstIncident,id:other,title:'Obnova přehledu',description:'Předání měření na jihu',incidentNumber:'INC-42',status:'ACTIVE'};
   await ctx.route(base+'/api/**',async route=>{
   const path=new URL(route.request().url()).pathname;
   if(route.request().method()!=='GET'){writes.push(path);return route.abort();}
   if(path==='/api/auth/me')return route.fulfill({json:{user:{id:user,email:'participant@example.invalid',displayName:'Test'},memberships:[{eventId:event,status:'ACTIVE',permissions:['incident.read','lab.read','forensics.read','timeline.read','event.read'],roleNames:[],unitIds:[]}],platformPermissions:[]}});
   if(path==='/api/events')return route.fulfill({json:[{id:event,name:'Ukázkové cvičení',status:'ACTIVE',startsAt:stamp}]});
   if(path==='/api/preferences/me')return route.fulfill({json:{locale:examinerLocale,timezone:'Europe/Prague'}});
   if(path==='/api/events/'+event+'/registry/persons/'+id)return route.fulfill({json:{id,eventId:event,entityNumber:'PER-41',firstName:'Test',lastName:'Záznam',createdAt:stamp,updatedAt:stamp}});
   if(path==='/api/events/'+event+'/registry/records/'+id+'/actions')return route.fulfill({json:{edit:false,link:false,timeline:true}});
   if(path==='/api/resources/'+id+'/relationships')return route.fulfill({json:[]});
   if(path.endsWith('/operational-holds/current'))return route.fulfill({json:{eventId:event,generatedAt:stamp,holds:[]}});
   if(path==='/api/resources/'+id+'/timeline' && historyMode !== 'entries'){
    if(historyMode === 'empty') return route.fulfill({json:{items:[],total:0,nextCursor:null}});
    return route.fulfill({status:historyMode === 'outage' ? 503 : 403,json:{message:'Only isolated fixture data'}});
   }
   if(path==='/api/resources/'+id+'/timeline')return route.fulfill({json:{items:[{id,resourceId:id,eventId:event,title:'Zapsaná událost cvičení',activityType:'record.created',occurredAt:stamp,visibility:'EVENT'},{id:other,eventId:other,title:'Jiné cvičení',activityType:'record.created',occurredAt:stamp,visibility:'EVENT'}],total:2,nextCursor:null}});
   if(path==='/api/events/'+event+'/incidents'){
    if(incidentListMode !== 'ready')return route.fulfill({status:incidentListMode==='outage'?503:403,json:{message:'Only isolated fixture data'}});
    return route.fulfill({json:[firstIncident,secondIncident]});
   }
   if(path==='/api/events/'+event+'/incidents/'+id)return route.fulfill({json:{id,eventId:event,title:'Ukázkový incident',incidentNumber:'INC-41',status:'REPORTED',priority:'HIGH',createdAt:stamp,updatedAt:stamp,relatedResources:[],relationships:[],linkedResources:[]}});
   if(path==='/api/events/'+event+'/tasks/my-work'){
    const query=new URL(route.request().url()).searchParams;
    const kind=query.get('kind');
    const section=kind==='LAB_ANALYSIS'?'lab':'forensics';
    const title=section==='lab'?'Laboratorní žádanka z druhé stránky':'Forenzní žádanka z druhé stránky';
    return route.fulfill({json:{view:'requested',page:2,limit:50,total:51,availableViews:['personal','requested'],
      availableKinds:['LAB_ANALYSIS','FORENSIC_ANALYSIS'],availableUnits:[],items:[{id,eventId:event,kind,identifier:'WORK-51',
        title,status:'APPROVED',dueAt:null,assignedToUserId:null,assignedUnitId:null,updatedAt:stamp,href:'/events/'+event+'/'+section+'/'+id}]}});
   }
   if(path==='/api/events/'+event+'/lab/'+id)return route.fulfill({json:{id,eventId:event,analysisNumber:'LAB-41',title:'Ukázkový rozbor',analysisType:'DOCUMENT',status:'APPROVED',createdAt:stamp,updatedAt:stamp,evidence:[],evidenceIds:[],relationships:[],requests:[]}});
   if(path==='/api/events/'+event+'/forensics/'+id)return route.fulfill({json:{id,eventId:event,analysisNumber:'FOR-41',priority:'NORMAL',requestedAt:stamp,title:'Ukázková analýza',analysisType:'DOCUMENT',status:forensicEditable?'IN_PROGRESS':'APPROVED',actions:{work:forensicEditable,complete:forensicEditable},purpose:'Zadání zůstává beze změny',createdAt:stamp,updatedAt:stamp,evidence:[],evidenceIds:[],relationships:[],requests:[],findings:'',findingsList:[],indicators:[],acquisitions:[],documents:[]}});
   return route.fulfill({status:404,json:{message:'Only isolated fixture data'}});
   });
   const page=await ctx.newPage();page.setDefaultTimeout(7500);

   for(const [section,label] of [['incidents',/^Časová osa|^Timeline/],['lab',/Historie událostí|^Timeline/],['forensics',/^Časová osa/],['registry/persons',/^Aktivita/]]){
    await page.goto(base+'/events/'+event+'/'+section+'/'+id,{waitUntil:'domcontentloaded',timeout:45000});
    await page.getByRole('button',{name:label}).first().press('Enter',{timeout:20000});
    await page.getByText('Zapsaná událost cvičení',{exact:true}).waitFor();
    assert.equal(await page.getByText('Jiné cvičení',{exact:true}).count(),0);
    console.log(section+': same-operation history entry rendered; other operation omitted.');
   }
   for(const [section,kind,title,width] of [
    ['lab','LAB_ANALYSIS','Laboratorní žádanka z druhé stránky',390],
    ['forensics','FORENSIC_ANALYSIS','Forenzní žádanka z druhé stránky',1440],
   ]){
    const queue=base+'/events/'+event+'/my-work?view=requested&kind='+kind+'&page=2';
    const back=page.getByRole('link',{name:'Zpět do přehledu Moje práce',exact:true});
    assert.equal(await back.count(),0,'Direct record entry has no My Work return');
    await page.setViewportSize({width,height:844});
    await page.goto(queue,{waitUntil:'domcontentloaded'});
    await page.getByRole('link',{name:new RegExp(title)}).click({timeout:20000});
    await back.waitFor();
    assert.equal(new URL(page.url()).pathname,'/events/'+event+'/'+section+'/'+id);
    await back.click();
    await page.getByRole('link',{name:new RegExp(title)}).waitFor();
    assert.equal(page.url(),queue);
   }
   await page.setViewportSize({width:1440,height:844});
   const inspector=page.getByRole('complementary',{name:'Detail incidentu',exact:true});
   const incident=base+'/events/'+event+'/incidents/'+id;
   await page.goto(incident,{waitUntil:'domcontentloaded'});
   await inspector.waitFor();
   await page.setViewportSize({width:390,height:844});
   const show=page.getByRole('button',{name:'Zobrazit detail',exact:true});
   await show.waitFor();
   await inspector.waitFor({state:'hidden'});
   await page.getByRole('button',{name:/^Časová osa|^Timeline/}).click();
   await page.getByText('Zapsaná událost cvičení',{exact:true}).waitFor();
   await show.click();
   await inspector.waitFor();
   assert.equal(await page.getByRole('button',{name:'Skrýt detail',exact:true}).getAttribute('aria-expanded'),'true');
   await inspector.getByRole('button',{name:'Zavřít inspektor'}).click();
   await inspector.waitFor({state:'hidden'});
   assert.equal(await show.getAttribute('aria-expanded'),'false');
   async function reopenTimeline(mode) {
    historyMode = mode;
    await page.goto(incident,{waitUntil:'domcontentloaded'});
    await page.getByRole('button',{name:/^Časová osa|^Timeline/}).click();
   }
   await reopenTimeline('outage');
   await page.getByText('Časovou osu incidentu se nepodařilo načíst.',{exact:true}).waitFor();
   const retry = page.getByRole('button',{name:/zkusit znovu|opakovat|retry/i});
   const empty = page.getByText('Časová osa incidentu je prázdná',{exact:true});
   assert.equal(await empty.count(),0);
   historyMode = 'entries';
   await retry.press('Enter');
   await page.getByText('Zapsaná událost cvičení',{exact:true}).waitFor();
   assert.equal(page.url(),incident);
   await reopenTimeline('denied');
   await page.getByText('Časová osa incidentu není přístupná.',{exact:true}).waitFor();
   assert.equal(await retry.count(),0);
   assert.equal(await page.getByText('Zapsaná událost cvičení',{exact:true}).count(),0);
   await reopenTimeline('empty');
   await empty.waitFor();
   console.log('Incident timeline: unavailable, retried in place, denied and confirmed empty are distinct.');
   await page.goto(base+'/events/'+event+'/incidents?status=REPORTED&priority=HIGH',{waitUntil:'domcontentloaded'});
   const state=page.getByRole('combobox',{name:'Stav',exact:true});
   const priority=page.getByRole('combobox',{name:'Priorita',exact:true});
   const query=page.getByRole('textbox',{name:/Hledat identifikátor, název nebo souhrn incidentu/});
   const first=page.getByRole('row',{name:/Výpadek přehledu/});
   const second=page.getByRole('row',{name:/Obnova přehledu/});
   await first.getByText('Předání měření na severu',{exact:true}).waitFor();
   assert.equal(await state.inputValue(),'NEW');
   assert.equal(await second.count(),0);
   await query.fill('INC-41   mereni severu');
   await first.waitFor();
   await page.waitForURL(u=>u.searchParams.get('q')==='INC-41   mereni severu');
   const refresh=page.getByRole('button',{name:'Obnovit',exact:true});
   incidentListMode='outage';
   await refresh.click();
   await page.getByText('Seznam incidentů se nepodařilo načíst.',{exact:true}).waitFor();
   assert.equal(await first.count(),0);
   assert.equal(await page.getByRole('button',{name:/Všechny stavy \(2\)/}).count(),0);
   incidentListMode='ready';
   await retry.press('Enter');
   await first.waitFor();
   assert.equal(await query.inputValue(),'INC-41   mereni severu');
   assert.equal(await state.inputValue(),'NEW');
   assert.equal(await priority.inputValue(),'HIGH');
   await first.click();
   const back = page.getByRole('link',{name:'Zpět na incidenty',exact:true});
   await back.waitFor();
   assert.equal(page.url(),incident);
   await back.press('Enter');
   await first.waitFor();
   assert.equal(await query.inputValue(),'INC-41   mereni severu');
   assert.equal(await state.inputValue(),'NEW');
   assert.equal(await priority.inputValue(),'HIGH');
   assert.equal(await second.count(),0);
   await page.goto(incident,{waitUntil:'domcontentloaded'});
   await back.waitFor();
   assert.equal(new URL(await back.getAttribute('href'),base).search,'');
   await back.click();
   await second.waitFor();
   await priority.selectOption('HIGH');
   await query.fill('mereni');
   await state.selectOption('ACTIVE');
   await second.waitFor();
   assert.equal(await first.count(),0);
   incidentListMode='denied';
   await refresh.click();
   await page.getByText('Seznam incidentů není přístupný.',{exact:true}).waitFor();
   assert.equal(await second.count(),0);
   assert.equal(await retry.count(),0);
   const detail=base+'/events/'+event+'/forensics/'+id;
   for (const [language,heading,field,complete,evidence,validation] of [
     ['cs','Forenzní protokol','Závěr protokolu','Dokončit analýzu','Důkazy a zařízení','Před dokončením vyplňte závěr protokolu.'],
     ['en','Forensic Examination Summary','Forensic Conclusion / Opinion','Complete Analysis','Evidence & Devices','Enter the report conclusion before completing.'],
     ['de','Forensischer Bericht','Schlussfolgerung des Berichts','Analyse abschließen','Beweismittel und Geräte','Geben Sie vor dem Abschluss die Schlussfolgerung ein.'],
     ['pl','Raport kryminalistyczny','Wnioski z analizy',null,null,null],
   ]) {
     examinerLocale=language;
     forensicEditable=Boolean(complete);
     await page.setViewportSize({width:language==='en'?1440:390,height:844});
     await page.goto(detail,{waitUntil:'domcontentloaded'});
     await page.getByRole('heading',{name:heading,exact:true}).waitFor();
     await page.locator('.forensic-overview-grid').getByText('Zadání zůstává beze změny',{exact:true}).waitFor();
     const conclusion=page.getByRole('textbox',{name:field,exact:true});
     if (complete) {
       const methodology=page.locator('#forensic-methodology');
       await methodology.fill('Rozpracovaná metodika z fiktivních dat');
       await page.getByRole('button',{name:new RegExp(evidence)}).click();
       await page.getByRole('button',{name:complete,exact:true}).click();
       await page.getByRole('alert').getByText(validation,{exact:true}).waitFor();
       await page.waitForFunction(()=>document.activeElement?.id==='forensic-conclusion');
       assert.equal(await methodology.inputValue(),'Rozpracovaná metodika z fiktivních dat');
       await methodology.fill('');
     } else {
       assert(await conclusion.isDisabled());
       assert.equal(await page.getByRole('button',{name:/Zatwierdź raport|Zakończ analizę|Zapisz wersję/}).count(),0);
     }
   }
   console.log('Forensic report: four languages, original case text, missing conclusion focused and draft stays on the page.');
   assert.deepEqual(writes,[]);
   console.log('Incident list renders saved descriptions, searches across code and description, and filters by canonical statuses.');
   console.log('Incident inspector: desktop is open, mobile leaves the timeline clickable and details can be reopened.');
  }finally{await ctx?.close();}
}
