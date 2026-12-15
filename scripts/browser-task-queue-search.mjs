import assert from 'node:assert/strict';

export async function checkTaskQueueSearch(browser, base, paginationWidth = 390) {
  const event = 'ad577a03-3fe0-47ac-9276-3af97f662f71';
  const user = 'ad577a03-3fe0-47ac-9276-3af97f662f72';
  const now = new Date().toISOString();
  const operation = { id: event, name: 'Isolated task fixture', status: 'ACTIVE', startsAt: now, endsAt: null, timezone: 'Europe/Prague' };
  const path = '/events/' + event + '/tasks';
  const task = { id: 'ad577a03-3fe0-47ac-9276-3af97f662f73', eventId: event, taskNumber: 'TASK-018', title: 'Převzít záznam', sourceIdentifier: 'CAS-042', assignedUnitName: 'Łódź', status: 'OPEN', priority: 'HIGH', dueAt:'2026-01-01T10:00:00Z', createdAt: now, updatedAt: now };
  const other = { ...task, id: 'ad577a03-3fe0-47ac-9276-3af97f662f74', taskNumber: 'TASK-019', title: 'Doplnit záznam', assignedUnitName: 'Tým Pražský', status: 'COMPLETED', priority: 'NORMAL' };
  const cancelled = {...other,id:'ad577a03-3fe0-47ac-9276-3af97f662f76',taskNumber:'TASK-020',title:'Zrušený záznam',status:'CANCELLED'};
  const future = {...task,id:'ad577a03-3fe0-47ac-9276-3af97f662f77',taskNumber:'TASK-021',title:'Plánovaný záznam',dueAt:'2099-12-31T12:00:00Z'};
  const foreign = { ...task, id: 'ad577a03-3fe0-47ac-9276-3af97f662f75', eventId: user, taskNumber: 'TASK-018', title: 'Jiná operace' };
  const context = await browser.newContext({ serviceWorkers: 'block', locale: 'cs-CZ', viewport: { width: 390, height: 844 } });
  try {
    await context.addCookies([{ name: 'cyris_session', value: 'fixture-only', url: base }]);
    const page = await context.newPage();
    page.setDefaultTimeout(12000);
    const errors = [];
    let listReads = 0;
    let listItems = [task, other, cancelled, future, foreign];
    const pageFixtures = Array.from({length: 102}, (_, index) => ({
      ...task, id: 'ad577a03-3fe0-47ac-9276-3af97f661'+String(index).padStart(4,'0'),
      taskNumber: 'TASK-P'+String(index+1).padStart(3,'0'), title: 'Stránkování '+(index+1),
    }));
    page.on('pageerror', err => errors.push(err.message));
    await page.route(base + '/api/**', route => {
      const url = new URL(route.request().url());
      if (route.request().method() !== 'GET') {
        errors.push('Unexpected request in the synthetic task fixture');
        return route.abort();
      }
      if (url.pathname === '/api/auth/me') return route.fulfill({ json: { user: { id: user, email: 'isolated@example.invalid', displayName: 'Fixture participant' }, memberships: [{ eventId: event, status: 'ACTIVE', permissions: ['task.read'], roleNames: [], unitIds: [] }], platformPermissions: [] } });
      if (url.pathname === '/api/events') return route.fulfill({ json: [operation] });
      if (url.pathname === '/api/preferences/me') return route.fulfill({ json: { locale: 'cs', timezone: 'Europe/Prague' } });
      if (url.pathname === '/api' + path) { ++listReads; return route.fulfill({ json: listItems }); }
      if (url.pathname === '/api' + path + '/' + task.id) return route.fulfill({ json: { ...task, availableActions: [] } });
      if (url.pathname.endsWith('/operational-holds/current')) return route.fulfill({ json: { eventId: event, generatedAt: now, holds: [] } });
      if (url.pathname.endsWith('/units') || url.pathname.endsWith('/memberships')) return route.fulfill({ json: [] });
      return route.fulfill({ status: 404, json: { message: 'Not mocked' } });
    });
    await page.goto(base + path + '?q=task-018+prevzit+lodz&priority=HIGH', { timeout: 55000, waitUntil: 'domcontentloaded' });
    const main = page.locator('#workspace-main');
    const match = main.getByRole('link', { name: task.title, exact: true });
    const nonMatch = main.getByRole('link', { name: other.title, exact: true });
    const search = main.getByRole('searchbox');
    const priority = main.getByRole('combobox');
    const empty = main.getByText('Žádný úkol neodpovídá filtrům', { exact: true });
    await match.waitFor();
    assert.equal(await nonMatch.count(), 0);
    const detail = new URL(await match.getAttribute('href'), base);
    assert.equal(detail.pathname, path + '/' + task.id);
    assert.equal(detail.searchParams.get('q'), 'task-018 prevzit lodz');
    assert.equal(detail.searchParams.get('priority'), 'HIGH');
    for (const width of [320, 390]) {
      await page.setViewportSize({ width, height: 844 });
      const results = main.getByRole('list', { name: 'Úkoly', exact: true });
      const row = results.getByRole('listitem');
      assert.equal(await row.count(), 1);
      assert(await row.getByText('Łódź', { exact: true }).isVisible());
      assert(await row.getByText('Otevřeno', { exact: true }).isVisible());
      assert(await row.getByText('Vysoká', { exact: true }).isVisible());
      assert.equal(await main.getByRole('table').count(), 0);
      assert(await results.evaluate(el => el.scrollWidth <= el.clientWidth + 1));
      await match.focus();
      assert(await match.evaluate(el => el === document.activeElement));
    }
    await page.setViewportSize({ width: 1440, height: 900 });
    const grid = main.getByRole('table');
    assert(await grid.isVisible());
    assert(await grid.getByText('Łódź', { exact: true }).isVisible());
    await grid.getByText('Po termínu',{exact:true}).waitFor();
    assert.equal(await main.getByRole('list', { name: 'Úkoly', exact: true }).count(), 0);
    await page.setViewportSize({ width: 390, height: 844 });
    const settledReads = listReads;
    await search.fill('cas-042   prevzit');
    await page.waitForURL(url => url.searchParams.get('q') === 'cas-042   prevzit');
    assert(await match.isVisible());
    await priority.selectOption('NORMAL');
    await empty.waitFor();
    await main.getByRole('button', { name: 'Vymazat filtry', exact: true }).click();
    await nonMatch.waitFor();
    await page.waitForURL(url => !url.searchParams.has('q') && !url.searchParams.has('priority'));
    assert.equal(await priority.inputValue(), '');
    assert.equal(await search.inputValue(), '');
    assert(await search.evaluate(el => el === document.activeElement));
    assert.equal(await main.getByText(foreign.title, { exact: true }).count(), 0);
    assert.equal(listReads, settledReads, 'Local filters should reuse scoped task data');
    const overdue=main.getByRole('button',{name:'Jen po termínu',exact:true});
    await overdue.press('Enter');
    await page.waitForURL(u=>u.searchParams.get('deadline')==='overdue');
    await main.getByRole('list',{name:'Úkoly',exact:true}).getByText('Po termínu',{exact:true}).waitFor();
    assert.equal(await nonMatch.count(),0);
    assert.equal(await main.getByRole('link',{name:cancelled.title,exact:true}).count(),0);
    assert.equal(await main.getByRole('link',{name:future.title,exact:true}).count(),0);
    assert.equal(await overdue.getAttribute('aria-pressed'),'true');
    assert.equal(listReads,settledReads,'Deadline filtering does not refetch the queue');
    await page.goto(base + path + '?tab=OPEN&q=task-018&priority=HIGH&deadline=overdue', { waitUntil: 'domcontentloaded' });
    await match.click();
    await main.getByRole('heading', { name: task.title, exact: true }).waitFor();
    const back = main.getByRole('link', { name: 'Úkoly', exact: true });
    await back.click();
    await match.waitFor();
    assert.equal(await search.inputValue(), 'task-018');
    assert.equal(await priority.inputValue(), 'HIGH');
    assert.equal(new URL(page.url()).searchParams.get('tab'), 'OPEN');
    assert.equal(new URL(page.url()).searchParams.get('deadline'), 'overdue');
    assert.equal(await nonMatch.count(), 0);
    await main.getByRole('button', {name:'Vymazat filtry', exact:true}).click();
    await page.waitForURL(u=>!u.searchParams.has('deadline'));
    await search.fill('strankovani');
    await page.setViewportSize({width:paginationWidth,height:900});
    const refresh = page.getByRole('button', {name:'Obnovit', exact:true});
    const paging = main.getByRole('navigation', {name:'Stránkování úkolů'});
    listItems = pageFixtures;
    await refresh.click();
    await paging.getByText('1 / 3',{exact:true}).waitFor();
    const next = paging.getByRole('button',{name:'Další',exact:true});
    const previous = paging.getByRole('button',{name:'Předchozí',exact:true});
    await next.click();
    await paging.getByText('2 / 3',{exact:true}).waitFor();
    await next.click();
    await paging.getByText('3 / 3',{exact:true}).waitFor();
    listItems = pageFixtures.slice(0,52);
    await refresh.click();
    await paging.getByText('2 / 2',{exact:true}).waitFor();
    await previous.click();
    await paging.getByText('1 / 2',{exact:true}).waitFor();
    assert.equal(await search.inputValue(),'strankovani');
    await next.click();
    await paging.getByText('2 / 2',{exact:true}).waitFor();
    listItems = pageFixtures;
    await refresh.click();
    await paging.getByText('2 / 3',{exact:true}).waitFor();
    await next.click();
    await paging.getByText('3 / 3',{exact:true}).waitFor();
    listItems = pageFixtures.slice(0,52);
    await refresh.click();
    await paging.getByText('2 / 2',{exact:true}).waitFor();
    listItems = pageFixtures;
    await refresh.click();
    await paging.getByText('2 / 3',{exact:true}).waitFor();
    assert.deepEqual(errors, []);
    console.log('Task queue pagination: previous moves once from the displayed page after shrink; regrowth does not resurrect the vanished page.');
    console.log('Task queue browser check passed: combined readable IDs, accent folding, filters, reset focus and event boundary.');
  } finally { await context.close(); }
}
