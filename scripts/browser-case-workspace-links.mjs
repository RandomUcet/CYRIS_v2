import assert from 'node:assert/strict';

export async function checkCaseWorkspaceLinks(browser, base) {
  const event = '0edc0b10-2a56-45a1-8678-7d93c1e3be31';
  const user = '0edc0b10-2a56-45a1-8678-7d93c1e3be32';
  const source = {id: 'case-001', type: 'case', title: 'Prověření skladu', identifier: 'SP-001'};
  const target = {id: 'evidence-001', type: 'evidence', title: 'Předávací záznam', identifier: 'EV-001'};
  const root = '/events/' + event;
  const casePath = root + '/cases/' + source.id;
  const evidencePath = root + '/evidence/' + target.id;
  const listFilters = 'q=skladu&status=OPEN&priority=HIGH';
  const caseLocation = casePath + '?' + listFilters + '&from=case-list';
  const evidenceLocation = evidencePath + '?' + listFilters + '&from=case-list&sourceCase=' + source.id;
  const date = '2026-12-10T12:15:00Z';
  const edge = {
    id: 'stored-relationship', sourceResourceId: source.id, targetResourceId: target.id,
    source, target, relationshipType: 'ATTACHED_TO',
  };
  const ctx = await browser.newContext({serviceWorkers: 'block', locale: 'cs-CZ', viewport: {width: 390, height: 844}});
  const writes = [];
  let graph = [edge];
  let wordingMode = 'outage';
  const citation = {sourceId:'0edc0b10-2a56-45a1-8678-7d93c1e3be34',
    origin:'EXERCISE_CURATED_OVERRIDE',snapshotId:null,act:'998/2020',provision:'§ 3',
    heading:'Citovaný ukázkový odstavec',effectiveFrom:'2020-01-01',effectiveTo:null,
    sourceUrl:'https://e-sbirka.gov.cz/synthetic-fixture',sha256:'a'.repeat(64)};
  const exact = {...citation,id:citation.sourceId,eventId:event,
    text:'Původní ukázkové znění pro tuto poznámku. Nejde o skutečný předpis.'};
  const different = {...exact,id:'0edc0b10-2a56-45a1-8678-7d93c1e3be35',sha256:'b'.repeat(64),
    text:'Jiné ukázkové znění stejného paragrafu.'};
  const note = {id:'0edc0b10-2a56-45a1-8678-7d93c1e3be33',eventId:event,
    targetType:'INVESTIGATION_CASE',targetId:source.id,title:'Podmínky předání',
    authorName:'Zkušební autor',asOf:'2026-12-10',body:'Poznámka k ukázkovému případu.',citations:[citation]};
  const notesReads = [];
  try {
    await ctx.addCookies([{name: 'cyris_session', value: 'synthetic-case-relationships', url: base}]);
    await ctx.route(base + '/api/**', route => {
      const {pathname: path, searchParams} = new URL(route.request().url());
      if (route.request().method() !== 'GET') {
        writes.push(path);
        return route.abort();
      }
      if (path === '/api/auth/me') return route.fulfill({json: {
        user: {id: user, email: 'investigator@example.invalid', displayName: 'Vyšetřovatel'},
        memberships: [{eventId: event, status: 'ACTIVE', permissions: ['case.read','evidence.read'], roleNames: [], unitIds: []}],
        platformPermissions: [],
      }});
      if (path === '/api/events') return route.fulfill({json: [{id: event, name: 'Ukázková operace', status: 'ACTIVE', startsAt: date}]});
      if (path === '/api/preferences/me') return route.fulfill({json: {locale: 'cs', timezone: 'Europe/Prague'}});
      if (path === '/api' + casePath + '/workspace') return route.fulfill({json: {
        case: {id: source.id, caseNumber: source.identifier, title: source.title,
          status: 'OPEN', priority: 'MEDIUM', createdAt: date, openedAt: date},
        relationshipGraph: graph,
        related: {evidence: [{id: target.id, evidenceNumber: target.identifier, title: target.title, status: "SECURED", evidenceType: "DIGITAL"}]},
        allowedTransitions: [],
      }});
      if (path === '/api' + evidencePath) return route.fulfill({json: {
        id: target.id, title: target.title, evidenceNumber: target.identifier,
        status: 'SECURED', evidenceType: 'DIGITAL', createdAt: date,
        case: {id:source.id,caseNumber:source.identifier,title:source.title,status:'OPEN'},
      }});
      if (path === '/api' + root + '/legal-library/catalog/act-provisions') {
        assert.equal(searchParams.get('act'),citation.act);
        assert.equal(searchParams.get('asOf'),note.asOf);
        assert.equal(searchParams.get('q'),citation.provision);
        if (wordingMode === 'outage' || wordingMode === 'denied') return route.fulfill({status:wordingMode === 'outage' ? 503 : 403,json:{message:'Only isolated fixture data'}});
        return route.fulfill({json:{act:citation.act,asOf:note.asOf,
          provisions:wordingMode === 'different' ? [{...different,id:exact.id},{...exact,eventId:user}] : [different,exact]}});
      }
      if (path === '/api' + root + '/legal-library/notes') {
        notesReads.push([searchParams.get('targetType'),searchParams.get('targetId')]);
        return route.fulfill({json:[note]});
      }
      return route.fulfill({status: 404, json: {message: 'Not mocked'}});
    });
    const page = await ctx.newPage();
    page.setDefaultTimeout(12000);
    await page.goto(base + caseLocation, {timeout: 55000, waitUntil: 'domcontentloaded'});
    const tab = page.getByRole('button', {name: /Vztahy a souvislosti/});
    await tab.click();
    const list = page.getByRole('list', {name: 'Tabulka vazeb'});
    const link = list.getByRole('link', {name: /EV-001.*Předávací záznam/});
    await link.waitFor();
    await list.getByText('Připojeno k', {exact: false}).waitFor();
    assert.equal(await page.getByRole('combobox', {name: 'Typ vazby'}).locator('option[value="ATTACHED_TO"]').textContent(), 'Připojeno k');
    await link.focus();
    await link.press('Enter');
    await page.waitForURL(base + evidenceLocation);
    await page.getByRole('heading', {name: target.title, exact: true}).first().waitFor();

    const back = page.getByRole('link', {name:'Open Case',exact:true});
    await back.press('Enter');
    await page.waitForURL(base + caseLocation);
    assert.equal(await page.getByRole('link',{name:'Zpět na případy',exact:true}).getAttribute('href'), root + '/cases?' + listFilters);
    await page.getByText('Připojené právní poznámky',{exact:true}).press('Enter');
    await page.locator('summary').filter({hasText:note.title}).press('Enter');
    await page.getByText(note.body,{exact:true}).waitFor();
    assert.ok(notesReads.length > 0);
    assert.ok(notesReads.every(([type,id]) => type === note.targetType && id === source.id));
    console.log('Investigator opened the attached evidence, returned to the case, and read its legal note without losing the original case list filters.');

    const quote = page.getByRole('link',{name:/Citované znění v CYRIS/});
    const quoteHref = await quote.getAttribute('href');
    assert(quoteHref.startsWith(root+'/legal-library/citation?'));
    assert(!quoteHref.includes(source.id) && !quoteHref.includes(note.id));
    await quote.press('Enter');
    const retryWording = page.getByRole('button',{name:'Zkusit načíst znění znovu',exact:true});
    await retryWording.waitFor();
    assert.equal(await page.getByText(different.text,{exact:true}).count(),0);
    wordingMode = 'ready';
    await retryWording.press('Enter');
    await page.getByText(exact.text,{exact:true}).waitFor();
    await page.getByText(note.asOf,{exact:true}).waitFor();
    assert.equal(await page.getByText(different.text,{exact:true}).count(),0);
    assert(await page.locator('#workspace-main').evaluate(el=>el.scrollWidth<=el.clientWidth+1));

    wordingMode = 'different';
    await page.setViewportSize({width:1440,height:900});
    await page.goto(base+quoteHref,{waitUntil:'domcontentloaded'});
    await page.getByText(/Přesné citované znění se k uvedenému datu nepodařilo ověřit/).waitFor();
    assert.equal(await page.getByText(different.text,{exact:true}).count(),0);
    assert.equal(await page.getByText(exact.text,{exact:true}).count(),0);
    wordingMode = 'denied';
    await page.reload({waitUntil:'domcontentloaded'});
    await page.getByText('Znění předpisu není dostupné.',{exact:true}).waitFor();
    assert.equal(await retryWording.count(),0);
    console.log('Case note opens the exact dated citation. Retry, mismatch, foreign exercise and denied reads show no substitute.');

    await page.goto(base + evidenceLocation.replace('sourceCase=' + source.id,'sourceCase=case-002'),{waitUntil:'domcontentloaded'});
    assert.equal(await back.getAttribute('href'),casePath);

    graph = undefined;
    await page.goto(base + casePath, {waitUntil: 'domcontentloaded'});
    await tab.click();
    await page.getByText('Vazby případu teď nejsou dostupné.', {exact: true}).waitFor();
    assert.equal(await list.isVisible(), false, 'a related summary must not invent a graph edge');
    graph = [];
    await page.goto(base + casePath, {waitUntil: 'domcontentloaded'});
    await tab.click();
    await page.getByText('Žádné odpovídající vazby', {exact: true}).waitFor();
    assert.deepEqual(writes, []);
    console.log('Case relationship tab renders the stored edge type and opens the exact evidence without guessing links.');
  } finally {
    await ctx.close();
  }
}
