import assert from 'node:assert/strict';

export async function checkTimelinePagination(browser, base, width = 320) {
  const event = '0edc0b10-2a56-45a1-8678-7d93c1e3be31';
  const user = '0edc0b10-2a56-45a1-8678-7d93c1e3be32';
  const foreign = '0edc0b10-2a56-45a1-8678-7d93c1e3be33';
  const now = new Date().toISOString();
  const operation = { id: event, name: 'Isolated timeline fixture', status: 'ACTIVE', startsAt: now, endsAt: null, timezone: 'Europe/Prague' };
  const makeActivity = (n, title, type = 'case.created', eventId = event) => ({
    id: '0edc0b10-2a56-45a1-8678-7d93c1e3be' + n, eventId, occurredAt: now, title, activityType: type, visibility: 'EVENT',
  });
  const reason = 'Důvod kontroly záznamu';
  const firstItem = { ...makeActivity('34', 'Testovací založení spisu'), summary: 'A'.repeat(175), reason };
  const olderItem = makeActivity('35', 'Dřívější založení spisu');
  const unrelated = makeActivity('36', 'Jiná operace', 'case.created', foreign);
  const updatedItem = makeActivity('37', 'Aktualizovaný spis', 'case.updated');
  const path = '/events/' + event;
  const context = await browser.newContext({ serviceWorkers: 'block', locale: 'cs-CZ', viewport: { width, height: 844 } });
  try {
    await context.addCookies([{ name: 'cyris_session', value: 'fixture-only', url: base }]);
    const page = await context.newPage();
    page.setDefaultTimeout(12000);
    const errors = [];
    let olderCalls = 0;
    page.on('pageerror', err => errors.push(err.message));
    await page.route(base + '/api/**', async route => {
      const url = new URL(route.request().url());
      if (route.request().method() !== 'GET') {
        errors.push('Unexpected request in the synthetic timeline fixture');
        return route.abort();
      }
      if (url.pathname === '/api/auth/me') return route.fulfill({ json: { user: { id: user, email: 'isolated@example.invalid', displayName: 'Fixture participant' }, memberships: [{ eventId: event, status: 'ACTIVE', permissions: ['timeline.read'], roleNames: [], unitIds: [] }], platformPermissions: [] } });
      if (url.pathname === '/api/events') return route.fulfill({ json: [operation] });
      if (url.pathname === '/api/preferences/me') return route.fulfill({ json: { locale: 'cs', timezone: 'Europe/Prague' } });
      if (url.pathname === '/api/notifications') return route.fulfill({ json: { unreadCount: 0, newItems: [], earlierItems: [] } });
      if (url.pathname === '/api' + path + '/operational-holds/current') return route.fulfill({ json: { eventId: event, generatedAt: now, holds: [] } });
      if (url.pathname === '/api' + path + '/timeline') {
        const type = url.searchParams.get('type');
        const cursor = url.searchParams.get('cursor');
        if (type === 'case.updated') {
          if (cursor === 'deny') return route.fulfill({ status: 403, json: { message: 'Synthetic denial' } });
          return route.fulfill({ json: { items: [updatedItem], nextCursor: 'deny' } });
        }
        if (cursor === 'older+page/1') {
          olderCalls++;
          if (olderCalls === 1) return route.fulfill({ status: 503, json: { message: 'Synthetic temporary failure' } });
          return route.fulfill({ json: { items: [firstItem, olderItem, unrelated], nextCursor: null } });
        }
        return route.fulfill({ json: { items: [firstItem], nextCursor: 'older+page/1' } });
      }
      return route.fulfill({ status: 404, json: { message: 'Not mocked' } });
    });
    await page.goto(base + path + '/timeline', { timeout: 55000, waitUntil: 'domcontentloaded' });
    const first = page.getByText(firstItem.title, { exact: true });
    const older = page.getByText(olderItem.title, { exact: true });
    const load = page.getByRole('button', { name: 'Načíst starší události', exact: true });
    const retryNotice = page.getByRole('alert').getByText('Starší události se nepodařilo načíst.', { exact: true });
    await first.waitFor();
    const rowToggle = page.getByRole('button', { name: new RegExp(firstItem.title) });
    await rowToggle.focus();
    await page.keyboard.press('Enter');
    assert.equal(await rowToggle.getAttribute('aria-expanded'), 'true');
    const controlledId = await rowToggle.getAttribute('aria-controls');
    const details = page.locator('[id=' + JSON.stringify(controlledId) + ']');
    assert(await details.getByText(reason, { exact: false }).isVisible());
    assert(await rowToggle.evaluate(el => el === document.activeElement));
    const timeline = page.locator('.timeline-container');
    assert(await timeline.evaluate(el => el.scrollWidth <= el.clientWidth + 1), 'An unbroken summary must not make the timeline scroll horizontally');
    await page.keyboard.press('Space');
    assert.equal(await rowToggle.getAttribute('aria-expanded'), 'false');
    assert.equal(await details.isVisible(), false);
    const search=page.getByRole('textbox',{name:/Filtrovat události podle/});
    const count=page.getByRole('status').filter({hasText:'Shody v načtených událostech'});
    await search.fill('testovaci duvod');
    await first.waitFor();
    await count.filter({hasText:'Shody v načtených událostech: 1 / 1.'}).waitFor();
    await search.fill('drivejsi zalozeni');
    await page.getByText('Mezi načtenými událostmi není žádná shoda.', {exact:true}).waitFor();
    await count.filter({hasText:'Ve starších událostech mohou být další shody.'}).waitFor();
    await load.click();
    await retryNotice.waitFor();
    await search.clear();
    assert(await first.isVisible());
    await search.fill('drivejsi zalozeni');
    await load.click();
    await older.waitFor();
    assert.equal(await search.inputValue(),'drivejsi zalozeni');
    await count.filter({hasText:'Shody v načtených událostech: 1 / 2.'}).waitFor();
    assert.equal(await count.filter({hasText:'Ve starších událostech mohou být další shody.'}).count(),0);
    await search.clear();
    await first.waitFor();
    assert.equal(olderCalls, 2);
    assert.equal(await first.count(), 1);
    assert.equal(await page.getByText(unrelated.title, { exact: true }).count(), 0);
    assert.equal(await load.count(), 0);
    await page.getByRole('combobox', { name: 'Typ aktivity', exact: true }).selectOption('case.updated');
    const changed = page.getByText(updatedItem.title, { exact: true });
    await changed.waitFor();
    assert.equal(await older.count(), 0);
    await load.click();
    await page.getByRole('alert').getByText('Časovou osu se nepodařilo načíst.', { exact: true }).waitFor();
    assert.equal(await changed.count(), 0);
    assert.equal(await load.count(), 0);
    assert.deepEqual(errors, []);
    console.log('Timeline search: unaccented keywords match across fields, and loading older records finds a match without changing the query.');
    console.log(`Timeline browser regression passed: response envelope, older cursor recovery, deduplication, type scope, explicit denial and keyboard/overflow at ${width}px.`);
  } finally { await context.close(); }
}
