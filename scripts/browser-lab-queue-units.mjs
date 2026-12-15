import assert from 'node:assert/strict';

export async function checkLabQueueUnits(browser, base, width = 390) {
  const event = 'ad577a03-3fe0-47ac-9276-3af97f662f31';
  const user = 'ad577a03-3fe0-47ac-9276-3af97f662f32';
  const now = '2026-12-10T12:00:00Z';
  const units = [{id:'unit-a', name:'Pracoviště A'}, {id:'unit-b', name:'Pracoviště B'}];
  const create = (i, title, unit, analyst) => ({
    eventId: event, id: 'analysis-' + i, analysisNumber: 'LAB-00' + i,
    analysisType: title, assignedUnitId: unit, assignedToUserId: analyst, requestedByUserId: user,
    status: 'REQUESTED', createdAt: now,
  });
  const fixtures = [
    create(1, 'Rozbor pracoviště A', 'unit-a', null),
    create(2, 'Rozbor pracoviště B', 'unit-b', user),
    create(3, 'Rozbor bez pracoviště', null, null),
  ];
  const ctx = await browser.newContext({serviceWorkers:'block',locale:'cs-CZ',viewport:{width,height:844}});
  const writes = [];
  try {
    await ctx.addCookies([{name:'cyris_session',value:'synthetic-lab-queue',url:base}]);
    await ctx.route(base+'/api/**', route => {
      const path = new URL(route.request().url()).pathname;
      if (route.request().method() !== 'GET') {
        writes.push(path);
        return route.abort();
      }
      if (path === '/api/auth/me') return route.fulfill({json:{
        user:{id:user,email:'lab@example.invalid',displayName:'Technik'},
        memberships:[{eventId:event,status:'ACTIVE',permissions:['lab.read'],roleNames:[],unitIds:['unit-b']}],
        platformPermissions:[],
      }});
      if (path === '/api/events') return route.fulfill({json:[{id:event,name:'Syntetická operace',status:'ACTIVE',startsAt:now}]});
      if (path === '/api/preferences/me') return route.fulfill({json:{locale:'cs',timezone:'Europe/Prague'}});
      if (path === '/api/events/'+event+'/lab') return route.fulfill({json:fixtures});
      if (path === '/api/events/'+event+'/lab/units') return route.fulfill({json:units});
      return route.fulfill({status:404,json:{message:'Not mocked'}});
    });
    const page = await ctx.newPage();
    page.setDefaultTimeout(12000);
    await page.goto(base+'/events/'+event+'/lab',{timeout:55000,waitUntil:'domcontentloaded'});
    const [a,b,none] = fixtures.map(f => page.getByText(f.analysisType,{exact:true}));
    await none.waitFor();
    const byUnit = page.getByRole('button',{name:'Podle pracoviště (2)',exact:true});
    await byUnit.focus();
    await byUnit.press('Enter');
    await a.waitFor();
    await b.waitFor();
    await none.waitFor({state:'hidden'});
    const picker = page.getByRole('combobox',{name:'Laboratorní pracoviště'});
    await picker.selectOption('unit-b');
    await a.waitFor({state:'hidden'});
    await b.waitFor();
    assert.equal(await none.count(),0);
    await picker.selectOption('');
    await a.waitFor();
    await b.waitFor();
    assert.equal(await none.count(),0);
    await page.getByRole('button',{name:'Bez technika (2)',exact:true}).click();
    await a.waitFor();
    await none.waitFor();
    await b.waitFor({state:'hidden'});
    assert.deepEqual(writes,[]);
    console.log('Lab queue: grouping by laboratory unit excludes unassigned units and is independent of analyst assignment.');
  } finally {
    await ctx.close();
  }
}
