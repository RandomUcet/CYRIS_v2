import assert from 'node:assert/strict';

export async function checkCourtDisclosureRetry(browser, base) {
  const event = '0edc0b10-2a56-45a1-8678-7d93c1e3be31';
  const user = '0edc0b10-2a56-45a1-8678-7d93c1e3be32';
  const id = '0edc0b10-2a56-45a1-8678-7d93c1e3be33';
  const path = '/events/' + event + '/court/' + id;
  const stamp = '2026-12-10T12:15:00Z';
  const courtCase = {id,eventId:event,courtCaseNumber:'COURT-71',title:'Ukázkový soudní spis',
    status:'ACTIVE',openedAt:stamp,parties:[],charges:[],exhibits:[],hearings:[],filings:[],decisions:[]};
  const item = {id:'grant-01',targetIdentifier:'EV-71',targetTitle:'Předávací protokol',
    targetHref:'/events/'+event+'/evidence/synthetic',principalLabel:'Ukázkový tým',reason:'Doložení předání',
    actorDisplayName:'Zkušební uživatel',actorRoles:[],disclosedAt:stamp,status:'ACTIVE',active:true,canRevoke:false};
  const ctx = await browser.newContext({serviceWorkers:'block',locale:'cs-CZ',viewport:{width:390,height:844}});
  let mode = 'outage', detailReads = 0;
  const writes = [];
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
        memberships:[{eventId:event,status:'ACTIVE',permissions:['court.read'],roleNames:[],unitIds:[]}],
        platformPermissions:[],
      }});
      if (url.pathname === '/api/events') return route.fulfill({json:[{id:event,name:'Ukázková operace',status:'ACTIVE',startsAt:stamp}]});
      if (url.pathname === '/api/preferences/me') return route.fulfill({json:{locale:'cs',timezone:'Europe/Prague'}});
      if (url.pathname === '/api'+path) { detailReads++; return route.fulfill({json:courtCase}); }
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
    await open('outage');
    await page.getByText('Záznamy o zpřístupnění se nepodařilo načíst.',{exact:true}).waitFor();
    assert.equal(await empty.count(),0);
    const readsBeforeRetry = detailReads;
    mode = 'entries';
    await retry.press('Enter');
    await shown.waitFor();
    assert.equal(detailReads,readsBeforeRetry);
    assert.equal(page.url(),base+path);

    await open('empty');
    await empty.waitFor();
    await open('denied');
    await page.getByText('Záznamy o zpřístupnění nejsou přístupné.',{exact:true}).waitFor();
    assert.equal(await retry.count(),0);
    assert.equal(await shown.count(),0);
    assert.deepEqual(writes,[]);
    console.log('Court disclosures: an unavailable list can be retried in place without reloading the court case.');
  } finally { await ctx.close(); }
}
