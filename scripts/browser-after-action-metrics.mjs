import assert from 'node:assert/strict';

export async function checkAfterActionMetrics(browser, base) {
  const event = 'ad577a03-3fe0-47ac-9276-3af97f662f61';
  const user = 'ad577a03-3fe0-47ac-9276-3af97f662f62';
  const now = new Date().toISOString();
  const operation = { id: event, name: 'Isolated metrics fixture', status: 'ACTIVE', startsAt: now, endsAt: null, timezone: 'Europe/Prague' };
  const path = '/events/' + event + '/evaluation/after-action';
  const baseline = { eventId: event, status: 'PUBLISHED', generatedAt: now, objectivesCount: 0, objectives: [], recentObservations: [] };
  const recordId = 'ad577a03-3fe0-47ac-9276-3af97f662f63';
  const recordPath = '/events/' + event + '/evidence/' + recordId;
  const observation = {
    id:'obs-fixture', observedAt:now, score:0, observationType:'PERFORMANCE',
    targetUnitName:'Regionální koordinační tým technické podpory a evidenčních podkladů',
    note:'Dlouhé pozorování z průběhu cvičení popisuje přechod mezi pracovišti, proškolení a způsob zápisu poznámek.',
    relatedResourceId:recordId, relatedResourceType:'evidence', relatedResourceIdentifier:'EV-041', relatedResourceTitle:'Předávací protokol',
  };
  const counts = { recentObservations:[observation, {...observation, id:'legacy-fixture', note:'Starší pozorování.', score:null, relatedResourceId:null, relatedResourceIdentifier:'EV-019', relatedResourceTitle:'Starší podklad'}], taskCompletion: { completed: 3, eligible: 4, cancelled: 2 }, observationsCount: 3, scoresRecorded: 1, unitSummaries: [{ unitId: 'fixture-team', unitName: 'Testovací družstvo', observationsCount: 2, scoresRecorded: 1, averageScore: 0 }] };
  const context = await browser.newContext({ serviceWorkers: 'block', locale: 'cs-CZ', viewport: { width: 320, height: 844 } });
  try {
    await context.addCookies([{ name: 'cyris_session', value: 'fixture-only', url: base }]);
    const page = await context.newPage();
    page.setDefaultTimeout(12000);
    const errors = [];
    let mode = 'filled';
    page.on('pageerror', err => errors.push(err.message));
    await page.route(base + '/api/**', route => {
      const url = new URL(route.request().url());
      if (route.request().method() !== 'GET') {
        errors.push('Unexpected request in the synthetic metrics fixture');
        return route.abort();
      }
      if (url.pathname === '/api/auth/me') return route.fulfill({ json: { user: { id: user, email: 'isolated@example.invalid', displayName: 'Fixture evaluator' }, memberships: [{ eventId: event, status: 'ACTIVE', permissions: ['evaluation.read'], roleNames: [], unitIds: [] }], platformPermissions: [] } });
      if (url.pathname === '/api/events') return route.fulfill({ json: [operation] });
      if (url.pathname === '/api/preferences/me') return route.fulfill({ json: { locale: 'cs', timezone: 'Europe/Prague' } });
      if (url.pathname === '/api' + path) {
        const metrics = mode === 'empty'
          ? { taskCompletion: { completed: 0, eligible: 0, cancelled: 2 }, observationsCount: 0, scoresRecorded: 0, unitSummaries: [] }
          : mode === 'hidden' ? { ...counts, taskCompletion: null, observationsCount: 4, scoresRecorded: 0, unitSummaries: [] } : counts;
        return route.fulfill({ json: { ...baseline, ...metrics } });
      }
      if (url.pathname.endsWith('/operational-holds/current')) return route.fulfill({ json: { eventId: event, generatedAt: now, holds: [] } });
      return route.fulfill({ status: 404, json: { message: 'Not mocked' } });
    });
    await page.goto(base + path, { timeout: 55000, waitUntil: 'domcontentloaded' });
    const main = page.locator('#workspace-main');
    const tasks = main.getByRole('region', { name: 'Plnění operačních úkolů', exact: true });
    const scoring = main.getByRole('region', { name: 'Pokrytí bodovým hodnocením', exact: true });
    const refresh = main.getByRole('button', { name: 'Obnovit', exact: true });
    await tasks.getByText(/^3 \/ 4$/).waitFor();
    await tasks.getByText(/^75\s*%$/).waitFor();
    await scoring.getByText(/^33,3\s*%$/).waitFor();
    await scoring.getByRole('rowheader', { name: 'Bez týmu', exact: true }).waitFor();
    const [a,b] = await Promise.all([tasks.boundingBox(), scoring.boundingBox()]);
    assert(a && b && a.y < b.y && a.x >= 0 && b.x + b.width <= 320, 'Mobile metrics stack without clipping');
    const table = scoring.getByRole('table');
    assert(await table.evaluate(el => el.scrollWidth <= el.clientWidth + 1), 'Mobile metrics stay inside the table');
    for (const name of ['Zaznamenáno', 'Bodováno']) {
      const header = scoring.getByRole('columnheader', { name, exact: true });
      const lines = await header.evaluate(el => {
        const range = document.createRange();
        range.selectNodeContents(el);
        return new Set([...range.getClientRects()].map(rect => rect.top)).size;
      });
      assert.equal(lines, 1, 'Keep ' + name + ' on one line on the Czech 320px layout');
    }
    const note = main.getByText(observation.note,{exact:true});
    await note.waitFor();
    const [reportColumn,paragraph] = await Promise.all([tasks.boundingBox(),note.boundingBox()]);
    assert(reportColumn && paragraph && paragraph.width >= reportColumn.width * .70 && paragraph.x + paragraph.width <= 320,
      'Mobile observation text uses the reading column: ' + JSON.stringify({reportColumn,paragraph}));
    await main.getByText('Body: 0',{exact:true}).waitFor();
    const record = main.getByRole('link',{name:'EV-041 · Předávací protokol',exact:true});
    await record.waitFor();
    assert.equal(await record.getAttribute('href'),recordPath);
    await main.getByText(/EV-019.*Starší podklad/).waitFor();
    assert.equal(await main.getByRole('link',{name:/EV-019/}).count(),0);
    await record.click();
    await page.waitForURL(base+recordPath);
    await page.goBack();
    await record.waitFor();
    await page.setViewportSize({ width: 1440, height: 900 });
    const [left,right] = await Promise.all([tasks.boundingBox(), scoring.boundingBox()]);
    assert(left && right && left.x < right.x && Math.abs(left.y - right.y) <= 1, 'Desktop metrics sit side by side');
    await page.emulateMedia({ media: 'print' });
    const printed = page.locator('.cyris-print-root');
    await printed.getByText(/^75\s*%$/).waitFor();
    await printed.getByText(observation.note,{exact:true}).waitFor();
    await printed.getByText(/EV-041.*Předávací protokol/).waitFor();
    assert.equal(await printed.getByRole('link',{name:/EV-041/}).count(),0);
    await printed.getByText(/^33,3\s*%$/).waitFor();
    await page.emulateMedia({ media: 'screen' });
    mode = 'empty';
    await refresh.click();
    await tasks.getByText(/Nejsou žádné úkoly/).waitFor();
    await scoring.getByText(/Zatím není z čeho/).waitFor();
    assert.equal(await main.getByText(/^0\s*%$/).count(), 0, 'No denominator must not imply 0%');
    mode = 'hidden';
    await refresh.click();
    await scoring.getByText(/^0\s*%$/).waitFor();
    assert.equal(await tasks.count(), 0, 'Unavailable task statistics must not render as zero');
    assert.deepEqual(errors, []);
    console.log('After-action metrics browser check passed: real ratios, unavailable vs empty vs zero, mobile, desktop and print with readable long observations.');
  } finally { await context.close(); }
}
