import assert from 'node:assert/strict';

export async function checkBriefingsStaleEmpty(browser, base, width = 390) {
  const event = '0edc0b10-2a56-45a1-8678-7d93c1e3be31';
  const user = '0edc0b10-2a56-45a1-8678-7d93c1e3be32';
  const stamp = '2026-12-10T12:15:00Z';
  const path = '/events/' + event + '/briefings';
  const ctx = await browser.newContext({serviceWorkers: 'block', locale: 'cs-CZ', viewport: {width, height: 844}});
  const fixture = {
    deliveryId: '0edc0b10-2a56-45a1-8678-7d93c1e3be33', eventId: event, injectNumber: 'BRF-51',
    title: 'Poznámky k předání směny', content: 'Pouze syntetický briefing.',
    deliveredAt: stamp, readAt: null, acknowledgedAt: null, requiresAcknowledgement: true, disclosedResources: [],
  };
  const other = {...fixture, deliveryId:'0edc0b10-2a56-45a1-8678-7d93c1e3be34',
    injectNumber:'BRF-52',content:'Jiný briefing se stejným názvem.',requiresAcknowledgement:false};
  const actionUrl=path+'?delivery='+fixture.deliveryId;
  const documentId='0edc0b10-2a56-45a1-8678-7d93c1e3be36', documents='/events/'+event+'/documents';
  const briefingDocument={...fixture,readAt:stamp,acknowledgedAt:stamp,disclosedResources:[
    {resourceId:documentId,resourceType:'document',identifier:'DOC-36',title:'Syntetický podklad ke směně'},
  ]};
  const attachedDocument={id:documentId,eventId:event,documentNumber:'DOC-36',title:'Syntetický podklad ke směně',
    originalFilename:'fixture.pdf',documentType:'REPORT',status:'FINAL',visibility:'EVENT',byteSize:1024,
    sha256:'0'.repeat(64),textExtractionStatus:'NO_TEXT',createdAt:stamp,versions:[]};
  let detailStatus=503, catalogReads=0;
  const notice={id:'0edc0b10-2a56-45a1-8678-7d93c1e3be35', userId:user,eventId:event,type:'BRIEFING_ACK_REQUIRED',
    templateKey:'briefing.requiresAcknowledgement',templateParams:{injectNumber:fixture.injectNumber,title:fixture.title},
    severity:'ACTION',createdAt:stamp,readAt:null,actionUrl};
  let mode = 'empty';
  const writes = [];
  try {
    await ctx.addCookies([{name: 'cyris_session', value: 'synthetic-briefings', url: base}]);
    await ctx.route(base + '/api/**', route => {
      const currentPath = new URL(route.request().url()).pathname;
      if (route.request().method() !== 'GET') {
        writes.push(currentPath);
        return route.abort();
      }
      if (currentPath === '/api/auth/me') return route.fulfill({json: {
        user: {id: user, email: 'participant@example.invalid', displayName: 'Účastník'},
        memberships: [{eventId: event, status: 'ACTIVE', permissions: ['event.read'], roleNames: [], unitIds: []}],
        platformPermissions: [],
      }});
      if (currentPath === '/api/events') return route.fulfill({json: [{id: event, name: 'Ukázková operace', status: 'ACTIVE', startsAt: stamp}]});
      if (currentPath === '/api/preferences/me') return route.fulfill({json: {locale: 'cs', timezone: 'Europe/Prague'}});
      if (currentPath === '/api'+documents) {
        catalogReads++;
        return route.fulfill({json:{items:[],total:0,page:1,limit:20}});
      }
      if (currentPath === '/api'+documents+'/'+documentId) return detailStatus===200
        ? route.fulfill({json:attachedDocument})
        : route.fulfill({status:detailStatus,json:{message:'Only isolated document fixture'}});
      if (currentPath === '/api/notifications') return route.fulfill({json:{unreadCount:1,newItems:[notice],earlierItems:[]}});
      if (currentPath === '/api' + path) {
        if (mode === 'linked') return route.fulfill({json:{unreadCount:1,pendingAcknowledgementCount:0,
          newBriefings:[other],earlierBriefings:[briefingDocument]}});

        if (mode === 'outage') return route.fulfill({status: 503, json: {message: 'Zkušební výpadek'}});
        if (mode === 'denied') return route.fulfill({status: 403, json: {message: 'Zkušební omezení přístupu'}});
        if (mode === 'invalid') return route.fulfill({json: {newBriefings: [fixture]}});
        const rows = mode === 'delivered' ? [fixture] : mode === 'wrong' ? [{...fixture, eventId: user}] : [];
        return route.fulfill({json: {unreadCount: rows.length, pendingAcknowledgementCount: rows.length,
          newBriefings: rows, earlierBriefings: []}});
      }
      return route.fulfill({status: 404, json: {message: 'Not mocked'}});
    });
    const page = await ctx.newPage();
    page.setDefaultTimeout(12000);
    await page.goto(base + path, {timeout: 55000, waitUntil: 'domcontentloaded'});
    const empty = page.getByText('Žádné briefingy', {exact: true});
    const noMatches = page.getByText('Žádné odpovídající briefingy', {exact: true});
    const uncertain = page.getByRole('alert').getByText(/Teď nelze ověřit/);
    const cached = page.getByRole('alert').getByText(/posledního úspěšného načtení/);
    const refresh = page.getByRole('button', {name: 'Obnovit', exact: true});
    const retry = page.getByRole('button', {name: 'Zkusit znovu', exact: true});
    const briefing = page.getByRole('heading', {name: fixture.title, exact: true});
    const query = page.getByRole('searchbox', {name: 'Hledat v briefinzích'});
    await empty.waitFor();
    mode = 'outage';
    await refresh.click();
    await uncertain.waitFor();
    assert.equal(await empty.isVisible(), false);
    mode = 'delivered';
    await retry.click();
    await briefing.waitFor();
    await uncertain.waitFor({state: 'hidden'});
    const pending = page.getByRole('button', {name: 'Čeká na potvrzení (1)', exact: true});
    await pending.click();
    await query.fill('smeny   brf-51 predani');
    await briefing.waitFor();
    assert.equal(await pending.getAttribute('aria-pressed'), 'true');
    mode = 'outage';
    await refresh.click();
    await cached.waitFor();
    assert.equal(await briefing.isVisible(), true);
    const ack = page.getByRole('button', {name: 'Potvrdit přijetí', exact: true});
    assert.equal(await ack.isDisabled(), true);
    await query.fill('jiny kod');
    await uncertain.waitFor();
    assert.equal(await noMatches.isVisible(), false);
    mode = 'delivered';
    await retry.click();
    await noMatches.waitFor();
    assert.equal(await query.inputValue(), 'jiny kod');
    await uncertain.waitFor({state: 'hidden'});
    await page.getByRole('button', {name: 'Vymazat hledání', exact: true}).click();
    await briefing.waitFor();
    assert.equal(await query.inputValue(), '');
    assert.equal(await pending.getAttribute('aria-pressed'), 'true');
    assert.equal(await ack.isEnabled(), true);
    mode = 'denied';
    await refresh.click();
    const denied = page.getByRole('alert').getByText('Briefingy této operace pro vás nejsou dostupné.');
    await denied.waitFor();
    assert.equal(await briefing.count(), 0);
    for (const bad of ['invalid', 'wrong', 'outage']) {
      mode = bad;
      await refresh.click();
      await denied.waitFor();
      assert.equal(await briefing.count(), 0);
      assert.equal(await empty.count(), 0);
    }
    mode = 'delivered';
    await refresh.click();
    await briefing.waitFor();
    assert.equal(await ack.isEnabled(), true);
    mode='linked';
    const trigger=page.getByRole('button',{name:'Otevřít oznámení',exact:true});
    await trigger.click();
    const noticeLink=page.getByRole('dialog').getByRole('link',{name:'Otevřít',exact:true});
    assert.equal(await noticeLink.getAttribute('href'),actionUrl);
    await noticeLink.press('Enter');
    await page.waitForURL(base+actionUrl);
    const opened=page.getByRole('article').filter({hasText:'Otevřeno z oznámení'});
    const exactHeading=opened.getByRole('heading',{name:fixture.title,exact:true});
    await exactHeading.waitFor();
    assert.equal(await opened.getByText(fixture.injectNumber,{exact:true}).count(),1);
    assert.equal(await opened.getByText(other.injectNumber,{exact:true}).count(),0);
    await page.waitForFunction(()=>document.activeElement?.closest('article')?.getAttribute('data-linked')==='true');
    assert.equal(await briefing.count(),2);
    const documentLink=opened.getByRole('link',{name:'DOC-36',exact:true});
    assert.equal(await documentLink.getAttribute('href'),documents+'?document='+documentId);
    await documentLink.press('Enter');
    await page.waitForURL(base+documents+'?document='+documentId);
    const detailFailure=page.getByRole('alert').getByText('Detail dokumentu není dostupný.',{exact:true});
    await detailFailure.waitFor();
    const previousCatalogReads=catalogReads;
    detailStatus=200;
    await retry.press('Enter');
    const attached=page.getByRole('dialog',{name:attachedDocument.title,exact:true});
    await attached.waitFor();
    assert.equal(catalogReads,previousCatalogReads,'Retry reads only the document, not the catalogue');
    await page.keyboard.press('Escape');
    await attached.waitFor({state:'hidden'});
    await page.goBack();
    await page.waitForURL(base+actionUrl);
    await opened.waitFor();
    mode='empty';
    await refresh.click();
    await page.getByText('Briefing z odkazu není v tomto přehledu dostupný.',{exact:true}).waitFor();
    assert.equal(await opened.count(),0);
    assert.deepEqual(writes, []);
    console.log('Briefings distinguish verified empty, stale and revoked access; only a valid recovery restores receipt actions.');
  } finally {
    await ctx.close();
  }
}
