import assert from 'node:assert/strict';

export async function checkLegalCorpusStatus(browser, base) {
  const user = '0edc0b10-2a56-45a1-8678-7d93c1e3be32';
  const now = new Date().toISOString();
  const context = await browser.newContext({serviceWorkers:'block',locale:'cs-CZ',viewport:{width:390,height:844}});
  let mode = 'failed';
  let reads = 0;
  let writes = 0;
  try {
    await context.addCookies([{name:'cyris_session', value:'fixture-only', url:base}]);
    const page = await context.newPage();
    page.setDefaultTimeout(15000);
    await context.route(base + '/api/**', route => {
      const path = new URL(route.request().url()).pathname;
      if (route.request().method() !== 'GET') {
        writes++;
        return route.abort();
      }
      if (path === '/api/auth/me') return route.fulfill({json:{user:{id:user,email:'isolated@example.invalid',displayName:'Fixture operator'},memberships:[],platformPermissions:['platform.manage']}});
      if (path === '/api/events' || path === '/api/admin/integrations/ai') return route.fulfill({json:[]});
      if (path === '/api/preferences/me') return route.fulfill({json:{locale:'cs',timezone:'Europe/Prague'}});
      if (path === '/api/notifications') return route.fulfill({json:{unreadCount:0,newItems:[],earlierItems:[]}});
      if (path !== '/api/admin/legal-corpus') return route.fulfill({status:404,json:{message:'Endpoint intentionally not mocked'}});
      reads++;
      if (mode === 'stale') return route.fulfill({status:503,json:{message:'Synthetic temporary failure'}});
      if (mode === 'denied') return route.fulfill({status:403,json:{message:'Synthetic denied status'}});
      const hasSnapshot = mode === 'active';
      return route.fulfill({json:{
        checkedAt:now, snapshot:hasSnapshot?{activatedAt:now,acts:11,provisions:122,versions:11,scopeDate:'2026-12-01'}:null,
        sync:{paused:!hasSnapshot,active:false,lastAttemptAt:now,lastSuccessAt:hasSnapshot?now:null,hasError:true},
        index:{status:'UNAVAILABLE',inSync:false,lastSyncAt:null},
        job:{status:'PARTIAL_FAILED',totalActs:11,completedActs:1,stagedProvisions:39,updatedAt:now,hasError:true,scopeDate:'2026-12-02',
          failure:{act:'Ukázkový předpis',code:'SOURCE_UNAVAILABLE',reference:'fixture-import-1'}},
        catalog:{state:'SOURCE_UNAVAILABLE',supportedActs:null,rawRecords:null},
      }});
    });
    await page.goto(base+'/admin/settings/integrations/legal',{timeout:55000,waitUntil:'domcontentloaded'});
    const panel = page.getByRole('region',{name:'Česká legislativa',exact:true});
    const refresh = panel.getByRole('button',{name:'Obnovit stav',exact:true});
    await panel.getByText('Bez dat',{exact:true}).waitFor();
    await panel.getByText(/Připravená ustanovení: 39/).waitFor();
    await panel.getByText(/počk[aá] na obnovení synchronizace/).waitFor();
    assert.equal(await panel.getByText(/automatický import bude opakován/).count(),0);
    await panel.getByText('fixture-import-1',{exact:true}).waitFor();
    const resume=panel.getByRole('button',{name:'Povolit synchronizaci',exact:true});
    assert(await resume.isEnabled());
    mode = 'stale';
    await refresh.click();
    await panel.getByRole('alert').getByText(/Údaje mohou být zastaralé/).waitFor();
    assert(await resume.isDisabled());
    await panel.getByText('fixture-import-1',{exact:true}).waitFor();
    mode = 'denied';
    await refresh.click();
    await panel.getByRole('alert').getByText('Stav korpusu není dostupný.',{exact:true}).waitFor();
    assert.equal(await panel.getByText('fixture-import-1',{exact:true}).count(),0);
    assert.equal(await resume.count(),0);
    assert.equal(await panel.getByText(/Připravená ustanovení/).count(),0);
    mode = 'active';
    await refresh.click();
    await panel.getByText('PostgreSQL',{exact:true}).waitFor();
    await panel.getByText('122',{exact:true}).waitFor();
    await panel.getByText(/Připravená ustanovení: 39/).waitFor();
    assert.equal(await panel.getByRole('alert').count(),0);
    assert(await panel.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
    assert(reads >= 4);
    assert.equal(writes,0,'The check must not queue or control any import');
    console.log('Legal corpus admin passed: staged vs active, paused retry copy, stale and denied states, 390px, read-only.');
  } finally {await context.close();}
}
