import assert from 'node:assert/strict';

export async function checkRegistryReturn(browser, base) {
  const event = 'ad577a03-3fe0-47ac-9276-3af97f662fa1';
  const user = 'ad577a03-3fe0-47ac-9276-3af97f662fa2';
  const stamp = '2026-12-15T10:00:00Z';
  const path = '/events/' + event + '/registry';
  const items = Array.from({length:102}, (_, index) => ({
    id: 'ad577a03-3fe0-47ac-9276-3af97f5a' + String(index).padStart(4,'0'),
    eventId: event, displayName:'Cvičný záznam '+(index+1), identifier:'PER-'+(index+1),
    provenance:'SYNTHETIC', visibility:'EVENT', createdAt:stamp, updatedAt:stamp,
  }));
  const context = await browser.newContext({locale:'cs-CZ', viewport:{width:390,height:844}, serviceWorkers:'block'});
  try {
    let count = items.length;
    const writes = [];
    await context.addCookies([{name:'cyris_session', value:'fixture-only', url:base}]);
    await context.route(base+'/api/**', route=>{
      const url = new URL(route.request().url());
      if (route.request().method() !== 'GET') { writes.push(url.pathname); return route.abort(); }
      if (url.pathname === '/api/auth/me') return route.fulfill({json:{user:{id:user,email:'isolated@example.invalid',displayName:'Fixture participant'},memberships:[{eventId:event,status:'ACTIVE',permissions:['registry.read','event.read'],roleNames:[],unitIds:[]}],platformPermissions:[]}});
      if (url.pathname === '/api/events') return route.fulfill({json:[{id:event,name:'Ukázkové cvičení',status:'ACTIVE',startsAt:stamp}]});
      if (url.pathname === '/api/preferences/me') return route.fulfill({json:{locale:'cs',timezone:'Europe/Prague'}});
      if (url.pathname === '/api'+path+'/persons') {
        const offset = Number(url.searchParams.get('offset')) || 0;
        const limit = Number(url.searchParams.get('limit')) || 50;
        const list = items.slice(0,count).filter(item=>(!url.searchParams.get('q') || item.displayName.toLocaleLowerCase().includes(url.searchParams.get('q'))) && (!url.searchParams.get('provenance') || item.provenance === url.searchParams.get('provenance')));
        const hasMore = offset+limit<list.length;
        return route.fulfill({json:{items:list.slice(offset,offset+limit),offset,limit,total:list.length,hasMore,nextOffset:hasMore?offset+limit:null}});
      }
      const person = items.find(item=>url.pathname==='/api'+path+'/persons/'+item.id);
      if (person) return route.fulfill({json:person});
      if (url.pathname.endsWith('/actions')) return route.fulfill({json:{edit:false,link:false,timeline:false}});
      if (url.pathname.endsWith('/relationships')) return route.fulfill({json:[]});
      if (url.pathname.endsWith('/operational-holds/current')) return route.fulfill({json:{eventId:event,generatedAt:stamp,holds:[]}});
      return route.fulfill({status:404,json:{message:'Only isolated fixture data'}});
    });
    const page = await context.newPage();
    page.setDefaultTimeout(15000);
    await page.goto(base+path+'?q=cvi%C4%8Dn%C3%BD&provenance=SYNTHETIC',{waitUntil:'domcontentloaded',timeout:55000});
    const main=page.locator('#workspace-main');
    const pagination=main.getByRole('navigation',{name:'Stránkování registru'});
    const next=pagination.getByRole('button',{name:'Další',exact:true});
    const back=main.getByRole('link',{name:'Zpět do registru',exact:true});
    const row=(n)=>main.getByRole('row',{name:new RegExp('PER-'+n+'\\s')});
    await row(1).waitFor();
    await next.click();
    await row(51).waitFor();
    await next.click();
    await row(101).waitFor();
    await row(101).click();
    await back.waitFor();
    assert.equal(new URL(page.url()).search,'?from=registry');
    const inspector = main.getByRole('complementary',{name:'Přehled záznamu'});
    await inspector.waitFor({state:'hidden'});
    await main.getByRole('button',{name:'Zobrazit přehled',exact:true}).click();
    await inspector.waitFor();
    await inspector.getByRole('button',{name:'Zavřít inspektor'}).click();
    await back.click();
    await row(101).waitFor();
    assert.equal(new URL(page.url()).searchParams.get('offset'),'100');
    await row(101).click();
    await back.waitFor();
    count=52;
    await back.click();
    await row(51).waitFor();
    const restored=new URL(page.url());
    assert.equal(restored.searchParams.get('offset'),'50');
    assert.equal(restored.searchParams.get('q'),'cvičný');
    assert.equal(restored.searchParams.get('provenance'),'SYNTHETIC');
    assert(await next.isDisabled());
    await page.setViewportSize({width:1440,height:900});
    await page.goto(base+path+'/persons/'+items[51].id,{waitUntil:'domcontentloaded'});
    await back.waitFor();
    assert.equal(await back.getAttribute('href'),path);
    await inspector.waitFor();
    assert.deepEqual(writes,[]);
    console.log('Registry: filtered third page restored, reduced results return to second page, direct record starts clean.');
  } finally { await context.close(); }
}
