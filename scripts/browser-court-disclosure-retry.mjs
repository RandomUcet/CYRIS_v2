import assert from 'node:assert/strict';

export async function checkCourtDisclosureRetry(browser, base) {
  const event = '0edc0b10-2a56-45a1-8678-7d93c1e3be31';
  const user = '0edc0b10-2a56-45a1-8678-7d93c1e3be32';
  const id = '0edc0b10-2a56-45a1-8678-7d93c1e3be33';
  const path = '/events/' + event + '/court/' + id;
  const stamp = '2026-12-10T12:15:00Z';
  const courtCase = {id,eventId:event,courtCaseNumber:'COURT-71',title:'Ukázkový soudní spis',
    status:'ACTIVE',openedAt:stamp,parties:[],charges:[],exhibits:[],hearings:[],filings:[],decisions:[]};
  const docPath = '/events/'+event+'/documents';
  const docId = '0edc0b10-2a56-45a1-8678-7d93c1e3be39';
  const doc = {id:docId,eventId:event,documentNumber:'DOC-71',title:'Předávací protokol',
    originalFilename:'fixture.pdf',documentType:'REPORT',status:'FINAL',visibility:'EVENT',
    byteSize:1024,sha256:'0'.repeat(64),textExtractionStatus:'NO_TEXT',createdAt:stamp,versions:[]};
  const item = {id:'grant-01',targetIdentifier:doc.documentNumber,targetTitle:doc.title,
    targetHref:docPath+'?document='+docId,principalLabel:'Ukázkový tým',reason:'Doložení předání',
    actorDisplayName:'Zkušební uživatel',actorRoles:[],disclosedAt:stamp,status:'ACTIVE',active:true,canRevoke:false};
  const ctx = await browser.newContext({serviceWorkers:'block',locale:'cs-CZ',viewport:{width:390,height:844}});
  let mode = 'outage', detailReads = 0, docketStatus = 200, docketTotal = 21;
  const docketReads=[];
  const oldId='0edc0b10-2a56-45a1-8678-7d93c1e3be34';
  const oldPath=path.slice(0,-id.length)+oldId;
  const oldCase={...courtCase,id:oldId,title:'Předání měření',courtCaseNumber:'COURT-42',originatingCaseNumber:'CASE-71'};
  const writes = [];
  let requestMode = 'entries', printMode = 'outage';
  const requestId = '0edc0b10-2a56-45a1-8678-7d93c1e3be35', secondId = '0edc0b10-2a56-45a1-8678-7d93c1e3be36';
  const target = {id:requestId,eventId:event,courtCaseId:id,subject:'Podklady k předání',details:'Druhá žádost, již vyřízená',status:'FULFILLED',kind:'DOCUMENT',createdAt:stamp,history:[],revision:1,canOpenCase:true,canRespond:false};
  const first = {...target,id:secondId,status:'OPEN',details:'První dosud otevřená žádost'};

  try {
    await ctx.addCookies([{name:'cyris_session',value:'synthetic-court-disclosures',url:base}]);
    await ctx.route(base+'/api/**', route => {
      const url = new URL(route.request().url());
      if (route.request().method() !== 'GET') {
        writes.push(url.pathname);
        return route.abort();
      }
      if (url.pathname === '/api/auth/me') return route.fulfill({json:{
        user:{id:user,email:'court@example.invalid',displayName:'Zkušební člen soudu'},
        memberships:[{eventId:event,status:'ACTIVE',permissions:['court.read','court.request.read','document.read'],roleNames:[],unitIds:[]}],
        platformPermissions:[],
      }});
      if (url.pathname === '/api/events') return route.fulfill({json:[{id:event,name:'Ukázková operace',status:'ACTIVE',startsAt:stamp}]});
      if (url.pathname === '/api/preferences/me') return route.fulfill({json:{locale:'cs',timezone:'Europe/Prague'}});
      if (url.pathname === '/api'+path.slice(0,-id.length-1)) {
        const pageNumber=Number(url.searchParams.get('page')), status=url.searchParams.get('status');
        docketReads.push([pageNumber,status]);
        if (docketStatus!==200) return route.fulfill({status:docketStatus,json:{message:'Only isolated fixture data'}});
        const list=pageNumber===2 ? (docketTotal===21?[oldCase]:[]) : [courtCase];
        return route.fulfill({json:{items:list,total:docketTotal,page:pageNumber,limit:20}});
      }
      if (url.pathname === '/api'+path+'/report') {
        if (printMode === 'outage' || printMode === 'unavailable') return route.fulfill({status:printMode === 'outage' ? 503 : 404,json:{message:'Only isolated print fixture data'}});
        const report = {simulationOnly:true,generatedAt:stamp,generatedBy:'Zkušební člen soudu',redactionNotice:'Pouze fiktivní data',
          courtCase,requestsIncluded:true,requests:[target],disclosures:[item],auditHistory:[]};
        if (printMode === 'partial') delete report.disclosures;
        return route.fulfill({json:report});
      }
      if (url.pathname === '/api'+path) { detailReads++; return route.fulfill({json:courtCase}); }
      if (url.pathname === '/api'+oldPath) return route.fulfill({json:oldCase});
      if (url.pathname === '/api/events/'+event+'/legal-requests') return route.fulfill({json:[first,target]});
      if (url.pathname === '/api'+path+'/requests') {
        if (requestMode === 'denied') return route.fulfill({status:403,json:{message:'Only isolated fixture data'}});
        return route.fulfill({json:requestMode === 'missing' ? [first,{...target,eventId:user}] : [first,target]});
      }
      if (url.pathname === '/api'+docPath) {
        return route.fulfill({json:{items:[{...doc,id:oldId,documentNumber:'DOC-42'}],total:21,page:1,limit:20}});
      }
      if (url.pathname === '/api'+docPath+'/'+docId) return route.fulfill({json:doc});
      if (url.pathname === '/api'+path+'/disclosures') {
        if (mode === 'outage' || mode === 'denied') return route.fulfill({status:mode === 'outage' ? 503 : 403,json:{message:'Only isolated fixture data'}});
        return route.fulfill({json:mode === 'empty' ? [] : [item]});
      }
      return route.fulfill({status:404,json:{message:'Only isolated fixture data'}});
    });
    const page = await ctx.newPage();
    page.setDefaultTimeout(12000);
    const retry = page.getByRole('button',{name:'Zkusit znovu',exact:true});
    const shown = page.getByText('Předávací protokol → Ukázkový tým',{exact:true});
    const empty = page.getByText('Zatím nebylo zaznamenáno žádné řízené zpřístupnění.',{exact:true});
    async function open(nextMode) {
      mode = nextMode;
      await page.goto(base+path,{waitUntil:'domcontentloaded',timeout:55000});
      await page.getByRole('button',{name:/^Řízené zpřístupnění/}).click();
    }
    const inbox = base+'/events/'+event+'/legal-requests';
    await page.goto(inbox,{waitUntil:'domcontentloaded'});
    const rows = page.getByRole('article').filter({hasText:target.subject});
    await rows.filter({hasText:'Vyřízeno'}).getByRole('button').click();
    assert.equal(await rows.count(),2);
    const detail = page.locator('#legal-request-detail');
    await detail.getByText(target.details,{exact:true}).waitFor();
    const [casePage] = await Promise.all([
      ctx.waitForEvent('page',{timeout:12000}),
      detail.getByRole('link',{name:'Otevřít žádost v soudním spisu',exact:true}).click(),
    ]);
    casePage.setDefaultTimeout(12000);
    await casePage.waitForURL(base+path+'?tab=requests&request='+requestId);
    const panel = casePage.getByRole('region',{name:'Žádosti o důkazy, zprávy a posudky',exact:true});
    const exactRow = panel.getByRole('article',{name:target.subject,exact:true});
    const missing = panel.getByText('Žádost z odkazu není v tomto spise dostupná.',{exact:true});
    await exactRow.getByText('Žádost otevřená z přehledu',{exact:true}).waitFor();
    assert.equal(await panel.getByRole('article').first().getByText(target.details,{exact:true}).count(),1);
    await casePage.waitForFunction(text => document.activeElement?.textContent?.includes(text),target.details);
    requestMode='missing';
    await panel.getByRole('button',{name:'Obnovit spisy',exact:true}).click();
    await missing.waitFor();
    assert.equal(await exactRow.count(),0,'A row not in the case/operation must not match');
    requestMode='denied';
    await panel.getByRole('button',{name:'Obnovit spisy',exact:true}).click();
    await panel.getByRole('alert').getByText('Žádosti v tomto spise se nepodařilo načíst.',{exact:true}).waitFor();
    assert.equal(await missing.count(),0,'A rejected response cannot establish that the request is absent');
    assert.equal(await panel.getByRole('article').count(),0);
    await casePage.close();
    assert.equal(page.url(),inbox);
    assert(await detail.getByText(target.details,{exact:true}).isVisible());
    assert.equal(await rows.filter({hasText:'Vyřízeno'}).getByRole('button').getAttribute('aria-current'),'true');
    console.log('Legal inbox opens and focuses the exact permitted request, even with repeated subjects.');
    await open('outage');
    await page.getByText('Záznamy o zpřístupnění se nepodařilo načíst.',{exact:true}).waitFor();
    assert.equal(await empty.count(),0);
    const readsBeforeRetry = detailReads;
    mode = 'entries';
    await retry.press('Enter');
    await shown.waitFor();
    assert.equal(detailReads,readsBeforeRetry);
    assert.equal(page.url(),base+path);

    await page.getByRole('link',{name:'Otevřít záznam',exact:true}).click();
    await page.waitForURL(base+item.targetHref);
    const documentDetail = page.getByRole('dialog',{name:doc.title,exact:true});
    await documentDetail.waitFor();
    assert.equal(await documentDetail.getByText(doc.documentNumber,{exact:true}).count(),1);
    console.log('Court disclosure opens the exact linked document even when the first catalogue page contains another record with the same title.');

    await open('empty');
    await empty.waitFor();
    await open('denied');
    await page.getByText('Záznamy o zpřístupnění nejsou přístupné.',{exact:true}).waitFor();
    assert.equal(await retry.count(),0);
    assert.equal(await shown.count(),0);
    await page.goto(base+path.slice(0,-id.length-1),{waitUntil:'domcontentloaded',timeout:55000});
    const pages=page.getByRole('navigation',{name:'Stránky rejstříku'});
    const status=page.getByRole('combobox',{name:'Stav řízení',exact:true});
    const search=page.getByRole('textbox',{name:'Hledat na této stránce…',exact:true});
    await pages.getByText('Stránka 1 / 2 · 21',{exact:true}).waitFor();
    await status.selectOption('ACTIVE');
    await pages.getByText('Stránka 1 / 2 · 21',{exact:true}).waitFor();
    await search.fill('predani CASE-71');
    await page.getByText('Na této stránce žádný spis neodpovídá hledání.',{exact:true}).waitFor();
    docketStatus=503;
    await pages.getByRole('button',{name:'Další',exact:true}).press('Enter');
    await page.getByRole('alert').getByText('Soudní rejstřík se nepodařilo načíst.',{exact:true}).waitFor();
    assert.equal(await pages.count(),0);
    docketStatus=200;
    await retry.click();
    await page.getByText(oldCase.title,{exact:true}).waitFor();
    assert.equal(await search.inputValue(),'predani CASE-71');
    assert.equal(await status.inputValue(),'ACTIVE');
    assert.equal(await pages.evaluate(el=>document.activeElement===el),true);
    assert.deepEqual(docketReads.slice(-3),[[1,'ACTIVE'],[2,'ACTIVE'],[2,'ACTIVE']]);
    await page.getByRole('link',{name:'Otevřít spis',exact:true}).click();
    await page.waitForURL(base+oldPath);
    await page.getByRole('heading',{name:oldCase.title,exact:true}).waitFor();
    await page.getByRole('link',{name:'Zpět do rejstříku',exact:true}).click();
    await page.getByText(oldCase.title,{exact:true}).waitFor();
    await pages.getByText('Stránka 2 / 2 · 21',{exact:true}).waitFor();
    assert.equal(await search.inputValue(),'predani CASE-71');
    assert.equal(await status.inputValue(),'ACTIVE');
    assert.equal(new URL(page.url()).search,'','The search text must not appear in the URL');
    assert.deepEqual(docketReads.at(-1),[2,'ACTIVE']);
    docketTotal=1;
    const refresh=page.getByRole('button',{name:'Obnovit spisy',exact:true});
    await refresh.click();
    await page.getByText('Na této stránce žádný spis neodpovídá hledání.',{exact:true}).waitFor();
    assert.deepEqual(docketReads.slice(-2),[[2,'ACTIVE'],[1,'ACTIVE']]);
    assert.equal(await search.inputValue(),'predani CASE-71');
    await search.fill('');
    await page.getByText(courtCase.title,{exact:true}).waitFor();
    docketStatus=403;
    await refresh.click();
    await page.getByRole('alert').getByText('Soudní rejstřík není přístupný.',{exact:true}).waitFor();
    assert.equal(await page.getByText(courtCase.title,{exact:true}).count(),0);
    assert.equal(await retry.count(),0);
    const printUrl = base+path+'/print';
    const detailBeforePrint = detailReads;
    await page.goto(printUrl,{waitUntil:'domcontentloaded'});
    const printError=page.getByRole('alert').getByText(/Tiskový náhled se nepodařilo načíst/);
    const sheet=page.locator('.cyris-print-root');
    await printError.waitFor();
    assert.equal(await sheet.count(),0);
    assert.equal(await page.getByRole('button',{name:'Stáhnout strukturovaný JSON',exact:true}).count(),0);
    printMode='partial';
    await retry.press('Enter');
    await printError.waitFor();
    assert.equal(await sheet.count(),0);
    printMode='ready';
    await retry.press('Enter');
    await sheet.getByRole('heading',{name:'Soudní spis / Judicial case file',exact:true}).waitFor();
    await sheet.getByText('Doložení předání',{exact:false}).waitFor();
    await sheet.getByText(target.details,{exact:false}).waitFor();
    assert.equal(page.url(),printUrl);
    const download=page.waitForEvent('download');
    await sheet.getByRole('button',{name:'Stáhnout strukturovaný JSON',exact:true}).click();
    assert.equal((await download).suggestedFilename(),'COURT-71-docket.json');
    assert.equal(detailReads,detailBeforePrint,'Print never substitutes a separate case detail request');
    printMode='unavailable';
    await page.reload({waitUntil:'domcontentloaded'});
    await page.getByRole('alert').getByText('Tiskový náhled tohoto spisu není dostupný.',{exact:true}).waitFor();
    assert.equal(await retry.count(),0);
    assert.equal(await sheet.count(),0);
    console.log('Court print or JSON waits for the complete scoped report and recovers in the current tab.');
    assert.deepEqual(writes,[]);
    console.log('Court docket: older pages, in-page search and status survive retrieval failure; verified shrink returns to an available page.');
  } finally { await ctx.close(); }
}
