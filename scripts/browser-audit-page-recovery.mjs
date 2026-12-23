import assert from 'node:assert/strict';

export async function checkAuditPageRecovery(browser, base, width = 390) {
  const account = '0edc0b10-2a56-45a1-8678-7d93c1e3be31';
  const reviewer = '0edc0b10-2a56-45a1-8678-7d93c1e3be32';
  const queries = [], writes = [];
  let total = 201, status = 200;
  const context = await browser.newContext({serviceWorkers:'block',locale:'cs-CZ',viewport:{width,height:844}});
  try {
    await context.addCookies([{name:'cyris_session',value:'synthetic-audit-list',url:base}]);
    await context.route(base+'/api/**', route => {
      const url = new URL(route.request().url()), path = url.pathname;
      if (route.request().method() !== 'GET') {
        writes.push(path);
        return route.abort();
      }
      if (path === '/api/auth/me') return route.fulfill({json:{
        user:{id:reviewer,email:'audit@example.invalid',displayName:'Syntetický auditor'},
        memberships:[],platformPermissions:['audit.read'],
      }});
      if (path === '/api/events') return route.fulfill({json:[]});
      if (path === '/api/preferences/me') return route.fulfill({json:{locale:'cs',timezone:'Europe/Prague'}});
      if (path !== '/api/audit') return route.fulfill({status:404,json:{message:'Not mocked'}});
      const p=Number(url.searchParams.get('page')), limit=Number(url.searchParams.get('limit'));
      queries.push({p,limit,q:url.searchParams.get('q'),scope:url.searchParams.get('resourceId'),category:url.searchParams.get('category')});
      const items=(p-1)*limit>=total?[]:[{
        id:'synthetic-'+p,occurredAt:'2026-12-10T12:00:00Z',actorUserId:reviewer,actorType:'USER',
        actorDisplayName:'Auditor strany '+p, action:'TEST_ACTION',category:'identity',resourceType:'USER',
        resourceId:account,resourceDisplayName:'Zkušební účet',outcome:'SUCCESS',metadata:{},
      }];
      return route.fulfill({status,json:status===200?{items,total,page:p,limit}:{message:'Synthetic temporary audit outage'}});
    });
    const page = await context.newPage();
    page.setDefaultTimeout(12000);
    await page.goto(base+'/admin/audit?resourceId='+account,{timeout:55000,waitUntil:'domcontentloaded'});
    await page.getByText('Auditor strany 1',{exact:true}).waitFor();
    const search=page.getByRole('searchbox',{name:/Hledat akci/});
    await Promise.all([
      page.waitForResponse(r=>new URL(r.url()).searchParams.get('q')==='historie'),
      search.fill('historie'),
    ]);
    await page.getByRole('button',{name:'Další filtry',exact:true}).click();
    await Promise.all([
      page.waitForResponse(r=>new URL(r.url()).searchParams.get('category')==='identity'),
      page.getByRole('combobox',{name:'Kategorie',exact:true}).selectOption('identity'),
    ]);
    const pager=page.getByRole('navigation',{name:'Stránkování auditních záznamů'});
    const next=pager.getByRole('button',{name:'Další',exact:true});
    await next.click();
    await pager.getByText('Strana 2 / 3',{exact:true}).waitFor();
    await next.click();
    await page.getByText('Auditor strany 3',{exact:true}).waitFor();
    total=101;
    const before=queries.length;
    const refresh=page.getByRole('button',{name:'Obnovit záznamy',exact:true});
    await refresh.click();
    await pager.getByText('Strana 2 / 2',{exact:true}).waitFor();
    await page.getByText('Auditor strany 2',{exact:true}).waitFor();
    assert.deepEqual(queries.slice(before),[3,2].map(p=>({p,limit:100,q:'historie',scope:account,category:'identity'})));
    assert.equal(await search.inputValue(),'historie');
    const confirmedTotal = page.getByText('101 záznamů',{exact:true});
    await confirmedTotal.waitFor();
    status=503;
    const failed=queries.length;
    await refresh.click();
    await page.getByText('Synthetic temporary audit outage',{exact:true}).waitFor();
    assert.deepEqual(queries.slice(failed).map(x=>x.p),[2],'A failed request must not jump to page one');
    await pager.waitFor({state:'hidden'});
    assert.equal(await confirmedTotal.count(),0);
    assert.equal(await page.getByText('0 záznamů',{exact:true}).count(),0);
    assert.deepEqual(writes,[]);
    console.log('Audit pagination: a confirmed shrink reloads the last page with the same account and filters; outage does not jump.');
  } finally { await context.close(); }
}
