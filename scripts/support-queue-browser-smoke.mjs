import assert from 'node:assert/strict';
import { mkdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const {
  CYRIS_BROWSER_FIXTURE_PASSWORD: password,
  CYRIS_BROWSER_ARTIFACTS: evidence,
  CYRIS_BROWSER_PLAYWRIGHT_PATH: playwright,
  CYRIS_BROWSER_CHROMIUM_PATH: executablePath,
  CYRIS_SUPPORT_FIXTURE: fixturePath,
  CYRIS_SUPPORT_ORIGIN: origin,
  CYRIS_SUPPORT_BASELINE: baseline,
} = process.env;
if (!password || !evidence || !playwright || !fixturePath || !origin) throw new Error('Isolated support browser settings required');
const base = new URL(origin);
if (base.protocol !== 'http:' || base.hostname !== '127.0.0.1' || base.pathname !== '/') {
  throw new Error('The support browser test requires a loopback development app');
}

const fixture = JSON.parse(await readFile(fixturePath, 'utf8'));
const path = `/events/${fixture.event}/support`;
const api = base.origin + '/api' + path;
const primaryTitle = 'Výpadek přehledu pokynů';
const closedTitle = 'Uzavřený dotaz k tabuli';
const otherTitle = 'Potvrzení přístupu k tabuli';
const body = 'Aktuální pokyn je dostupný v přehledu. Potvrďte prosím jeho zobrazení.';
const { chromium } = await import(pathToFileURL(playwright).href);
const browser = await chromium.launch({ executablePath, headless: true });
const browserErrors = [];
await mkdir(evidence, { recursive: true });

async function signIn(email) {
  const page = await browser.newPage({ viewport: { width: 1440, height: 1000 }, locale: 'cs-CZ' });
  page.on('pageerror', error => browserErrors.push(error.message));
  await page.goto(base.origin);
  await page.locator('input[name=identifier]').fill(email);
  await page.locator('input[name=password]').fill(password);
  const login = page.waitForResponse(response => response.url().endsWith('/api/auth/login') && response.request().method() === 'POST');
  await page.locator('button[type=submit]').click();
  assert.equal((await login).status(), 200);
  await page.locator('input[name=password]').waitFor({ state: 'hidden' });
  await page.goto(base.origin + path);
  await page.getByRole('button', { name: new RegExp(primaryTitle) }).waitFor();
  return page;
}

const requestButton = (page, title) => page.locator('.helpdesk-thread').filter({ hasText: title });
const timeline = page => page.locator('.helpdesk-messages');
const assigned = page => page.getByRole('button', { name: 'Přiřazené mně', exact: true });
const active = page => page.getByRole('button', { name: 'Aktivní', exact: true });

async function capture(page, name, widths = [1440, 390]) {
  for (const width of widths) {
    await page.setViewportSize({ width, height: width === 390 ? 844 : 1000 });
    const main = page.locator('#workspace-main');
    assert.ok(await main.evaluate(element => element.scrollWidth <= element.clientWidth + 2));
    if (width === 1440) {
      const gap = await page.evaluate(() => {
        const heading = document.querySelector('#workspace-main h1');
        const queue = document.querySelector('.helpdesk-inbox');
        return Math.round(queue.getBoundingClientRect().top - heading.getBoundingClientRect().bottom);
      });
      console.log(`${name}: title-to-queue gap ${gap}px at ${width}px`);
    }
    await page.screenshot({ path: join(evidence, `${name}-${width}.png`), fullPage: true });
  }
  await page.setViewportSize({ width: 1440, height: 1000 });
}

async function changeRequest(page, action, callback) {
  const response = page.waitForResponse(value =>
    value.url() === `${api}/${fixture.request}/${action}` && value.request().method() === 'POST');
  await callback();
  assert.equal((await response).status(), 201);
}

try {
  const manager = await signIn(fixture.responderEmail);
  await timeline(manager).locator('article').first().waitFor();
  const timestamps = await timeline(manager).locator('time').allTextContents();
  assert.equal(timestamps.length, 3);

  if (baseline === '1') {
    await requestButton(manager, closedTitle).waitFor();
    assert.ok(timestamps.every(timestamp => [...timestamp.matchAll(/2026/g)].length === 2));
    await capture(manager, 'before');
    console.log('Baseline confirmed: resolved request visible and date repeated in each message.');
  } else {
    assert.equal(await active(manager).getAttribute('aria-pressed'), 'true');
    assert.equal(await requestButton(manager, closedTitle).count(), 0);
    const days = await timeline(manager).getByRole('heading', { level: 3 }).allTextContents();
    assert.deepEqual(days.map(label => label.replace(/\s/g, '')), ['06.12.2026']);
    assert.deepEqual(timestamps, ['08:04:00', '08:15:00', '08:25:00']);
    const fullLabels = await timeline(manager).locator('time').evaluateAll(nodes => nodes.map(node => node.getAttribute('aria-label')));
    assert.ok(fullLabels.every(label => /06\.\s*12\.\s*2026/.test(label ?? '')),
      'Each message retains its full date in the timestamp label');
    assert.deepEqual(await timeline(manager).locator('time').evaluateAll(nodes => nodes.map(node => node.dateTime)),
      ['2026-12-06T07:04:00.000Z', '2026-12-06T07:15:00.000Z', '2026-12-06T07:25:00.000Z']);
    await capture(manager, 'after');

    await assigned(manager).click();
    await requestButton(manager, otherTitle).waitFor({ state: 'hidden' });
    await requestButton(manager, primaryTitle).waitFor();
    await requestButton(manager, 'Obnovení pracovního přístupu').waitFor();
    assert.equal(await requestButton(manager, closedTitle).count(), 0);
    await manager.getByRole('button', { name: 'Vyřešeno', exact: true }).click();
    await requestButton(manager, closedTitle).waitFor();
    await active(manager).click();
    await requestButton(manager, primaryTitle).click();

    for (const [locale, queue, handover] of [
      ['en', 'Assigned to me', 'Prepare shift handover'],
      ['de', 'Mir zugewiesen', 'Schichtübergabe vorbereiten'],
      ['pl', 'Przypisane do mnie', 'Przygotuj przekazanie zmiany'],
      ['cs', 'Přiřazené mně', 'Připravit předání směny'],
    ]) {
      const updated = await manager.request.patch(base.origin + '/api/preferences/me', {
        data: { locale }, headers: { origin: base.origin },
      });
      assert.equal((await updated.json()).locale, locale);
      await manager.goto(base.origin + path);
      await manager.getByRole('button', { name: queue, exact: true }).waitFor();
      await manager.getByRole('button', { name: handover, exact: true }).waitFor();
    }

    await requestButton(manager, primaryTitle).click();
    const assignee = manager.getByRole('combobox', { name: 'Přiřadit žádost členovi podpory' });
    await changeRequest(manager, 'assign', () => assignee.selectOption(''));
    await manager.getByRole('button', { name: 'Nepřiřazené', exact: true }).click();
    await requestButton(manager, primaryTitle).waitFor();
    assert.equal(await requestButton(manager, closedTitle).count(), 0);
    assert.equal(await requestButton(manager, otherTitle).count(), 0);
    const claim = manager.getByRole('button', { name: 'Převzít žádost', exact: true });
    const conversation = manager.getByRole('region', { name: 'Podpora', exact: true });
    const draft = conversation.getByRole('textbox', { name: 'Odpověď účastníkovi' });
    await draft.fill('Rozepsaná odpověď během převzetí');
    await changeRequest(manager, 'assign', () => claim.click());
    await requestButton(manager, primaryTitle).waitFor({ state: 'hidden' });
    await claim.waitFor({ state: 'hidden' });
    await conversation.getByRole('heading', { name: primaryTitle, exact: true }).waitFor();
    assert.equal(await draft.inputValue(), 'Rozepsaná odpověď během převzetí');
    await changeRequest(manager, 'assign', () => assignee.selectOption(fixture.alternate));
    await active(manager).click();
    await requestButton(manager, primaryTitle).filter({ hasText: 'Dana Hájková' }).waitFor();

    const teammate = await signIn(fixture.alternateEmail);
    await assigned(teammate).click();
    await requestButton(teammate, primaryTitle).click();
    await teammate.getByRole('textbox', { name: 'Odpověď účastníkovi' }).fill(body);
    await changeRequest(teammate, 'reply', () => teammate.getByRole('button', { name: 'Odeslat odpověď' }).click());

    const participant = await signIn(fixture.requesterEmail);
    assert.equal(await assigned(participant).count(), 0);
    assert.equal(await participant.getByRole('button', { name: 'Nepřiřazené', exact: true }).count(), 0);
    const counts = await participant.request.get(api + '?page=1&queue=ACTIVE');
    assert.equal(counts.status(), 200);
    assert.equal((await counts.json()).resolvedCount, 1, 'Only this participant’s resolved requests in this operation count');
    await participant.getByRole('button', { name: 'Vyřešeno 1', exact: true }).waitFor();
    assert.equal(await requestButton(participant, otherTitle).count(), 0);
    const disallowed = await participant.request.get(api + '?page=1&queue=ASSIGNED_TO_ME');
    assert.equal(disallowed.status(), 403);
    const followup = await participant.request.get(api + `?page=1&threadId=${fixture.foreignRequest}`);
    assert.equal((await followup.json()).selectedThread, null);
    await requestButton(participant, primaryTitle).click();
    await timeline(participant).getByText(body, { exact: true }).waitFor();
    await capture(participant, 'participant-reply', [390]);
    await changeRequest(participant, 'resolve', () => participant.getByRole('button', { name: 'Označit jako vyřešené' }).click());
    await requestButton(participant, primaryTitle).waitFor({ state: 'hidden' });
    await participant.setViewportSize({ width: 390, height: 844 });
    // Navigation has no active requests, but the requester still has an active
    // task request. The empty state must describe the filter, not the entire queue.
    await participant.reload();
    const activeTask = requestButton(participant, 'Chybějící přehled úkolů');
    await activeTask.waitFor();
    const category = participant.getByRole('combobox', { name: 'Filtrovat podle kategorie' });
    await category.selectOption('NAVIGATION');
    const filteredEmpty = participant.getByText('Žádná žádost neodpovídá hledání nebo kategorii.', {
      exact: true,
    });
    await filteredEmpty.waitFor();
    await participant.getByRole('button', { name: 'Zrušit hledání a kategorii', exact: true }).click();
    await activeTask.waitFor();
    assert.equal(await category.inputValue(), 'ALL');
    assert.equal(await active(participant).getAttribute('aria-pressed'), 'true');
    await category.selectOption('NAVIGATION');
    await filteredEmpty.waitFor();
    const resolved = participant.getByRole('button', { name: 'Vyřešeno 2', exact: true });
    await resolved.click();
    await requestButton(participant, primaryTitle).waitFor();
    await requestButton(participant, closedTitle).waitFor();
    assert.equal(await resolved.getAttribute('aria-pressed'), 'true');
    assert.equal(await requestButton(participant, 'Uzavřený dotaz jiného žadatele').count(), 0);
    assert.equal(await requestButton(participant, 'Uzavřený dotaz jiné operace').count(), 0);
    await capture(participant, 'participant-resolved-queue', [390]);
    console.log('PASS: support reassignment, participant reply, closure, resolved count and requester/operation boundaries in Chromium.');
  }
  assert.deepEqual(browserErrors, []);
} finally {
  await browser.close();
}
