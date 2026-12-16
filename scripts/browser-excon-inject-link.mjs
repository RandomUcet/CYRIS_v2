import assert from 'node:assert/strict';

// Follow an EXCON link in the real UI. The operation and every API response are isolated.
export async function checkExconInjectLink(browser, base, width = 390) {
 const context=await browser.newContext({serviceWorkers:'block',locale:'cs-CZ',viewport:{width,height:844}});
 const event='0edc0b10-2a56-45a1-8678-7d93c1e3be31',user='0edc0b10-2a56-45a1-8678-7d93c1e3be32';
 const now=new Date().toISOString();
 const operation={id:event,name:'Isolated legal catalog fixture',status:'ACTIVE',startsAt:now,endsAt:null,timezone:'Europe/Prague'};

 const id='8dfeda92-56aa-4ba3-bdf6-27d23722dd40', foreignId='8dfeda92-56aa-4ba3-bdf6-27d23722dd42';
 const inject={id,eventId:event,injectNumber:'INJ-42',title:'Připomenout kontrolu seznamu',phaseId:null,controllerSummary:'Fixture reminder',status:'RELEASED',priority:'LOW',triggerType:'MANUAL',releasePolicy:'MANUAL_RELEASE',releasedAt:now,scheduledAt:null,isDue:false,dependencies:[],conditions:[],targets:[],actions:[],blockedReasons:[],requiresAcknowledgement:false};
 const runSheet={clock:{mode:'REAL_TIME',scenarioTime:now,operationalNow:now,paused:false},activePhase:null,phases:[],summary:{total:2,draft:0,blocked:0,ready:0,scheduled:0,released:2,cancelled:0},injects:[{...inject,id:'8dfeda92-56aa-4ba3-bdf6-27d23722dd43',injectNumber:'INJ-41',title:'Jiný vstup stejné operace'},inject,{...inject,id:foreignId,eventId:foreignId,title:'Cizí záznam'}]};
 const dashboard={asOf:now,event:operation,defcon:{level:null,updatedAt:null},activePhase:null,phases:{total:0,completed:0},scenarioClock:{mode:'REAL_TIME',scenarioTime:now,paused:false,speedMultiplier:1},phaseTimeline:[],injects:{total:0,ready:0,blocked:0,scheduled:0,released:0,draft:0},upcomingInjects:[{id,number:'INJ-42',title:inject.title,priority:'LOW',status:'SCHEDULED',scheduledAt:now}],broadcasts:{draft:0,scheduled:0,failed:1,sent:0},upcomingBroadcasts:[],recentBroadcasts:[],participation:{activeUsers:1,activeTeams:0,briefingReceipts:0,briefingsRead:0,briefingsAcknowledged:0,broadcastReceipts:0,broadcastsRead:0,urgentUnread:0},holds:{active:0,modules:[]}};
 const messageId='8dfeda92-56aa-4ba3-bdf6-27d23722dd44';
 const otherMessageId='8dfeda92-56aa-4ba3-bdf6-27d23722dd45';
 const plan={id:messageId,eventId:event,title:'Stejný název zprávy',message:'Text vybrané zprávy',kind:'INFO',audience:'ALL',status:'SENT',scheduledAt:now,deliveredCount:1};
 dashboard.upcomingBroadcasts=[{id:messageId,title:plan.title,kind:plan.kind,audience:plan.audience,scheduledAt:now,unitName:null}];
 const failedPlan={...plan,id:'8dfeda92-56aa-4ba3-bdf6-27d23722dd46',title:'Nepředaná ukázková zpráva',message:'Pouze fiktivní oznámení.',status:'FAILED',failureCode:'NO_RECIPIENTS'};
 let denied=false, planStatus=200, planPresent=true, snapshotMode='valid', failureMode='outage';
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
   if(path.endsWith('/command/excon')) {
     if(snapshotMode==='denied') return route.fulfill({status:403,json:{message:'Only synthetic denial'}});
     if(snapshotMode==='incomplete') return route.fulfill({json:{event:operation}});
     if(snapshotMode==='foreign') return route.fulfill({json:{...dashboard,event:{...operation,id:foreignId,name:'Jiná operace'}}});
     return route.fulfill({json:dashboard});
   }
   if(path.endsWith('/notifications/teams')||path.endsWith('/notifications/broadcasts'))return route.fulfill({json:[]});
   if(path.endsWith('/notifications/audience'))return route.fulfill({json:{eligible:1,kind:'INFO',audience:'ALL',unitId:null}});
   if(path.endsWith('/notifications/plans') && u.searchParams.get('status')==='FAILED'){
     if(failureMode==='outage' || failureMode==='denied') return route.fulfill({status:failureMode==='outage'?503:403,json:{message:'Only isolated failure data'}});
     return route.fulfill({json:failureMode==='empty'?[]:[failedPlan]});
   }
   if(path.endsWith('/notifications/plans')) {
     if(planStatus!==200) return route.fulfill({status:planStatus,json:{message:'Plán není momentálně dostupný'}});
     const sameTitle={...plan,id:otherMessageId,message:'Jiný text se stejným názvem',status:'SCHEDULED'};
     return route.fulfill({json:planPresent?[sameTitle,plan]:[sameTitle]});
   }
   if(path.endsWith('/scenario/control')){
     if(denied)return route.fulfill({status:403,json:{message:'Syntetické odepření plánu'}});
     return route.fulfill({json:runSheet});
   }
   return route.fulfill({status:404,json:{message:'Endpoint intentionally not mocked'}});
  });
  const root=base+'/events/'+event;
  await page.goto(root+'/excon',{timeout:55000,waitUntil:'domcontentloaded'});
  const currentInject=page.getByRole('link',{name:/Připomenout kontrolu seznamu/});
  const refreshSnapshot=page.getByRole('button',{name:'Obnovit informace',exact:true});
  const loadFailure=page.getByRole('alert').getByText(/Přehled EXCON není dostupný/);
  const staleSnapshot=page.getByRole('alert').getByText(/Zobrazuji poslední dostupný stav/);
  async function reloadSnapshot(mode) {
    snapshotMode=mode;
    await Promise.all([
      page.waitForResponse(r=>r.url().endsWith('/command/excon')),
      refreshSnapshot.click(),
    ]);
  }
  await currentInject.waitFor();
  await reloadSnapshot('incomplete');
  await staleSnapshot.waitFor();
  assert.equal(await currentInject.count(),1);
  assert.equal(await page.locator('.excon-console [data-state="stale"]').count(),1);
  await reloadSnapshot('foreign');
  await loadFailure.waitFor();
  await currentInject.waitFor({state:'hidden'});
  assert.equal(await page.getByText('Jiná operace',{exact:true}).count(),0);
  assert.equal(await staleSnapshot.count(),0);
  await reloadSnapshot('valid');
  await currentInject.waitFor();
  await reloadSnapshot('denied');
  await currentInject.waitFor({state:'hidden'});
  await loadFailure.waitFor();
  await reloadSnapshot('incomplete');
  assert.equal(await currentInject.count(),0);
  assert.equal(await staleSnapshot.count(),0);
  await reloadSnapshot('valid');
  await currentInject.waitFor();
  await loadFailure.waitFor({state:'hidden'});
  console.log('EXCON overview keeps last known figures only on incomplete data, drops them on denied or foreign responses, and recovers on a complete read.');
  await page.getByRole('link',{name:/Neúspěšné plánované zprávy/}).click();
  await page.waitForURL(root+'/broadcast/failures');
  const emptyFailures=page.getByText('V této operaci nejsou žádné neúspěšné plány.',{exact:true});
  await page.getByRole('alert').getByText('Plánované zprávy nejsou dostupné.',{exact:true}).waitFor();
  assert.equal(await emptyFailures.count(),0);
  const retryFailures=page.getByRole('button',{name:'Obnovit',exact:true});
  failureMode='ready';
  await retryFailures.press('Enter');
  const failedCard=page.getByRole('article',{name:failedPlan.title,exact:true});
  await failedCard.getByText(/Zpráva neměla žádné způsobilé příjemce/).waitFor();
  assert.equal(await page.getByText(plan.title,{exact:true}).count(),0);
  assert.equal(await failedCard.getByRole('button').count(),0);
  failureMode='empty';
  await retryFailures.click();
  await emptyFailures.waitFor();
  failureMode='denied';
  await retryFailures.click();
  await page.getByRole('alert').getByText(/oprávnění|přístup/i).waitFor();
  assert.equal(await emptyFailures.count(),0);
  assert.equal(await failedCard.count(),0);
  await page.getByRole('link',{name:'Zpět do EXCON',exact:true}).click();
  console.log('EXCON opens a read-only failed-broadcast inbox; failure reason, unavailable data and confirmed empty are distinct.');
  await page.getByRole('tab',{name:/plánované zprávy/i}).click();
  const scheduled=page.getByRole('link',{name:/Stejný název zprávy/});
  await scheduled.click();
  const inspection=root+'/broadcast?inspectPlan='+messageId;
  await page.waitForURL(inspection);
  const card=page.getByRole('article',{name:plan.title,exact:true});
  await card.getByText('Text vybrané zprávy',{exact:true}).waitFor();
  await page.waitForFunction(()=>document.activeElement?.tagName==='ARTICLE');
  assert.equal(await page.getByText('Jiný text se stejným názvem',{exact:true}).count(),0);
  assert.equal(await card.getByRole('button',{name:/zrušit plán/i}).count(),0,'Current status is sent, not the older EXCON schedule status');
  await page.getByRole('button',{name:'Zobrazit všechny plány',exact:true}).click();
  await page.getByText('Jiný text se stejným názvem',{exact:true}).waitFor();
  assert.equal(new URL(page.url()).searchParams.has('inspectPlan'),false);
  planPresent=false;
  await page.goto(inspection);
  const missing=page.getByRole('status').getByText('Odkazovaná zpráva není v dostupném plánu této operace.',{exact:true});
  await missing.waitFor();
  assert.equal(await card.count(),0);
  assert.equal(await page.getByText('Jiný text se stejným názvem',{exact:true}).count(),0);
  planStatus=503;
  await page.goto(inspection);
  await page.getByRole('alert').getByText('Plán není momentálně dostupný',{exact:true}).waitFor();
  assert.equal(await missing.count(),0);
  planPresent=true;
  planStatus=200;
  const refreshPlans=page.getByRole('button',{name:'Obnovit',exact:true});
  await refreshPlans.click();
  await card.getByText('Text vybrané zprávy',{exact:true}).waitFor();
  await page.getByText('Plán není momentálně dostupný',{exact:true}).waitFor({state:'hidden'});
  planStatus=403;
  await refreshPlans.click();
  await page.getByRole('alert').getByText('Plán není momentálně dostupný',{exact:true}).waitFor();
  assert.equal(await card.count(),0);
  assert.equal(await missing.count(),0);
  await page.goto(root+'/excon');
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
  console.log(`EXCON ${width}px cs: exact broadcast and inject, duplicate names, recovery and revoked access; no writes.`);
 } finally {
  await context.close();
 }
}
