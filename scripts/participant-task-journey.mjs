import assert from 'node:assert/strict';
import { mkdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const {
  CYRIS_BROWSER_FIXTURE_PASSWORD: password,
  CYRIS_BROWSER_ARTIFACTS: output,
  CYRIS_BROWSER_PLAYWRIGHT_PATH: playwright,
  CYRIS_BROWSER_CHROMIUM_PATH: executablePath,
  CYRIS_TASK_JOURNEY_FIXTURE: fixturePath,
  CYRIS_TASK_JOURNEY_BASELINE: baseline,
} = process.env;
if (!password || !output || !playwright || !fixturePath) throw new Error('Isolated task-journey browser settings required');

const fixture = JSON.parse(await readFile(fixturePath, 'utf8'));
const base = baseline === '1' ? 'http://127.0.0.1:3002' : 'http://127.0.0.1:3000';
const root = '/events/' + fixture.event;
const queuePath = root + '/my-work';
const taskPath = root + '/tasks/' + fixture.task;
const taskTitle = 'Ověřit náhradní zásobování';
const taskNumber = 'TASK-BROWSER-201';
const result = 'Náhradní zdroj vody ověřen.';
const optionsPath = taskPath + '/assignment-options';
const { chromium } = await import(pathToFileURL(playwright).href);
const browser = await chromium.launch({ executablePath, headless: true });
const browserErrors = [];
await mkdir(output, { recursive: true });

async function login(email) {
  const page = await browser.newPage({ viewport: { width: 1440, height: 1000 }, locale: 'cs-CZ' });
  page.on('pageerror', error => browserErrors.push(error.message));
  await page.goto(base);
  await page.locator('input[name=identifier]').fill(email);
  await page.locator('input[name=password]').fill(password);
  const response = page.waitForResponse(item => item.url().endsWith('/api/auth/login') && item.request().method() === 'POST');
  await page.locator('button[type=submit]').click();
  assert.equal((await response).status(), 200);
  await page.waitForURL(url => url.pathname.startsWith(root));
  return page;
}

async function capture(page, name, heading, record) {
  for (const viewport of [{ width: 1440, height: 1000 }, { width: 390, height: 844 }]) {
    await page.setViewportSize(viewport);
    await heading.waitFor({ state: 'visible' });
    if (record) await record.scrollIntoViewIfNeeded();
    assert.ok(await page.locator('#workspace-main').evaluate(element => element.scrollWidth <= element.clientWidth + 2));
    await page.screenshot({ path: join(output, name + '-' + viewport.width + '.png') });
  }
  await page.setViewportSize({ width: 1440, height: 1000 });
}

async function mutate(page, action, click) {
  const response = page.waitForResponse(item =>
    item.url().endsWith('/' + action) && item.request().method() === 'POST');
  await click();
  const updated = await response;
  assert.ok(updated.ok(), action + ' returned ' + updated.status());
  return updated.json();
}

function assertWorkLocation(url) {
  assert.equal(url.searchParams.get('view'), 'unit');
  assert.equal(url.searchParams.get('unitId'), fixture.bpsUnit);
  assert.equal(url.searchParams.get('page'), '2');
  if (baseline !== '1') assert.equal(url.searchParams.get('kind'), 'TASK');
}

try {
  const participant = await login(fixture.operatorEmail);
  const teamHeading = participant.getByRole('heading', { name: 'Práce týmu', exact: true });
  const row = participant.getByRole('link').filter({ hasText: taskNumber });
  const taskHeading = participant.getByRole('heading', { name: taskTitle, exact: true });
  const returnLink = participant.locator('article').getByRole('link', { name: /Moje práce/ });

  if (baseline === '1') {
    await participant.goto(base + queuePath);
    await participant.getByRole('button', { name: 'Práce týmu', exact: true }).click();
    const unit = participant.getByRole('combobox', { name: 'Vybrat tým' });
    await unit.selectOption(fixture.bpsUnit);
    await participant.getByRole('button', { name: 'Další', exact: true }).click();
    await row.waitFor();
    await capture(participant, 'before-queue', teamHeading, row);
    await row.click();
    await capture(participant, 'before-detail', taskHeading);
    await returnLink.click();
    await participant.getByRole('button', { name: 'Moje práce', exact: true, pressed: true }).waitFor();
    assert.equal(new URL(participant.url()).search, '');
    console.log('Baseline confirmed: task return lost the team view and page');
  } else {
    await participant.goto(base + queuePath);
    await participant.getByRole('button', { name: 'Práce týmu', exact: true }).click();
    await participant.getByRole('combobox', { name: 'Vybrat tým' }).selectOption(fixture.bpsUnit);
    await participant.waitForURL(url => url.searchParams.get('unitId') === fixture.bpsUnit);
    await participant.goto(base + queuePath + '?' + new URLSearchParams({ view: 'unit', unitId: fixture.bpsUnit, kind: 'TASK', page: '2' }));
    await row.waitFor();
    await row.locator('.badge-danger').getByText(/Urgentní/i).waitFor();
    const deadline = row.locator('time[datetime^="2027-01-21"]');
    await deadline.waitFor();
    assert.equal((await deadline.innerText()).match(/2027/g)?.length, 1);
    await capture(participant, 'after-queue', teamHeading, row);
    await row.click();
    await taskHeading.waitFor();
    assertWorkLocation(new URL(participant.url()));
    await capture(participant, 'after-detail', taskHeading);
    assert.ok((await participant.getByRole('button', { name: 'Potvrdit převzetí', exact: true }).getAttribute('class')).includes('btn-primary'));
    assert.equal(await participant.getByRole('button', { name: 'Změnit přiřazení', exact: true }).count(), 0);
    assert.equal((await participant.request.get(base + '/api' + optionsPath)).status(), 403);
    const acknowledge = await mutate(participant, 'acknowledge', () => participant.getByRole('button', { name: 'Potvrdit převzetí', exact: true }).click());
    assert.equal(acknowledge.status, 'ACKNOWLEDGED');
    const start = await mutate(participant, 'start', () => participant.getByRole('button', { name: 'Zahájit práci', exact: true }).click());
    assert.equal(start.status, 'IN_PROGRESS');

    await participant.getByRole('link', { name: 'Výpadek dodávky vody', exact: true }).click();
    await participant.waitForURL(url => url.pathname === root + '/incidents/' + fixture.incident);
    await participant.getByRole('heading', { name: 'Výpadek dodávky vody', exact: true }).waitFor();
    await participant.goBack();
    await taskHeading.waitFor();

    await participant.getByRole('button', { name: 'Dokončit', exact: true }).click();
    const note = participant.getByRole('textbox', { name: 'Výsledek práce (nepovinné)' });
    await note.fill(result);
    participant.once('dialog', dialog => dialog.dismiss());
    await returnLink.click();
    assert.equal(await note.inputValue(), result);
    const completion = await mutate(participant, 'complete', () => participant.getByRole('button', { name: 'Potvrdit', exact: true }).click());
    assert.equal(completion.status, 'COMPLETED');
    await participant.getByText(result, { exact: true }).waitFor();
    await returnLink.click();
    await teamHeading.waitFor();
    assertWorkLocation(new URL(participant.url()));

    const coordinator = await login(fixture.coordinatorEmail);
    assert.equal((await coordinator.request.get(base + '/api' + root + '/memberships')).status(), 403);
    await coordinator.goto(base + queuePath + '?view=requested&kind=TASK');
    await coordinator.getByRole('link').filter({ hasText: taskNumber }).click();
    await coordinator.getByText(result, { exact: true }).waitFor();
    await capture(coordinator, 'requester-result', coordinator.getByRole('heading', { name: taskTitle, exact: true }));

    const tasks = await (await coordinator.request.get(base + '/api' + root + '/tasks')).json();
    const assignmentTask = tasks.find(task => task.taskNumber === 'TASK-QUEUE-1');
    assert.ok(assignmentTask);
    await coordinator.goto(base + root + '/tasks/' + assignmentTask.id);
    await coordinator.getByRole('button', { name: 'Změnit přiřazení', exact: true }).click();
    const assignee = coordinator.getByRole('combobox', { name: 'Řešitel', exact: true });
    await assignee.selectOption('');
    const assignment = await mutate(coordinator, 'assign', () => coordinator.getByRole('button', { name: 'Potvrdit', exact: true }).click());
    assert.equal(assignment.assignedUserId, null);
    assert.equal(assignment.assignedUnitId, fixture.bpsUnit);
    const foreign = optionsPath.replace(fixture.event, fixture.foreign);
    assert.equal((await coordinator.request.get(base + '/api' + foreign)).status(), 404);

    for (const [locale, history] of [['en', 'Task history'], ['de', 'Aufgabenverlauf'], ['pl', 'Historia zadania']]) {
      const preferences = await coordinator.request.patch(base + '/api/preferences/me', { data: { locale }, headers: { origin: base } });
      assert.ok(preferences.ok());
      assert.equal((await preferences.json()).locale, locale);
      const loadedPreferences = coordinator.waitForResponse(response =>
        response.url().endsWith('/api/preferences/me') && response.request().method() === 'GET' && response.ok());
      await coordinator.goto(base + taskPath);
      assert.equal((await (await loadedPreferences).json()).locale, locale);
      await coordinator.locator('html[lang="' + locale + '"]').waitFor();
      await coordinator.getByText(history, { exact: true }).waitFor();
      await coordinator.getByText(result, { exact: true }).waitFor();
    }

    console.log('Participant acknowledgement, work, source visit, completion and queue return passed');
    console.log('Requester result, canonical coordinator assignment, permission denials and four locales passed');
  }
  assert.deepEqual(browserErrors, []);
} finally {
  await browser.close();
}
