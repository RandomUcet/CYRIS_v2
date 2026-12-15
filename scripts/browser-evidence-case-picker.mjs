import assert from 'node:assert/strict';

// Entirely synthetic operation: even registration is intercepted, never forwarded.
export async function checkEvidenceCasePicker(browser, base) {
  const event='0edc0b10-2a56-45a1-8678-7d93c1e3be31',user='0edc0b10-2a56-45a1-8678-7d93c1e3be32';
  const path='/api/events/'+event+'/evidence';
  const selected='0edc0b10-2a56-45a1-8678-7d93c1e3be80',valid='0edc0b10-2a56-45a1-8678-7d93c1e3be81',foreign='0edc0b10-2a56-45a1-8678-7d93c1e3be82';
  const now=new Date().toISOString();
  const operation={id:event,name:'Isolated operation',status:'ACTIVE',startsAt:now,endsAt:null,timezone:'Europe/Prague'};
  const caseItem={id:valid,eventId:event,caseNumber:'CS-41',title:'Ověřený spis'};
  const evidenceId='0edc0b10-2a56-45a1-8678-7d93c1e3be83';
  const evidence={id:evidenceId,eventId:event,evidenceNumber:'EVD-71',title:'Příjmový protokol',
    currentHolderName:'Žofie Žáková',status:'REGISTERED',evidenceType:'DOCUMENT',createdAt:now,
    pendingCustody:{dispatchId:selected,recipientName:'Zkušební příjemce',dispatchedAt:now,canAccept:true,canCancel:false,canAdminCancel:false}};
  const otherEvidence={...evidence,id:foreign,evidenceNumber:'EVD-72',pendingCustody:null};
  let state='failure',posts=[];
  let locale='cs';
  let finishWrite;
  const pendingWrite=new Promise(resolve=>{finishWrite=resolve;});
  const context=await browser.newContext({serviceWorkers:'block',locale:'cs-CZ',viewport:{width:390,height:844}});
  try {
    await context.addCookies([{name:'cyris_session', value:'fixture-only', url:base}]);
    const page=await context.newPage(),errors=[];
    page.setDefaultTimeout(12000);
    page.on('pageerror',err=>errors.push(err.message));
    await page.route(base+'/api/**',async route=>{
     const u=new URL(route.request().url()),p=u.pathname,method=route.request().method();
     if(p===path&&method==='POST'){
       posts.push(route.request().postDataJSON());
       await pendingWrite;
       return route.fulfill({status:503,json:{message:'Synthetic failed response'}});
     }
     if(method!=='GET'){errors.push('Unexpected request in the synthetic evidence fixture');return route.abort();}
     if(p==='/api/auth/me')return route.fulfill({json:{user:{id:user,email:'isolated@example.invalid',displayName:'Fixture participant'},memberships:[{eventId:event,status:'ACTIVE',permissions:['case.read','evidence.read','evidence.create'],roleNames:[],unitIds:[]}],platformPermissions:[]}});
     if(p==='/api/events')return route.fulfill({json:[operation]});
     if(p==='/api/preferences/me')return route.fulfill({json:{locale,timezone:'Europe/Prague'}});
     if(p==='/api/notifications')return route.fulfill({json:{unreadCount:0,newItems:[],earlierItems:[]}});
     if(p.endsWith('/operational-holds/current'))return route.fulfill({json:{eventId:event,generatedAt:now,holds:[]}});
     if(p===path)return route.fulfill({json:[evidence,otherEvidence]});
     if(p===path+'/'+evidenceId)return route.fulfill({json:{...evidence,custodyHistory:[],relationships:[]}});
     if(p.endsWith('/cases')){
       if(state==='failure')return route.fulfill({status:503,json:{message:'Synthetic failed lookup'}});
       return route.fulfill({json:[caseItem,{...caseItem,id:foreign,eventId:foreign,title:'Cizí spis'}]});
     }
     return route.fulfill({status:404,json:{message:'Not mocked'}});
    });
    const target=base+'/events/'+event+'/evidence?caseId='+selected;
    await page.goto(target,{timeout:55000,waitUntil:'domcontentloaded'});
    const dialog=page.getByRole('dialog',{name:'Zaregistrovat důkaz',exact:true});
    const title=dialog.getByRole('textbox',{name:'Název důkazu *',exact:true});
    const field=dialog.getByRole('combobox',{name:'Propojený případ (nepovinné)',exact:true});
    const submit=dialog.getByRole('button',{name:'Zaregistrovat důkaz',exact:true});
    await title.fill('Fotografie štítku');
    const checks=dialog.locator('select[id^="collection-"]');
    for(const c of await checks.all())await c.selectOption('DONE');
    await dialog.getByText('Případy se nepodařilo načíst.',{exact:true}).waitFor();
    assert(await submit.isDisabled());assert(await field.isDisabled());
    assert.equal(posts.length,0);
    state='ready';
    await dialog.getByRole('button',{name:'Načíst případy znovu',exact:true}).click();
    await dialog.getByText('Vybraný případ nelze ověřit.',{exact:true}).last().waitFor();
    assert.equal(await title.inputValue(),'Fotografie štítku');
    assert.equal(await field.inputValue(),selected);
    assert(await submit.isDisabled());
    assert.equal(await field.locator('option[value="'+foreign+'"]').count(),0);
    await dialog.getByRole('button',{name:'Pokračovat bez propojení',exact:true}).click();
    assert.equal(await field.inputValue(),'');
    assert(await submit.isEnabled());
    assert.equal(posts.length,0);
    await field.selectOption(valid);
    await submit.click();
    const pending=dialog.getByRole('button',{name:'Registruji…',exact:true});
    await pending.waitFor();
    assert(await pending.isDisabled());
    assert(await dialog.getByRole('button',{name:'Zrušit',exact:true}).isDisabled());
    finishWrite();
    await dialog.getByRole('alert').getByText('Synthetic failed response',{exact:true}).waitFor();
    assert.equal(posts.length,1);
    assert.equal(posts[0].caseId,valid);
    assert.equal(posts[0].title,'Fotografie štítku');
    assert.equal(posts[0].collectionChecklist.answers.length,await checks.count());
    assert(await checks.count()>0);
    assert.equal(await field.inputValue(),valid);
    for (const [language, name, type, description, cancel, save, document] of [
      ['cs','Zaregistrovat důkaz','Typ důkazu','Popis / okolnosti zajištění','Zrušit','Zaregistrovat důkaz','Dokument'],
      ['en','Register evidence','Evidence type','Description / Seizure notes','Cancel','Secure & Register','Document'],
      ['de','Beweismittel erfassen','Art des Beweismittels','Beschreibung / Umstände der Sicherstellung','Abbrechen','Beweismittel erfassen','Dokument'],
      ['pl','Zarejestruj dowód','Rodzaj dowodu','Opis / okoliczności zabezpieczenia','Anuluj','Zarejestruj dowód','Dokument'],
    ]) {
      locale=language;
      await page.setViewportSize({width:320,height:844});
      await page.goto(target,{waitUntil:'domcontentloaded'});
      const localized=page.getByRole('dialog',{name,exact:true});
      await localized.getByRole('button',{name:save,exact:true}).waitFor();
      const kinds=localized.getByRole('combobox',{name:type,exact:true});
      const notes=localized.getByRole('textbox',{name:description,exact:true});
      await kinds.getByRole('option',{name:document,exact:true}).waitFor({state:'attached'});
      await notes.waitFor();
      assert(await localized.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
      await localized.getByRole('button',{name:cancel,exact:true}).click();
      await localized.waitFor({state:'hidden'});
    }
    locale='cs';
    const listPath=base+path.slice(4);
    await page.goto(listPath,{waitUntil:'domcontentloaded'});
    const queue=page.getByRole('button',{name:/K mému převzetí \(1\)/});
    const search=page.getByPlaceholder('Hledat číslo, název, popis nebo držitele…');
    await queue.click();
    await search.fill('evd-71 zakova');
    const exactItem=page.getByRole('row').filter({hasText:'EVD-71'});
    await exactItem.waitFor();
    assert.equal(await page.getByRole('row').filter({hasText:'EVD-72'}).count(),0);
    await exactItem.click();
    await page.waitForURL(listPath+'/'+evidenceId);
    await page.getByRole('heading',{name:evidence.title,exact:true}).waitFor();
    assert.equal(new URL(page.url()).search,'','The evidence detail must not carry the search text');
    await page.getByRole('link',{name:'Zpět do evidence',exact:true}).click();
    await exactItem.waitFor();
    assert.equal(await queue.getAttribute('aria-pressed'),'true');
    assert.equal(await search.inputValue(),'evd-71 zakova');
    await page.goto(listPath+'/'+evidenceId,{waitUntil:'domcontentloaded'});
    assert.equal(await page.getByRole('link',{name:'Zpět do evidence',exact:true}).getAttribute('href'),path.slice(4));
    console.log('Evidence register: accent-insensitive number and holder search combines with incoming custody; exact detail returns to the filtered queue.');
    assert.equal(posts.length,1);
    assert.deepEqual(errors,[]);
    console.log('PASS 390px cs: failed case lookup and unavailable preselection block linked save; retry preserves draft and checklist, no foreign option; explicit unlink and verified choice send only the selected case to a mock.');
  } finally {
    finishWrite();
    await context.close();
  }
}
