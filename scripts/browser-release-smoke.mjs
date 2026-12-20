import assert from 'node:assert/strict';
import {readFile,mkdir} from 'node:fs/promises';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {checkLegalCatalogComparison} from './browser-legal-catalog-comparison.mjs';
import {checkLegalCatalogRecovery} from './browser-legal-catalog-recovery.mjs';
import {checkCommunicationsThreads} from './browser-communications-thread-order.mjs';
import {checkLegalCorpusStatus} from './browser-legal-corpus-status.mjs';
import {checkEvaluationLock} from './browser-evaluation-lock.mjs';
import {checkEvaluationObjective} from './browser-evaluation-objective.mjs';
import {checkEvaluationObservationFilter} from './browser-evaluation-observation-filter.mjs';
import {checkAfterActionPublication} from './browser-after-action-publication.mjs';
import {checkAfterActionMetrics} from './browser-after-action-metrics.mjs';
import {checkLabPrintRetry} from './browser-lab-print-retry.mjs';
import { checkLabQueueUnits } from './browser-lab-queue-units.mjs';
import {checkEvidenceReportTabs} from './browser-evidence-report-tabs.mjs';
import {checkRegistryReturn} from './browser-registry-return.mjs';
import {checkEvidenceCasePicker} from './browser-evidence-case-picker.mjs';
import {checkMobileCaseList} from './browser-case-list-mobile.mjs';
import {checkCaseListSearch} from './browser-case-list-search.mjs';
import {checkServiceStatusRecovery} from './browser-service-status-recovery.mjs';
import {checkBriefingsStaleEmpty} from './browser-briefings-stale-empty.mjs';
import {checkMedicalRunSheetFilter} from './browser-medical-run-sheet-filter.mjs';
import {checkAdminUnitScope} from './browser-admin-unit-scope.mjs';
import { checkAuditPageRecovery } from './browser-audit-page-recovery.mjs';
import {checkRelationshipInspector} from './browser-relationship-inspector.mjs';
import {checkCaseWorkspaceLinks} from './browser-case-workspace-links.mjs';
import {checkCourtDisclosureRetry} from './browser-court-disclosure-retry.mjs';
import {checkCombinedEvidencePrint} from './browser-evidence-registration-print.mjs';
import {checkTaskActionReconciliation} from './browser-task-action-reconciliation.mjs';
import {checkTaskQueueCompletion} from './browser-task-queue-completion.mjs';
import {checkTaskQueueSearch} from './browser-task-queue-search.mjs';
import {checkSupportFilterState} from './browser-support-filter-state.mjs';
import {checkExconInfrastructure} from './browser-excon-infrastructure.mjs';
import {checkCommandReportReadiness} from './browser-command-report-readiness.mjs';
import {checkLegalRequestFilters} from './browser-legal-request-filters.mjs';
import {checkExconInjectLink} from './browser-excon-inject-link.mjs';
import {checkDocumentDetailRetry} from './browser-document-detail-retry.mjs';
import {checkTimelinePagination} from './browser-timeline-pagination.mjs';
const base='http://127.0.0.1:3000';
const fixture=JSON.parse(await readFile(process.env.CYRIS_BROWSER_FIXTURE_PATH,'utf8'));
const password=process.env.CYRIS_BROWSER_FIXTURE_PASSWORD;
const output=process.env.CYRIS_BROWSER_ARTIFACTS;
if(process.env.GITHUB_ACTIONS!=='true'||!password||!output||!process.env.CYRIS_BROWSER_PLAYWRIGHT_PATH)throw Error('Isolated CI browser environment required');
const {chromium}=await import(pathToFileURL(process.env.CYRIS_BROWSER_PLAYWRIGHT_PATH).href);
await mkdir(output,{recursive:true});
const browser=await chromium.launch({headless:true});
const errors=[];
async function login(email){
  const context=await browser.newContext({viewport:{width:1440,height:1000},locale:'en-US'});
  const page=await context.newPage();
  page.on('pageerror',err=>errors.push(err.message));
  await page.goto(base);
  await page.locator('input[name=identifier]').fill(email);
  await page.locator('input[name=password]').fill(password);
  const response=page.waitForResponse(r=>r.url().endsWith('/api/auth/login')&&r.request().method()==='POST');
  await page.locator('button[type=submit]').click();
  assert.equal((await response).status(),200);
  return {context,page};
}
try{
  // Capture the public entry point in a fresh context, before any credentials are entered.
  const entry=await browser.newPage({viewport:{width:1440,height:900},reducedMotion:'no-preference'});
  try {
    await entry.goto(base);
    await entry.locator('input[name=identifier]').waitFor();
    const art=entry.locator('.login-art');
    await art.evaluate(node=>Promise.all(node.getAnimations({subtree:true}).map(a=>a.finished)));
    await entry.screenshot({path:join(output,'sign-in-desktop.png'),fullPage:true});
    await entry.emulateMedia({reducedMotion:'reduce'});
    await entry.reload();
    await art.waitFor();
    assert.equal(await art.evaluate(node=>node.getAnimations({subtree:true}).length),0,'skip sign-in motion');
    await entry.setViewportSize({width:390,height:844});
    await entry.locator('.login-language select').selectOption('cs');
    await entry.getByRole('heading',{name:'Přihlášení',exact:true}).waitFor();
    assert.equal(await entry.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true,'mobile sign-in fits');
    await entry.screenshot({path:join(output,'sign-in-mobile.png'),fullPage:true});
    await entry.getByRole('button',{name:'Zobrazit heslo'}).click();
    assert.equal(await entry.locator('input[name=password]').getAttribute('type'),'text');
    await entry.getByRole('button',{name:'Skrýt heslo'}).click();
    assert.equal(await entry.locator('input[name=password]').getAttribute('type'),'password');
  } finally { await entry.close(); }
  await checkCommunicationsThreads(browser,base);
  await checkLegalCorpusStatus(browser,base);
  await checkLegalCatalogRecovery(browser,base);
  await checkLegalCatalogComparison(browser,base);
  await checkEvaluationObjective(browser,base);
  await checkEvaluationObservationFilter(browser,base);
  await checkEvaluationLock(browser,base);
  await checkAfterActionPublication(browser,base);
  await checkAfterActionMetrics(browser,base);
  await checkLabPrintRetry(browser,base);
  await checkLabQueueUnits(browser,base);
  await checkEvidenceReportTabs(browser,base);
  await checkRegistryReturn(browser,base);
  await checkEvidenceCasePicker(browser,base);
  await checkMobileCaseList(browser,base);
  await checkCaseListSearch(browser,base);
  await checkServiceStatusRecovery(browser,base);
  await checkBriefingsStaleEmpty(browser,base);
  await checkMedicalRunSheetFilter(browser,base);
  await checkAdminUnitScope(browser,base);
  await checkAuditPageRecovery(browser,base);
  await checkRelationshipInspector(browser,base);
  await checkCaseWorkspaceLinks(browser,base);
  await checkCourtDisclosureRetry(browser,base);
  await checkCombinedEvidencePrint(browser,base);
  await checkTaskActionReconciliation(browser,base);
  await checkTaskQueueSearch(browser,base);
  await checkTaskQueueCompletion(browser,base);
  await checkLegalRequestFilters(browser,base);
  await checkSupportFilterState(browser,base);
  await checkExconInfrastructure(browser,base);
  await checkCommandReportReadiness(browser,base);
  await checkExconInjectLink(browser,base);
  await checkDocumentDetailRetry(browser,base);
  await checkTimelinePagination(browser,base);
  const {context:admin,page}=await login(fixture.adminEmail);
  await page.waitForURL(/\/admin(?:\/|$)/);
  // Real administrator landing page and data preparation at laptop and phone widths.
  {
    await page.goto(base+'/admin');
    const operations=page.getByRole('region',{name:'Operations',exact:true});
    const controlLink=operations.locator('a[href="/events/'+fixture.event+'/excon"]');
    await controlLink.waitFor();
    assert.equal(await operations.locator('a[href="/events/'+fixture.event+'/scenario/control"]').count(),0);
    const tools=page.locator('section[aria-labelledby="admin-tools"]');
    await tools.locator('a[href="/admin/health"]').waitFor();
    const search=operations.getByRole('searchbox',{name:'Search operations',exact:true});
    const filters=operations.getByRole('group',{name:'Filter operations',exact:true});
    const allFilter=filters.getByRole('button',{name:'All',exact:true});
    await filters.getByRole('button',{name:'Archived',exact:true}).click();
    await search.fill('no-such-operation-browser-fixture');
    await operations.getByRole('button',{name:'Clear filters',exact:true}).click();
    await controlLink.waitFor();
    assert.equal(await search.inputValue(),'');
    assert.equal(await allFilter.getAttribute('aria-pressed'),'true');
    assert.ok(await search.evaluate(el=>document.activeElement===el),'Clearing filters restores focus to search');
    const telemetry=page.getByRole('region',{name:'Platform infrastructure and background services',exact:true});
    await telemetry.waitFor();
    for (const width of [1600,390]) {
      await page.setViewportSize({width,height:900});
      const [operationsBox,telemetryBox]=await Promise.all([operations.boundingBox(),telemetry.boundingBox()]);
      assert.ok(operationsBox && telemetryBox && operationsBox.y + operationsBox.height <= telemetryBox.y,
        'Operations should appear above detailed infrastructure at '+width+'px');
    }
    await page.setViewportSize({width:1600,height:1000});
    assert.ok(await operations.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
    assert.ok(await tools.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
    await page.screenshot({path:join(output,'admin-overview-dense-desktop.png'),fullPage:true});
    await page.setViewportSize({width:390,height:844});
    assert.ok(await operations.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
    await page.screenshot({path:join(output,'admin-overview-dense-mobile.png'),fullPage:true});
    await page.setViewportSize({width:1600,height:1000});
    const eventListUrl=base+'/api/events';
    const projectLifecycle=async route=>{
      assert.equal(route.request().method(),'GET');
      const response=await route.fetch();
      if(!response.ok())return route.fulfill({response});
      const events=await response.json();
      const seed=events.find(event=>event.id===fixture.event);
      assert.ok(seed);
      return route.fulfill({response,json:[...events,
        {...seed,id:'00000000-0000-4000-8000-000000000075',status:'PREPARATION',name:'Příprava Říčního štábu',slug:'fixture-prep-river'},
        {...seed,id:'00000000-0000-4000-8000-000000000076',status:'CLOSED',name:'Closed bridge fixture',slug:'fixture-closed-bridge'},
      ]});
    };
    await page.route(eventListUrl,projectLifecycle);
    try {
      await page.reload();
      const preparation=operations.getByText('Příprava Říčního štábu',{exact:true});
      const closed=operations.getByText('Closed bridge fixture',{exact:true});
      await preparation.waitFor();
      await filters.getByRole('button',{name:'Preparation',exact:true}).click();
      await closed.waitFor({state:'hidden'});
      await search.fill('ricniho  stabu');
      await preparation.waitFor();
      await search.fill('');
      await filters.getByRole('button',{name:'Closed',exact:true}).click();
      await closed.waitFor();
      await preparation.waitFor({state:'hidden'});
      await allFilter.click();
    } finally {
      await page.unroute(eventListUrl,projectLifecycle);
    }
    let eventsMode='empty';
    const projectEventList=route=>{
      assert.equal(route.request().method(),'GET');
      if(eventsMode==='empty')return route.fulfill({json:[]});
      if(eventsMode==='error')return route.fulfill({status:503,json:{message:'Synthetic operations list outage'}});
      return route.continue();
    };
    await page.route(eventListUrl,projectEventList);
    try {
      const emptyOperations=operations.getByText('No accessible operations.',{exact:true});
      await page.reload();
      await emptyOperations.waitFor();
      eventsMode='error';
      await page.reload();
      const outage=operations.getByRole('alert').filter({hasText:'Operations could not be loaded.'});
      await outage.waitFor();
      assert.equal(await emptyOperations.count(),0,'failed reads are not empty operation lists');
      await tools.locator('a[href="/admin/health"]').waitFor();
      eventsMode='ok';
      await operations.getByRole('button',{name:'Retry operations',exact:true}).click();
      await controlLink.waitFor();
      await outage.waitFor({state:'hidden'});
    } finally {
      await page.unroute(eventListUrl,projectEventList);
    }
    // Start the next journey with an unmocked document after the admin outage test.
    // The verified link still selects the operation, without reusing prefetched fixture data.
    const controlHref=await controlLink.getAttribute('href');
    assert.equal(controlHref,'/events/'+fixture.event+'/excon');
    await page.goto(base+controlHref,{waitUntil:'domcontentloaded'});
    await page.waitForURL(url=>url.pathname===controlHref);
    const defconToggle=page.getByRole('button',{name:'Manage DEFCON',exact:true});
    await defconToggle.click();
    await page.getByRole('heading',{name:'Operational readiness / DEFCON',exact:true}).waitFor();
    await defconToggle.click();
    const availabilityNav=page.getByRole('navigation',{name:'EXCON workspaces',exact:true});
    await availabilityNav.getByRole('link',{name:'Availability',exact:true}).click();
    await page.getByRole('heading',{name:'Operational pause – real write lock',exact:false}).waitFor();
    await page.getByRole('heading',{name:'Module availability restriction',exact:true}).waitFor();
    assert.equal(await page.getByRole('button',{name:'Activate pause',exact:true}).isEnabled(),false);
    await page.screenshot({path:join(output,'excon-availability-desktop.png'),fullPage:true});
    await page.setViewportSize({width:390,height:844});
    await page.screenshot({path:join(output,'excon-availability-mobile.png'),fullPage:true});
    // Presentation-only fixture: no operational hold is created or restored on the server.
    const holdUrl=base+'/api/events/'+fixture.event+'/operational-holds/current';
    let holdMode='clear';
    const reason='Browser-only pause presentation fixture';
    const holdFixture={id:'00000000-0000-4000-8000-000000000001',module:'ALL',reason,expiresAt:'2030-01-01T12:00:00.000Z'};
    const holdRoute=async route=>{
      if(holdMode==='unknown')return route.fulfill({status:503,contentType:'application/json',body:JSON.stringify({message:'Temporary test outage'})});
      return route.fulfill({status:200,contentType:'application/json',body:JSON.stringify({eventId:fixture.event,generatedAt:new Date().toISOString(),holds:holdMode==='active'?[holdFixture]:[]})});
    };
    await page.route(holdUrl,holdRoute);
    const setHoldMode=async mode=>{
      holdMode=mode;
      await page.evaluate(()=>window.dispatchEvent(new Event('cyris:operational-hold-updated')));
      await page.locator('[data-hold-state="'+mode+'"]').waitFor({state:'visible'});
    };
    const position=()=>page.locator('#workspace-main').evaluate(el=>({top:el.getBoundingClientRect().top,left:el.getBoundingClientRect().left}));
    const samePosition=(a,b)=>{assert.ok(Math.abs(a.top-b.top)<=1,'operational hold must not shift workspace vertically');assert.ok(Math.abs(a.left-b.left)<=1,'operational hold must not shift workspace horizontally');};
    try{
      for(const viewport of [{width:1600,height:1000},{width:390,height:844}]){
        await page.setViewportSize(viewport);
        await setHoldMode('clear');
        const before=await position();
        await setHoldMode('active');
        samePosition(before,await position());
        const trigger=page.getByRole('button',{name:'Operational pause',exact:true});
        await trigger.click();
        const panel=page.getByRole('region',{name:'Operational pause status',exact:true});
        await panel.getByText(reason,{exact:true}).waitFor();
        await panel.getByText(/Scheduled end:/).waitFor();
        samePosition(before,await position());
        const bounds=await panel.boundingBox();
        assert.ok(bounds&&bounds.x>=0&&bounds.y>=0&&bounds.x+bounds.width<=viewport.width+1&&bounds.y+bounds.height<=viewport.height+1,'hold details must stay inside the viewport');
        await page.screenshot({path:join(output,'operational-pause-'+viewport.width+'.png'),fullPage:true});
        await page.keyboard.press('Escape');
        await panel.waitFor({state:'hidden'});
        assert.ok(await trigger.evaluate(el=>document.activeElement===el),'Escape restores focus');
        await setHoldMode('unknown');
        samePosition(before,await position());
        await page.getByRole('button',{name:'Unverified',exact:true}).click();
        await panel.getByText('Last known restrictions',{exact:true}).waitFor();
        await panel.getByText(reason,{exact:true}).waitFor();
        await page.keyboard.press('Escape');
        await setHoldMode('clear');
        samePosition(before,await position());
      }
    }finally{
      await page.unroute(holdUrl,holdRoute);
      await page.evaluate(()=>window.dispatchEvent(new Event('cyris:operational-hold-updated')));
      await page.setViewportSize({width:1600,height:1000});
    }
    const controlNav=page.getByRole('navigation',{name:'EXCON workspaces',exact:true});
    await controlNav.getByRole('link',{name:'Data preparation',exact:true}).click();
    await controlNav.locator('a[aria-current=page][href$="/scenario-data"]').waitFor();
    assert.equal(await controlNav.locator('a[href$="/command"]').count(),0);
    await page.getByRole('heading',{name:'Data preparation',exact:true}).waitFor();
    const history=page.locator('#generation-history');
    await history.getByRole('heading',{name:'Generation history',exact:true}).waitFor();
    const preview=page.getByRole('button',{name:'Preview dataset',exact:true});
    await preview.waitFor();
    await page.waitForFunction(()=>!Array.from(document.querySelectorAll('button')).find(b=>b.textContent?.trim()==='Preview dataset')?.disabled);
    await preview.click();
    await page.getByRole('button',{name:'Add to registry',exact:true}).waitFor();
    // Preview only: no publication or cleanup performed.
    await page.screenshot({path:join(output,'data-preparation-dense-desktop.png'),fullPage:true});
    await page.setViewportSize({width:390,height:844});
    assert.ok(await history.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
    await page.screenshot({path:join(output,'data-preparation-dense-mobile.png'),fullPage:true});
    await page.setViewportSize({width:1440,height:1000});
    // Read-only scenario draft fixture: a temporary status outage must not look like live progress.
    const batchId='4c38f928-627e-4619-b658-46967e006390';
    const batchUrl=base+'/api/events/'+fixture.event+'/scenario-data/batches';
    const detailUrl=batchUrl+'/'+batchId;
    const timestamp=new Date(Date.now()-180000).toISOString();
    const recoveredTimestamp=new Date(Date.parse(timestamp)+120000).toISOString();
    const draft={
      id:batchId,eventId:fixture.event,identifier:'BROWSER-DRAFT-01',generatorVersion:1,
      seed:314,preset:'CUSTOM',status:'DRAFT',source:'SPARK',strategy:'DETAILED',brief:'Říční štáb · Łódź',
      configuration:{persons:4,organisations:0,locations:0,vehicles:0,devices:0,weapons:0},
      counts:null,relationshipCount:0,createdByUserId:null,createdAt:timestamp,startedAt:timestamp,
      completedAt:null,cleanedAt:null,failureMessage:null,prepared:1,
      generation:{state:'RUNNING',attempts:1,updatedAt:timestamp,pauseRequested:false},
    };
    let detailReads=0,recovered=false,preparedAfterRecovery=3,historyOutage=false;
    const batchRoute=route=>{
      assert.equal(route.request().method(),'GET');
      return historyOutage
        ? route.fulfill({status:503,json:{message:'Temporary history outage'}})
        : route.fulfill({json:[draft]});
    };
    const draftRoute=route=>{
      assert.equal(route.request().method(),'GET');
      if(++detailReads>1&&!recovered){
        return route.fulfill({status:503,json:{message:'Temporary test outage'}});
      }
      return route.fulfill({json:recovered
        ? {...draft,prepared:preparedAfterRecovery,generation:{...draft.generation,updatedAt:recoveredTimestamp}}
        : draft});
    };
    await page.route(batchUrl,batchRoute);
    await page.route(detailUrl,draftRoute);
    try{
      await page.reload();
      const batchStatus=history.getByRole('combobox',{name:'Status',exact:true});
      const batchSearch=history.getByRole('searchbox',{name:'Find',exact:true});
      const currentBatch=history.getByText('BROWSER-DRAFT-01',{exact:true});
      await currentBatch.waitFor();
      const refreshHistory=history.getByRole('button',{name:'Refresh',exact:true});
      const staleHistory=history.getByRole('alert').filter({hasText:'Showing the last loaded data'});
      historyOutage=true;
      await refreshHistory.click();
      await staleHistory.waitFor();
      assert.equal(await currentBatch.isVisible(),true,'history outage preserves the last loaded batch');
      assert.ok(Number.isFinite(Date.parse(await staleHistory.locator('time').getAttribute('datetime'))));
      await page.evaluate(() => {
        Object.defineProperty(document,'hidden',{configurable:true,value:true});
        document.dispatchEvent(new Event('visibilitychange'));
      });
      historyOutage=false;
      try {
        const refreshOnReturn=page.waitForResponse(r=>r.url()===batchUrl&&r.ok(),{timeout:3000});
        await page.evaluate(() => {
          Object.defineProperty(document,'hidden',{configurable:true,value:false});
          document.dispatchEvent(new Event('visibilitychange'));
        });
        await refreshOnReturn;
        await staleHistory.waitFor({state:'hidden'});
      } finally {
        await page.evaluate(() => { delete document.hidden; });
      }
      await currentBatch.waitFor();
      await batchStatus.selectOption('GENERATING');
      assert.equal(await currentBatch.isVisible(),true,'running stored draft is discoverable under Generating');
      await batchSearch.fill('  ricni    lodz 314 ');
      await currentBatch.waitFor();
      const clearHistoryFilters=history.getByRole('button',{name:'Clear filters',exact:true});
      await clearHistoryFilters.click();
      assert.equal(await batchSearch.inputValue(),'');
      assert.equal(await batchStatus.inputValue(),'ALL');
      assert.equal(await batchSearch.evaluate(el=>document.activeElement===el),true);
      await batchSearch.fill('ricni 315');
      await history.getByText('No batches match the current filter.',{exact:true}).waitFor();
      await batchSearch.fill('');
      await currentBatch.waitFor();
      await batchStatus.selectOption('DRAFT');
      await history.getByText('No batches match the current filter.',{exact:true}).waitFor();
      await batchSearch.fill('not present');
      await history.getByRole('button',{name:'Clear filters',exact:true}).click();
      await currentBatch.waitFor();
      assert.equal(await batchStatus.inputValue(),'ALL');
      assert.equal(await batchSearch.inputValue(),'');
      assert.equal(await batchSearch.evaluate(el=>document.activeElement===el),true);
      await history.getByRole('button',{name:'Open draft',exact:true}).click();
      const progress=page.getByRole('progressbar',{name:'Generation progress'});
      const notice=page.getByText('Could not refresh progress. Showing the last known values. Retrying automatically.',{exact:true});
      await notice.waitFor({timeout:20000});
      assert.ok(detailReads>=4,'One opening read and at least three failed progress reads');
      assert.equal(await progress.getAttribute('value'),'1','Outage preserves the last known count');
      const jobTime=page.getByText('Last saved job update:',{exact:true}).locator('..').locator('time');
      assert.equal(await jobTime.getAttribute('datetime'),timestamp,'outage keeps the last saved timestamp');
      recovered=true;
      await page.waitForFunction(()=>document.querySelector('progress[aria-label="Generation progress"]')?.value===3);
      await notice.waitFor({state:'hidden'});
      assert.equal(await jobTime.getAttribute('datetime'),recoveredTimestamp,'recovery shows the new stored timestamp');

      // Reload clears in-memory state. Reopening must read the persisted
      // draft and follow its next increment without submitting a new job.
      const readsBeforeReload=detailReads;
      await page.reload();
      await history.getByRole('button',{name:'Open draft',exact:true}).click();
      await page.waitForFunction(()=>document.querySelector('progress[aria-label="Generation progress"]')?.value===3);
      assert.ok(detailReads>readsBeforeReload,'reopened draft reads persisted progress');
      assert.equal(await notice.count(),0,'reopened draft does not inherit the previous outage');
      preparedAfterRecovery=4;
      await page.waitForFunction(()=>document.querySelector('progress[aria-label="Generation progress"]')?.value===4);
      await page.screenshot({path:join(output,'scenario-progress-reopened.png'),fullPage:true});
    }finally{
      await page.unroute(detailUrl,draftRoute);
      await page.unroute(batchUrl,batchRoute);
    }
  }
  // Admin operation list: compact action disclosure and safe archive confirmation.
  await page.setViewportSize({width:1440,height:1000});
  await page.goto(base+'/admin/events');
  {
    const trigger=page.locator('[id="event-actions-'+fixture.event+'"]');
    const panel=page.locator('[id="event-actions-'+fixture.event+'-panel"]');
    const archivedTrigger=page.locator('[id="event-actions-'+fixture.archived+'"]');
    const archivedPanel=page.locator('[id="event-actions-'+fixture.archived+'-panel"]');
    const archiveName=/^(Archive operation|Archivovat operaci|Einsatz archivieren|Archiwizuj operację)$/;
    await trigger.waitFor();
    assert.equal(await trigger.getAttribute('aria-expanded'),'false');
    assert.equal(await panel.isVisible(),false);
    await trigger.click();
    await panel.waitFor();
    assert.equal(await trigger.getAttribute('aria-expanded'),'true');
    await archivedTrigger.click();
    assert.equal(await panel.isVisible(),false);
    await archivedPanel.waitFor();
    assert.equal(await archivedPanel.getByRole('button',{name:archiveName}).count(),0);
    await trigger.click();
    await panel.getByRole('button',{name:archiveName}).focus();
    await page.keyboard.press('Escape');
    assert.equal(await trigger.getAttribute('aria-expanded'),'false');
    assert.equal(await trigger.evaluate(el=>document.activeElement===el),true);
    await trigger.click();
    await panel.getByRole('button',{name:archiveName}).click();
    const dialog=page.getByRole('dialog',{name:archiveName});
    await dialog.waitFor();
    await page.screenshot({path:join(output,'admin-event-archive-confirmation.png'),fullPage:true});
    await dialog.getByRole('button',{name:/^(Cancel|Zrušit|Abbrechen|Anuluj)$/}).click();
    await dialog.waitFor({state:'hidden'});
    assert.equal(await trigger.getAttribute('aria-expanded'),'false');
    assert.equal(await trigger.evaluate(el=>document.activeElement===el),true);
    await page.screenshot({path:join(output,'admin-events-compact-desktop.png'),fullPage:true});
    await page.setViewportSize({width:390,height:844});
    const filters=page.getByRole('region',{name:'Operation filters',exact:true});
    const search=filters.getByRole('searchbox',{name:'Search operations',exact:true});
    const clear=filters.getByRole('button',{name:'Clear filters',exact:true});
    assert.equal(await clear.count(),0);
    await search.fill('Brówser');
    await trigger.waitFor();
    await search.fill('no matching operation fixture');
    await trigger.waitFor({state:'hidden'});
    await clear.click();
    assert.equal(await search.inputValue(),'');
    assert.equal(await search.evaluate(el=>document.activeElement===el),true);
    await trigger.waitFor();
    assert.ok(await filters.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
    await trigger.click();
    await panel.waitFor();
    const mobileTable=page.getByRole('table').filter({has:trigger});
    const tableWidth=await mobileTable.evaluate(el=>({width:el.scrollWidth,container:el.parentElement.clientWidth}));
    assert.ok(tableWidth.width<=tableWidth.container+1);
    const actionRect=await trigger.boundingBox();
    assert.ok(actionRect&&actionRect.x>=0&&actionRect.x+actionRect.width<=390&&actionRect.height>=44);
    const nameHeader=mobileTable.getByRole('columnheader').filter({has:page.getByText('Name',{exact:true})});
    await nameHeader.focus();
    await page.keyboard.press('Enter');
    assert.equal(await nameHeader.getAttribute('aria-sort'),'ascending');
    await page.screenshot({path:join(output,'admin-events-actions-mobile.png'),fullPage:true});
    await trigger.click();
    await page.setViewportSize({width:1440,height:1000});
  }
  // Support workspace presentation and failure handling, with GET-only intercepted data.
  await page.setViewportSize({width:1440,height:1000});
  {
    const endpoint=base+'/api/events/'+fixture.event+'/support';
    const threadId='00000000-0000-4000-8000-000000000021';
    const responderId='00000000-0000-4000-8000-000000000022';
    const requesterId='00000000-0000-4000-8000-000000000023';
    const thread={id:threadId,eventId:fixture.event,requesterId,requesterName:'Browser requester',assignedToUserId:responderId,assignedToName:'Browser responder',category:'TECHNICAL',subject:'Browser helpdesk fixture',status:'OPEN',revision:1,createdAt:'2026-01-01T10:00:00Z',updatedAt:'2026-01-01T10:00:00Z',messages:[]};
    let inboxFailure=false,assigneeFailure=false;
    const queuePattern=url=>url.origin===base&&url.pathname===new URL(endpoint).pathname;
    const assigneePattern=endpoint+'/assignees';
    const queueRoute=async route=>{
      if(route.request().method()!=='GET')return route.continue();
      if(inboxFailure)return route.fulfill({status:503,contentType:'application/json',body:JSON.stringify({message:'Temporary test outage'})});
      const selected=new URL(route.request().url()).searchParams.get('threadId');
      return route.fulfill({status:200,contentType:'application/json',body:JSON.stringify({canManage:true,threads:[thread],waiting:1,page:1,pageSize:25,total:1,selectedThread:selected===threadId?thread:null})});
    };
    const assigneeRoute=async route=>route.fulfill({status:assigneeFailure?503:200,contentType:'application/json',body:JSON.stringify(assigneeFailure?{message:'Temporary test outage'}:[{id:responderId,displayName:'Browser responder',activeLoad:1}])});
    await page.route(queuePattern,queueRoute);
    await page.route(assigneePattern,assigneeRoute);
    try{
      await page.goto(base+'/events/'+fixture.event+'/support');
      const reply=page.getByRole('textbox',{name:'Reply to participant',exact:true});
      const send=page.getByRole('button',{name:'Send reply',exact:true});
      const assignee=page.getByRole('combobox',{name:'Assign support request',exact:true});
      const refresh=page.getByRole('button',{name:'Refresh',exact:true});
      await reply.waitFor();
      await reply.fill('Unsaved browser fixture draft');
      await page.waitForFunction(()=>!document.querySelector('[aria-label="Assign support request"]')?.disabled);
      assert.equal(await send.isEnabled(),true);
      await page.screenshot({path:join(output,'support-queue-desktop.png'),fullPage:true});
      inboxFailure=true;assigneeFailure=true;
      await refresh.click();
      await page.getByText('The request list could not be refreshed.',{exact:false}).waitFor();
      await page.getByText('Responder list unavailable. Refresh the queue.',{exact:true}).waitFor();
      assert.equal(await reply.inputValue(),'Unsaved browser fixture draft');
      assert.equal(await send.isEnabled(),false);
      assert.equal(await assignee.isEnabled(),false);
      assert.equal(await assignee.inputValue(),responderId);
      inboxFailure=false;assigneeFailure=false;
      await refresh.click();
      await page.getByText('The request list could not be refreshed.',{exact:false}).waitFor({state:'hidden'});
      await page.waitForFunction(()=>!document.querySelector('[aria-label="Assign support request"]')?.disabled);
      assert.equal(await send.isEnabled(),true);
      assert.equal(await reply.inputValue(),'Unsaved browser fixture draft');
      await page.setViewportSize({width:390,height:844});
      await page.screenshot({path:join(output,'support-queue-mobile.png'),fullPage:true});
    }finally{
      await page.unroute(queuePattern,queueRoute);
      await page.unroute(assigneePattern,assigneeRoute);
      await page.setViewportSize({width:1440,height:1000});
    }
  }
  await page.goto(base+'/admin/events/'+fixture.archived+'/data');
  await page.getByRole('heading',{name:/Data administration|Správa dat/,exact:true}).waitFor();
  await page.getByText('Browser archived exercise',{exact:false}).first().waitFor();
  await page.getByRole('button',{name:/Calculate database plan|Vypočítat databázový plán/}).click();
  await page.getByText(/Rows proposed for deletion|Řádky navržené k odstranění/).waitFor();
  await page.getByText(/Full execution is still blocked|Úplné provedení je zatím blokováno/).waitFor();
  await page.getByRole('radio',{name:/Remove exercise including teams and roles|Odstranit celé cvičení včetně týmů a rolí/}).check();
  await page.screenshot({path:join(output,'admin-data-desktop.png'),fullPage:true});
  await page.setViewportSize({width:390,height:844});
  await page.screenshot({path:join(output,'admin-data-mobile.png'),fullPage:true});
  const reviewEndpoint=base+'/api/events/'+fixture.event+'/team-templates/review';
  {
  // Accept the shipped administrator role review with a real, explicitly
  // selected synthetic member who initially has no operator profile.
  await page.setViewportSize({width:1440,height:1000});
  await page.goto(base+'/admin/roles');
  const selector=page.locator('#admin-role-exercise');
  await selector.waitFor({state:'visible'});
  await selector.selectOption(fixture.event);
  await page.getByRole('button',{name:'Team role profile review',exact:true}).click();
  await page.getByRole('heading',{name:'Team role profile review',exact:true}).waitFor();
  const readRoleReview=async()=>{const r=await admin.request.get(reviewEndpoint);assert.equal(r.status(),200);const payload=await r.json();return payload.data??payload;};
  const profile=rows=>rows.find(r=>r.unitId===fixture.bpsUnit&&r.roleSlug==='team-bps-operator');
  const initial=profile(await readRoleReview());
  assert.ok(initial?.eligibleMembers.some(m=>m.membershipId===fixture.pendingMember));
  const target=page.locator('tr[data-unit-id="'+fixture.bpsUnit+'"][data-role-slug="team-bps-operator"]');
  const supplemental=rows=>rows.find(r=>r.unitId===fixture.bpsUnit&&r.roleSlug==='legal-request-responder');
  const supplementalBefore=supplemental(await readRoleReview());
  assert.ok(supplementalBefore?.eligibleMembers.some(m=>m.membershipId===fixture.pendingMember),'supplemental profile must be independently selectable');
  assert.equal(await target.count(),1);
  await target.locator('summary').filter({hasText:'Assign standard profile'}).click();
  const member=target.getByRole('checkbox',{name:'Browser pending team member',exact:true});
  await member.check();
  const assignment=target.getByRole('button',{name:'Assign to selected (1)',exact:true});
  const [assigned]=await Promise.all([page.waitForResponse(r=>r.url().endsWith('/team-templates/assign-operators')&&r.request().method()==='POST'),assignment.click()]);
  assert.equal(assigned.status(),200);
  await page.getByText('Assigned: 1 · Already assigned: 0',{exact:true}).waitFor();
  const after=profile(await readRoleReview());
  assert.equal(after.unitBoundCount,initial.unitBoundCount+1);
  assert.equal(after.memberCount,initial.memberCount);
  assert.ok(!after.eligibleMembers.some(m=>m.membershipId===fixture.pendingMember));
  const supplementalAfter=supplemental(await readRoleReview());
  assert.equal(supplementalAfter?.unitBoundCount,supplementalBefore.unitBoundCount,'standard profile must not assign supplemental role');
  assert.ok(supplementalAfter?.eligibleMembers.some(m=>m.membershipId===fixture.pendingMember));
  await page.screenshot({path:join(output,'admin-team-role-review.png'),fullPage:true});
  }
  // Real signed-in navigation, active-state semantics and two locale variants.
  await page.goto(base+'/admin/users?tab=ldap');
  const sections=page.locator('.access-workspace-tabs.module-section-nav');
  await sections.getByRole('button',{name:'LDAP accounts',exact:true}).waitFor();
  await page.waitForFunction(()=>document.querySelector('.access-workspace-tabs button[aria-pressed=true]')?.textContent?.trim()==='LDAP accounts');
  await sections.getByRole('button',{name:'Administrators & preview',exact:true}).click();
  assert.equal(await sections.getByRole('button',{name:'Administrators & preview',exact:true}).getAttribute('aria-pressed'),'true');
  await page.screenshot({path:join(output,'admin-section-navigation.png'),fullPage:true});
  // Account identity is visible before a privileged preview, with no preview submitted.
  await page.goto(base+'/admin/users');
  const operationPicker=page.getByRole('combobox',{name:'Select operation',exact:true});
  await operationPicker.selectOption(fixture.event);
  await page.getByRole('textbox',{name:'Search participant, team or role',exact:true}).fill(fixture.participantEmail);
  const accountRow=page.getByRole('row').filter({hasText:fixture.participantEmail});
  const accountActions=accountRow.locator('summary').filter({hasText:'Actions'});
  await accountActions.waitFor();
  assert.equal(await accountRow.getByRole('button',{name:'View as',exact:true}).count(),0);
  await accountActions.press('Enter');
  await accountRow.getByRole('button',{name:'View as',exact:true}).click();
  const previewDialog=page.getByRole('dialog',{name:'Participant preview',exact:true});
  await previewDialog.getByText('Browser Participant ('+fixture.participantEmail+')',{exact:true}).waitFor();
  await previewDialog.getByRole('button',{name:'Cancel',exact:true}).click();
  await previewDialog.waitFor({state:'hidden'});
  await page.goto(base+'/events/'+fixture.event+'/excon');
  const agenda=page.getByRole('navigation',{name:'EXCON workspaces',exact:true});
  await agenda.getByRole('link',{name:'Intelligence & AI',exact:true}).waitFor();
  assert.equal(await agenda.count(),1);
  await agenda.getByRole('link',{name:'Intelligence & AI',exact:true}).click();
  const intelligence=page.locator('.intel-workspace-nav.module-section-nav');
  await intelligence.getByRole('button',{name:'AI diagnostics',exact:true}).click();
  assert.equal(await intelligence.getByRole('button',{name:'AI diagnostics',exact:true}).getAttribute('aria-pressed'),'true');
  await page.screenshot({path:join(output,'excon-intelligence-navigation.png'),fullPage:true});
  const pref=base+'/api/preferences/me';
  try {
    assert.ok((await admin.request.patch(pref,{data:{locale:'cs'}})).ok());
    await page.goto(base+'/admin/users?tab=ldap');
    await page.waitForFunction(()=>document.documentElement.lang==='cs');
    await page.setViewportSize({width:390,height:844});
    const csSections=page.locator('.access-workspace-tabs.module-section-nav');
    await csSections.getByRole('button',{name:'LDAP účty',exact:true}).waitFor();
    assert.ok(await csSections.evaluate(el=>el.scrollWidth<=el.clientWidth+1),'section navigation must wrap on mobile');
    await page.screenshot({path:join(output,'admin-section-navigation-cs-mobile.png'),fullPage:true});
    // Read-only browser projection of a canonical grant: never change fixture permissions.
    const rolesUrl=base+'/api/events/'+fixture.event+'/roles';
    const catalogResponse=await admin.request.get(rolesUrl);
    assert.ok(catalogResponse.ok());
    const catalog=await catalogResponse.json();
    const stock=(catalog.data??catalog).find(role=>role.slug==='laboratory-worker');
    assert.equal(stock?.name,'Laboratory Worker');
    const rosterUrl=base+'/api/events/'+fixture.event+'/memberships';
    let rosterResponse=200;
    const projectStockRole=async route=>{
      assert.equal(route.request().method(),'GET');
      if(rosterResponse!==200)return route.fulfill({status:rosterResponse,json:{message:'Synthetic roster read failure'}});
      const response=await route.fetch();
      if(!response.ok())return route.fulfill({response});
      const json=await response.json();
      const roster=json.data??json;
      const member=roster.find(row=>row.id===fixture.membership);
      assert.ok(member);
      member.roles.push({id:stock.id,name:stock.name,unitId:null});
      await route.fulfill({response,json});
    };
    await page.route(rosterUrl,projectStockRole);
    try {
      await page.setViewportSize({width:1440,height:1000});
      await page.goto(base+'/admin/users');
      await page.getByRole('combobox',{name:'Vybrat operaci',exact:true}).selectOption(fixture.event);
      const row=page.getByRole('row').filter({hasText:fixture.participantEmail});
      await row.getByText('Laboratorní pracovník',{exact:true}).waitFor();
      await row.getByText('Browser participant',{exact:true}).waitFor();
      const search=page.getByRole('textbox',{name:'Hledat účastníka, tým nebo roli',exact:true});
      await search.fill('no matching browser role');
      await row.waitFor({state:'hidden'});
      await search.fill('laboratorni pracovnik');
      await row.waitFor({state:'visible'});
      await search.fill('no matching browser role');
      await row.waitFor({state:'hidden'});
      await search.fill('laboratory worker');
      await row.waitFor({state:'visible'});
      await row.locator('summary').click();
      await row.getByRole('button',{name:'Spravovat role',exact:true}).click();
      const manager=page.getByRole('dialog',{name:'Role účastníka',exact:true});
      await manager.locator('strong').filter({hasText:/^Laboratorní pracovník$/}).waitFor();
      await page.screenshot({path:join(output,'admin-roster-localized-role-cs.png'),fullPage:true});
      await manager.getByRole('button',{name:'Zavřít',exact:true}).first().click();
      await manager.waitFor({state:'hidden'});

      await page.setViewportSize({width:390,height:844});
      const mobileEntry=page.locator('ul[aria-label="Seznam účastníků"] li').filter({hasText:fixture.participantEmail});
      await mobileEntry.waitFor({state:'visible'});
      const disclosure=mobileEntry.locator('summary').filter({hasText:'Akce'});
      const tray=disclosure.locator('..');
      if(await tray.getAttribute('open')!==null)await disclosure.press('Enter');
      const manageOnMobile=mobileEntry.getByRole('button',{name:'Spravovat role',exact:true});
      const inMobileViewport=locator=>locator.evaluate(el=>{
        const control=el.getBoundingClientRect();
        return control.left>=-1&&control.right<=window.innerWidth+1;
      });
      await page.setViewportSize({width:320,height:844});
      const mobileLayout=await mobileEntry.evaluate(el=>{
        const identity=el.querySelector('.roster-identity');
        const tags=el.querySelector('.roster-tags');
        const rootEm=parseFloat(getComputedStyle(document.documentElement).fontSize);
        return {
          identity:identity?.getBoundingClientRect().width??0,
          tags:tags?.getBoundingClientRect().width??0,
          identityFloor:Math.min(9.5*rootEm,0.4*window.innerWidth),
          tagFloor:7*rootEm,
          scrollWidth:document.documentElement.scrollWidth,
          clientWidth:document.documentElement.clientWidth,
        };
      });
      assert.ok(
        mobileLayout.identity>=mobileLayout.identityFloor-1 && mobileLayout.tags>=mobileLayout.tagFloor-1,
        'narrow roster card must reserve room for identity and role labels: '+JSON.stringify(mobileLayout),
      );
      assert.ok(mobileLayout.scrollWidth<=mobileLayout.clientWidth+1,'mobile roster cards must not overflow horizontally at 320px: '+JSON.stringify(mobileLayout));
      assert.ok(await inMobileViewport(disclosure),'mobile roster must show Actions inside the viewport without sideways scrolling');
      await page.setViewportSize({width:390,height:844});
      await disclosure.press('Enter');
      await manageOnMobile.waitFor();
      assert.ok(await inMobileViewport(manageOnMobile),'expanded role action must fit in the mobile roster card viewport');
      await page.screenshot({path:join(output,'admin-roster-actions-cs-mobile.png'),fullPage:true});
      await manageOnMobile.press('Enter');
      await manager.locator('strong').filter({hasText:/^Laboratorní pracovník$/}).waitFor();
      await manager.getByRole('button',{name:'Zavřít',exact:true}).first().click();
      await manager.waitFor({state:'hidden'});

      const refreshRoster=page.getByRole('button',{name:'Obnovit',exact:true});
      const roleFilter=page.getByRole('combobox',{name:'Filtrovat podle role',exact:true});
      await roleFilter.selectOption({label:'Laboratorní pracovník'});
      await mobileEntry.waitFor({state:'visible'});
      rosterResponse=503;
      await refreshRoster.click();
      const lastRoster=page.getByRole('status').filter({hasText:'Seznam se nepodařilo obnovit.'});
      await lastRoster.waitFor();
      await mobileEntry.waitFor({state:'visible'});
      await disclosure.waitFor({state:'hidden'});
      assert.equal(await manager.count(),0,'no role changes while the roster is stale');
      rosterResponse=200;
      await refreshRoster.click();
      await lastRoster.waitFor({state:'hidden'});
      await disclosure.waitFor();
      await mobileEntry.getByText('Laboratorní pracovník',{exact:true}).waitFor();
      assert.equal(await roleFilter.inputValue(),'Laboratorní pracovník','a successful retry keeps the localized role filter');
      rosterResponse=403;
      await refreshRoster.click();
      await page.getByText('Synthetic roster read failure',{exact:true}).waitFor();
      assert.equal(await mobileEntry.count(),0,'an explicitly denied roster cannot be shown');
      assert.equal(await roleFilter.locator('option').count(),1,'old role names cannot remain in the selector');
      assert.equal(await search.inputValue(),'');
      rosterResponse=200;
      await refreshRoster.click();
      await mobileEntry.waitFor({state:'visible'});
      await disclosure.waitFor();
    } finally {
      await page.unroute(rosterUrl,projectStockRole);
      await page.setViewportSize({width:390,height:844});
    }
    await page.goto(base+'/events/'+fixture.event+'/excon');
    await page.getByRole('navigation',{name:'Pracovní agendy EXCON',exact:true}).getByRole('link',{name:'Režie scénáře',exact:true}).waitFor();
    await page.screenshot({path:join(output,'excon-agenda-cs-mobile.png'),fullPage:true});
    const overviewTimeline=base+'/api/events/'+fixture.event+'/timeline';
    const longRecordTitle='HistoricalRecordReference'.repeat(7);
    let overviewResponse=200;
    let emptyActivity=false;
    const overviewActivity=route=>{
      assert.equal(route.request().method(),'GET');
      if(overviewResponse!==200)return route.fulfill({status:overviewResponse,json:{message:'Synthetic read error'}});
      return route.fulfill({status:200,json:{items:emptyActivity?[]:[{
      id:'overview-history-fixture',occurredAt:'2026-04-04T10:00:00Z',activityType:'task.created',
      title:'Operator entered fixture text',summary:'Unchanged historical record',
    },{
      id:'overview-custom-history-fixture',occurredAt:'2026-04-04T10:05:00Z',activityType:'custom.historical.record',
      title:longRecordTitle,
    }]}});
    };
    const verifyOverviewLocale=async({locale,incidents,period,recent,activity})=>{
      await page.goto(base+'/events/'+fixture.event+'/overview');
      await page.waitForFunction(value=>document.documentElement.lang===value,locale);
      await page.getByText(incidents,{exact:true}).waitFor();
      const periods=page.getByRole('combobox',{name:period,exact:true});
      await periods.getByRole('option',{name:recent,exact:true}).waitFor({state:'attached'});
      const history=page.getByRole('listitem').filter({hasText:'Operator entered fixture text'});
      await history.getByText(activity,{exact:true}).waitFor();
      await history.getByText('Unchanged historical record',{exact:true}).waitFor();
      const longRecord=page.getByRole('listitem').filter({hasText:longRecordTitle});
      await longRecord.getByText('custom.historical.record',{exact:true}).waitFor();
      assert.ok(await longRecord.evaluate(el=>el.scrollWidth<=el.clientWidth+1),'long historical record must stay inside the overview row');
      return periods;
    };
    await page.route(overviewTimeline,overviewActivity);
    try {
      const overviewPage=base+'/events/'+fixture.event+'/overview';
      const noActivity=page.getByText('Zatím nebyla zaznamenána žádná operační aktivita.',{exact:true});
      const retryActivity=page.getByRole('button',{name:'Načíst aktivitu znovu',exact:true});
      overviewResponse=403;
      await page.goto(overviewPage);
      await page.getByText('Nedávná aktivita není v tomto zobrazení dostupná.',{exact:true}).waitFor();
      assert.equal(await noActivity.count(),0);
      assert.equal(await retryActivity.count(),0);
      overviewResponse=503;
      await page.reload();
      await page.getByText('Nedávnou aktivitu se nepodařilo načíst.',{exact:true}).waitFor();
      await page.getByText('Aktivní incidenty',{exact:true}).waitFor();
      assert.equal(await noActivity.count(),0);
      overviewResponse=200;
      emptyActivity=true;
      await retryActivity.click();
      await noActivity.waitFor();
      emptyActivity=false;
      const periods=await verifyOverviewLocale({locale:'cs',incidents:'Aktivní incidenty',period:'Období brífinku',recent:'Poslední 2 hodiny',activity:'Úkol vytvořen'});
      await page.screenshot({path:join(output,'operation-overview-cs-mobile.png'),fullPage:true});
      // A paused response verifies the route scope and duplicate-submit guard.
      // No request reaches a real AI provider.
      const briefingRoutePattern='**/api/events/*/intelligence/catch-me-up';
      let releaseBriefing;
      const waitForRelease=new Promise(resolve=>{releaseBriefing=resolve;});
      let briefingRequests=0;
      const mockBriefing=async route=>{
        briefingRequests++;
        await waitForRelease;
        await route.fulfill({status:200,json:{period:'TODAY',status:'DRAFT',briefing:'Synthetic operation briefing',itemCount:0,items:[],model:'fixture',durationMs:1,generatedAt:'2026-04-04T10:00:00Z'}});
      };
      await page.route(briefingRoutePattern,mockBriefing);
      try {
        const [request]=await Promise.all([
          page.waitForRequest(r=>r.url().endsWith('/intelligence/catch-me-up')&&r.method()==='POST'),
          periods.selectOption('TODAY'),
        ]);
        assert.equal(request.url(),base+'/api/events/'+fixture.event+'/intelligence/catch-me-up');
        assert.equal(request.postDataJSON().period,'TODAY');
        const preparing=page.getByRole('button',{name:'Připravuji brífink…',exact:true});
        await preparing.waitFor();
        assert.equal(await preparing.isDisabled(),true);
        assert.equal(await periods.isDisabled(),true);
        releaseBriefing();
        await page.getByText('Synthetic operation briefing',{exact:true}).waitFor();
        assert.equal(briefingRequests,1);
        assert.equal(await periods.isEnabled(),true);
      } finally {
        releaseBriefing();
        await page.unroute(briefingRoutePattern,mockBriefing);
      }
      for(const variant of [
        {locale:'de',incidents:'Aktive Vorfälle',period:'Zeitraum des Briefings',recent:'Letzte 2 Stunden',activity:'Aufgabe erstellt'},
        {locale:'pl',incidents:'Aktywne incydenty',period:'Okres odprawy',recent:'Ostatnie 2 godziny',activity:'Utworzono zadanie'},
        {locale:'en',incidents:'Active incidents',period:'Briefing period',recent:'Last 2 hours',activity:'Task created'},
      ]){
        assert.ok((await admin.request.patch(pref,{data:{locale:variant.locale}})).ok());
        await verifyOverviewLocale(variant);
      }
    } finally {
      await page.unroute(overviewTimeline,overviewActivity);
    }
  } finally {
    assert.ok((await admin.request.patch(pref,{data:{locale:'en'}})).ok());
  }
  // Render canonical stored templates in every supported locale and search by localized text.
  try {
    await page.setViewportSize({width:1440,height:1000});
    for (const [locale, searchLabel, phrase] of [
      ['en','Search roles','Processes laboratory work'],
      ['cs','Hledat role','Zpracovává laboratorní práci'],
      ['de','Rollen suchen','Bearbeitet Laboraufträge'],
      ['pl','Szukaj ról','Realizuje prace laboratoryjne'],
    ]) {
      assert.ok((await admin.request.patch(pref,{data:{locale}})).ok());
      await page.goto(base+'/admin/roles');
      await page.waitForFunction(expected=>document.documentElement.lang===expected,locale);
      await page.locator('#admin-role-exercise').selectOption(fixture.event);
      const stock=page.getByRole('row').filter({has:page.getByText('laboratory-worker',{exact:true})});
      const custom=page.getByRole('row').filter({has:page.getByText('Browser participant',{exact:true})});
      await stock.getByText(phrase,{exact:false}).waitFor();
      await custom.getByText('Browser custom role description',{exact:true}).waitFor();
      const search=page.getByRole('textbox',{name:searchLabel,exact:true});
      await search.fill(phrase);
      await custom.waitFor({state:'hidden'});
      assert.equal(await stock.isVisible(),true,'translated description remains searchable in '+locale);
      await search.clear();
      await custom.waitFor({state:'visible'});
      if(locale==='en') {
        const scope=page.getByRole('button',{name:'Assigned records',exact:true});
        await scope.click();
        await custom.waitFor({state:'hidden'});
        await search.fill('no matching catalog role');
        const clear=page.getByRole('button',{name:'Clear filters',exact:true});
        await clear.click();
        await custom.waitFor({state:'visible'});
        assert.equal(await scope.getAttribute('aria-pressed'),'false');
        assert.equal(await search.inputValue(),'');
        assert.equal(await search.evaluate(el=>document.activeElement===el),true);
        const requester=page.getByRole('row').filter({has:page.getByText('laboratory-requester',{exact:true})});
        const catalog=page.getByRole('region',{name:'Role catalog',exact:true});
        await page.getByRole('group',{name:'Permission scope',exact:true}).getByRole('button',{name:'Operation',exact:true}).click();
        await requester.getByRole('button',{name:'Permissions (1)',exact:true}).click();
        const filteredMatrix=catalog.getByRole('region',{name:/Permissions \(1\) · Operation$/});
        await filteredMatrix.getByText('lab.request',{exact:true}).waitFor();
        assert.equal(await filteredMatrix.getByText('lab.read',{exact:true}).count(),0);
        await search.fill('requester  lab.request');
        await requester.waitFor({state:'visible'});
        await search.fill('requester lab.read');
        await requester.waitFor({state:'hidden'});
        await search.clear();
        await page.getByRole('group',{name:'Permission scope',exact:true}).getByRole('button',{name:'All',exact:true}).click();
        const fullMatrix=catalog.getByRole('region',{name:/Permissions \(2\)$/});
        await fullMatrix.getByText('lab.read',{exact:true}).waitFor();
        await fullMatrix.getByText('lab.request',{exact:true}).waitFor();
        await search.fill('lab.read lab.request requester');
        await requester.waitFor({state:'visible'});
      }
      if(locale==='cs') {
        await search.fill('zpracovava laboratorni praci');
        await custom.waitFor({state:'hidden'});
        assert.equal(await stock.isVisible(),true);
        await search.clear();
        await custom.waitFor({state:'visible'});
        await page.screenshot({path:join(output,'admin-role-catalog-cs.png'),fullPage:true});
        await page.setViewportSize({width:390,height:844});
        const catalogRegion=page.getByRole('region',{name:'Katalog rolí',exact:true});
        await stock.getByRole('button',{name:/^Oprávnění \(\d+\)$/}).click();
        const matrix=catalogRegion.getByRole('region',{name:/^Laboratorní pracovník · Oprávnění/});
        await matrix.waitFor();
        await matrix.getByText('lab.read',{exact:true}).waitFor();
        assert.ok(await catalogRegion.evaluate(el=>el.scrollWidth<=el.clientWidth+1),'role catalog must fit the viewport with permission details open');
        await page.screenshot({path:join(output,'admin-role-catalog-cs-mobile-open.png'),fullPage:true});
        await page.setViewportSize({width:1440,height:1000});
      }
    }
  } finally {
    assert.ok((await admin.request.patch(pref,{data:{locale:'en'}})).ok());
  }
  // Browser fixtures distinguish a failed acknowledgement from a failed refresh.
  // Both mutation attempts are intercepted; no real delivery is modified.
  {
    const briefsUrl=base+'/api/events/'+fixture.event+'/briefings';
    const deliveryId='63f6341d-d7cf-4cb0-a4fa-ef8f99a02dab';
    const ackUrl=briefsUrl+'/'+deliveryId+'/acknowledge';
    const deliveredAt='2026-04-04T10:00:00Z';
    const briefing={deliveryId,eventId:fixture.event,injectNumber:'BRF-SMOKE-01',title:'Synthetic briefing receipt',content:'Fixture-only message.',deliveredAt,locale:'en',readAt:null,acknowledgedAt:null,requiresAcknowledgement:true,disclosedResources:[]};
    let ackAttempts=0,acknowledged=false,failList=false;
    const listBriefs=route=>route.fulfill(failList
      ? {status:503,json:{message:'Briefing list is temporarily unavailable'}}
      : {json:{unreadCount:acknowledged?0:1,pendingAcknowledgementCount:acknowledged?0:1,
        newBriefings:acknowledged?[]:[briefing],earlierBriefings:acknowledged?[{...briefing,readAt:deliveredAt,acknowledgedAt:deliveredAt}]:[]}});
    const acknowledge=route=>{
      assert.equal(route.request().method(),'POST');
      ackAttempts++;
      if(ackAttempts===1)return route.fulfill({status:503,json:{message:'Receipt service is temporarily unavailable'}});
      acknowledged=true;
      failList=true;
      return route.fulfill({json:{success:true}});
    };
    await page.route(briefsUrl,listBriefs);
    await page.route(ackUrl,acknowledge);
    try {
      await page.goto(base+'/events/'+fixture.event+'/briefings');
      const card=page.getByRole('article').filter({hasText:briefing.title});
      const ack=card.getByRole('button',{name:'Acknowledge receipt',exact:true});
      const receiptError=page.getByRole('alert').filter({hasText:'Failed to acknowledge briefing'});
      const refreshError=page.getByRole('alert').filter({hasText:'Could not update briefings:'});
      await ack.click();
      await receiptError.waitFor();
      const refresh=page.getByRole('button',{name:'Refresh',exact:true});
      await Promise.all([page.waitForResponse(r=>r.url()===briefsUrl&&r.ok()),refresh.click()]);
      assert.equal(await receiptError.isVisible(),true,'refresh must not erase a failed receipt acknowledgement');
      failList=true;
      await refresh.click();
      await refreshError.waitFor();
      assert.equal(await card.isVisible(),true,'keep the last briefing list during a refresh outage');
      failList=false;
      await refreshError.getByRole('button',{name:'Retry',exact:true}).click();
      await refreshError.waitFor({state:'hidden'});
      assert.equal(await receiptError.isVisible(),true);
      await ack.click();
      await refreshError.waitFor();
      await card.getByText('ACKNOWLEDGED',{exact:true}).waitFor();
      assert.equal(await ack.count(),0,'saved receipt cannot be submitted again during a list outage');
      assert.equal(await card.getByRole('button',{name:'Mark read',exact:true}).count(),0);
      await page.getByRole('button',{name:'Acknowledged (1)',exact:true}).click();
      await card.waitFor();
      await receiptError.waitFor({state:'hidden'});
      failList=false;
      await refreshError.getByRole('button',{name:'Retry',exact:true}).click();
      await refreshError.waitFor({state:'hidden'});
      await card.getByText('ACKNOWLEDGED',{exact:true}).waitFor();
      assert.equal(ackAttempts,2);
    } finally {
      await page.unroute(ackUrl,acknowledge);
      await page.unroute(briefsUrl,listBriefs);
    }
  }
  // Controller message queue: fixture-only dispatch actions, using the same
  // page as the real receipt walkthrough above. No actual inject is released.
  {
    const queueUrl=base+'/api/events/'+fixture.event+'/scenario/injects';
    const id='63f6341d-d7cf-4cb0-a4fa-ef8f99a02dac';
    const title='Synthetic queued controller message';
    let status='READY',failQueue=false,releaseAttempts=0;
    const dispatch=()=>({
      id,eventId:fixture.event,injectNumber:'INJ-SMOKE-QUEUE',title,participantTitle:title,
      participantContent:'Fixture-only message.',status,priority:'NORMAL',triggerType:'MANUAL',
      releasePolicy:'MANUAL_CONFIRMATION',scheduledAt:null,designReadOnly:false,
      dependencies:[],conditions:[],actions:[],targets:[{targetType:'EVENT'}],
      updatedAt:'2026-04-04T10:00:00Z',
    });
    const list=route=>route.fulfill(failQueue
      ? {status:503,json:{message:'Fixture queue unavailable'}}
      : {json:[dispatch()]});
    const detail=route=>route.fulfill({json:dispatch()});
    const release=route=>{
      assert.equal(route.request().method(),'POST');
      releaseAttempts++;
      status='RELEASED';
      return route.fulfill({json:{success:true}});
    };
    await page.route(queueUrl,list);
    await page.route(queueUrl+'/'+id,detail);
    await page.route(queueUrl+'/'+id+'/release',release);
    try {
      await page.goto(base+'/events/'+fixture.event+'/briefings');
      const queue=page.getByRole('region',{name:'Controller message queue',exact:true});
      await queue.getByText(title,{exact:true}).waitFor();
      const refresh=page.getByRole('button',{name:'Refresh',exact:true});
      assert.equal(await refresh.count(),1,'one global refresh action');
      failQueue=true;
      await refresh.click();
      const retry=queue.getByRole('button',{name:'Retry message queue',exact:true});
      await retry.waitFor();
      assert.equal(await queue.getByRole('button',{name:'Deliver',exact:true}).count(),0);
      failQueue=false;
      await retry.click();
      await queue.getByText(title,{exact:true}).waitFor();
      page.once('dialog',dialog=>dialog.accept());
      await queue.getByRole('button',{name:'Deliver',exact:true}).click();
      await queue.getByText(title,{exact:true}).waitFor({state:'hidden'});
      await queue.getByRole('checkbox',{name:'Include history',exact:true}).check();
      await queue.getByText(title,{exact:true}).waitFor();
      await queue.getByText('Released',{exact:true}).waitFor();
      assert.equal(await queue.getByRole('button',{name:'Deliver',exact:true}).count(),0);
      assert.equal(await queue.getByRole('button',{name:'Cancel',exact:true}).count(),0);
      assert.equal(releaseAttempts,1);
    } finally {
      await page.unroute(queueUrl+'/'+id+'/release',release);
      await page.unroute(queueUrl+'/'+id,detail);
      await page.unroute(queueUrl,list);
    }
  }
  // Actual document upload, server-side search, native nested modal, and revision.
  // All writes target the disposable CI fixture only.
  {
    await page.setViewportSize({width:1440,height:1000});
    await page.goto(base+'/events/'+fixture.event+'/documents');
    const title='Browser document revision acceptance';
    const endpoint=base+'/api/events/'+fixture.event+'/documents';
    const upload=page.getByRole('button',{name:'Upload file',exact:true});
    await upload.click();
    const modal=page.getByRole('dialog',{name:'Upload document',exact:true});
    await modal.waitFor();
    await page.waitForFunction(()=>document.activeElement?.closest('dialog[open]')!==null);
    await modal.getByLabel('Document title *',{exact:true}).fill(title);
    await modal.getByLabel('Select file *',{exact:true}).setInputFiles({name:'browser-report.txt',mimeType:'text/plain',buffer:Buffer.from('Synthetic CI report version 1')});
    await page.screenshot({path:join(output,'document-upload-desktop.png'),fullPage:true});
    const [created]=await Promise.all([page.waitForResponse(r=>r.url()===endpoint+'/upload'&&r.request().method()==='POST'),modal.getByRole('button',{name:'Upload file',exact:true}).click()]);
    assert.ok(created.ok(),'Document upload HTTP '+created.status());
    const payload=await created.json(),doc=payload.data??payload;
    assert.ok(doc.id);
    await modal.waitFor({state:'hidden'});
    await page.getByRole('searchbox',{name:'Search title, filename or document number',exact:true}).fill(title);
    const [searched]=await Promise.all([page.waitForResponse(r=>{const url=new URL(r.url());return url.pathname===new URL(endpoint).pathname&&url.searchParams.get('q')===title&&r.request().method()==='GET';}),page.getByRole('button',{name:'Apply',exact:true}).click()]);
    assert.ok(searched.ok());
    const response=await searched.json(),results=response.data??response;
    assert.ok(results.items.some(d=>d.id===doc.id));
    const row=page.getByRole('row').filter({hasText:title});
    await row.waitFor();
    await row.focus();
    await row.press('Enter');
    const detail=page.getByRole('dialog',{name:title,exact:true});
    await detail.waitFor();
    const newVersion=detail.getByRole('button',{name:'New version',exact:true});
    await newVersion.click();
    const revision=page.getByRole('dialog',{name:'New version',exact:true});
    await revision.waitFor();
    await revision.getByLabel('Revision note',{exact:true}).fill('Cancelled draft');
    assert.equal(await revision.evaluate(el=>el.matches(':modal')),true);
    await page.keyboard.press('Escape');
    await revision.waitFor({state:'hidden'});
    await detail.waitFor();
    await page.waitForFunction(()=>document.activeElement?.textContent?.trim()==='New version');
    await newVersion.click();
    await revision.waitFor();
    assert.equal(await revision.getByLabel('Revision note',{exact:true}).inputValue(),'');
    await revision.getByLabel('Revision note',{exact:true}).fill('CI second revision');
    await revision.getByLabel('Select updated file *',{exact:true}).setInputFiles({name:'browser-report-v2.txt',mimeType:'text/plain',buffer:Buffer.from('Synthetic CI report version 2')});
    await page.setViewportSize({width:390,height:844});
    await page.screenshot({path:join(output,'document-version-mobile.png'),fullPage:true});
    const [saved]=await Promise.all([page.waitForResponse(r=>r.url()===endpoint+'/'+doc.id+'/versions'&&r.request().method()==='POST'),revision.getByRole('button',{name:'Save version',exact:true}).click()]);
    assert.ok(saved.ok(),'Document version HTTP '+saved.status());
    await revision.waitFor({state:'hidden'});
    await detail.getByText('Version 2 · browser-report-v2.txt',{exact:true}).waitFor();
    await page.screenshot({path:join(output,'document-detail-mobile.png'),fullPage:true});
    await page.keyboard.press('Escape');
    await detail.waitFor({state:'hidden'});
  }
  // Read actual platform-only corpus status, then exercise presentation failures with GET-only fixtures.
  {
    await page.setViewportSize({width:1440,height:1000});
    const endpoint=base+'/api/admin/legal-corpus';
    const initial=page.waitForResponse(r=>r.url()===endpoint&&r.request().method()==='GET');
    await page.goto(base+'/admin/settings/integrations/ai');
    assert.equal((await initial).status(),200);
    const panel=page.getByRole('region',{name:'Czech legislation',exact:true});
    await panel.getByText('Checked:',{exact:false}).waitFor();
    let fail=false;
    const fixtureStatus={checkedAt:'2026-01-01T10:00:00Z',snapshot:{activatedAt:'2026-01-01T09:00:00Z',acts:10,provisions:50,versions:12},sync:{paused:false,active:true,lastAttemptAt:null,lastSuccessAt:null,hasError:false},index:{status:'READY',inSync:true,lastSyncAt:null},job:{status:'RUNNING',totalActs:10,completedActs:5,stagedProvisions:25,updatedAt:'2026-01-01T10:00:00Z',hasError:false}};
    const route=async r=>r.request().method()==='GET'?r.fulfill({status:fail?503:200,contentType:'application/json',body:JSON.stringify(fail?{message:'Temporary test outage'}:fixtureStatus)}):r.continue();
    await page.route(endpoint,route);
    try{
      const refresh=panel.getByRole('button',{name:'Refresh status',exact:true});
      const pause=panel.getByRole('button',{name:'Pause synchronization',exact:true});
      await refresh.click();
      await panel.getByText('Typesense',{exact:true}).waitFor();
      await panel.getByRole('progressbar',{name:'Import progress'}).waitFor();
      assert.equal(await pause.isEnabled(),false);
      await panel.getByRole('textbox',{name:'Pause reason'}).fill('Browser fixture only');
      assert.equal(await pause.isEnabled(),true);
      await page.screenshot({path:join(output,'legal-corpus-admin-desktop.png'),fullPage:true});
      await page.setViewportSize({width:390,height:844});
      assert.ok(await panel.evaluate(el=>el.scrollWidth<=el.clientWidth+1),'corpus panel must not overflow');
      await page.screenshot({path:join(output,'legal-corpus-admin-mobile.png'),fullPage:true});
      fail=true;
      await refresh.click();
      await panel.getByText('Status unavailable.',{exact:false}).waitFor();
      assert.equal(await pause.isEnabled(),false);
      fail=false;
      await refresh.click();
      await panel.getByRole('alert').waitFor({state:'hidden'});
      assert.equal(await pause.isEnabled(),true);
    }finally{
      await page.unroute(endpoint,route);
      await page.setViewportSize({width:1440,height:1000});
    }
  }
  await admin.close();
  const {context:participant,page:work}=await login(fixture.participantEmail);
  await work.waitForURL(/\/events\/.+\/my-work/);
  // The team member assigned above also holds an archived membership.
  const multi=await login(fixture.pendingEmail);
  try {
    const entryTab=multi.page;
    const search=entryTab.getByRole('searchbox');
    await entryTab.getByRole('heading',{name:'Choose an operation'}).waitFor();
    const results=entryTab.locator('.entry-list a');
    assert.deepEqual(await results.evaluateAll(links=>links.map(a=>a.getAttribute('href'))),[
      '/events/'+fixture.event+'/my-work','/events/'+fixture.archived+'/my-work'
    ],'active first, no unrelated operations');
    await entryTab.locator('.login-art').evaluate(node=>Promise.all(node.getAnimations({subtree:true}).map(a=>a.finished)));
    await entryTab.screenshot({path:join(output,'operation-selection.png'),fullPage:true});
    await entryTab.setViewportSize({width:390,height:844});
    assert.ok(await entryTab.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
    await entryTab.screenshot({path:join(output,'operation-selection-mobile.png'),fullPage:true});
    await search.fill('browser-other');
    await entryTab.getByRole('button',{name:'Clear filters'}).click();
    await search.fill('BROWSER-ACTIVE');
    await results.press('Enter');
    await entryTab.waitForURL(base+'/events/'+fixture.event+'/my-work');

    // Only the two recovery states use synthetic responses. Refresh returns to the real API.
    await entryTab.goto('about:blank');
    await entryTab.route('**/api/events',route=>route.fulfill({status:503,json:{}}),{times:1});
    await entryTab.goto(base);
    await entryTab.getByRole('alert').filter({hasText:'Could not load operations'}).waitFor();
    await entryTab.route('**/api/events',route=>route.fulfill({json:[]}),{times:1});
    await entryTab.getByRole('button',{name:'Try again'}).click();
    await entryTab.getByRole('heading',{name:'No operations assigned'}).waitFor();
    await entryTab.getByRole('button',{name:'Refresh',exact:true}).click();
    await entryTab.getByRole('heading',{name:'Choose an operation'}).waitFor();
    assert.equal(await results.count(),2,'a saved selection must not skip the chooser');
  } finally { await multi.context.close(); }
  await work.goto(base+'/events/'+fixture.event+'/my-work');
  await work.getByText('Browser assigned report review',{exact:true}).waitFor();
  assert.equal(await work.getByText('Foreign hidden report',{exact:true}).count(),0);
  await work.screenshot({path:join(output,'participant-my-work.png'),fullPage:true});
  await work.getByRole('button',{name:/My requests and results|Moje žádanky a výsledky/}).click();
  await work.getByText('Browser assigned report review',{exact:true}).waitFor();
  await work.screenshot({path:join(output,'participant-outgoing.png'),fullPage:true});
  await work.goto(base+'/events/'+fixture.event+'/excon');
  await work.getByRole('alert').filter({hasText:'This overview requires exercise scenario management rights'}).waitFor();
  assert.equal(await work.getByRole('navigation',{name:'EXCON workspaces',exact:true}).count(),0);
  assert.equal(await work.getByRole('button',{name:'Manage DEFCON',exact:true}).count(),0);
  await work.goto(base+'/events/'+fixture.event+'/excon/availability');
  await work.getByRole('alert').first().waitFor();
  assert.equal(await work.getByRole('button',{name:'Activate pause',exact:true}).count(),0);
  const forbidden=await participant.request.get(base+'/api/events/'+fixture.archived+'/retention-plan');
  assert.equal(forbidden.status(),403);
  assert.equal((await participant.request.get(reviewEndpoint)).status(),403);
  assert.equal((await participant.request.post(base+'/api/events/'+fixture.event+'/team-templates/assign-operators',{data:{unitId:fixture.bpsUnit,roleSlug:'team-bps-operator',membershipIds:[fixture.pendingMember]}})).status(),403);
  const outside=await participant.request.get(base+'/api/events/'+fixture.foreign+'/tasks/my-work');
  assert.equal(outside.status(),403);
  await work.goto(base+'/admin/events/'+fixture.archived+'/data');
  await work.getByText('Platform administrator access required.',{exact:false}).waitFor();
  await work.screenshot({path:join(output,'participant-admin-denied.png'),fullPage:true});
  // Keep the original browser session: a separate admin changes event membership.
  const revocationAdmin=await login(fixture.adminEmail);
  const membershipEndpoint=base+'/api/events/'+fixture.event+'/memberships/'+fixture.membership;
  const taskEndpoint=base+'/api/events/'+fixture.event+'/tasks/'+fixture.task;
  const myWorkEndpoint=base+'/api/events/'+fixture.event+'/tasks/my-work';
  const searchEndpoint=base+'/api/search?'+new URLSearchParams({q:'BROWSER-001',eventId:fixture.event,types:'operational_task'});
  const searchTask=async()=>{
    const response=await participant.request.get(searchEndpoint);
    assert.equal(response.status(),200);
    const payload=await response.json();
    return payload.data??payload;
  };
  const assertSearchVisible=async()=>{
    const result=await searchTask();
    assert.equal(result.total,1,'Positive control: actual canonical task is indexed and discoverable');
    assert.equal(result.results[0]?.canonicalId,fixture.task);
  };
  await assertSearchVisible();
  assert.equal((await participant.request.get(taskEndpoint)).status(),200);
  assert.equal((await participant.request.get(base+'/api/auth/me')).status(),200);
  try {
    const revoke=await revocationAdmin.context.request.patch(membershipEndpoint,{data:{status:'INACTIVE'}});
    assert.ok(revoke.ok(),'Membership deactivation HTTP '+revoke.status());
    const denied=await participant.request.get(taskEndpoint);
    assert.ok([403,404].includes(denied.status()),'Revoked participant direct task access HTTP '+denied.status());
    assert.equal((await participant.request.get(myWorkEndpoint)).status(),403);
    const hidden=await searchTask();
    assert.equal(hidden.total,0,'Revoked membership must not leak search hit counts');
    assert.deepEqual(hidden.results,[],'Revoked membership must not leak indexed documents');
    assert.equal((await participant.request.get(base+'/api/auth/me')).status(),200,'Global login survives event membership revocation');
  } finally {
    const restore=await revocationAdmin.context.request.patch(membershipEndpoint,{data:{status:'ACTIVE'}});
    assert.ok(restore.ok(),'Membership restoration HTTP '+restore.status());
    await revocationAdmin.context.close();
  }
  assert.equal((await participant.request.get(taskEndpoint)).status(),200,'Restored membership grants access without signing in again');
  await assertSearchVisible();
  await participant.close();

  // Canonical profiles, real browser sessions, no administrator impersonation.
  // Requester creates a request through the authenticated API; the examiner
  // finds it in the actual queue and performs the workflow in Chromium.
  const requester=await login(fixture.requesterEmail);
  await requester.page.waitForURL(/\/events\/.+\/my-work/);
  const eventRoot=base+'/events/'+fixture.event,apiRoot=base+'/api/events/'+fixture.event;
  await requester.page.goto(eventRoot + '/forensics');
  const requestButton = requester.page.getByRole('button', { name: /^(Request forensic analysis|Zadat forenzní rozbor)$/i, exact: true }).first();
  await requestButton.click();
  const requestForm = requester.page.getByRole('dialog', { name: /^(Request forensic analysis|Zadat forenzní rozbor)$/i });
  const picker = requestForm.getByRole('combobox', { name: 'Evidence item (optional)', exact: true });
  await picker.fill('EV-BROWSER-USB');
  const choice = requestForm.getByRole('option', { name: /Browser USB sample/ });
  await choice.waitFor();
  await picker.press('ArrowDown');
  assert.equal(await picker.getAttribute('aria-activedescendant'), await choice.getAttribute('id'));
  await picker.press('Escape');
  await choice.waitFor({ state: 'hidden' });
  assert.equal(await requestForm.isVisible(), true, 'Escape dismisses the list before the request dialog');
  assert.equal(await picker.inputValue(), 'EV-BROWSER-USB');
  await picker.press('ArrowDown');
  await picker.press('Enter');
  const clearSelection = requestForm.getByRole('button', { name: /Clear Evidence item/ });
  await clearSelection.waitFor();
  assert.equal(await clearSelection.evaluate(button => button === document.activeElement), true);
  await clearSelection.press('Enter');
  assert.equal(await picker.evaluate(input => input === document.activeElement), true);
  await picker.press('Escape');
  await requestForm.waitFor({ state: 'hidden' });

  // Real requester session, with both the notification and printable conclusion scoped to the approved analysis.
  async function checkDeliveredReport(module,record,expectedConclusion) {
    const href='/events/'+fixture.event+'/'+module+'/'+record.id;
    const response=await requester.context.request.get(base+'/api/notifications?eventId='+fixture.event);
    assert.equal(response.status(),200);
    const payload=await response.json(), notices=payload.data??payload;
    const approvals=[...notices.newItems,...notices.earlierItems].filter(item=>
      item.eventId===fixture.event && item.resourceId===record.id &&
      item.templateKey===module+'.request.status' && item.templateParams?.status==='APPROVED');
    assert.equal(approvals.length,1,module+' approval must reach its requester exactly once');
    assert.equal(approvals[0].actionUrl,href);
    assert(!JSON.stringify(approvals[0]).includes(expectedConclusion),'notification must not contain findings');

    const print=requester.page.locator('a[href="'+href+'/print"]');
    await print.waitFor({state:'visible'});
    assert.equal(await print.getAttribute('target'),'_blank');
    const [preview]=await Promise.all([requester.context.waitForEvent('page',{timeout:15000}),print.click()]);
    try {
      preview.setDefaultTimeout(15000);
      await preview.waitForURL(base+href+'/print');
      const sheet=preview.locator('main.cyris-print-root');
      await sheet.getByText(record.analysisNumber,{exact:true}).first().waitFor();
      await sheet.getByText(expectedConclusion,{exact:true}).first().waitFor();
      await preview.emulateMedia({media:'print'});
      assert(await sheet.isVisible());
      assert(await sheet.getByText(expectedConclusion,{exact:true}).first().isVisible());
      console.log(module+' approval delivered once, direct URL and printable conclusion verified');
    } finally { await preview.close(); }
  }
  const purpose='Browser USB examination request',conclusion='Browser verified synthetic USB report';
  const submission=await requester.context.request.post(apiRoot+'/forensics',{data:{
    purpose,analysisType:'DISK_IMAGE',priority:'MEDIUM',visibility:'EVENT',
    requestedFromUnitId:fixture.bpsUnit,assignedUnitId:fixture.cyberUnit,evidenceIds:[fixture.usb],
  }});
  assert.equal(submission.status(),201,'BPS requester can create a digital analysis');
  const submitted=await submission.json(),analysis=submitted.data??submitted;
  assert.ok(analysis.id);assert.equal(analysis.assignedToUserId,fixture.analyst);
  const endpoint=apiRoot+'/forensics/'+analysis.id,detail=eventRoot+'/forensics/'+analysis.id;
  const read=async(context)=>{const response=await context.request.get(endpoint);assert.equal(response.status(),200);const payload=await response.json();return payload.data??payload;};
  assert.equal((await read(requester.context)).reportAvailable,false);
  assert.equal((await requester.context.request.patch(endpoint+'/status',{data:{status:'APPROVED'}})).status(),403);

  // Only these error responses are simulated. The subsequent approval and print use the real API.
  const interruptedPrint=await requester.context.newPage();
  try {
    interruptedPrint.setDefaultTimeout(15000);
    let simulateOutage=true;
    await interruptedPrint.route(endpoint,route=>{
      if(simulateOutage){
        return route.fulfill({status:503,json:{message:'fixture error'}});
      }
      return route.fulfill({json:{...analysis,eventId:fixture.foreign,status:'APPROVED',
        reportAvailable:true,approvedAt:new Date().toISOString(),conclusion:'Wrong event report'}});
    });
    await interruptedPrint.goto(detail+'/print',{waitUntil:'domcontentloaded'});
    const retryReport=interruptedPrint.getByRole('button',{name:'Try again',exact:true});
    await retryReport.waitFor();
    simulateOutage=false;
    await retryReport.click();
    await interruptedPrint.getByText('The forensic report is unavailable.',{exact:true}).waitFor();
    assert.equal(await interruptedPrint.locator('main.cyris-print-root').count(),0);
    assert.equal(await interruptedPrint.getByText('Wrong event report',{exact:true}).count(),0);
    assert.equal(await interruptedPrint.getByRole('button',{name:'Try again',exact:true}).count(),0);
  } finally { await interruptedPrint.close(); }
  const examiner=await login(fixture.analystEmail),ex=examiner.page;
  await ex.waitForURL(/\/events\/.+\/my-work/);
  const forensicsUrl=eventRoot+'/forensics';
  const forensicHref=new URL(forensicsUrl).pathname;
  const [workspaceResponse]=await Promise.all([
    ex.waitForResponse(response=>response.url()===apiRoot+'/workspace' &&
      response.request().method()==='GET' && response.request().frame().url()===forensicsUrl)
      .catch(error=>{throw new Error('Analyst page did not receive its workspace response',{cause:error});}),
    ex.goto(forensicsUrl),
  ]);
  assert.equal(workspaceResponse.status(),200,'The signed-in analyst workspace must load');
  const workspacePayload=await workspaceResponse.json();
  const analystWorkspace=workspacePayload.data??workspacePayload;
  assert.equal(analystWorkspace.eventId,fixture.event);
  assert.ok(analystWorkspace.sections.some(section=>section.items.some(item=>item.href===forensicHref)),
    'The analyst workspace response must offer the forensics queue');
  await ex.getByText(purpose,{exact:true}).waitFor();
  const sidebar=ex.locator('.workspace-nav-scroll');
  const forensicNav=sidebar.locator('a[href="'+forensicHref+'"]');
  try {
    await forensicNav.waitFor();
  } catch(error) {
    await ex.screenshot({path:join(output,'specialist-navigation-unavailable.png'),fullPage:true}).catch(()=>{});
    const renderedCount=await forensicNav.count();
    throw new Error('Forensics queue is authorized but not visible in navigation (rendered links: '+renderedCount+')',{cause:error});
  }
  assert.equal(await forensicNav.count(),1,'No duplicated forensic navigation links');
  assert.equal(await sidebar.locator('a[href^="/admin"]').count(),0);
  assert.equal(await sidebar.locator('a[href="/events/'+fixture.event+'/excon"]').count(),0);
  assert.equal(await forensicNav.getAttribute('aria-current'),'page','Active specialist route is marked');
  assert.ok(await sidebar.locator('button[aria-expanded="true"]').count()<=1,'Only one navigation group is expanded by default');
  const ownGroup=forensicNav.locator('xpath=ancestor::section[1]');
  const ownDisclosure=ownGroup.locator('button[aria-expanded]');
  if(await ownDisclosure.count()){
    await ownDisclosure.click();
    await forensicNav.waitFor({state:'hidden'});
    await ownDisclosure.click();
    await forensicNav.waitFor({state:'visible'});
  }
  const moduleFilter=ex.getByRole('textbox',{name:/Filter modules|Filtrovat moduly/});
  const forensicLabel=await forensicNav.getAttribute('title');
  assert.ok(forensicLabel);
  await moduleFilter.fill(forensicLabel);
  await forensicNav.waitFor({state:'visible'});
  assert.equal(await sidebar.locator('a[href^="/admin"]').count(),0,'Module search must not expose administration');
  await moduleFilter.press('Escape');
  assert.equal(await moduleFilter.inputValue(),'');
  assert.ok(await sidebar.locator('button[aria-expanded="true"]').count()<=1);
  await forensicNav.waitFor({state:'visible'});
  await ex.screenshot({path:join(output,'specialist-forensics-queue.png'),fullPage:true});
  await ex.goto(detail);
  await ex.getByRole('button',{name:'Accept Analysis Request'}).waitFor();
  await ex.getByText('Evidence & Devices',{exact:false}).first().click();
  await ex.getByText('Browser USB sample',{exact:false}).first().waitFor();
  await ex.getByText('Submitted input · limited manifest',{exact:true}).waitFor();
  assert.equal(await ex.getByRole('link',{name:'View Evidence',exact:true}).count(),0);
  assert.equal((await examiner.context.request.get(apiRoot+'/evidence/'+fixture.usb)).status(),403);
  const manifest=await read(examiner.context);
  assert.equal(manifest.evidenceLinks.find(e=>e.id===fixture.usb)?.canOpen,false);
  assert.equal(manifest.evidenceLinks.find(e=>e.id===fixture.usb)?.description,'');
  await ex.screenshot({path:join(output,'specialist-forensics-input.png'),fullPage:true});
  await ex.getByRole('button',{name:'Accept Analysis Request'}).click();
  await ex.getByRole('button',{name:'Start Examination'}).click();
  await ex.getByText('Overview',{exact:true}).last().click();
  await ex.locator('#forensic-methodology').fill('Browser fixture methodology');
  await ex.locator('#forensic-findings').fill('Synthetic fixture findings');
  await ex.getByRole('button',{name:'Complete Analysis'}).click();
  await ex.getByRole('alert').filter({hasText:'Enter the report conclusion before completing.'}).waitFor();
  assert.equal((await read(examiner.context)).status,'IN_PROGRESS');
  assert.equal(await ex.locator('#forensic-methodology').inputValue(),'Browser fixture methodology');
  await ex.locator('#forensic-conclusion').fill(conclusion);
  await ex.getByRole('button',{name:'Complete Analysis'}).click();
  await ex.getByRole('button',{name:'Complete Analysis'}).waitFor({state:'hidden'});
  assert.equal((await read(examiner.context)).status,'COMPLETED');
  assert.equal((await read(requester.context)).conclusion,null,'Draft remains private');
  assert.equal((await examiner.context.request.patch(endpoint+'/status',{data:{status:'APPROVED'}})).status(),403);
  assert.equal((await examiner.context.request.get(base+'/api/events/'+fixture.foreign+'/forensics/'+analysis.id)).status(),404);
  await ex.setViewportSize({width:390,height:844});
  const header=ex.locator('.record-header');
  assert.ok(await header.evaluate(el=>el.scrollWidth<=el.clientWidth+1),'Shared record header reflows without horizontal overflow');
  await ex.screenshot({path:join(output,'specialist-forensics-mobile.png'),fullPage:true});
  await examiner.context.close();

  const supervisor=await login(fixture.leadEmail);
  await supervisor.page.waitForURL(/\/events\/.+\/my-work/);
  await supervisor.page.goto(detail);
  await supervisor.page.getByRole('button',{name:'Approve Forensic Report'}).click();
  await supervisor.page.getByRole('button',{name:'Approve Forensic Report'}).waitFor({state:'hidden'});
  assert.equal((await read(supervisor.context)).status,'APPROVED');
  await supervisor.context.close();
  assert.equal((await read(requester.context)).conclusion,conclusion);
  await requester.page.goto(eventRoot+'/my-work');
  await requester.page.getByRole('button',{name:/My requests and results|Moje žádanky a výsledky/}).click();
  const outgoing=requester.page.locator('.my-work-item').filter({has:requester.page.getByText(analysis.analysisNumber,{exact:true})});
  await outgoing.waitFor();
  const requestedQueue=eventRoot+'/my-work?view=requested';
  const outgoingHref='/events/'+fixture.event+'/forensics/'+analysis.id+'?view=requested&from=my-work';
  assert.equal(await outgoing.getAttribute('href'),outgoingHref);
  await outgoing.getByText('Approved report',{exact:false}).waitFor();
  await outgoing.click();
  await requester.page.waitForURL(new URL(outgoingHref,base).href);
  await checkDeliveredReport('forensics',analysis,conclusion);
  const returnToRequests=requester.page.getByRole('link',{name:/^(Back to My Work|Zpět do přehledu Moje práce)$/});
  assert.equal(await returnToRequests.getAttribute('href'),'/events/'+fixture.event+'/my-work?view=requested');
  await returnToRequests.click();
  await requester.page.waitForURL(requestedQueue);
  await outgoing.getByText('Approved report',{exact:false}).waitFor();
  await requester.page.screenshot({path:join(output,'specialist-requester-result.png'),fullPage:true});
  // Independent chemical laboratory workflow, using real canonical roles.
  const labPurpose='Browser fingerprint comparison request',labConclusion='Synthetic fingerprint comparison report';
  const collectionAnswers=['identity','condition','handling','package','custody','sample-context'].map(id=>({id,state:id==='package'?'NOT_APPLICABLE':'DONE',...(id==='package'?{note:'Synthetic exercise exception'}:{})}));
  const registrationData={title:'Browser registered fingerprint sample',evidenceType:'FINGERPRINT',status:'SECURED',owningUnitId:fixture.bpsUnit,currentHolderType:'USER',currentHolderId:fixture.requesterId,visibility:'EVENT'};
  const invalidRegistration=await requester.context.request.post(apiRoot+'/evidence',{data:{...registrationData,collectionChecklist:{version:'collection-v1',answers:collectionAnswers.map(a=>a.id==='sample-context'?{...a,id:'digital-context'}:a)}}});
  assert.equal(invalidRegistration.status(),400,'Digital checklist must not be accepted for a physical sample');
  const registration=await requester.context.request.post(apiRoot+'/evidence',{data:{...registrationData,collectionChecklist:{version:'collection-v1',answers:collectionAnswers}}});
  assert.equal(registration.status(),201);
  const registrationPayload=await registration.json(),sampleRecord=registrationPayload.data??registrationPayload;
  assert.ok(sampleRecord.id);assert.equal(sampleRecord.currentHolderId,fixture.requesterId);
  const evidenceEndpoint=apiRoot+'/evidence/'+sampleRecord.id,evidenceDetail=eventRoot+'/evidence/'+sampleRecord.id;
  const readEvidence=async()=>{const r=await requester.context.request.get(evidenceEndpoint);assert.equal(r.status(),200);const payload=await r.json();return payload.data??payload;};
  const collectionReceipt=(await readEvidence()).collectionChecklist;
  assert.equal(collectionReceipt.version,'collection-v1');
  assert.equal(collectionReceipt.recordedBy,fixture.requesterId);
  assert.equal(collectionReceipt.evidenceType,'FINGERPRINT');
  assert.equal(collectionReceipt.answers[3].note,'Synthetic exercise exception');
  assert.equal(collectionReceipt.answers[5].id,'sample-context');
  assert.ok(collectionReceipt.answers.every(a=>a.cs&&a.en&&a.de&&a.pl));
  await requester.page.goto(evidenceDetail);
  await requester.page.getByRole('heading',{name:'Collection checklist receipt',exact:true}).waitFor();
  await requester.page.getByText('Synthetic exercise exception',{exact:false}).waitFor();
  await requester.page.screenshot({path:join(output,'specialist-evidence-collection-receipt.png'),fullPage:true});
  await requester.page.getByRole('button',{name:'Dispatch evidence',exact:true}).first().click();
  await requester.page.getByLabel('Reason for transfer (required)',{exact:false}).fill('Synthetic sample dispatch to laboratory');
  await requester.page.getByLabel('Recipient type',{exact:true}).selectOption('UNIT');
  await requester.page.getByLabel('Recipient team',{exact:true}).fill(fixture.chemicalUnitName);
  await requester.page.getByRole('group',{name:'Matching recipients',exact:true}).getByRole('button',{name:fixture.chemicalUnitName,exact:true}).click();
  const [dispatchedResponse]=await Promise.all([
    requester.page.waitForResponse(r=>r.url().endsWith('/evidence/'+sampleRecord.id+'/dispatches')&&r.request().method()==='POST'),
    requester.page.getByRole('button',{name:'Dispatch for receipt',exact:true}).click(),
  ]);
  assert.equal(dispatchedResponse.status(),201);
  await requester.page.getByText('Awaiting receipt',{exact:true}).waitFor();
  const dispatched=await readEvidence();
  assert.equal(dispatched.currentHolderId,fixture.requesterId);assert.equal(dispatched.owningUnitId,fixture.bpsUnit);
  assert.equal(dispatched.custodyHistory.length,1);
  assert.equal(dispatched.pendingCustody.toHolderId,fixture.chemicalUnit);
  assert.equal(dispatched.pendingCustody.canAccept,false);
  assert.equal(await requester.page.getByRole('button',{name:'Confirm physical receipt',exact:true}).count(),0);
  await requester.page.screenshot({path:join(output,'specialist-evidence-dispatched.png'),fullPage:true});
  const labSubmission=await requester.context.request.post(apiRoot+'/lab',{data:{
    analysisType:'Fingerprint comparison',purpose:labPurpose,evidenceIds:[sampleRecord.id],
    requestedFromUnitId:fixture.bpsUnit,assignedUnitId:fixture.chemicalUnit,visibility:'EVENT',
  }});
  assert.equal(labSubmission.status(),201);
  const labPayload=await labSubmission.json(),lab=labPayload.data??labPayload;
  assert.equal(lab.requestedFromUnitId,fixture.bpsUnit);assert.equal(lab.assignedUnitId,fixture.chemicalUnit);
  assert.equal(lab.assignedToUserId,fixture.labAnalyst);
  const labEndpoint=apiRoot+'/lab/'+lab.id,labDetail=eventRoot+'/lab/'+lab.id;
  const readLab=async(context)=>{const response=await context.request.get(labEndpoint);assert.equal(response.status(),200);const payload=await response.json();return payload.data??payload;};
  assert.equal((await readLab(requester.context)).reportAvailable,false);
  assert.equal((await requester.context.request.patch(labEndpoint,{data:{status:'ACCEPTED'}})).status(),403);
  const chem=await login(fixture.labAnalystEmail),cp=chem.page;
  await cp.waitForURL(/\/events\/.+\/my-work/);
  await cp.goto(eventRoot+'/lab');
  await cp.getByText(labPurpose,{exact:true}).waitFor();
  await cp.screenshot({path:join(output,'specialist-lab-queue.png'),fullPage:true});
  await cp.goto(labDetail);
  await cp.getByRole('button',{name:'Accept request',exact:true}).waitFor();
  assert.equal(await cp.getByRole('button',{name:'Reopen / correct',exact:true}).count(),0);
  assert.equal((await chem.context.request.post(labEndpoint+'/correct',{data:{status:'REQUESTED',reason:'Unauthorized fixture'}})).status(),403);
  const labRecord=await readLab(chem.context);
  assert.ok(labRecord.requestingUnitName&&labRecord.unitName&&labRecord.requestingUnitName!==labRecord.unitName);
  assert.equal(labRecord.evidenceItems.find(e=>e.id===sampleRecord.id)?.canOpen,false);
  assert.equal((await chem.context.request.get(apiRoot+'/evidence/'+sampleRecord.id)).status(),403);
  await cp.getByText('Evidence Input',{exact:false}).first().click();
  await cp.getByText('Browser registered fingerprint sample',{exact:false}).first().waitFor();
  await cp.getByLabel('Observed condition of received sample').fill('Synthetic intact package');
  const confirmIntake=cp.getByRole('button',{name:'Confirm physical receipt',exact:true});
  assert.equal(await confirmIntake.isDisabled(),true,'Incomplete checklist must not submit');
  const labIntake=cp.getByRole('group',{name:/^Sample intake checklist/});
  await labIntake.waitFor();
  const labels=['Sample label matches the request','Sample and packaging condition recorded','Discrepancies or their absence recorded','Request scope and receipt responsibility verified'];
  for(const label of labels)await labIntake.getByLabel(label,{exact:true}).selectOption('DONE');
  await labIntake.getByLabel(labels[2],{exact:true}).selectOption('NOT_APPLICABLE');
  assert.equal(await confirmIntake.isDisabled(),true,'Exception requires a reason');
  const badReceipt={evidenceId:sampleRecord.id,transferId:dispatched.pendingCustody.dispatchId,condition:'Synthetic intact package',checklist:{version:'lab-intake-v1',answers:[]}};
  assert.equal((await chem.context.request.post(labEndpoint+'/sample-receipts',{data:badReceipt})).status(),400,'API must reject malformed supplied checklist');
  assert.equal((await readEvidence()).pendingCustody.dispatchId,dispatched.pendingCustody.dispatchId,'Invalid checklist must not resolve dispatch');
  await labIntake.getByLabel('Reason for exception',{exact:true}).fill('Exercise fixture: no discrepancy to record');
  assert.equal(await confirmIntake.isEnabled(),true);
  const acceptUnload=dialog=>dialog.accept();
  cp.on('dialog',acceptUnload);
  try { await cp.reload(); } finally { cp.off('dialog',acceptUnload); }
  await cp.getByText('Evidence Input',{exact:false}).first().click();
  await cp.getByText('Your intake draft was restored.',{exact:true}).waitFor();
  assert.equal(await cp.getByLabel('Observed condition of received sample').inputValue(),'Synthetic intact package');
  assert.equal(await labIntake.getByLabel(labels[2],{exact:true}).inputValue(),'NOT_APPLICABLE');
  assert.equal(await labIntake.getByLabel('Reason for exception',{exact:true}).inputValue(),'Exercise fixture: no discrepancy to record');
  assert.equal(await confirmIntake.isEnabled(),true);
  await cp.screenshot({path:join(output,'specialist-lab-intake-checklist.png'),fullPage:true});
  await confirmIntake.click();
  await cp.getByText('Physical receipt confirmed',{exact:true}).waitFor();
  const received=await readEvidence();
  assert.equal(received.currentHolderType,'UNIT');assert.equal(received.currentHolderId,fixture.chemicalUnit);
  assert.equal(received.custodyHistory.length,2);assert.equal(received.pendingCustody,null);
  assert.deepEqual(received.collectionChecklist,collectionReceipt,'Lab intake must not rewrite the original collection receipt');
  assert.equal(received.custodyHistory.find(x=>x.id===dispatched.pendingCustody.dispatchId)?.transferredByUserId,fixture.labAnalyst);
  assert.equal((await chem.context.request.get(evidenceEndpoint)).status(),403);
  const requesterReceipt=(await readLab(requester.context)).evidenceItems.find(e=>e.id===sampleRecord.id)?.receipt;
  assert.equal(requesterReceipt?.condition,'Synthetic intact package');
  assert.equal(requesterReceipt?.checklist?.version,'lab-intake-v1');
  assert.equal(requesterReceipt?.checklist?.recordedBy,fixture.labAnalyst);
  assert.equal(requesterReceipt?.checklist?.recordedAt,requesterReceipt?.receivedAt);
  const receiptStatus=cp.getByRole('status').filter({hasText:'Physical receipt confirmed'});
  assert.equal(await receiptStatus.locator('time').getAttribute('datetime'),requesterReceipt?.receivedAt);
  await receiptStatus.getByText('Synthetic intact package',{exact:false}).waitFor();
  assert.deepEqual(requesterReceipt?.checklist?.answers.map(a=>a.id),['identity','condition','discrepancies','scope']);
  assert.equal(requesterReceipt?.checklist?.answers[2]?.note,'Exercise fixture: no discrepancy to record');
  assert.equal(requesterReceipt?.checklist?.answers[2]?.state,'NOT_APPLICABLE');
  assert.equal(requesterReceipt?.checklist?.answers[0]?.en,labels[0]);
  assert.equal((await chem.context.request.post(labEndpoint+'/sample-receipts',{data:{...badReceipt,checklist:undefined}})).status(),409,'Resolved dispatch must not be accepted twice');
  assert.equal((await readEvidence()).custodyHistory.length,2);
  await cp.getByText('Recorded intake checklist',{exact:true}).click();
  await cp.getByText('Exercise fixture: no discrepancy to record',{exact:false}).waitFor();
  await cp.screenshot({path:join(output,'specialist-lab-input.png'),fullPage:true});
  await cp.getByRole('button',{name:'Accept request',exact:true}).click();
  await cp.getByRole('button',{name:'Start analysis',exact:true}).click();
  await cp.getByText('Protocol & Findings',{exact:true}).click();
  await cp.getByRole('button',{name:'Complete analysis',exact:true}).waitFor();
  await cp.locator('#lab-method').fill('Synthetic fixture method');
  await cp.locator('#lab-findings').fill('Synthetic fixture observations');
  await cp.locator('#lab-conclusion').fill(labConclusion);
  await cp.getByRole('button',{name:'Complete analysis',exact:true}).click();
  await cp.getByRole('button',{name:'Complete analysis',exact:true}).waitFor({state:'hidden'});
  assert.equal((await readLab(chem.context)).status,'COMPLETED');
  assert.equal((await readLab(requester.context)).conclusion,null);
  assert.equal((await chem.context.request.patch(labEndpoint,{data:{status:'APPROVED'}})).status(),403);
  assert.equal((await chem.context.request.get(base+'/api/events/'+fixture.foreign+'/lab/'+lab.id)).status(),404);
  await cp.setViewportSize({width:390,height:844});
  const tabsGroup=cp.getByRole('group',{name:'Record sections'});
  await tabsGroup.waitFor();
  assert.equal(await tabsGroup.locator('button[aria-pressed="true"]').count(),1);
  assert.ok(await tabsGroup.evaluate(el=>el.scrollWidth<=el.clientWidth+1),'Record sections must reflow within mobile viewport');
  await cp.screenshot({path:join(output,'specialist-lab-mobile.png'),fullPage:true});
  await chem.context.close();
  const labSupervisor=await login(fixture.labLeadEmail);
  await labSupervisor.page.waitForURL(/\/events\/.+\/my-work/);
  await labSupervisor.page.goto(labDetail);
  const approvalPage=labSupervisor.page;
  const approve=approvalPage.getByRole('button',{name:'Approve & Certify Report',exact:true});
  await approve.waitFor();
  assert.equal((await readLab(labSupervisor.context)).status,'COMPLETED');
  await approve.focus();
  const [approvalResponse]=await Promise.all([
    approvalPage.waitForResponse(response=>response.url()===labEndpoint&&response.request().method()==='PATCH')
      .catch(error=>{throw new Error('No response to the supervisor’s laboratory approval action',{cause:error});}),
    approve.press('Enter'),
  ]);
  assert.deepEqual(approvalResponse.request().postDataJSON(),{status:'APPROVED'});
  assert.equal(approvalResponse.status(),200,'The supervisor’s approval must be accepted by the laboratory API');
  assert.equal((await readLab(labSupervisor.context)).status,'APPROVED');
  await approve.waitFor({state:'hidden'});
  await labSupervisor.context.close();
  const labResult=await readLab(requester.context);
  assert.equal(labResult.reportAvailable,true);assert.equal(labResult.conclusion,labConclusion);
  await requester.page.goto(labDetail);
  await requester.page.locator('#lab-conclusion').waitFor();
  await requester.page.waitForFunction(value=>document.querySelector('#lab-conclusion')?.value===value,labConclusion);
  await checkDeliveredReport('lab',labResult,labConclusion);
  await requester.page.screenshot({path:join(output,'specialist-lab-requester-result.png'),fullPage:true});
  await requester.context.close();

  // Exercise the new actual organizer controls after the specialist report
  // has been independently approved and returned. No mock successful writes.
  const organizer=await login(fixture.adminEmail),op=organizer.page;
  await op.waitForURL(/\/admin(?:\/|$)/);
  await op.goto(labDetail);
  const reopen=op.getByRole('button',{name:'Reopen / correct',exact:true});
  await reopen.waitFor();
  await reopen.focus();
  await op.keyboard.press('Enter');
  const correction=op.getByRole('form',{name:'Reopen request',exact:true});
  const reason=correction.getByLabel('Correction reason (required)',{exact:true});
  await reason.waitFor();
  await op.waitForFunction(()=>document.activeElement?.id==='lab-correction-reason');
  await correction.getByRole('button',{name:'Cancel',exact:true}).click();
  await correction.waitFor({state:'hidden'});
  assert.equal(await reopen.evaluate(el=>document.activeElement===el),true,'Cancel restores keyboard focus');
  await reopen.click();
  await reason.fill('   ');
  await correction.getByRole('button',{name:'Confirm reopening',exact:true}).click();
  await correction.getByRole('alert').filter({hasText:'Enter a reason of at least three characters.'}).waitFor();
  assert.equal((await readLab(organizer.context)).status,'APPROVED','Invalid reason must not alter approved state');
  await reason.fill('Synthetic organizer correction for acceptance');
  await op.setViewportSize({width:390,height:844});
  assert.ok(await correction.evaluate(el=>el.scrollWidth<=el.clientWidth+1),'Correction form fits narrow viewport');
  await op.screenshot({path:join(output,'organizer-lab-correction-mobile.png'),fullPage:true});
  // Keep the mobile layout check separate from the desktop write acceptance.
  await op.setViewportSize({width:1440,height:1000});
  assert.equal(await reason.inputValue(),'Synthetic organizer correction for acceptance');
  assert.equal(await correction.evaluate(el=>el.checkValidity()),true,'Correction form must satisfy native validation');
  const confirmCorrection=correction.getByRole('button',{name:'Confirm reopening',exact:true});
  assert.equal(await confirmCorrection.isEnabled(),true,'Correction submit must be enabled');
  const correctionRequests=[];
  op.on('request',r=>{if(r.method()==='POST')correctionRequests.push(new URL(r.url()).pathname);});
  const [correctedResponse]=await Promise.all([
    op.waitForResponse(r=>new URL(r.url()).pathname.endsWith('/lab/'+lab.id+'/correct')&&r.request().method()==='POST').catch(async error=>{throw new Error('Correction response missing; POST paths: '+correctionRequests.join(', ')+'; form: '+await correction.innerText().catch(()=>'(closed)'),{cause:error});}),
    confirmCorrection.click(),
  ]);
  assert.ok(correctedResponse.ok(),'Correction HTTP '+correctedResponse.status());
  await correction.waitFor({state:'hidden'});
  assert.equal((await readLab(organizer.context)).status,'REQUESTED');

  const assignment=op.getByRole('form',{name:'Request assignment',exact:true});
  await assignment.waitFor();
  await assignment.getByLabel('Destination laboratory',{exact:true}).selectOption(fixture.chemicalUnit);
  const worker=assignment.getByLabel('Worker',{exact:true});
  await worker.locator('option[value="'+fixture.labLead+'"]').waitFor({state:'attached'});
  await worker.selectOption(fixture.labLead);
  await assignment.getByLabel('Reason (required)',{exact:true}).fill('Synthetic reassignment for acceptance');
  await op.screenshot({path:join(output,'organizer-lab-assignment-mobile.png'),fullPage:true});
  const assignedResponse=op.waitForResponse(r=>r.url().endsWith('/lab/'+lab.id+'/reassign')&&r.request().method()==='POST');
  await assignment.getByRole('button',{name:'Assign worker',exact:true}).click();
  assert.ok((await assignedResponse).ok());
  assert.equal((await readLab(organizer.context)).assignedToUserId,fixture.labLead);
  await organizer.context.close();

  // Canonical medical operator: synthetic encounter, private record and a
  // deliberate triage change in the real UI, with negative role/event checks.
  const medical=await login(fixture.medicEmail),mp=medical.page;
  await mp.waitForURL(/\/events\/.+\/my-work/);
  const complaint='Synthetic browser medical intake';
  const intake=await medical.context.request.post(apiRoot+'/medical',{data:{chiefComplaint:complaint,assignedUnitId:fixture.medicalUnit,triageCategory:'UNKNOWN',visibility:'UNIT'}});
  assert.equal(intake.status(),201);
  const intakePayload=await intake.json(),patient=intakePayload.data??intakePayload;
  assert.ok(patient.id);assert.equal(patient.assignedUnitId,fixture.medicalUnit);
  assert.equal(patient.status,'RECEIVED');
  const medicalEndpoint=apiRoot+'/medical/'+patient.id;
  const readMedical=async()=>{const result=await medical.context.request.get(medicalEndpoint);assert.equal(result.status(),200);const payload=await result.json();return payload.data??payload;};
  await mp.goto(eventRoot+'/medical');
  await mp.getByText(complaint,{exact:true}).waitFor();
  await mp.screenshot({path:join(output,'specialist-medical-queue.png'),fullPage:true});
  await mp.getByText(complaint,{exact:true}).click();
  await mp.waitForURL('**/medical/'+patient.id);
  await mp.getByRole('button',{name:'Set Triage',exact:true}).click();
  const triage=mp.getByRole('dialog',{name:'Assign Triage Category'});
  const category=triage.getByLabel('Triage Category',{exact:true});
  await category.waitFor();
  assert.equal(await category.inputValue(),'UNKNOWN','Do not default to an unrelated high-priority category');
  await category.selectOption('MINOR');
  await triage.getByLabel('Clinical Justification / Note',{exact:true}).fill('Synthetic instructor-assigned test category');
  await mp.setViewportSize({width:390,height:844});
  assert.ok(await triage.evaluate(el=>el.scrollWidth<=el.clientWidth+1),'Medical triage dialog reflows');
  await mp.screenshot({path:join(output,'specialist-medical-triage-mobile.png'),fullPage:true});
  await triage.getByRole('button',{name:'Set Triage',exact:true}).click();
  await triage.waitFor({state:'hidden'});
  const triaged=await readMedical();
  assert.equal(triaged.triageCategory,'MINOR');assert.equal(triaged.status,'TRIAGED');
  await mp.getByRole('button',{name:'Set Triage',exact:true}).click();
  await category.waitFor();
  assert.equal(await category.inputValue(),'MINOR','Reopening preserves current category');
  await triage.getByRole('button',{name:'Cancel',exact:true}).click();
  // Preserve actual medical workflow and canonical authorization after registry pagination.
  assert.equal((await medical.context.request.get(apiRoot+'/registry/persons')).status(),403,'Medical operator must not gain general registry access');
  const destinationsEndpoint=medicalEndpoint+'/transfer-destinations';
  const destinationPreflight=await medical.context.request.get(destinationsEndpoint+'?limit=50');
  assert.equal(destinationPreflight.status(),200);
  const destinationPayload=await destinationPreflight.json(),destinationPage=destinationPayload.data??destinationPayload;
  assert.equal(destinationPage.total,56,'Destination count excludes restricted and foreign rows');
  assert.equal(destinationPage.items.length,50);
  await mp.getByRole('button',{name:'Transfer',exact:true}).click();
  const handoff=mp.getByRole('dialog',{name:'Transfer Casualty Disposition',exact:true});
  const destination=handoff.getByLabel('Destination location',{exact:true});
  await handoff.getByText('Locations 1–50 of 56',{exact:true}).waitFor();
  assert.equal(await destination.locator('option').filter({hasText:'Browser remote destination'}).count(),0);
  await handoff.getByRole('button',{name:'Next',exact:true}).click();
  await handoff.getByText('Locations 51–56 of 56',{exact:true}).waitFor();
  await destination.selectOption({label:'Browser remote destination'});
  await handoff.getByLabel('Search all accessible destination locations',{exact:true}).fill('Browser remote destination');
  await handoff.getByRole('button',{name:'Apply',exact:true}).click();
  await handoff.getByText('Locations 1–1 of 1',{exact:true}).waitFor();
  assert.equal(await destination.inputValue(),'','Changing search clears prior selection');
  assert.equal(await destination.locator('option').filter({hasText:'Browser remote destination'}).count(),1);
  assert.equal(await destination.locator('option').filter({hasText:/foreign|restricted/}).count(),0);
  await destination.selectOption({label:'Browser remote destination'});
  assert.equal(await handoff.getByRole('button',{name:'Execute Transfer',exact:true}).isEnabled(),true);
  await mp.screenshot({path:join(output,'medical-handoff-destination-mobile.png'),fullPage:true});
  await handoff.getByRole('button',{name:'Cancel',exact:true}).click();
  assert.equal((await readMedical()).status,'TRIAGED','Cancelled handoff must not mutate record');
  assert.equal((await medical.context.request.get(base+'/api/events/'+fixture.foreign+'/medical/'+patient.id)).status(),404);
  const unrelated=await login(fixture.requesterEmail);
  assert.equal((await unrelated.context.request.get(medicalEndpoint)).status(),403);
  assert.equal((await unrelated.context.request.get(destinationsEndpoint)).status(),403);
  assert.equal((await unrelated.context.request.post(medicalEndpoint+'/triage',{data:{triageCategory:'DELAYED'}})).status(),403);
  // Print uses the same canonical record access, not an unrestricted export.
  const medicalPrint=eventRoot+'/medical/'+patient.id+'/print';
  await mp.setViewportSize({width:1440,height:1000});
  await mp.goto(medicalPrint);
  await mp.getByRole('heading',{name:'Zdravotnická zpráva / Medical record',exact:true}).waitFor();
  const printed=mp.locator('.cyris-print-root');
  await printed.getByText(complaint,{exact:true}).waitFor();
  await printed.getByText('MINOR',{exact:true}).first().waitFor();
  await printed.getByText(/SIMULACE \/ EXERCISE ONLY/).waitFor();
  await printed.getByRole('button',{name:/Tisknout \/ uložit jako PDF/}).waitFor();
  await mp.screenshot({path:join(output,'specialist-medical-print.png'),fullPage:true});
  await unrelated.page.goto(medicalPrint);
  await unrelated.page.getByRole('alert').filter({hasText:'Nelze otevřít zdravotnický tiskový náhled'}).waitFor();
  assert.equal(await unrelated.page.locator('.cyris-print-root').count(),0);
  assert.equal(await unrelated.page.getByText(complaint,{exact:true}).count(),0);
  await mp.goto(base+'/events/'+fixture.foreign+'/medical/'+patient.id+'/print');
  await mp.getByRole('alert').filter({hasText:'Nelze otevřít zdravotnický tiskový náhled'}).waitFor();
  assert.equal(await mp.locator('.cyris-print-root').count(),0);
  assert.equal(await mp.getByText(complaint,{exact:true}).count(),0);
  await unrelated.context.close();
  await medical.context.close();
  // Separate canonical legal roles: prosecution and judicial authority never
  // share an administrator session or a synthetic permission override.
  const prosecutor=await login(fixture.prosecutorEmail);
  const judicial=await login(fixture.judgeEmail);
  try {
    const legalTitle='Synthetic browser court matter';
    const legalSubmission=await prosecutor.context.request.post(apiRoot+'/court',{data:{title:legalTitle,visibility:'EVENT'}});
    assert.equal(legalSubmission.status(),201,'Canonical prosecutor may open a case');
    const legalPayload=await legalSubmission.json(),legal=legalPayload.data??legalPayload;
    assert.ok(legal.id);
    const courtEndpoint=apiRoot+'/court/'+legal.id,courtDetail=eventRoot+'/court/'+legal.id;
    const readCourt=async(context)=>{const response=await context.request.get(courtEndpoint);assert.equal(response.status(),200);const payload=await response.json();return payload.data??payload;};
    // An authorized prosecutor can start in the empty inbox, file against a
    // real fixture case, and recover the new request from a no-match filter.
    const legalInbox=prosecutor.page;
    await legalInbox.goto(eventRoot+'/legal-requests');
    const empty=legalInbox.locator('.legal-inbox-empty');
    await empty.getByText('No requests yet',{exact:true}).waitFor();
    const caseListUrl=apiRoot+'/court';
    const pageUrl=url=>url.origin+url.pathname===caseListUrl&&url.searchParams.has('page');
    const casePages=[];
    let pageTwoAttempts=0;
    const mockCasePages=route=>{
      assert.equal(route.request().method(),'GET');
      const number=Number(new URL(route.request().url()).searchParams.get('page'));
      casePages.push(number);
      if(number===1){
        const closed=Array.from({length:20},(_,i)=>({...legal,id:'closed-case-'+i,eventId:fixture.event,title:'Closed fixture '+i,status:'CLOSED'}));
        return route.fulfill({json:{items:closed,total:21,page:1,limit:20}});
      }
      assert.equal(number,2);
      if(++pageTwoAttempts===1)return route.fulfill({status:503,json:{message:'Temporary page failure'}});
      return route.fulfill({json:{items:[{...legal,eventId:fixture.event,status:'OPEN'}],total:21,page:2,limit:20}});
    };
    await legalInbox.route(pageUrl,mockCasePages);
    const composer=legalInbox.getByRole('region',{name:'New request',exact:true});
    try {
      await empty.getByRole('button',{name:'New request',exact:true}).click();
      await composer.waitFor();
      await legalInbox.waitForFunction(()=>document.activeElement?.id==='legal-request-composer');
      await composer.getByText('No open judicial case has loaded yet. Load more cases.',{exact:true}).waitFor();
      await composer.getByRole('button',{name:'Load more cases',exact:true}).click();
      const caseLoadError=composer.getByRole('alert').filter({hasText:'Unable to load cases.'});
      await caseLoadError.getByRole('button',{name:'Try again',exact:true}).click();
      await composer.getByRole('combobox',{name:'Judicial case',exact:true}).selectOption({value:legal.id});
      assert.deepEqual(casePages,[1,2,2],'retry the failed page without restarting the list');
    } finally {
      await legalInbox.unroute(pageUrl,mockCasePages);
    }
    // Start fresh, then exercise the real ACL-filtered server search instead of paging the mock list.
    await legalInbox.getByRole('button',{name:'Close form',exact:true}).click();
    const emptyOpener=empty.getByRole('button',{name:'New request',exact:true});
    await legalInbox.waitForFunction(()=>Boolean(document.activeElement?.closest('.legal-inbox-empty')));
    assert.equal(await emptyOpener.evaluate(el=>document.activeElement===el),true);
    await legalInbox.locator('.legal-inbox-actions').getByRole('button',{name:'New request',exact:true}).click();
    const caseSearch=composer.getByRole('searchbox',{name:'Find a judicial case',exact:true});
    const searchCases=composer.getByRole('button',{name:'Search cases',exact:true});
    await caseSearch.fill('no matching judicial fixture');
    await searchCases.click();
    await composer.getByText('No accessible open judicial case matches the search.',{exact:false}).waitFor();
    await caseSearch.fill(legalTitle);
    const [searchedCases]=await Promise.all([
      legalInbox.waitForResponse(r=>pageUrl(new URL(r.url()))&&new URL(r.url()).searchParams.get('q')===legalTitle),
      searchCases.click(),
    ]);
    assert.ok(searchedCases.ok());
    assert.equal(new URL(searchedCases.url()).searchParams.get('page'),'1');
    assert.equal(new URL(searchedCases.url()).searchParams.get('limit'),'20');
    await composer.getByRole('combobox',{name:'Judicial case',exact:true}).selectOption({value:legal.id});
    assert.equal(await caseSearch.isDisabled(),true,'search cannot discard an open case-specific form');
    const subject='Synthetic inbox evidence request';
    await composer.getByLabel('Subject',{exact:true}).fill(subject);
    await composer.getByLabel('Instructions and scope',{exact:true}).fill('Please provide the synthetic fixture evidence.');
    const [filed]=await Promise.all([
      legalInbox.waitForResponse(r=>r.url()===courtEndpoint+'/requests'&&r.request().method()==='POST'),
      composer.getByRole('button',{name:'File request',exact:true}).click(),
    ]);
    assert.equal(filed.status(),201);
    await composer.getByText(subject,{exact:true}).waitFor();
    await legalInbox.getByRole('button',{name:'Close form',exact:true}).click();
    const composerToggle=legalInbox.locator('.legal-inbox-actions').getByRole('button',{name:'New request',exact:true});
    assert.equal(await composerToggle.evaluate(el=>document.activeElement===el),true);
    await legalInbox.getByText(subject,{exact:true}).waitFor();
    const search=legalInbox.getByRole('searchbox',{name:'Search',exact:true});
    await search.fill('no matching fixture request');
    await empty.getByText('No matching requests',{exact:true}).waitFor();
    await empty.getByRole('button',{name:'Clear filters',exact:true}).click();
    await legalInbox.getByText(subject,{exact:true}).waitFor();
    assert.equal(await search.inputValue(),'');
    assert.equal(await search.evaluate(el=>document.activeElement===el),true);
    await legalInbox.screenshot({path:join(output,'legal-inbox-filed-request.png'),fullPage:true});
    const charge={title:'Synthetic exercise charge',description:'Synthetic role separation fixture'};
    assert.equal((await prosecutor.context.request.post(courtEndpoint+'/charges',{data:charge})).status(),201);
    assert.equal((await judicial.context.request.post(courtEndpoint+'/charges',{data:charge})).status(),403);
    const ruling='Synthetic interim order for acceptance';
    const decision={decisionType:'INTERLOCUTORY_ORDER',summary:ruling};
    assert.equal((await prosecutor.context.request.post(courtEndpoint+'/decisions',{data:decision})).status(),403);
    const jp=judicial.page;
    await jp.goto(courtDetail);
    await jp.getByRole('button',{name:/^Decisions(?:\s|$)/}).click();
    await jp.getByRole('button',{name:'Issue decision',exact:true}).first().click();
    const modal=jp.getByRole('dialog',{name:'Judicial decision'});
    await modal.waitFor();
    assert.equal(await modal.locator('#court-decision-type').inputValue(),'','Judicial outcome must be explicitly selected');
    await modal.locator('#court-decision-type').selectOption('INTERLOCUTORY_ORDER');
    await modal.locator('#court-decision-ruling').fill(ruling);
    await jp.screenshot({path:join(output,'specialist-court-judicial-decision.png'),fullPage:true});
    const [issued]=await Promise.all([
      jp.waitForResponse(r=>r.url().endsWith('/court/'+legal.id+'/decisions')&&r.request().method()==='POST'),
      modal.getByRole('button',{name:'Issue decision',exact:true}).click(),
    ]);
    assert.equal(issued.status(),201);
    await modal.waitFor({state:'hidden'});
    const after=await readCourt(prosecutor.context);
    assert.equal(after.status,legal.status,'Interim ruling preserves procedural state');
    assert.equal(after.decisions.length,1);
    assert.equal(after.decisions[0].decidedByUserId,fixture.judge);
    assert.equal(after.decisions[0].summary,ruling);
    await prosecutor.page.goto(courtDetail);
    await prosecutor.page.getByRole('button',{name:/^Decisions(?:\s|$)/}).click();
    await prosecutor.page.getByText(ruling,{exact:true}).waitFor();
    assert.equal(await prosecutor.page.getByRole('button',{name:'Issue decision',exact:true}).count(),0);
    await prosecutor.page.screenshot({path:join(output,'specialist-court-prosecutor-result.png'),fullPage:true});
    assert.equal((await judicial.context.request.get(base+'/api/events/'+fixture.foreign+'/court/'+legal.id)).status(),404);
    const printUrl=courtDetail+'/print';
    for(const actor of [judicial,prosecutor]){
      await actor.page.goto(printUrl);
      const sheet=actor.page.locator('.cyris-print-root');
      await sheet.getByRole('heading',{name:'Soudní spis / Judicial case file',exact:true}).waitFor();
      await sheet.getByText(ruling,{exact:true}).waitFor();
      await sheet.getByText(/SIMULACE \/ EXERCISE ONLY/).waitFor();
    }
    await jp.screenshot({path:join(output,'specialist-court-print.png'),fullPage:true});
    const unrelatedCourt=await login(fixture.requesterEmail);
    try {
      await unrelatedCourt.page.goto(printUrl);
      await unrelatedCourt.page.getByRole('alert').filter({hasText:/Tiskový náhled tohoto spisu není dostupný|Print preview for this case is not available/}).waitFor();
      assert.equal(await unrelatedCourt.page.locator('.cyris-print-root').count(),0);
      assert.equal(await unrelatedCourt.page.getByText(ruling,{exact:true}).count(),0);
    } finally {await unrelatedCourt.context.close();}
    await jp.goto(base+'/events/'+fixture.foreign+'/court/'+legal.id+'/print');
    await jp.getByRole('alert').filter({hasText:/Tiskový náhled tohoto spisu není dostupný|Print preview for this case is not available/}).waitFor();
    assert.equal(await jp.locator('.cyris-print-root').count(),0);
    assert.equal(await jp.getByText(ruling,{exact:true}).count(),0);

  } finally {await prosecutor.context.close();await judicial.context.close();}
  // Fixture-only notification browsing: use the real panel and send no mutations.
  {
    const noticeActor=await login(fixture.adminEmail);
    const noticePage=noticeActor.page;
    const matchesNotice=url=>url.origin===base&&url.pathname==='/api/notifications';
    const timestamp='2026-04-04T10:00:00Z';
    const scopedNotice={
      id:'00000000-0000-4000-8000-000000000091',userId:'00000000-0000-4000-8000-000000000092',
      eventId:fixture.event,type:'EXERCISE_INFO',severity:'ACTION',
      templateKey:'exercise.broadcast',templateParams:{title:'Říční štáb',description:'Doplňte přehled.'},
      createdAt:timestamp,readAt:null,dismissedAt:null,actionUrl:null,
    };
    const recentInfo={...scopedNotice,id:'00000000-0000-4000-8000-000000000093',severity:'INFO',
      templateParams:{title:'Běžná zpráva',description:'Pouze pro přehled.'}};
    let noticeMode='ready';
    const projectedNotices=route=>{
      assert.equal(route.request().method(),'GET');
      const scoped=new URL(route.request().url()).searchParams.get('eventId')===fixture.event;
      if(scoped&&noticeMode==='outage')return route.fulfill({status:503,json:{message:'Only synthetic notifications'}});
      if(scoped&&noticeMode==='denied')return route.fulfill({status:403,json:{message:'Only synthetic notifications'}});
      if(scoped&&noticeMode==='malformed')return route.fulfill({json:{unreadCount:0}});
      return route.fulfill({json:{unreadCount:scoped?2:0,newItems:scoped?[scopedNotice,recentInfo]:[],earlierItems:[]}});
    };
    try {
      await noticePage.route(matchesNotice,projectedNotices);
      await noticePage.setViewportSize({width:390,height:844});
      await noticePage.goto(base+'/events/'+fixture.event+'/overview');
      const trigger=noticePage.getByRole('button',{name:'Open notifications',exact:true});
      await trigger.click();
      const panel=noticePage.getByRole('dialog',{name:'NOTIFICATIONS',exact:true});
      const search=panel.getByRole('searchbox',{name:'Search notifications',exact:true});
      await panel.getByText('Říční štáb',{exact:true}).waitFor();
      await panel.getByRole('button',{name:'Important',exact:true}).click();
      await panel.getByText('Běžná zpráva',{exact:true}).waitFor({state:'hidden'});
      await search.fill('ricni  doplnte');
      await panel.getByText('Říční štáb',{exact:true}).waitFor();
      await search.fill('no matching fixture notification');
      await panel.getByRole('status').filter({hasText:'No matching notifications'}).waitFor();
      await panel.getByRole('button',{name:'Clear notification filters',exact:true}).click();
      await panel.getByText('Běžná zpráva',{exact:true}).waitFor();
      assert.equal(await search.inputValue(),'');
      assert.equal(await panel.getByRole('button',{name:'All',exact:true}).getAttribute('aria-pressed'),'true');
      assert.ok(await search.evaluate(el=>document.activeElement===el),'clearing filters restores focus to notification search');
      assert.ok(await panel.evaluate(el=>el.scrollWidth<=el.clientWidth+1),'mobile notification center fits without horizontal scrolling');
      const refreshNotices=panel.getByRole('button',{name:'Refresh',exact:true});
      const retryNotices=panel.getByRole('button',{name:'Retry request',exact:true});
      const staleNotices=panel.getByRole('alert').getByText(/Previous entries may be outdated/);
      const accessUnavailable=panel.getByRole('alert').filter({hasText:'Access to these notifications is unavailable.'});
      noticeMode='outage';
      await refreshNotices.click();
      await staleNotices.waitFor();
      await panel.getByText('Říční štáb',{exact:true}).waitFor();
      assert.equal(await panel.getByRole('button',{name:'Mark Read',exact:true}).first().isEnabled(),false);
      assert.equal(await panel.getByRole('button',{name:'Unread (2)',exact:true}).count(),0);
      noticeMode='denied';
      await retryNotices.press('Enter');
      await accessUnavailable.waitFor();
      assert.equal(await panel.getByText('Říční štáb',{exact:true}).count(),0);
      assert.equal(await trigger.locator('[aria-label="2"]').count(),0);
      noticeMode='malformed';
      const malformedResponse=noticePage.waitForResponse(r=>matchesNotice(new URL(r.url()))&&r.ok());
      await retryNotices.click();
      await malformedResponse;
      await accessUnavailable.waitFor();
      assert.equal(await panel.getByText('No notifications requiring attention',{exact:true}).count(),0);
      noticeMode='ready';
      await retryNotices.click();
      await panel.getByText('Říční štáb',{exact:true}).waitFor();
      await accessUnavailable.waitFor({state:'hidden'});
      await noticePage.screenshot({path:join(output,'notification-center-filter-mobile.png'),fullPage:true});
      await search.press('Escape');
      await panel.waitFor({state:'hidden'});
      assert.ok(await trigger.evaluate(el=>document.activeElement===el),'Escape restores focus to the notification trigger');
    } finally {
      await noticePage.unroute(matchesNotice,projectedNotices);
      await noticeActor.context.close();
    }
  }
  // Synthetic communications only: capture every write and never forward it.
  {
    const actor=await login(fixture.adminEmail);
    const comm=actor.page;
    const prefix=base+'/api/events/'+fixture.event+'/communications/';
    const matches=url=>url.href.startsWith(prefix);
    const idA='00000000-0000-4000-8000-000000000181';
    const idB='00000000-0000-4000-8000-000000000182';
    const linkA='00000000-0000-4000-8000-000000000183';
    const linkB='00000000-0000-4000-8000-000000000184';
    const timestamp='2026-01-01T12:00:00.000Z';
    const summaries=[idA,idB].map((threadId,i)=>({
      threadId,draftMessageId:null,subject:'Synthetic thread '+(i===0?'A':'B'),
      preview:'Synthetic browser fixture',status:'SENT',senderName:'Fixture sender',
      recipientSummary:['Fixture recipient'],messageCount:1,unread:false,archived:false,lastMessageAt:timestamp,
    }));
    const detail=id=>{
      const row=summaries.find(t=>t.threadId===id);
      assert.ok(row);
      return {threadId:id,subject:row.subject,archived:false,messages:[{
        id,threadId:id,status:'SENT',senderUserId:id,senderName:'Fixture sender',
        subject:row.subject,body:'Synthetic read-only message',recipients:[],links:[],
        sentAt:timestamp,createdAt:timestamp,updatedAt:timestamp,
      }]};
    };
    let releaseB, arrivedB;
    const bGate=new Promise(resolve=>{releaseB=resolve;});
    const bStarted=new Promise(resolve=>{arrivedB=resolve;});
    let delayB=true, failB=false;
    const writes=[];
    const route=async requestRoute=>{
      const request=requestRoute.request();
      const path=new URL(request.url()).pathname.split('/communications/')[1];
      if(request.method()==='POST'&&path.endsWith('/reply')){
        writes.push({path,body:request.postDataJSON()});
        return requestRoute.fulfill({json:detail(path.split('/')[1])});
      }
      if(request.method()!=='GET')return requestRoute.fulfill({status:403,json:{message:'Unexpected synthetic write'}});
      if(path==='directory')return requestRoute.fulfill({json:{
        users:[],units:[],attachableResources:[linkA,linkB].map((id,i)=>({
          id,resourceType:'CASE',label:'Fixture link '+(i===0?'A':'B'),href:'/events/'+fixture.event+'/cases/'+id,
        })),canSendOutboundEmail:false,smtpAvailable:false,smtpMode:'disabled',
      }});
      if(path==='threads')return requestRoute.fulfill({json:{items:summaries,unreadCount:0,
        folderCounts:{inbox:2,unread:0,sent:2,drafts:0,archived:0},page:1,limit:20,total:2,hasMore:false}});
      if(path==='threads/'+idA)return requestRoute.fulfill({json:detail(idA)});
      if(path==='threads/'+idB){
        if(delayB){arrivedB();await bGate;}
        if(failB)return requestRoute.fulfill({status:503,json:{message:'Synthetic thread read unavailable'}});
        return requestRoute.fulfill({json:detail(idB)});
      }
      return requestRoute.fulfill({status:404,json:{message:'Unknown synthetic route'}});
    };
    await comm.route(matches,route);
    try {
      await comm.waitForURL(/\/admin(?:\/|$)/);
      await comm.goto(base+'/events/'+fixture.event+'/communications');
      const a=comm.getByRole('button',{name:/Synthetic thread A/});
      const b=comm.getByRole('button',{name:/Synthetic thread B/});
      const reply=comm.getByPlaceholder('Write a reply…',{exact:true});
      const send=comm.getByRole('button',{name:'Send reply',exact:true});
      const links=comm.locator('select:has(option[value="'+linkA+'"])');
      await a.click();
      await reply.fill('Private draft for A only');
      await links.selectOption(linkA);
      await b.click();
      await bStarted;
      await reply.waitFor({state:'hidden'});
      assert.equal(await send.count(),0,'old reply controls must disappear while new thread is loading');
      assert.equal(writes.length,0);
      delayB=false;releaseB();
      await comm.getByRole('heading',{name:'Synthetic thread B',exact:true}).waitFor();
      assert.equal(await reply.inputValue(),'','A draft must not appear in B');
      await reply.fill('Reply to B only');
      await links.selectOption(linkB);
      const response=comm.waitForResponse(r=>r.url()===prefix+'threads/'+idB+'/reply'&&r.request().method()==='POST');
      await send.click();
      assert.equal((await response).status(),200);
      assert.deepEqual(writes,[{path:'threads/'+idB+'/reply',body:{body:'Reply to B only',linkedResourceIds:[linkB]}}]);
      await a.click();
      await comm.getByRole('heading',{name:'Synthetic thread A',exact:true}).waitFor();
      assert.equal(await reply.inputValue(),'Private draft for A only');
      await comm.getByText('Fixture link A',{exact:true}).waitFor();
      failB=true;
      const failure=comm.waitForResponse(r=>r.url()===prefix+'threads/'+idB&&r.status()===503);
      await b.click();await failure;
      await reply.waitFor({state:'hidden'});
      assert.equal(await send.count(),0,'failed B read must not expose A reply actions');
      assert.equal(writes.length,1,'no additional synthetic write');
      console.log('Communications reply target/body/links isolation verified; no real messages sent.');
    } finally {
      releaseB();
      await comm.unroute(matches,route);
      await actor.context.close();
    }
  }
  assert.deepEqual(errors,[],'Unexpected browser JavaScript errors');
  console.log('Real-browser admin, participant and canonical specialist workflow smoke passed.');
}finally{await browser.close();}
