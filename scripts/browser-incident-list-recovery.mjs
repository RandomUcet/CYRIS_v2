import assert from 'node:assert/strict';

// Check the actual incident list against a fully intercepted, isolated operation.
export async function checkIncidentListRecovery(browser, base) {
 const context=await browser.newContext({serviceWorkers:'block',locale:'cs-CZ',viewport:{width:390,height:844}});
 const event='0edc0b10-2a56-45a1-8678-7d93c1e3be31',user='0edc0b10-2a56-45a1-8678-7d93c1e3be32';
 const now=new Date().toISOString();
 const operation={id:event,name:'Isolated legal catalog fixture',status:'ACTIVE',startsAt:now,endsAt:null,timezone:'Europe/Prague'};
 const id='0edc0b10-2a56-45a1-8678-7d93c1e3be34';
 const rec=(incidentNumber,title)=>({id,eventId:event,incidentNumber,title,status:'REPORTED',priority:'HIGH',createdAt:now});
 let mode='online';
 try {
  await context.addCookies([{name:'cyris_session', value:'fixture-only', url:base}]);
  const page=await context.newPage(),errors=[];
  page.setDefaultTimeout(15000);
  page.on('pageerror',err=>errors.push(err.message));
  await page.route(base+'/api/**',async route=>{
   const u=new URL(route.request().url()),path=u.pathname;
   assert.equal(route.request().method(),'GET');
   if(path==='/api/auth/me')return route.fulfill({json:{user:{id:user,email:'isolated@example.invalid',displayName:'Fixture participant'},memberships:[{eventId:event,status:'ACTIVE',permissions:['incident.read'],roleNames:[],unitIds:[]}],platformPermissions:[]}});
   if(path==='/api/events')return route.fulfill({json:[operation]});
   if(path==='/api/preferences/me')return route.fulfill({json:{locale:'cs',timezone:'Europe/Prague'}});
   if(path==='/api/notifications')return route.fulfill({json:{unreadCount:0,newItems:[],earlierItems:[]}});
   if(path.endsWith('/operational-holds/current'))return route.fulfill({json:{eventId:event,generatedAt:now,holds:[]}});
   if(path.endsWith('/incidents')){
     if(mode==='temporary') return route.fulfill({status:503,json:{message:'Syntetický výpadek seznamu'}});
     if(mode==='denied') return route.fulfill({status:403,json:{message:'Syntetické odepření seznamu'}});
     return route.fulfill({json:[mode==='online'?rec('INC-001','Původní událost'):rec('INC-002','Aktualizovaná událost')]});
   }
   return route.fulfill({status:404,json:{message:'Not mocked'}});
  });
  await page.goto(base+'/events/'+event+'/incidents?priority=HIGH',{timeout:55000,waitUntil:'domcontentloaded'});
  const first=page.getByText('Původní událost',{exact:true}), updated=page.getByText('Aktualizovaná událost',{exact:true});
  const refresh=page.getByRole('button',{name:'Obnovit',exact:true});
  const counts=page.getByRole('group',{name:'Stav',exact:true});
  const stale=page.getByRole('status').filter({hasText:'Seznam se nepodařilo obnovit.'});
  await first.waitFor();
  await counts.getByRole('button',{name:'Všechny stavy (1)',exact:true}).waitFor();
  mode='temporary';
  await refresh.click();
  await stale.waitFor();
  assert.equal(await first.isVisible(),true);
  assert.equal(await stale.locator('time').count(),1);
  assert.equal(new URL(page.url()).searchParams.get('priority'),'HIGH');
  mode='recovered';
  await refresh.click();
  await updated.waitFor();
  assert.equal(await first.count(),0);
  assert.equal(await stale.count(),0);
  mode='denied';
  await refresh.click();
  await page.getByRole('alert').getByText('Syntetické odepření seznamu').waitFor();
  assert.equal(await updated.count(),0);
  assert.equal(await counts.count(),0);
  assert.equal(await stale.count(),0);
  assert.equal(await page.getByText('1 záznam',{exact:true}).count(),0);
  mode='recovered';
  await refresh.click();
  await updated.waitFor();
  assert.equal(new URL(page.url()).searchParams.get('priority'),'HIGH');
  assert.deepEqual(errors,[]);
  console.log('PASS 390px cs: 503 retains filtered incident and last-read time, retry replaces the list, explicit 403 removes both records and counts, no writes.');
 } finally {
  await context.close();
 }
}
