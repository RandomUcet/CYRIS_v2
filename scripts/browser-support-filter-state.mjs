import assert from 'node:assert/strict';

export async function checkSupportFilterState(browser, base, width = 390) {
  const ctx=await browser.newContext({serviceWorkers:'block',locale:'cs-CZ',viewport:{width,height:844}});
  const event='cd57f421-0b69-4c64-bc80-cd924a5cdb01';
  const user='cd57f421-0b69-4c64-bc80-cd924a5cdb02';
  const id='cd57f421-0b69-4c64-bc80-cd924a5cdb03';
  const secondId='cd57f421-0b69-4c64-bc80-cd924a5cdb04';
  const createdId='cd57f421-0b69-4c64-bc80-cd924a5cdb05';
  const createdTitle='Nová syntetická žádost';
  let creates=0;
  const secondTitle='Druhá fiktivní žádost';
  let selectedRead='pending', releaseSelected;
  const slowSelected=new Promise(resolve=>releaseSelected=resolve);
  const now='2026-12-10T12:00:00.000Z';
  const path='/events/'+event+'/support';
  const activeTitle='Fiktivní žádost o navigaci';
  let fail=true, release;
  const slow=new Promise(resolve=>release=resolve);
  const categoryReads=[];
  const errors=[];
  const replies=[];
  let revision=1, releaseRevision, seeRevision;
  const revisionHeld=new Promise(resolve=>releaseRevision=resolve);
  const revisionStarted=new Promise(resolve=>seeRevision=resolve);
  try {
    await ctx.addCookies([{name:'cyris_session',value:'synthetic-support-filter',url:base}]);
    await ctx.route(base+'/api/**',async route=>{
      const u=new URL(route.request().url());
      if(u.pathname==='/api'+path+'/'+id+'/reply' && route.request().method()==='POST'){
        replies.push(route.request().postDataJSON());
        if(replies.length===1){revision=2;return route.fulfill({status:409,json:{message:'Synthetic revision conflict'}});}
        revision=3;
        return route.fulfill({json:{id}});
      }
      if(u.pathname==='/api'+path && route.request().method()==='POST'){
        creates++;
        return route.fulfill({json:{id:createdId}});
      }
      if(route.request().method()!=='GET'){errors.push('Unexpected support write');return route.abort();}
      if(u.pathname==='/api/auth/me')return route.fulfill({json:{user:{id:user,email:'support@example.invalid',displayName:'Testovací účastník'},memberships:[{eventId:event,status:'ACTIVE',permissions:['event.read','support.read'],roleNames:[],unitIds:[]}],platformPermissions:[]}});
      if(u.pathname==='/api/events')return route.fulfill({json:[{id:event,name:'Ukázková operace',status:'ACTIVE',startsAt:now,endsAt:null,timezone:'Europe/Prague'}]});
      if(u.pathname==='/api/preferences/me')return route.fulfill({json:{locale:'cs',timezone:'Europe/Prague'}});
      if(u.pathname==='/api'+path){
        const category=u.searchParams.get('category');
        const q=u.searchParams.get('q');
        categoryReads.push(category);
        if(category==='TECHNICAL'&&fail){await slow;return route.fulfill({status:503,json:{message:'Synthetic unavailable'}});}
        const rows=category?[]:[{id,subject:activeTitle,category:'NAVIGATION',status:'OPEN',updatedAt:now,requesterId:user,revision:1}];
        if (!category) rows.push({...rows[0],id:secondId,subject:secondTitle});
        const selectedId=u.searchParams.get('threadId');
        if(selectedId===id&&revision===2){seeRevision();await revisionHeld;}
        if(selectedId===secondId&&selectedRead==='pending')await slowSelected;
        if(selectedId===secondId&&selectedRead==='failed')return route.fulfill({status:503,json:{message:'Synthetic unavailable'}});
        const selectedThread=selectedId===createdId&&creates===1?{
          id:createdId,subject:createdTitle,category:'NAVIGATION',status:'OPEN',
          updatedAt:now,requesterId:user,revision:1,messages:[],
        }:selectedId===id?{
          id,subject:activeTitle,category:'NAVIGATION',status:'OPEN',updatedAt:now,requesterId:user,
          requesterName:'Testovací účastník',revision,messages:[
            {id:'m1',authorKind:'PARTICIPANT',body:'První text',createdAt:'2026-12-10T22:50:00.000Z'},
            {id:'m2',authorKind:'EXCON',body:'Druhý text',createdAt:'2026-12-10T23:10:00.000Z'},
            {id:'m3',authorKind:'PARTICIPANT',body:'Třetí text',createdAt:'2026-12-11T00:31:00.000Z'},
            ...(revision>=2?[{id:'m5',authorKind:'EXCON',body:'Nová zpráva od řešitele',createdAt:'2026-12-11T00:32:00.000Z'}]:[]),
          ],
        }:selectedId===secondId&&selectedRead==='ready'?{
          ...rows.find(row=>row.id===secondId),requesterName:'Testovací účastník',
          messages:[{id:'m4',authorKind:'PARTICIPANT',body:'Text druhé žádosti',createdAt:now}],
        }:null;
        const results=q?[]:rows;
        return route.fulfill({json:{canManage:false,threads:results,waiting:results.length,resolvedCount:0,total:results.length,pageSize:25,selectedThread}});
      }
      if(u.pathname.endsWith('/operational-holds/current'))return route.fulfill({json:{eventId:event,generatedAt:now,holds:[]}});
      return route.fulfill({status:404,json:{message:'Not mocked'}});
    });
    const page=await ctx.newPage();page.setDefaultTimeout(15000);
    await page.goto(base+path,{timeout:55000,waitUntil:'domcontentloaded'});
    const filter=page.getByRole('combobox',{name:'Filtrovat podle kategorie'});
    const oldRow=page.getByRole('button',{name:new RegExp(activeTitle)});
    const empty=page.getByText('Žádná žádost neodpovídá hledání nebo kategorii.',{exact:true});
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
    const reset=page.getByRole('button',{name:'Zrušit hledání a kategorii',exact:true});
    const search=page.getByRole('searchbox',{name:'Hledat v žádostech',exact:true});
    const activeStatus=page.getByRole('button',{name:'Aktivní',exact:true});
    await reset.click();
    assert.equal(await filter.inputValue(),'ALL');
    assert.equal(await search.evaluate(el=>el===document.activeElement),true);
    assert.equal(await activeStatus.getAttribute('aria-pressed'),'true');
    await oldRow.waitFor();
    await oldRow.click();
    const messages=page.locator('.helpdesk-messages');
    await messages.getByText('Třetí text',{exact:true}).waitFor();
    const timestamps=messages.locator('time');
    assert.deepEqual(await timestamps.allTextContents(),['23:50:00','00:10:00','01:31:00']);
    const dayHeadings=await messages.getByRole('heading',{level:3}).allTextContents();
    assert.deepEqual(dayHeadings.map(label=>label.replace(/\s/g,'')),['10.12.2026','11.12.2026']);
    assert.equal(await timestamps.nth(1).getAttribute('datetime'),'2026-12-10T23:10:00.000Z');
    assert.match(await timestamps.nth(1).getAttribute('aria-label'), /11\.\s*12\.\s*2026/);
    const pane=page.getByRole('region',{name:'Podpora',exact:true});
    const reply=pane.locator('textarea').first();
    await reply.fill('Rozepsaná odpověď v původní žádosti');
    const waitingStatus=page.getByRole('group',{name:'Stav žádosti',exact:true})
      .getByRole('button',{name:'Čeká na odpověď',exact:true});
    await waitingStatus.click();
    await oldRow.waitFor();
    await search.fill('bez shody');
    await empty.waitFor();
    assert.equal(await reply.inputValue(),'Rozepsaná odpověď v původní žádosti');
    await reset.click();
    await oldRow.waitFor();
    assert.equal(await search.inputValue(),'');
    assert.equal(await waitingStatus.getAttribute('aria-pressed'),'true');
    assert.equal(await reply.inputValue(),'Rozepsaná odpověď v původní žádosti');
    const secondRow=page.getByRole('button',{name:new RegExp(secondTitle)});
    await secondRow.click();
    await pane.getByRole('status').getByText('Načítá se konverzace…',{exact:true}).waitFor();
    selectedRead='failed';
    releaseSelected();
    await pane.getByText('Vybranou konverzaci se nepodařilo načíst.',{exact:true}).waitFor();
    selectedRead='ready';
    await pane.getByRole('button',{name:'Zkusit znovu',exact:true}).click();
    await pane.getByText('Text druhé žádosti',{exact:true}).waitFor();
    assert.equal(await reply.inputValue(),'');
    await oldRow.click();
    await messages.getByText('Třetí text',{exact:true}).waitFor();
    assert.equal(await reply.inputValue(),'Rozepsaná odpověď v původní žádosti');
    selectedRead='missing';
    await secondRow.click();
    await pane.getByText('Vybraná konverzace není dostupná.',{exact:true}).waitFor();
    assert.equal(await pane.locator('textarea').count(),0);
    await oldRow.click();
    await messages.getByText('Třetí text',{exact:true}).waitFor();
    const send=pane.getByRole('button',{name:'Odeslat doplnění',exact:true});
    await send.click();
    await pane.getByRole('alert').getByText(/Žádost se mezitím změnila/).waitFor();
    await revisionStarted;
    assert.equal(await send.isDisabled(),true);
    assert.equal(await reply.inputValue(),'Rozepsaná odpověď v původní žádosti');
    assert.deepEqual(replies.map(r=>r.expectedRevision),[1]);
    releaseRevision();
    await messages.getByText('Nová zpráva od řešitele',{exact:true}).waitFor();
    await send.click();
    await page.waitForFunction(()=>document.querySelector('.helpdesk-reply textarea')?.value==='');
    assert.deepEqual(replies.map(r=>r.expectedRevision),[1,2]);
    await filter.selectOption('TECHNICAL');
    await empty.waitFor();
    await Promise.all([
      page.waitForRequest(req=>req.url().includes('/api'+path+'?')&&new URL(req.url()).searchParams.get('q')==='bez shody'),
      search.fill('bez shody'),
    ]);
    await empty.waitFor();
    await page.getByRole('button',{name:'Napsat podpoře',exact:true}).first().click();
    await pane.getByLabel('Předmět',{exact:true}).fill(createdTitle);
    await pane.getByLabel('S čím potřebujete pomoci?',{exact:true}).fill('Syntetický popis');
    await pane.getByRole('button',{name:'Odeslat žádost',exact:true}).click();
    await pane.getByRole('heading',{name:createdTitle,exact:true}).waitFor();
    assert.equal(creates,1);
    assert.equal(await filter.inputValue(),'TECHNICAL');
    assert.equal(await search.inputValue(),'bez shody');
    assert.equal(await waitingStatus.getAttribute('aria-pressed'),'true');
    assert.equal(await page.getByRole('button',{name:new RegExp(createdTitle)}).count(),0);
    assert.deepEqual(errors,[]);
    console.log('Support follow-up: a revision conflict preserves the draft and prevents further writes until the conversation reloads.');
    console.log('Support conversation: selected request distinguishes pending, failed and unavailable reads; retry and drafts keep their identities.');
    console.log('Support queue: a new category never reuses prior rows, failed reads are not empty, and clearing a confirmed empty search preserves status and the open draft.');
  } finally {release();releaseSelected();releaseRevision();await ctx.close();}
}
