import assert from 'node:assert/strict';

// Exercise the real task UI with an isolated operation and fully intercepted API.
export async function checkTaskActionReconciliation(browser, base) {
 const context=await browser.newContext({serviceWorkers:'block',locale:'cs-CZ',viewport:{width:390,height:844}});
 const event='0edc0b10-2a56-45a1-8678-7d93c1e3be31',user='0edc0b10-2a56-45a1-8678-7d93c1e3be32';
 const id='0edc0b10-2a56-45a1-8678-7d93c1e3be34';
 const path='/api/events/'+event+'/tasks/'+id;
 const now=new Date().toISOString();
 const operation={id:event,name:'Isolated operation',status:'ACTIVE',startsAt:now,endsAt:null,timezone:'Europe/Prague'};
 const task={id,eventId:event,taskNumber:'T-042',title:'Ověřit servisní záznam',status:'IN_PROGRESS',priority:'MEDIUM',createdAt:now,availableActions:['complete','block','assign']};
 let state='initial',release,posts=[];
 try {
  await context.addCookies([{name:'cyris_session', value:'fixture-only', url:base}]);
  const page=await context.newPage(),errors=[];
  page.setDefaultTimeout(12000);
  page.on('pageerror',err=>errors.push(err.message));
  await page.route(base+'/api/**',async route=>{
   const u=new URL(route.request().url()),p=u.pathname,method=route.request().method();
   if(p===path+'/complete'&&method==='POST'){
     // Never call route.fetch(): this submission must not reach the API.
     posts.push(route.request().postDataJSON());
     return route.fulfill({status:503,json:{message:'Synthetic failed response'}});
   }
   assert.equal(method,'GET');
   if(p==='/api/auth/me')return route.fulfill({json:{user:{id:user,email:'isolated@example.invalid',displayName:'Fixture participant'},memberships:[{eventId:event,status:'ACTIVE',permissions:['task.read'],roleNames:[],unitIds:[]}],platformPermissions:[]}});
   if(p==='/api/events')return route.fulfill({json:[operation]});
   if(p==='/api/preferences/me')return route.fulfill({json:{locale:'cs',timezone:'Europe/Prague'}});
   if(p==='/api/notifications')return route.fulfill({json:{unreadCount:0,newItems:[],earlierItems:[]}});
   if(p.endsWith('/operational-holds/current'))return route.fulfill({json:{eventId:event,generatedAt:now,holds:[]}});
   if(p===path+'/assignment-options')return route.fulfill({json:{
    units:[{id:'team-a',name:'Původní tým'},{id:'team-b',name:'Nový tým'}],
    assignees:[],canAssignWithoutUnit:false,
   }});
   if(p===path){
     if(state==='delayed') await new Promise(resolve=>{release=resolve;});
     if(state==='completed')return route.fulfill({json:{...task,status:'COMPLETED',availableActions:[],completionNote:'Potvrzeno v záznamu'}});
     if(state==='denied')return route.fulfill({status:403,json:{message:'Synthetic access revoked'}});
     return route.fulfill({json:task});
   }
   return route.fulfill({status:404,json:{message:'Not mocked'}});
  });
  const target=base+'/events/'+event+'/tasks/'+id+'?from=my-work&kind=TASK';
  await page.goto(target,{timeout:55000,waitUntil:'domcontentloaded'});
  const finish=page.getByRole('button',{name:'Dokončit',exact:true});
  const note=page.getByRole('textbox',{name:'Výsledek práce (nepovinné)',exact:true});
  const confirm=page.getByRole('button',{name:'Potvrdit',exact:true});
  await finish.click();
  await note.fill('Rozepsaná servisní poznámka.');
  state='delayed';
  await confirm.click();
  await page.getByText('Ověřuji aktuální stav úkolu…',{exact:true}).waitFor();
  assert(await confirm.isDisabled());
  assert.equal(await note.getAttribute('readonly'),'');
  assert.equal(await note.inputValue(),'Rozepsaná servisní poznámka.');
  assert.equal(posts.length,1);
  for(let i=0;i<80&&!release;i++)await new Promise(r=>setTimeout(r,25));
  assert.equal(typeof release,'function');
  state='available';release();
  await page.getByRole('alert').filter({hasText:'Změnu se nepodařilo potvrdit.'}).waitFor();
  assert.equal(await confirm.isEnabled(),true);
  assert.equal(await note.inputValue(),'Rozepsaná servisní poznámka.');
  state='completed';
  await confirm.click();
  await page.getByText('Potvrzeno v záznamu',{exact:true}).waitFor();
  const retained=page.getByRole('textbox',{name:/Akce už není dostupná/});
  assert.equal(await retained.inputValue(),'Rozepsaná servisní poznámka.');
  assert.equal(await retained.getAttribute('readonly'),'');
  assert.equal(await confirm.count(),0);
  assert.equal(posts.length,2);
  assert.equal(await page.getByRole('link',{name:/Moje práce/}).last().getAttribute('href'),'/events/'+event+'/my-work?kind=TASK');
  await page.getByRole('button',{name:'Zahodit rozepsaný text',exact:true}).waitFor();
  page.once('dialog',d=>d.accept());
  await page.getByRole('button',{name:'Zahodit rozepsaný text'}).click();
  assert.equal(await retained.count(),0);
  state='initial'; await page.goto(target);
  await finish.click();
  await note.fill('Nezobrazený text po odepření');
  state='denied';await confirm.click();
  await page.getByText('Úkol se nepodařilo načíst.',{exact:true}).waitFor();
  assert.equal(await note.count(),0);
  assert.equal(await retained.count(),0);
  assert.equal(await page.getByRole('heading',{name:task.title,exact:true}).count(),0);
  state='initial'; await page.goto(target);
  const assign=page.getByRole('button',{name:'Změnit přiřazení',exact:true});
  await assign.click();
  const team=page.getByRole('combobox',{name:'Tým',exact:true});
  await team.selectOption('team-b');
  const dialog = page.waitForEvent('dialog',{timeout:4000});
  const follow=page.getByRole('link',{name:/Moje práce/}).last().click();
  const guard = await dialog;
  assert.equal(guard.message(),'Máte neuložené změny. Opustit úkol?');
  await guard.dismiss();
  await follow;
  assert.equal(page.url(),target);
  assert.equal(await team.inputValue(),'team-b');
  const back=page.getByRole('button',{name:'Zpět',exact:true});
  page.once('dialog',d=>d.accept());
  await back.click();
  assert.equal(await team.count(),0);
  await assign.click();
  await back.click();
  await assign.waitFor();
  console.log('An edited assignment cannot be lost by leaving the task without confirmation.');
  assert.deepEqual(posts,[{completionNote:'Rozepsaná servisní poznámka.'},{completionNote:'Rozepsaná servisní poznámka.'},{completionNote:'Nezobrazený text po odepření'}]);
  assert.deepEqual(errors,[]);
  console.log('PASS 390px cs: no replay while checking, safe retry with original note, copy-only draft when action no longer exists, hidden after explicit denial, preserved My Work return link.');
 } finally {
  release?.();
  await context.close();
 }
}
