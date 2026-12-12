import assert from 'node:assert/strict';

export async function checkSupportFilterState(browser, base) {
  const ctx=await browser.newContext({serviceWorkers:'block',locale:'cs-CZ',viewport:{width:390,height:844}});
  const event='cd57f421-0b69-4c64-bc80-cd924a5cdb01';
  const user='cd57f421-0b69-4c64-bc80-cd924a5cdb02';
  const id='cd57f421-0b69-4c64-bc80-cd924a5cdb03';
  const now='2026-12-10T12:00:00.000Z';
  const path='/events/'+event+'/support';
  const activeTitle='Fiktivní žádost o navigaci';
  let fail=true, release;
  const slow=new Promise(resolve=>release=resolve);
  const categoryReads=[];
  const errors=[];
  try {
    await ctx.addCookies([{name:'cyris_session',value:'synthetic-support-filter',url:base}]);
    await ctx.route(base+'/api/**',async route=>{
      const u=new URL(route.request().url());
      if(route.request().method()!=='GET'){errors.push('Unexpected support write');return route.abort();}
      if(u.pathname==='/api/auth/me')return route.fulfill({json:{user:{id:user,email:'support@example.invalid',displayName:'Testovací účastník'},memberships:[{eventId:event,status:'ACTIVE',permissions:['event.read','support.read'],roleNames:[],unitIds:[]}],platformPermissions:[]}});
      if(u.pathname==='/api/events')return route.fulfill({json:[{id:event,name:'Ukázková operace',status:'ACTIVE',startsAt:now,endsAt:null,timezone:'Europe/Prague'}]});
      if(u.pathname==='/api/preferences/me')return route.fulfill({json:{locale:'cs',timezone:'Europe/Prague'}});
      if(u.pathname==='/api'+path){
        const category=u.searchParams.get('category');
        categoryReads.push(category);
        if(category==='TECHNICAL'&&fail){await slow;return route.fulfill({status:503,json:{message:'Synthetic unavailable'}});}
        const rows=category?[]:[{id,subject:activeTitle,category:'NAVIGATION',status:'OPEN',updatedAt:now,requesterId:user,revision:1}];
        return route.fulfill({json:{canManage:false,threads:rows,waiting:rows.length,resolvedCount:0,total:rows.length,pageSize:25}});
      }
      if(u.pathname.endsWith('/operational-holds/current'))return route.fulfill({json:{eventId:event,generatedAt:now,holds:[]}});
      return route.fulfill({status:404,json:{message:'Not mocked'}});
    });
    const page=await ctx.newPage();page.setDefaultTimeout(15000);
    await page.goto(base+path,{timeout:55000,waitUntil:'domcontentloaded'});
    const filter=page.getByRole('combobox',{name:'Filtrovat podle kategorie'});
    const oldRow=page.getByRole('button',{name:new RegExp(activeTitle)});
    const empty=page.getByText('Žádné žádosti v tomto pohledu.',{exact:true});
    await oldRow.waitFor();
    await Promise.all([
      page.waitForRequest(req=>req.url().includes('/api'+path+'?')&&new URL(req.url()).searchParams.get('category')==='TECHNICAL'),
      filter.selectOption('TECHNICAL'),
    ]);
    await oldRow.waitFor({state:'hidden',timeout:3000});
    assert.equal(await empty.count(),0,'Pending query is not an empty result');
    release();
    const error=page.getByRole('alert').getByText(/Seznam žádostí se nepodařilo aktualizovat/);
    await error.waitFor();
    assert.equal(await oldRow.count(),0,'Failed category does not show results from all categories');
    assert.equal(await empty.count(),0,'Failed category is not empty');
    fail=false;
    await page.getByRole('button',{name:'Zkusit znovu',exact:true}).click();
    await empty.waitFor();
    assert.equal(await filter.inputValue(),'TECHNICAL');
    assert.deepEqual(categoryReads.filter(Boolean),['TECHNICAL','TECHNICAL']);
    await filter.selectOption('ALL');
    await oldRow.waitFor();
    assert.deepEqual(errors,[]);
    console.log('Support queue: a new category never reuses prior rows, failed reads are not empty and retry keeps the category.');
  } finally {release();await ctx.close();}
}
