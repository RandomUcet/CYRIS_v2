import assert from 'node:assert/strict';

// Follow an EXCON link in the real UI. The operation and every API response are isolated.
export async function checkExconInjectLink(browser, base) {
 const context=await browser.newContext({serviceWorkers:'block',locale:'cs-CZ',viewport:{width:390,height:844}});
 const event='0edc0b10-2a56-45a1-8678-7d93c1e3be31',user='0edc0b10-2a56-45a1-8678-7d93c1e3be32';
 const now=new Date().toISOString();
 const operation={id:event,name:'Isolated legal catalog fixture',status:'ACTIVE',startsAt:now,endsAt:null,timezone:'Europe/Prague'};

 const id='8dfeda92-56aa-4ba3-bdf6-27d23722dd40', foreignId='8dfeda92-56aa-4ba3-bdf6-27d23722dd42';
 const inject={id,eventId:event,injectNumber:'INJ-42',title:'Připomenout kontrolu seznamu',phaseId:null,controllerSummary:'Fixture reminder',status:'RELEASED',priority:'LOW',triggerType:'MANUAL',releasePolicy:'MANUAL_RELEASE',releasedAt:now,scheduledAt:null,isDue:false,dependencies:[],conditions:[],targets:[],actions:[],blockedReasons:[],requiresAcknowledgement:false};
 const runSheet={clock:{mode:'REAL_TIME',scenarioTime:now,operationalNow:now,paused:false},activePhase:null,phases:[],summary:{total:2,draft:0,blocked:0,ready:0,scheduled:0,released:2,cancelled:0},injects:[{...inject,id:'8dfeda92-56aa-4ba3-bdf6-27d23722dd43',injectNumber:'INJ-41',title:'Jiný vstup stejné operace'},inject,{...inject,id:foreignId,eventId:foreignId,title:'Cizí záznam'}]};
 const dashboard={asOf:now,event:operation,defcon:{level:null,updatedAt:null},activePhase:null,phases:{total:0,completed:0},scenarioClock:{mode:'REAL_TIME',scenarioTime:now,paused:false,speedMultiplier:1},phaseTimeline:[],injects:{total:0,ready:0,blocked:0,scheduled:0,released:0,draft:0},upcomingInjects:[{id,number:'INJ-42',title:inject.title,priority:'LOW',status:'SCHEDULED',scheduledAt:now}],broadcasts:{draft:0,scheduled:0,failed:0,sent:0},upcomingBroadcasts:[],recentBroadcasts:[],participation:{activeUsers:1,activeTeams:0,briefingReceipts:0,briefingsRead:0,briefingsAcknowledged:0,broadcastReceipts:0,broadcastsRead:0,urgentUnread:0},holds:{active:0,modules:[]}};
 let denied=false;
 const errors=[];
 try {
  await context.addCookies([{name:'cyris_session', value:'fixture-only', url:base}]);
  const page=await context.newPage();page.setDefaultTimeout(15000);page.on('pageerror',err=>errors.push(err.message));
  await page.route(base+'/api/**',async route=>{
   const u=new URL(route.request().url()),path=u.pathname;
   assert.equal(route.request().method(),'GET');
   if(path==='/api/auth/me')return route.fulfill({json:{user:{id:user,email:'isolated@example.invalid',displayName:'Fixture operator'},memberships:[],platformPermissions:['platform.manage','scenario.manage']}});
   if(path==='/api/events')return route.fulfill({json:[operation]});
   if(path==='/api/preferences/me')return route.fulfill({json:{locale:'cs',timezone:'Europe/Prague'}});
   if(path.endsWith('/operational-holds/current'))return route.fulfill({json:{eventId:event,generatedAt:now,holds:[]}});
   if(path==='/api/notifications')return route.fulfill({json:{unreadCount:0,newItems:[],earlierItems:[]}});
   if(path.endsWith('/command/excon'))return route.fulfill({json:dashboard});
   if(path.endsWith('/scenario/control')){
     if(denied)return route.fulfill({status:403,json:{message:'Syntetické odepření plánu'}});
     return route.fulfill({json:runSheet});
   }
   return route.fulfill({status:404,json:{message:'Endpoint intentionally not mocked'}});
  });
  const root=base+'/events/'+event;
  await page.goto(root+'/excon',{timeout:55000,waitUntil:'domcontentloaded'});
  const link=page.getByRole('link',{name:/INJ-42/});
  await link.waitFor({timeout:20000});
  const destination=root+'/scenario/control#scenario-inject-'+id;
  assert.equal(await link.getAttribute('href'),destination.slice(base.length));
  await link.click();
  await page.waitForURL(destination,{timeout:25000});
  const row=page.getByRole('article',{name:'INJ-42 · '+inject.title,exact:true});
  await row.waitFor();
  await page.waitForFunction(id=>document.activeElement?.id==='scenario-inject-'+id,id);
  assert.ok(await row.evaluate(node=>{const r=node.getBoundingClientRect();return r.top>=0&&r.bottom<=innerHeight;}));
  assert.equal(await page.getByText('Cizí záznam',{exact:false}).count(),0);
  assert.equal(await page.getByRole('dialog').count(),0);
  await page.evaluate(id=>{window.location.hash='scenario-inject-'+id},foreignId);
  await page.getByText('Odkazovaný vstup není v dostupném režijním plánu této operace.',{exact:true}).waitFor();
  assert.equal(await page.locator('#scenario-inject-'+foreignId).count(),0);
  await page.evaluate(id=>{window.location.hash='scenario-inject-'+id},id);
  await page.waitForFunction(id=>document.activeElement?.id==='scenario-inject-'+id,id);
  denied=true;
  await page.getByRole('button',{name:'Obnovit',exact:true}).click();
  await page.getByRole('alert').getByText('Syntetické odepření plánu').waitFor();
  assert.equal(await row.count(),0);
  assert.deepEqual(errors,[]);
  console.log('PASS 390px cs: one EXCON click lands on the exact released row; no dialog or writes; foreign/missing reference gives only a generic unavailable message; 403 clears the loaded row.');
 } finally {
  await context.close();
 }
}
