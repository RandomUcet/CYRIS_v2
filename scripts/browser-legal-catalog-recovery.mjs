import assert from 'node:assert/strict';

export async function checkLegalCatalogRecovery(browser, base, width = 390) {
const event='0edc0b10-2a56-45a1-8678-7d93c1e3be31',user='0edc0b10-2a56-45a1-8678-7d93c1e3be32';
const now=new Date().toISOString();
const operation={id:event,name:'Isolated legal catalog fixture',status:'ACTIVE',startsAt:now,endsAt:null,timezone:'Europe/Prague'};
const coverage={available:true,snapshotId:null,scopeDate:'2026-01-01',acts:1,provisions:1,versions:1,activatedAt:now,indexStatus:'READY',indexInSync:true,curatedCount:0,curatedActs:0};
const item=(act,title)=>({act,actTitle:title,provisionCount:1,versionCount:1,effectiveFromMin:'2020-01-01',effectiveToMax:null,repealedCount:0,origins:['OFFICIAL_GLOBAL_CORPUS']});
let status = 200;
let releaseSlow, seenSlow;
const slow=new Promise(r=>releaseSlow=r), started=new Promise(r=>seenSlow=r);
let browseStatus = 200;
let provisionStatus = 200, incorrectDate = false;
let releaseBrowse, seenBrowse;
const heldBrowse = new Promise(resolve => { releaseBrowse = resolve; });
const startedBrowse = new Promise(resolve => { seenBrowse = resolve; });
const errors=[];
 const context=await browser.newContext({serviceWorkers:'block',locale:'cs-CZ',viewport:{width,height:844}});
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
   if(path.endsWith('/legal-library/browse')){
     const q=url.searchParams.get('q'), date=url.searchParams.get('asOf'), origin=url.searchParams.get('origin');
     if (q==='slow') { seenBrowse(); await heldBrowse; }
     if (browseStatus!==200) return route.fulfill({status:browseStatus,json:{message:'Simulated browse response'}});
     const record={id:q, origin:origin==='CURATED'?'EXERCISE_CURATED_OVERRIDE':'OFFICIAL_GLOBAL_CORPUS', act:'125/2020', provision:'§ 1',
       citationLabel:'Výsledek '+q+' '+date+' '+origin, heading:'Syntetický předpis', effectiveFrom:date, effectiveTo:null};
     return route.fulfill({json:{asOf:date,items:[record],hasMore:false,engine:'POSTGRES_FALLBACK',degraded:false,
       insufficientDataReason:'NONE',coverage}}).catch(()=>{});
   }
   if(path.endsWith('/catalog/act-versions'))return route.fulfill({json:{versions:[],officialScopeDate:coverage.scopeDate}});
   if(path.endsWith('/catalog/act-provisions')){
     const act=url.searchParams.get('act'), asOf=url.searchParams.get('asOf');
     if (provisionStatus!==200) return route.fulfill({status:provisionStatus,json:{message:'Only synthetic reader data'}});
     const older=asOf==='2023-01-01';
     const record={id:older?'historical-version-fixture':'later-version-fixture',origin:'OFFICIAL_GLOBAL_CORPUS',
       act,provision:'§ 1',heading:older?'Syntetické starší znění':'Syntetické novější znění',
       text:'Text výhradně pro izolovaný test, nejde o právní předpis.',citationLabel:'Izolovaná testovací citace',
       effectiveFrom:older?'2020-01-01':'2024-01-01',effectiveTo:older?'2024-01-01':null,
       sourceUrl:'https://example.invalid/synthetic-source',repealed:false,repealDate:null,
       hierarchyPath:null,amendmentRefs:[],crossReferenceIds:[],sha256:'synthetic'};
     return route.fulfill({json:{act,asOf:incorrectDate?'2026-03-01':asOf,provisions:[record],hasMore:false,officialScopeDate:coverage.scopeDate}});
   }
   if(path.endsWith('/legal-library/notes'))return route.fulfill({json:[]});
   if(path.endsWith('/legal-library/attachable-cases'))return route.fulfill({json:{courtCases:[],investigationCases:[]}});
   return route.fulfill({status:404,json:{message:'Endpoint intentionally not mocked'}});
 });
 await page.goto(base+'/events/'+event+'/legal-library',{timeout:45000,waitUntil:'domcontentloaded'});
 await page.getByRole('heading',{name:'Právní informační systém',exact:true}).waitFor();
 const search=page.getByRole('searchbox',{name:/Filtrovat předpis/});
 const act=title=>page.getByRole('button',{name:new RegExp(title)});
 await act('Starting catalog fixture').waitFor();
 const readerDate=page.getByLabel('Rozhodné datum znění');
 const newerWording=page.getByRole('heading',{name:/Syntetické novější znění/});
 const olderWording=page.getByRole('heading',{name:/Syntetické starší znění/});
 const unavailableWording=page.getByRole('alert').getByText('Znění předpisu se nepodařilo načíst.',{exact:true});
 const retryWording=page.getByRole('button',{name:'Zkusit načíst znění znovu',exact:true});
 await newerWording.waitFor();
 provisionStatus=503;
 await readerDate.fill('2023-01-01');
 await unavailableWording.waitFor();
 assert.equal(await newerWording.count(),0);
 assert.equal(await page.getByText('Účinné k vybranému datu',{exact:true}).count(),0);
 provisionStatus=200;
 incorrectDate=true;
 await retryWording.click();
 await unavailableWording.waitFor();
 assert.equal(await olderWording.count(),0,'A payload for another date must not be presented');
 incorrectDate=false;
 await retryWording.press('Enter');
 await olderWording.waitFor();
 await page.getByText('Účinné k vybranému datu',{exact:true}).waitFor();
 assert.equal(await readerDate.inputValue(),'2023-01-01');
 provisionStatus=403;
 await readerDate.fill('2022-01-01');
 await page.getByRole('alert').getByText('Znění předpisu není dostupné.',{exact:true}).waitFor();
 assert.equal(await retryWording.count(),0);
 assert.equal(await olderWording.count(),0);
 provisionStatus=200;
 await readerDate.fill('2026-01-01');
 await newerWording.waitFor();
 console.log('Legal reader: an earlier wording is effective on its selected date; wrong-date and denied responses do not show prior text.');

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
 const tab=page.getByRole('tab',{name:'Vyhledávání',exact:true});
 await tab.click();
 const query=page.getByRole('searchbox',{name:/Číslo předpisu/});
 const browse=page.getByRole('button',{name:'Hledat',exact:true});
 const date=page.getByLabel('Rozhodné datum znění');
 const label=(q,d,o)=>page.getByText('Výsledek '+q+' '+d+' '+o,{exact:true});
 await query.fill('initial');
 await browse.click();
 await label('initial','2026-01-01','ALL').waitFor();
 await query.fill('slow');
 await label('initial','2026-01-01','ALL').waitFor({state:'hidden'});
 await browse.click();
 await Promise.race([startedBrowse,new Promise((_,reject)=>setTimeout(()=>reject(new Error('browse request did not start')),5000))]);
 await date.fill('2026-02-01');
 await page.getByRole('button',{name:'Operace',exact:true}).click();
 await query.fill('current');
 await browse.click();
 const current=label('current','2026-02-01','CURATED');
 await current.waitFor();
 releaseBrowse();
 await page.waitForTimeout(120);
 assert.equal(await label('slow','2026-01-01','ALL').count(),0);
 await current.waitFor();
 browseStatus=503;
 await browse.click();
 await page.getByRole('alert').getByText('Operace se nezdařila.',{exact:true}).waitFor();
 await current.waitFor({state:'hidden'});
 assert.equal(await query.inputValue(),'current');
 assert.equal(await date.inputValue(),'2026-02-01');
 browseStatus=200;
 await browse.click();
 await current.waitFor();
 assert.deepEqual(errors,[]);
 console.log('Unified legal search: late results do not replace the current date, source and query; retry keeps those selections.');
 console.log('Legal catalog check passed: obsolete response, transient failure, exact recovery, confirmed empty and access unavailable.');
 } finally {releaseSlow();releaseBrowse();await context.close();}
}
