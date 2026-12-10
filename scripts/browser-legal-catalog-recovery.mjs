import assert from 'node:assert/strict';

export async function checkLegalCatalogRecovery(browser, base) {
const event='0edc0b10-2a56-45a1-8678-7d93c1e3be31',user='0edc0b10-2a56-45a1-8678-7d93c1e3be32';
const now=new Date().toISOString();
const operation={id:event,name:'Isolated legal catalog fixture',status:'ACTIVE',startsAt:now,endsAt:null,timezone:'Europe/Prague'};
const coverage={available:true,snapshotId:null,scopeDate:'2026-01-01',acts:1,provisions:1,versions:1,activatedAt:now,indexStatus:'READY',indexInSync:true,curatedCount:0,curatedActs:0};
const item=(act,title)=>({act,actTitle:title,provisionCount:1,versionCount:1,effectiveFromMin:'2020-01-01',effectiveToMax:null,repealedCount:0,origins:['OFFICIAL_GLOBAL_CORPUS']});
let status = 200;
let releaseSlow, seenSlow;
const slow=new Promise(r=>releaseSlow=r), started=new Promise(r=>seenSlow=r);
const errors=[];
 const context=await browser.newContext({serviceWorkers:'block',locale:'cs-CZ',viewport:{width:390,height:844}});
 try {
 await context.addCookies([{name:'cyris_session',value:'only-isolated-browser-fixture',url:base}]);
 const page=await context.newPage();
 page.on('pageerror',err=>errors.push(err.message));
 await page.route(base+'/api/**',async route=>{
   const url=new URL(route.request().url()),path=url.pathname;
   assert.equal(route.request().method(),'GET','fixture browser may not mutate state');
   if(path==='/api/auth/me')return route.fulfill({json:{user:{id:user,email:'isolated@example.invalid',displayName:'Fixture operator'},memberships:[],platformPermissions:['platform.manage']}});
   if(path==='/api/events')return route.fulfill({json:[operation]});
   if(path==='/api/preferences/me')return route.fulfill({json:{locale:'cs',timezone:'Europe/Prague'}});
   if(path==='/api/notifications')return route.fulfill({json:{unreadCount:0,newItems:[],earlierItems:[]}});
   if(path.endsWith('/operational-holds/current'))return route.fulfill({json:{eventId:event,generatedAt:now,holds:[]}});
   if(path.endsWith('/legal-library/catalog/acts')){
     const q=url.searchParams.get('q');
     if(q==='older'){seenSlow();await slow;}
     if (q==='unavailable' && status !== 200) return route.fulfill({status, json:{message:'Simulated catalog response'}});
     const i=q==='older'?item('123/2020','Older query fixture'):q==='newer'?item('124/2020','Current query fixture'):item('125/2020','Starting catalog fixture');
     return route.fulfill({json:{coverage,acts:q==='empty'?[]:[i]}}).catch(()=>{});
   }
   if(path.endsWith('/catalog/act-versions'))return route.fulfill({json:{versions:[],officialScopeDate:coverage.scopeDate}});
   if(path.endsWith('/catalog/act-provisions'))return route.fulfill({json:{provisions:[],hasMore:false,officialScopeDate:coverage.scopeDate}});
   if(path.endsWith('/legal-library/notes'))return route.fulfill({json:[]});
   if(path.endsWith('/legal-library/attachable-cases'))return route.fulfill({json:{courtCases:[],investigationCases:[]}});
   return route.fulfill({status:404,json:{message:'Endpoint intentionally not mocked'}});
 });
 await page.goto(base+'/events/'+event+'/legal-library',{timeout:45000,waitUntil:'domcontentloaded'});
 await page.getByRole('heading',{name:'Právní informační systém',exact:true}).waitFor();
 const search=page.getByRole('searchbox',{name:/Filtrovat předpis/});
 const act=title=>page.getByRole('button',{name:new RegExp(title)});
 await act('Starting catalog fixture').waitFor();
 await search.fill('older');
 await Promise.race([started,new Promise((_,reject)=>setTimeout(()=>reject(new Error('older request did not start')),5000))]);
 await search.fill('newer');
 await act('Current query fixture').waitFor();
 const oldResponse=page.waitForResponse(r=>new URL(r.url()).searchParams.get('q')==='older',{timeout:3000}).catch(()=>null);
 releaseSlow();
 await oldResponse;
 const stale=await act('Older query fixture').waitFor({timeout:1700}).then(()=>true).catch(()=>false);
 assert.equal(await search.inputValue(),'newer');
 assert.deepEqual(errors,[]);
 assert.equal(stale,false);
 const empty=page.getByText('Žádné předpisy neodpovídají filtru.',{exact:true});
 const retry=page.getByRole('button',{name:'Zkusit načíst předpisy znovu',exact:true});
 const unknownCount=page.getByRole('tab',{name:'Katalog předpisů',exact:true});
 const zeroCount=page.getByRole('tab',{name:'Katalog předpisů (0)',exact:true});
 status=503;
 await search.fill('unavailable');
 await page.getByRole('alert').getByText('Katalog předpisů se nepodařilo načíst.',{exact:true}).waitFor();
 assert.equal(await empty.count(),0);
 assert.equal(await act('Current query fixture').count(),0);
 await page.getByText('Stav korpusu neověřen',{exact:true}).waitFor();
 await unknownCount.waitFor();
 assert.equal(await zeroCount.count(),0);
 status=200;
 await retry.click();
 await act('Starting catalog fixture').waitFor();
 assert.equal(await search.inputValue(),'unavailable');
 assert(await search.evaluate(node=>document.activeElement===node));
 await search.fill('empty');
 await empty.waitFor();
 await zeroCount.waitFor();
 assert.equal(await retry.count(),0);
 status=403;
 await search.fill('unavailable');
 await page.getByRole('alert').getByText('Katalog předpisů není dostupný.',{exact:true}).waitFor();
 await unknownCount.waitFor();
 assert.equal(await empty.count(),0);
 assert.equal(await retry.count(),0);
 assert.deepEqual(errors,[]);
 console.log('Legal catalog check passed: obsolete response, transient failure, exact recovery, confirmed empty and access unavailable.');
 } finally {releaseSlow();await context.close();}
}
