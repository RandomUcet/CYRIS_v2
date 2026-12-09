import assert from 'node:assert/strict';

/** Called by the Czech, authenticated mobile walkthrough. All injected data are fictional. */
export async function checkOverviewFeeds(page, base, eventId) {
  const operationPath = '/events/' + eventId;
  const apiPath = '/api' + operationPath;
  const path = (name) => (url) => url.origin === base && url.pathname === apiPath + '/' + name;
  const uuid = (n) => '00000000-0000-4000-8000-' + String(n).padStart(12, '0');
  const longTitle = 'BrowserOverviewLongOpenCase'.repeat(7);
  const closed = { id: uuid(51), caseNumber: 'CASE-0051', title: 'Closed critical fixture', status: 'CLOSED', priority: 'CRITICAL' };
  const lower = { id: uuid(52), caseNumber: 'CASE-0052', title: 'Low priority open fixture', status: 'OPEN', priority: 'LOW' };
  const urgent = { id: uuid(53), caseNumber: 'CASE-0053', title: longTitle, status: 'OPEN', priority: 'CRITICAL' };
  const evidence = { id: uuid(54), evidenceNumber: 'EVD-0054', title: 'Overview evidence fixture', status: 'SECURED', evidenceType: 'DOCUMENT' };
  const incident = { id: uuid(55), incidentNumber: 'INC-0055', title: 'Overview incident fixture', status: 'ACTIVE', priority: 'CRITICAL' };
  let releaseEvidence;
  const pausedEvidence = new Promise((resolve) => { releaseEvidence = resolve; });
  let evidenceStatus = 503;
  let incidentStatus = 403;
  const hits = [];
  const writes = [];

  const register = (name, respond) => {
    const match = path(name);
    const handler = (route) => {
      if (route.request().method() !== 'GET') {
        writes.push(name);
        return route.abort();
      }
      hits.push(name);
      return respond(route);
    };
    return { match, handler };
  };
  const mocks = [
    register('cases', route => route.fulfill({ json: [closed, lower, urgent] })),
    register('evidence', async route => {
      await pausedEvidence;
      return route.fulfill({
        status: evidenceStatus,
        json: evidenceStatus === 200 ? [evidence] : { message: 'Temporary fixture failure' },
      });
    }),
    register('incidents', route => route.fulfill({
      status: incidentStatus,
      json: incidentStatus === 200 ? [incident] : { message: 'Fixture rejection' },
    })),
  ];

  for (const { match, handler } of mocks) await page.route(match, handler);
  try {
    await page.goto(base + operationPath + '/overview');
    const caseRows = page.locator('a.workspace-row[href^="' + operationPath + '/cases/"]');
    await caseRows.first().waitFor();
    assert.deepEqual(await caseRows.evaluateAll(rows => rows.map(row => row.getAttribute('href'))), [
      operationPath + '/cases/' + urgent.id, operationPath + '/cases/' + lower.id,
    ]);
    assert.ok(await caseRows.first().evaluate(row => row.scrollWidth <= row.clientWidth + 1), 'Long case title must fit without cutting off priority');
    await page.getByText('Načítám důkazy…', { exact: true }).waitFor();
    await page.getByText('Incidenty nejsou v tomto zobrazení dostupné.', { exact: true }).waitFor();
    assert.equal(await page.getByRole('link', { name: 'Všechny incidenty', exact: true }).count(), 0);

    releaseEvidence();
    await page.getByText('Důkazy se nepodařilo načíst.', { exact: true }).waitFor();
    assert.equal(await page.getByText('V evidenci není žádný zajištěný důkaz.', { exact: true }).count(), 0);
    const beforeEvidenceRetry = hits.length;
    evidenceStatus = 200;
    await page.getByRole('button', { name: 'Načíst důkazy znovu', exact: true }).click();
    const evidenceRow = page.locator('a.workspace-row[href="' + operationPath + '/evidence/' + evidence.id + '"]');
    await evidenceRow.getByText(evidence.title, { exact: true }).waitFor();
    await evidenceRow.getByText('Dokument', { exact: true }).waitFor();
    assert.deepEqual(hits.slice(beforeEvidenceRetry), ['evidence']);

    incidentStatus = 503;
    await page.reload();
    await page.getByText('Incidenty se nepodařilo načíst.', { exact: true }).waitFor();
    await evidenceRow.waitFor();
    const beforeIncidentRetry = hits.length;
    incidentStatus = 200;
    await page.getByRole('button', { name: 'Načíst incidenty znovu', exact: true }).click();
    const incidentRow = page.locator('a.workspace-row[href="' + operationPath + '/incidents/' + incident.id + '"]');
    await incidentRow.getByText('Kritická', { exact: true }).waitFor();
    assert.deepEqual(hits.slice(beforeIncidentRetry), ['incidents']);
    assert.deepEqual(writes, [], 'Overview test must not write records');
  } finally {
    releaseEvidence();
    for (const { match, handler } of mocks) await page.unroute(match, handler);
  }
}
