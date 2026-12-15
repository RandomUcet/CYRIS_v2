import assert from 'node:assert/strict';

export async function checkEvaluationObservationFilter(browser, base, width = 390) {
  const event = '0edc0b10-2a56-45a1-8678-7d93c1e3be31';
  const user = '0edc0b10-2a56-45a1-8678-7d93c1e3be32';
  const operation = { id: event, name: 'Ukázková operace', status: 'ACTIVE', startsAt: '2026-12-10T12:00:00Z' };
  const observations = Array.from({length: 50}, (_, index) => ({
    id: 'observation-' + index, eventId: event, observedAt: operation.startsAt,
    note: 'Zkušební pozorování ' + index, ...(index === 0 ? {relatedResourceType: 'evidence', relatedResourceIdentifier: 'EV-105', relatedResourceTitle: 'Příloha měření'} : {}), result: index === 0 ? 'MET' : 'NOT_MET',
  }));
  const ctx = await browser.newContext({serviceWorkers: 'block', locale: 'cs-CZ', viewport: {width, height: 844}});
  const reads = [], writes = [], pickerReads = [], scopeReads = [];
  const evidence = '0edc0b10-2a56-45a1-8678-7d93c1e3be80';
  let pickerStatus = 503;
  const root = '/events/' + event + '/evaluation';
  const objective = {id:'objective-1',eventId:event,code:'OBJ-71',title:'Zkušební cíl',description:'Předání záznamu',status:'ACTIVE',weight:1,criteria:[{
    id:'criterion-unobserved',objectiveId:'objective-1',description:'Zatím nehodnocené předání',measurementType:'SCORE',maximumScore:5,sequence:0,
  }]};
  const longNote = 'Syntetická poznámka k průchodu, který popisuje předání dlouhého záznamu v různých fázích cvičení.';
  let rubricMode=false, criterionObservation, failCriterionSave=true;
  const savedNote = 'Syntetické pozorování mimo filtr';
  try {
    await ctx.addCookies([{name: 'cyris_session', value: 'synthetic-evaluation-filter', url: base}]);
    await ctx.route(base + '/api/**', route => {
      const url = new URL(route.request().url()), path = url.pathname;
      if (route.request().method() !== 'GET') {
        writes.push({ path, method: route.request().method(), body: route.request().postDataJSON() });
        if (rubricMode && path === '/api'+root+'/objectives/'+objective.id+'/criteria') {
          const criterion={...route.request().postDataJSON(),id:'criterion-new',objectiveId:objective.id};
          objective.criteria.push(criterion);
          return route.fulfill({status:201,json:criterion});
        }
        if (rubricMode && path === '/api'+root+'/observations') {
          if (failCriterionSave) return route.fulfill({status:503,json:{message:'Only isolated fixture data'}});
          criterionObservation={...route.request().postDataJSON(),id:'criterion-observation',eventId:event,observedAt:operation.startsAt,
            criterionDescription:'Čitelnost předávacího protokolu'};
          return route.fulfill({status:201,json:criterionObservation});
        }
        if (route.request().method() === 'POST' && path.endsWith('/evaluation/observations')) {
          return route.fulfill({status: 201, json: {
            id: 'observation-saved', eventId: event, observedAt: operation.startsAt,
            note: savedNote, result: 'NOT_MET', score: route.request().postDataJSON().score,
          }});
        }
        return route.abort();
      }
      if (path === '/api/auth/me') return route.fulfill({json: {
        user: {id: user, email: 'evaluation@example.invalid', displayName: 'Hodnotitel'},
        memberships: [{eventId: event, status: 'ACTIVE', permissions: ['evaluation.read', 'evaluation.observe', ...(rubricMode ? ['evaluation.manage'] : [])], roleNames: [], unitIds: []}],
        platformPermissions: [],
      }});
      if (path === '/api/search') {
        pickerReads.push([url.searchParams.get('q'),url.searchParams.get('eventId'),url.searchParams.get('types')]);
        if(pickerStatus!==200) return route.fulfill({status:pickerStatus,json:{message:'Synthetic read failure'}});
        return route.fulfill({json:{total:1,results:[{id:evidence,canonicalId:evidence,eventId:event,type:'evidence',title:'Doklad měření',highlights:[],tags:[]}]}});
      }
      if (path === '/api/events') return route.fulfill({json: [operation]});
      if (path === '/api/preferences/me') return route.fulfill({json: {locale: 'cs', timezone: 'Europe/Prague'}});
      if (path.endsWith('/evaluation/objectives')) return route.fulfill({json: rubricMode ? [objective] : []});
      if (path === '/api'+root+'/after-action' && rubricMode) return route.fulfill({json:{
        eventId:event,status:'PUBLISHED',generatedAt:operation.startsAt,objectivesCount:1,observationsCount:1,
        scoresRecorded:1,objectives:[objective],recentObservations:[criterionObservation],unitSummaries:[],
        criterionSummaries:[{criterionId:'criterion-new',observationsCount:1,scoresRecorded:1,met:0,exceeded:0,partiallyMet:0,notMet:1,unobserved:0}],
      }});
      if (path.endsWith('/evaluation/observations')) {
        reads.push(url.searchParams.get('limit'));
        const pageNumber = Number(url.searchParams.get('page'));
        const objectiveId = url.searchParams.get('objectiveId'), criterionId = url.searchParams.get('criterionId');
        if (rubricMode) {
          scopeReads.push([objectiveId, criterionId, pageNumber]);
          const oldRows = criterionObservation ? [criterionObservation,
            {...criterionObservation,id:'other-criterion-note',criterionId:'criterion-unobserved',note:'Pozorování jiného kritéria'},
          ] : [];
          const recentRows = Array.from({length: 50}, (_, index) => ({
            ...observations[index], id: 'general-' + index, objectiveId:null, criterionId:null,
            note: index === 0 ? 'Obecné pozorování mimo cíl' : 'Obecné pozorování ' + index,
          }));
          const rows = criterionObservation ? [...recentRows, ...oldRows] : [];
          return route.fulfill({json:rows.filter(item => (!objectiveId || item.objectiveId === objectiveId) &&
            (!criterionId || item.criterionId === criterionId)).slice((pageNumber - 1) * 50, pageNumber * 50)});
        }
        if (pageNumber === 2) return route.fulfill({json:[{
          ...observations[1],id:'older-entry',note:'Starší pozorování na druhé stránce',
        }]});
        return route.fulfill({json: observations});
      }
      return route.fulfill({status: 404, json: {message: 'Not mocked'}});
    });
    const page = await ctx.newPage();
    page.setDefaultTimeout(12000);
    await page.goto(base + '/events/' + event + '/evaluation/observations', {waitUntil: 'domcontentloaded', timeout: 55000});
    const filter = page.getByRole('combobox', {name: 'Filtrovat podle hodnocení'});
    const hint = page.getByText('Hledání a filtry platí pro tuto stránku.');
    const first = page.getByText('Zkušební pozorování 0', {exact: true});
    const second = page.getByText('Zkušební pozorování 1', {exact: true});
    await hint.waitFor();
    const pager = page.getByRole('navigation',{name:'Stránky pozorování',exact:true});
    await pager.getByRole('button',{name:'Další',exact:true}).press('Enter');
    await page.getByText('Starší pozorování na druhé stránce',{exact:true}).waitFor();
    await pager.getByText('Stránka 2',{exact:true}).waitFor();
    assert.equal(await pager.evaluate(el=>el===document.activeElement),true);
    assert.equal(await pager.getByRole('button',{name:'Další',exact:true}).isDisabled(),true);
    await pager.getByRole('button',{name:'Předchozí',exact:true}).press('Enter');
    await pager.getByText('Stránka 1',{exact:true}).waitFor();
    await filter.selectOption('MET');
    await first.waitFor();
    await second.waitFor({state: 'hidden'});
    await page.getByRole('status').getByText('Zobrazeno: 1 / 50').waitFor();
    await filter.selectOption('UNOBSERVED');
    await page.getByText('Tomuto hodnocení neodpovídá žádné načtené pozorování.').waitFor();
    await page.getByRole('status').getByText('Zobrazeno: 0 / 50').waitFor();
    const search = page.getByRole('searchbox', {name: 'Hledat v poznámkách a připojených záznamech'});
    await search.fill('zkusebni EV-105 mereni');
    await page.getByText('Těmto filtrům neodpovídá žádné načtené pozorování.').waitFor();
    await filter.selectOption('MET');
    await first.waitFor();
    await second.waitFor({state: 'hidden'});
    await page.getByRole('status').getByText('Zobrazeno: 1 / 50').waitFor();
    await search.fill('nenalezeno');
    const reset = page.getByRole('button', {name: 'Zrušit filtry'});
    await reset.focus();
    await reset.press('Enter');
    await second.waitFor();
    assert.equal(await search.inputValue(), '');
    assert.equal(await filter.inputValue(), '');
    assert.equal(await search.evaluate(el => el === document.activeElement), true);
    assert.ok(reads.length > 0 && reads.every(x => x === '50'));
    assert.deepEqual(writes, []);
    await filter.selectOption('MET');
    await search.fill('zkusebni EV-105');
    await page.getByLabel('Hodnocení', {exact: true}).selectOption('NOT_MET');
    const note = page.getByLabel('Poznámka k pozorování');
    const score = page.getByRole('spinbutton',{name:'Body (nepovinné)'});
    const save = page.getByRole('button', {name: 'Uložit pozorování'});
    await note.fill(savedNote);
    const picker=page.getByRole('combobox',{name:'Související záznam (nepovinné)',exact:true});
    const retry=page.getByRole('button',{name:'Zkusit znovu',exact:true});
    await picker.fill('EV-105');
    await retry.waitFor();
    await picker.press('Tab');
    assert.equal(await retry.evaluate(el=>el===document.activeElement),true);
    pickerStatus=200;
    await retry.press('Enter');
    const evidenceOption=page.getByRole('option',{name:/Doklad měření/});
    await evidenceOption.waitFor();
    assert.equal(await picker.evaluate(el=>el===document.activeElement),true);
    assert.deepEqual(pickerReads,[['EV-105',event,'evidence'],['EV-105',event,'evidence']]);
    assert.equal(await note.inputValue(),savedNote);
    pickerStatus=403;
    await picker.fill('EV-106');
    await page.getByRole('alert').filter({hasText:'Synthetic read failure'}).waitFor();
    assert.equal(await retry.count(),0);
    assert.equal(await evidenceOption.count(),0);
    assert.deepEqual(writes,[]);
    await picker.clear();
    console.log('Record picker: a temporary search failure can be retried by keyboard without losing the query or note; access denial has no retry action.');
    await page.getByText('Celá čísla od 0 do 100.',{exact:true}).waitFor();
    for (const invalid of ['2.5','101']) {
      await score.fill(invalid);
      await save.click();
      await page.getByRole('alert').getByText('Zadejte celé číslo od 0 do 100, nebo nechte body prázdné.',{exact:true}).waitFor();
      assert.equal(await score.getAttribute('aria-invalid'),'true');
      assert.equal(await score.evaluate(el=>el===document.activeElement),true);
      assert.equal(await note.inputValue(),savedNote);
      assert.deepEqual(writes,[]);
    }
    await score.fill('0');
    assert.equal(await score.getAttribute('aria-invalid'),null);
    await save.click();
    await page.getByRole('status').getByText('Pozorování bylo uloženo. Aktuální filtr ho skrývá.').waitFor();
    assert.equal(await filter.inputValue(), 'MET');
    const savedRow = page.getByText(savedNote, {exact: true});
    assert.equal(await savedRow.count(), 0);
    const show = page.getByRole('button', {name: 'Zobrazit uložené pozorování'});
    await show.focus();
    await show.press('Enter');
    await savedRow.waitFor();
    assert.equal(await filter.inputValue(), 'NOT_MET');
    assert.equal(await search.inputValue(), '');
    assert.equal(await page.evaluate(text => document.activeElement?.textContent.includes(text), savedNote), true);
    assert.deepEqual(writes, [{path: '/api/events/' + event + '/evaluation/observations', method: 'POST',
      body: {observationType: 'NOTE', note: savedNote, result: 'NOT_MET', score: 0}}]);
    console.log('Evaluation score: decimals and out-of-range values are explained without a POST; zero saves the unchanged note.');
    console.log('Evaluation observations: search combines note and linked evidence without accents, resets on keyboard and reveals a saved row without another write.');
    rubricMode=true;
    await page.goto(base+root,{waitUntil:'domcontentloaded'});
    await page.getByRole('button',{name:'Přidat kritérium',exact:true}).click();
    const modal=page.getByRole('dialog',{name:'Přidat kritérium',exact:true});
    const description = modal.getByLabel('Kritérium',{exact:true});
    const maximum = modal.getByLabel('Maximum bodů',{exact:true});
    const criterionPath = '/api'+root+'/objectives/'+objective.id+'/criteria';
    // Wait for the dialog's scheduled autofocus before moving to the next field.
    await page.waitForFunction(() => document.activeElement?.id.endsWith('-criterion-description'));
    await description.fill('Čitelnost předávacího protokolu');
    await maximum.fill('5');
    assert.equal(await description.inputValue(),'Čitelnost předávacího protokolu');
    assert.equal(await maximum.inputValue(),'5');
    const beforeCriterion = writes.length;
    const submit = modal.getByRole('button',{name:'Přidat kritérium',exact:true});
    const createResponse = page.waitForResponse(r => new URL(r.url()).pathname === criterionPath
      && r.request().method() === 'POST', {timeout: 8000});
    const [, response] = await Promise.all([submit.press('Enter'), createResponse]).catch(async (err) => {
      const dialogStatus = await modal.isVisible() ? await modal.innerText() : 'dialog closed';
      throw new Error('Criterion submit did not complete: '+dialogStatus, {cause:err});
    });
    assert.equal(response.status(),201);
    assert.deepEqual(writes.slice(beforeCriterion),[{path:criterionPath,method:'POST',
      body:{description:'Čitelnost předávacího protokolu',measurementType:'SCORE',maximumScore:5,sequence:1}}]);
    await modal.waitFor({state:'hidden'});
    await page.getByText('Čitelnost předávacího protokolu',{exact:true}).waitFor();
    await page.goto(base+root+'/observations',{waitUntil:'domcontentloaded'});
    await page.getByRole('combobox',{name:'Cíl',exact:true}).selectOption(objective.id);
    await page.getByRole('combobox',{name:'Kritérium',exact:true}).selectOption('criterion-new');
    await page.getByLabel('Hodnocení',{exact:true}).selectOption('NOT_MET');
    await note.fill(longNote);
    await score.fill('0');
    await save.click();
    await page.getByRole('alert').filter({hasText:/Pozorování se nepodařilo uložit|Nepodařilo se uložit pozorování/}).waitFor();
    assert.equal(await note.inputValue(),longNote);
    assert.equal(await score.inputValue(),'0');
    failCriterionSave=false;
    await save.click();
    await page.getByText(longNote,{exact:true}).waitFor();
    assert.equal(criterionObservation.criterionId,'criterion-new');
    assert.equal(criterionObservation.score,0);
    const postsBeforeFiltering = writes.length;
    await page.goto(base+root,{waitUntil:'domcontentloaded'});
    await page.getByRole('link',{name:/Pozorování: OBJ-71 — Čitelnost předávacího protokolu/}).press('Enter');
    const objectiveFilter = page.getByRole('combobox',{name:'Filtrovat podle cíle',exact:true});
    const criterionFilter = page.getByRole('combobox',{name:'Filtrovat podle kritéria',exact:true});
    await page.getByText(longNote,{exact:true}).waitFor();
    assert.equal(await objectiveFilter.inputValue(),objective.id);
    assert.deepEqual(scopeReads.at(-1),[objective.id,'criterion-new',1],'The scoped request filters before paging');
    assert.equal(await criterionFilter.inputValue(),'criterion-new');
    assert.equal(await page.getByText('Pozorování jiného kritéria',{exact:true}).count(),0);
    assert.equal(await page.getByText('Obecné pozorování mimo cíl',{exact:true}).count(),0);
    await criterionFilter.selectOption('');
    await page.getByText('Pozorování jiného kritéria',{exact:true}).waitFor();
    assert.deepEqual(scopeReads.at(-1),[objective.id,null,1]);
    await page.waitForFunction(() => document.activeElement?.closest('label')?.textContent?.startsWith('Filtrovat podle kritéria'));
    assert.equal(await page.getByText('Obecné pozorování mimo cíl',{exact:true}).count(),0);
    await objectiveFilter.selectOption('');
    await page.getByText('Obecné pozorování mimo cíl',{exact:true}).waitFor();
    assert.equal(writes.length,postsBeforeFiltering);
    await page.goto(base+root+'/after-action',{waitUntil:'domcontentloaded'});
    const screen=page.locator('#workspace-main');
    await screen.getByText(longNote,{exact:true}).waitFor();
    await screen.getByText('Body: 0',{exact:true}).waitFor();
    await screen.getByText(/Bez zaznamenaných pozorování|Zatím bez pozorování/).waitFor();
    await page.emulateMedia({media:'print'});
    await page.locator('.cyris-print-root').getByText(longNote,{exact:true}).waitFor();
    console.log('Criterion journey: create, preserve draft on failed save, save literal zero, distinguish the unobserved criterion, read the note in mobile and print.');

  } finally {
    await ctx.close();
  }
}
