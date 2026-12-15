import assert from 'node:assert/strict';

export async function checkLegalCatalogComparison(browser, base) {
const event='0edc0b10-2a56-45a1-8678-7d93c1e3be31',user='0edc0b10-2a56-45a1-8678-7d93c1e3be32';
const now=new Date().toISOString();
const operation={id:event,name:'Isolated legal catalog fixture',status:'ACTIVE',startsAt:now,endsAt:null,timezone:'Europe/Prague'};
const coverage={available:true,snapshotId:null,scopeDate:'2026-01-01',acts:1,provisions:1,versions:1,activatedAt:now,indexStatus:'READY',indexInSync:true,curatedCount:0,curatedActs:0};
const item=(act,title)=>({act,actTitle:title,provisionCount:1,versionCount:1,effectiveFromMin:'2020-01-01',effectiveToMax:null,repealedCount:0,origins:['OFFICIAL_GLOBAL_CORPUS']});
const actA='123/2020',actB='124/2021', calls=[], errors=[];
const dates={[actA]:['2024-01-01','2020-01-01'],[actB]:['2025-01-01','2021-01-01']};
let release, markStarted, mode='slow';
const slow=new Promise(r=>release=r), started=new Promise(r=>markStarted=r);
const context=await browser.newContext({serviceWorkers:'block',locale:'en-US',viewport:{width:390,height:844}});
try {
 await context.addCookies([{name:'cyris_session',value:'fixture-only',url:base}]);
 const page=await context.newPage();
 page.setDefaultTimeout(12000);
 page.on('pageerror',err=>errors.push(err.message));
 await page.route(base+'/api/**',async route=>{
  const u=new URL(route.request().url()),path=u.pathname;
  assert.equal(route.request().method(),'GET');
  if(path==='/api/auth/me')return route.fulfill({json:{user:{id:user,email:'isolated@example.invalid',displayName:'Fixture operator'},memberships:[],platformPermissions:['platform.manage']}});
  if(path==='/api/events')return route.fulfill({json:[operation]});
  if(path==='/api/preferences/me')return route.fulfill({json:{locale:'en',timezone:'Europe/Prague'}});
  if(path==='/api/notifications')return route.fulfill({json:{unreadCount:0,newItems:[],earlierItems:[]}});
  if(path.endsWith('/operational-holds/current'))return route.fulfill({json:{eventId:event,generatedAt:now,holds:[]}});
  if(path.endsWith('/legal-library/catalog/acts'))return route.fulfill({json:{coverage,acts:[item(actA,'Fixture first act'),item(actB,'Fixture second act')]}});
  if(path.endsWith('/catalog/act-versions'))return route.fulfill({json:{versions:dates[u.searchParams.get('act')].map(effectiveFrom=>({effectiveFrom,effectiveTo:null,provisionCount:1})),officialScopeDate:coverage.scopeDate}});
  if(path.endsWith('/catalog/act-provisions'))return route.fulfill({json:{act:u.searchParams.get('act'),asOf:u.searchParams.get('asOf'),provisions:[],hasMore:false,officialScopeDate:coverage.scopeDate}});
  if(path.endsWith('/legal-library/notes'))return route.fulfill({json:[]});
  if(path.endsWith('/legal-library/attachable-cases'))return route.fulfill({json:{courtCases:[],investigationCases:[]}});
  if(path.endsWith('/legal-library/compare')){
    const input=Object.fromEntries(u.searchParams);
    calls.push(input);
    if(mode==='slow'){markStarted();await slow;}
    if(mode==='fail')return route.fulfill({status:503,json:{message:'Temporary synthetic failure'}});
    return route.fulfill({json:{...input,from:null,to:null,changed:false,diffLines:[{kind:'added',text:input.act===actA?'Late obsolete result':'Requested comparison'}]}}).catch(()=>{});
  }
  return route.fulfill({status:404,json:{message:'Synthetic endpoint not mocked'}});
 });
 await page.goto(base+'/events/'+event+'/legal-library',{timeout:55000,waitUntil:'domcontentloaded'});
 await page.getByRole('heading',{name:'Legal Information System',exact:true}).waitFor();
 const tab=page.getByRole('tab',{name:/compare/i}), to=page.getByLabel(/Date B/);
 const provision=page.getByLabel('Provision to compare'),run=page.getByRole('button',{name:'Compare wording'});
 await tab.click();
 const waitForFromDate=expected=>page.waitForFunction(val=>[...document.querySelectorAll('label')].some(label=>label.textContent?.includes('Date A') && label.querySelector('input[type=date]')?.value===val),expected);
 await waitForFromDate('2020-01-01');
 await provision.fill('§ 7');
 await run.click();
 await Promise.race([started,new Promise((_,reject)=>setTimeout(()=>reject(new Error('Comparison did not start')),5000))]);
 await page.getByRole('button',{name:/Fixture second act/}).click();
 await tab.click();
 await waitForFromDate('2021-01-01');
 assert.equal(await to.inputValue(),'2025-01-01');
 assert.equal(await provision.inputValue(),'');
 await provision.fill('§ 8');
 release();
 await page.waitForTimeout(300);
 assert.equal(await page.getByText('Late obsolete result',{exact:false}).count(),0);
 mode='fail';
 await run.click();
 await page.getByRole('alert').getByText(/could not be loaded/i).waitFor();
 await provision.fill('   ');
 assert.equal(await run.isEnabled(),false);
 await provision.fill(' § 8 ');
 assert.equal(await page.getByText(/could not be loaded/i).count(),0);
 mode='success';
 await run.click();
 await page.getByText('Requested comparison',{exact:false}).waitFor();
 assert.equal(await page.getByText(/identical/).count(),0);
 assert.deepEqual(calls.at(-1),{act:actB,provision:'§ 8',fromDate:'2021-01-01',toDate:'2025-01-01'});
 await to.fill('2025-04-04');
 assert.equal(await page.getByText('Requested comparison',{exact:false}).count(),0);
 assert.deepEqual(errors,[]);
 console.log('PASS 390px: obsolete cross-act result ignored; act-specific dates, visible failure/retry, empty guard, missing versions and immediate result invalidation verified.');
} finally {release();await context.close();}
}
