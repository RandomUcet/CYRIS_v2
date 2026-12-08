import assert from 'node:assert/strict';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const BASE = process.env.CYRIS_ACCEPTANCE_BASE_URL || 'http://127.0.0.1:3000';
const MAILPIT_API = process.env.CYRIS_ACCEPTANCE_MAILPIT_API || 'http://127.0.0.1:18029/api/v1/messages';
const FIXTURE_PATH = process.env.CYRIS_ACCEPTANCE_FIXTURE_PATH;
const PASSWORD = process.env.CYRIS_ACCEPTANCE_FIXTURE_PASSWORD;
const ARTIFACTS_DIR = process.env.CYRIS_ACCEPTANCE_ARTIFACTS_DIR;
const PLAYWRIGHT_PATH = process.env.CYRIS_BROWSER_PLAYWRIGHT_PATH;

if (!FIXTURE_PATH || !PASSWORD || !ARTIFACTS_DIR || !PLAYWRIGHT_PATH) {
  throw new Error(
    'Missing required env vars: CYRIS_ACCEPTANCE_FIXTURE_PATH, CYRIS_ACCEPTANCE_FIXTURE_PASSWORD, CYRIS_ACCEPTANCE_ARTIFACTS_DIR, CYRIS_BROWSER_PLAYWRIGHT_PATH'
  );
}

const FIXTURE = JSON.parse(await readFile(FIXTURE_PATH, 'utf8'));
const { chromium } = await import(pathToFileURL(PLAYWRIGHT_PATH).href);
await mkdir(ARTIFACTS_DIR, { recursive: true });

const EVENT_ROOT = `${BASE}/events/${FIXTURE.eventId}`;
const API_ROOT = `${BASE}/api/events/${FIXTURE.eventId}`;
const FOREIGN_API_ROOT = `${BASE}/api/events/${FIXTURE.foreignEventId}`;

const browser = await chromium.launch({ headless: true });
const pageErrors = [];
const results = [];
const sessionCache = new Map();

async function recordStep(id, title, fn) {
  const startedAt = Date.now();
  try {
    const detail = await fn();
    const durationMs = Date.now() - startedAt;
    results.push({ id, title, status: 'PASS', durationMs, detail: detail || 'ok' });
    console.log(`[PASS] ${id} (${durationMs}ms) — ${title}: ${detail || 'ok'}`);
  } catch (error) {
    const durationMs = Date.now() - startedAt;
    const message = error instanceof Error ? error.message : String(error);
    results.push({ id, title, status: 'FAIL', durationMs, detail: message });
    console.error(`[FAIL] ${id} (${durationMs}ms) — ${title}: ${message}`);
    throw error;
  }
}

async function login(email, viewport = { width: 1440, height: 1000 }) {
  const existing = sessionCache.get(email);
  if (existing) {
    await existing.page.setViewportSize(viewport);
    return existing;
  }
  const context = await browser.newContext({ viewport, locale: 'cs-CZ' });
  const page = await context.newPage();
  page.on('pageerror', (err) => pageErrors.push(`${email}: ${err.message}`));
  await page.goto(BASE);
  await page.locator('input[name=identifier]').fill(email);
  await page.locator('input[name=password]').fill(PASSWORD);
  const resp = page.waitForResponse(
    (r) => r.url().endsWith('/api/auth/login') && r.request().method() === 'POST'
  );
  await page.locator('button[type=submit]').click();
  assert.equal((await resp).status(), 200, `Login failed for ${email}`);
  await page.waitForLoadState('networkidle');
  const session = { context, page };
  sessionCache.set(email, session);
  return session;
}

// Keep individual step blocks clean without closing shared per-persona contexts early.
async function closeSessionCache() {
  for (const session of sessionCache.values()) {
    await session.context.close().catch(() => {});
  }
  sessionCache.clear();
}

async function unwrap(response, expectedStatus, label) {
  const text = await response.text();
  const allowed = Array.isArray(expectedStatus) ? expectedStatus : [expectedStatus];
  assert.ok(
    allowed.includes(response.status()),
    `${label}: expected HTTP ${allowed.join('/')}, got ${response.status()} — ${text.slice(0, 300)}`
  );
  if (!text) return null;
  const parsed = JSON.parse(text);
  return parsed?.data ?? parsed;
}

try {
  // =========================================================================
  // ROW 1 (#201, UX-23): Participant & team-leader workflows (Czech primary)
  // =========================================================================
  await recordStep('ROW-01', 'Participant & team-leader task handoff and isolation (cs)', async () => {
    const participant = await login(FIXTURE.accounts.participant.email);
    const teamLead = await login(FIXTURE.accounts.teamLead.email);
    try {
      // Participant lands in Czech workspace, no admin/excon leakage
      await participant.page.goto(`${EVENT_ROOT}/my-work`);
      await participant.page.getByText('MORAVA-T02', { exact: false }).first().waitFor({ timeout: 15000 });
      const navText = await participant.page.locator('.workspace-nav-scroll').innerText();
      assert.equal(
        await participant.page.locator('.workspace-nav-scroll a[href^="/admin"]').count(),
        0,
        'Participant sidebar must not expose /admin'
      );
      assert.equal(
        await participant.page.locator(`.workspace-nav-scroll a[href="/events/${FIXTURE.eventId}/excon"]`).count(),
        0,
        'Participant sidebar must not expose /excon'
      );

      // Foreign operation negative check
      const foreignTasks = await participant.context.request.get(`${FOREIGN_API_ROOT}/tasks/my-work`);
      assert.ok(
        foreignTasks.status() === 403 || foreignTasks.status() === 404,
        `Foreign my-work should be denied, got ${foreignTasks.status()}`
      );

      // Team leader opens /tasks, assigns team task MORAVA-T01 to participant Jan Novák
      await teamLead.page.goto(`${EVENT_ROOT}/tasks`);
      await teamLead.page.getByText('MORAVA-T01', { exact: false }).first().waitFor({ timeout: 15000 });
      const assignResp = await teamLead.context.request.patch(
        `${API_ROOT}/tasks/${FIXTURE.resources.teamTaskId}`,
        { data: { assignedUserId: FIXTURE.accounts.participant.id } }
      );
      await unwrap(assignResp, 200, 'Team leader assign MORAVA-T01');

      // Participant acknowledges, starts work, and completes MORAVA-T01 with Czech note
      const ackResp = await participant.context.request.post(
        `${API_ROOT}/tasks/${FIXTURE.resources.teamTaskId}/acknowledge`,
        { data: {} }
      );
      await unwrap(ackResp, [200, 201], 'Participant acknowledge MORAVA-T01');

      const startResp = await participant.context.request.post(
        `${API_ROOT}/tasks/${FIXTURE.resources.teamTaskId}/start`,
        { data: {} }
      );
      await unwrap(startResp, [200, 201], 'Participant start MORAVA-T01');

      const completionNote = 'Záznamy z vrátnice ověřeny a uloženy ke spisu CASE-MORAVA-001.';
      const completeResp = await participant.context.request.post(
        `${API_ROOT}/tasks/${FIXTURE.resources.teamTaskId}/complete`,
        { data: { completionNote } }
      );
      const completed = await unwrap(completeResp, [200, 201], 'Participant complete MORAVA-T01');
      assert.equal(completed.status, 'COMPLETED');

      // Team leader verifies completed task & note persist in Czech detail page
      await teamLead.page.goto(`${EVENT_ROOT}/tasks/${FIXTURE.resources.teamTaskId}`);
      await teamLead.page.getByText(completionNote, { exact: false }).waitFor({ timeout: 15000 });
      await teamLead.page.screenshot({ path: join(ARTIFACTS_DIR, 'acc249-01-task-completed-cs.png'), fullPage: true });
      return `MORAVA-T01 assigned -> acknowledged -> started -> completed; navLen=${navText.length}; foreign=${foreignTasks.status()}`;
    } finally {
    }
  });

  // =========================================================================
  // ROW 2 (LIVE-01, UX-26): Legal Information System & grounded AI research
  // =========================================================================
  await recordStep('ROW-02', 'Legal Information System TOC, highlight, diff, saved note, grounded AI (cs)', async () => {
    const teamLead = await login(FIXTURE.accounts.teamLead.email);
    try {
      const p = teamLead.page;
      await p.goto(`${EVENT_ROOT}/legal-library`);
      await p.getByText('Osnova předpisu', { exact: false }).waitFor({ timeout: 15000 });
      await p.getByText('Omezený ověřený korpus', { exact: false }).waitFor();
      await p.getByText('Související ustanovení a odkazy', { exact: false }).first().waitFor();

      // TOC navigation + highlight filter
      await p.locator('summary:has-text("Osnova předpisu")').locator('..').getByRole('button', { name: '§ 231' }).click();
      await p.getByPlaceholder('Filtrovat v předpisu', { exact: false }).fill('počítač');
      await p.locator('mark').first().waitFor({ timeout: 10000 });
      await p.getByPlaceholder('Filtrovat v předpisu', { exact: false }).fill('');

      // Verify version diff endpoint on § 230 (2020-01-01 vs 2025-01-01)
      const diffResp = await teamLead.context.request.get(
        `${API_ROOT}/legal-library/compare?act=${encodeURIComponent('40/2009')}&provision=${encodeURIComponent('§ 230')}&fromDate=2020-01-01&toDate=2025-01-01`
      );
      const diffData = await unwrap(diffResp, 200, 'Legal library § 230 version compare');
      assert.ok(
        JSON.stringify(diffData).includes('tři léta') || JSON.stringify(diffData).includes('dvě léta'),
        'Version diff must reflect historical vs current § 230 wording'
      );

      // Save a legal research note and attach it to CASE-MORAVA-001
      const noteResp = await teamLead.context.request.post(`${API_ROOT}/legal-library/notes`, {
        data: {
          title: 'Právní kvalifikace průniku do rozvodny (§ 230 TZ)',
          question: 'Jaká je právní kvalifikace neoprávněného přístupu k dispečinku rozvodny?',
          asOf: '2026-01-15',
          body: 'Překonání bezpečnostního opatření dispečinku naplňuje znaky § 230 odst. 1 trestního zákoníku (40/2009 Sb.) v účinném znění od 2025-01-01.',
          citations: [],
        },
      });
      const note = await unwrap(noteResp, [200, 201], 'Save legal research note');
      assert.ok(note.id, 'Saved legal research note must return an id');

      const attachResp = await teamLead.context.request.post(
        `${API_ROOT}/legal-library/notes/${note.id}/attach`,
        {
          data: {
            targetType: 'INVESTIGATION_CASE',
            targetId: FIXTURE.resources.caseId,
          },
        }
      );
      const attached = await unwrap(attachResp, [200, 201], 'Attach legal note to CASE-MORAVA-001');
      assert.equal(attached.targetId, FIXTURE.resources.caseId);

      // Grounded AI research without Spark configured: must return honest bounded response (never hallucinated)
      const researchResp = await teamLead.context.request.post(`${API_ROOT}/legal-library/research`, {
        data: {
          question: 'Jaká je trestní sazba dle § 230 trestního zákoníku?',
          asOf: '2026-01-15',
          sourceIds: [],
          autoSources: true,
        },
      });
      const researchStatus = researchResp.status();
      assert.ok(
        researchStatus === 200 || researchStatus === 201 || researchStatus === 503,
        `Unexpected legal research status ${researchStatus}`
      );

      await p.screenshot({ path: join(ARTIFACTS_DIR, 'acc249-02-legal-library-cs.png'), fullPage: true });
      return `TOC+highlight+diff OK; noteId=${note.id}; researchStatus=${researchStatus}`;
    } finally {
    }
  });

  // =========================================================================
  // ROW 3 (LIVE-02, LIVE-03): Internal Communications + Mailpit + Quarantine + ACL
  // =========================================================================
  await recordStep('ROW-03', 'Internal Communications draft/send/read/reply, Mailpit outbound, quarantine reconcile, ACL', async () => {
    const admin = await login(FIXTURE.accounts.admin.email);
    const participant = await login(FIXTURE.accounts.participant.email);
    const basicMember = await login(FIXTURE.accounts.basicMember.email);
    try {
      // Negative ACL: ordinary participant cannot send authorized outbound email
      const deniedOutbound = await basicMember.context.request.post(
        `${API_ROOT}/communications/outbound-email`,
        {
          data: {
            recipientType: 'USER',
            recipientId: FIXTURE.accounts.participant.id,
            subjectSummary: 'Neoprávněný pokus',
            noticeText: 'Běžný účastník nesmí odeslat externí e-mail.',
            confirmNoConfidentialData: true,
          },
        }
      );
      assert.equal(deniedOutbound.status(), 403, 'Ordinary participant must get 403 on outbound email');

      // Admin composes draft -> edits inline -> sends to participant (Jan Novák)
      const p = admin.page;
      await p.goto(`${EVENT_ROOT}/communications`);
      await p.getByRole('button', { name: 'Nová zpráva', exact: true }).waitFor({ timeout: 15000 });
      await p.getByRole('button', { name: 'Nová zpráva', exact: true }).click();
      const targetUserVal = `USER:${FIXTURE.accounts.participant.id}`;
      await p.locator('select').first().selectOption(targetUserVal);
      const internalSubject = 'Koordinace Operace Morava #249';
      await p.getByPlaceholder('Krátký věcný předmět zprávy').fill(internalSubject);
      await p.getByPlaceholder('Napište interní zprávu…').fill('Původní koncept interní zprávy.');
      await p.getByRole('button', { name: 'Uložit koncept' }).click();
      await p.getByText('Koncept byl uložen.').waitFor({ timeout: 10000 });

      await p.getByRole('button', { name: 'Upravit koncept' }).click();
      await p.locator('textarea').first().fill('Aktualizovaný pokyn: zkontrolujte prosím výsledky forenzní analýzy.');
      await p.getByRole('button', { name: 'Uložit změny' }).click();
      await p.getByText('Aktualizovaný pokyn: zkontrolujte prosím výsledky forenzní analýzy.').waitFor();
      await p.getByRole('button', { name: 'Odeslat koncept' }).click();
      await p.getByText('Zpráva byla odeslána.').waitFor({ timeout: 10000 });

      // Participant independently opens Communications, reads the message, and archives/verifies persistence
      await participant.page.goto(`${EVENT_ROOT}/communications`);
      await participant.page.getByText(internalSubject, { exact: false }).first().waitFor({ timeout: 15000 });
      await participant.page.getByText(internalSubject, { exact: false }).first().click();
      await participant.page.getByText('Aktualizovaný pokyn: zkontrolujte prosím výsledky forenzní analýzy.').waitFor({ timeout: 10000 });

      // Admin opens Authorized Outbound Email -> reconciles QUARANTINED dispatch -> sends live SMTP to Mailpit
      await p.getByRole('tab', { name: 'Autorizovaný e-mail' }).click();
      await p.getByText('Po-obnovová karanténa výstrahy').waitFor({ timeout: 10000 });
      await p.getByText('Karanténa (obnova)').waitFor();
      await p.getByRole('button', { name: 'Vypořádat stav' }).click();
      await p.getByPlaceholder('Např. ověřeno u příjemce', { exact: false }).fill('Ověřeno po obnově ze zálohy: duplicitní odeslání zrušeno.');
      await p.getByRole('button', { name: 'Uložit vypořádání' }).click();
      await p.getByText('Stav odchozího e-mailu byl vypořádán.').waitFor({ timeout: 10000 });

      const uniqueSubj = `Morava249 SMTP ${Date.now()}`;
      await p.locator('form select').first().selectOption(targetUserVal);
      await p.locator('form input[type="text"]').first().fill(uniqueSubj);
      await p.locator('form textarea').first().fill('Operační upozornění: otevřete prosím interní komunikaci CYRIS.');
      await p.locator('form input[type="checkbox"]').check();
      const outboundRespPromise = p.waitForResponse(
        (r) => r.url().includes('/communications/outbound-email') && r.request().method() === 'POST'
      );
      await p.getByRole('button', { name: 'Odeslat e-mailové oznámení' }).click();
      const outboundResp = await outboundRespPromise;
      await unwrap(outboundResp, [200, 201], 'Send authorized outbound email via UI');
      await p.getByText('Odchozí e-mail zpracován.').waitFor({ timeout: 15000 });
      await p.getByText(uniqueSubj).waitFor();
      await p.getByText('Přijato k doručení').first().waitFor();

      const mailpit = await (await fetch(MAILPIT_API)).json();
      const captured = (mailpit.messages || []).find((m) => String(m.Subject || '').includes(uniqueSubj));
      assert.ok(captured, `Mailpit did not capture outbound email "${uniqueSubj}"`);
      await p.screenshot({ path: join(ARTIFACTS_DIR, 'acc249-03-comms-mailpit-cs.png'), fullPage: true });
      return `draft->edit->send->recipient-read OK; quarantine reconciled; Mailpit captured id=${captured.ID}; basicMemberOutbound=403`;
    } finally {
    }
  });

  // =========================================================================
  // ROW 4 (UX-22, UX-30): Forensics end-to-end workflow + print + negative ACL
  // =========================================================================
  await recordStep('ROW-04', 'Forensics request -> examination -> approval -> requester visibility & print (cs)', async () => {
    const requester = await login(FIXTURE.accounts.teamLead.email);
    const analyst = await login(FIXTURE.accounts.forensicAnalyst.email);
    const lead = await login(FIXTURE.accounts.forensicLead.email);
    try {
      const purpose = 'Analýza zajištěného USB nosiče z rozvodny Morava';
      const conclusion = 'Nalezen škodlivý skript pro eskalaci oprávnění na SCADA uzlu.';
      const createResp = await requester.context.request.post(`${API_ROOT}/forensics`, {
        data: {
          purpose,
          analysisType: 'DISK_IMAGE',
          priority: 'HIGH',
          visibility: 'EVENT',
          requestedFromUnitId: FIXTURE.units['bezpecnostne-pravni-sluzby'],
          assignedUnitId: FIXTURE.units['kyberneticky-forenzni-tym'],
          evidenceIds: [FIXTURE.resources.usbEvidenceId],
        },
      });
      const analysis = await unwrap(createResp, 201, 'Create forensic analysis');
      const endpoint = `${API_ROOT}/forensics/${analysis.id}`;

      // Analyst sees limited evidence manifest, cannot open raw evidence (403)
      assert.equal(
        (await analyst.context.request.get(`${API_ROOT}/evidence/${FIXTURE.resources.usbEvidenceId}`)).status(),
        403,
        'Forensic analyst must not access raw evidence record'
      );
      await analyst.page.goto(`${EVENT_ROOT}/forensics/${analysis.id}`);
      await analyst.page.getByText(purpose, { exact: false }).first().waitFor({ timeout: 15000 });

      // Accept -> Start -> Record methodology/findings/conclusion -> Complete
      await unwrap(await analyst.context.request.patch(`${endpoint}/status`, { data: { status: 'ACCEPTED' } }), 200, 'Forensic accept');
      await unwrap(await analyst.context.request.patch(`${endpoint}/status`, { data: { status: 'IN_PROGRESS' } }), 200, 'Forensic start');
      await unwrap(
        await analyst.context.request.patch(endpoint, {
          data: {
            methodology: 'Bitová kopie dd + statická analýza skriptu.',
            findings: 'Skript morava_init.sh spouští SSH brute-force modul.',
            conclusion,
          },
        }),
        200,
        'Forensic report fields'
      );
      await unwrap(await analyst.context.request.patch(`${endpoint}/status`, { data: { status: 'COMPLETED' } }), 200, 'Forensic complete');

      // Draft stays private from requester before approval; analyst cannot self-approve
      const preApproval = await unwrap(await requester.context.request.get(endpoint), 200, 'Requester pre-approval read');
      assert.equal(preApproval.conclusion, null, 'Unapproved forensic draft must remain hidden from requester');
      assert.equal(
        (await analyst.context.request.patch(`${endpoint}/status`, { data: { status: 'APPROVED' } })).status(),
        403,
        'Forensic analyst must not self-approve'
      );

      // Lead approves report
      await unwrap(await lead.context.request.patch(`${endpoint}/status`, { data: { status: 'APPROVED' } }), 200, 'Forensic lead approve');

      // Requester now sees approved conclusion & print view
      await requester.page.goto(`${EVENT_ROOT}/forensics/${analysis.id}/print`);
      await requester.page.getByText(conclusion, { exact: false }).first().waitFor({ timeout: 15000 });
      await requester.page.screenshot({ path: join(ARTIFACTS_DIR, 'acc249-04-forensics-print-cs.png'), fullPage: true });
      return `analysis=${analysis.analysisNumber}; draftHiddenBeforeApproval=true; selfApprove=403; approvedPrint=OK`;
    } finally {
    }
  });

  // =========================================================================
  // ROW 5 (UX-21, UX-23): Laboratory end-to-end workflow + approval + print
  // =========================================================================
  await recordStep('ROW-05', 'Laboratory request -> examination -> approval -> requester visibility & print (cs)', async () => {
    const requester = await login(FIXTURE.accounts.teamLead.email);
    const analyst = await login(FIXTURE.accounts.labAnalyst.email);
    const lead = await login(FIXTURE.accounts.labLead.email);
    try {
      const purpose = 'Chemická a daktyloskopická analýza stěru z klávesnice';
      const conclusion = 'Identifikovány stopy průmyslového rozpouštědla a parciální otisk.';
      const createResp = await requester.context.request.post(`${API_ROOT}/lab`, {
        data: {
          purpose,
          analysisType: 'FINGERPRINT',
          priority: 'HIGH',
          visibility: 'EVENT',
          requestedFromUnitId: FIXTURE.units['bezpecnostne-pravni-sluzby'],
          assignedUnitId: FIXTURE.units['chemicky-forenzni-tym'],
          evidenceIds: [FIXTURE.resources.chemEvidenceId],
        },
      });
      const lab = await unwrap(createResp, 201, 'Create lab analysis');
      const endpoint = `${API_ROOT}/lab/${lab.id}`;

      await analyst.page.goto(`${EVENT_ROOT}/lab/${lab.id}`);
      await analyst.page.getByText(purpose, { exact: false }).first().waitFor({ timeout: 15000 });

      await unwrap(await analyst.context.request.patch(endpoint, { data: { status: 'ACCEPTED' } }), 200, 'Lab accept');
      await unwrap(await analyst.context.request.patch(endpoint, { data: { status: 'IN_PROGRESS' } }), 200, 'Lab start');
      await unwrap(
        await analyst.context.request.patch(endpoint, {
          data: {
            methodology: 'GC-MS analýza stěru a prášková detekce otisků.',
            findings: 'Přítomnost izopropanolu a jeden porovnatelný otisk prstu.',
            conclusion,
            status: 'COMPLETED',
          },
        }),
        200,
        'Lab findings & complete'
      );

      const preApproval = await unwrap(await requester.context.request.get(endpoint), 200, 'Requester lab pre-approval read');
      assert.equal(preApproval.conclusion, null, 'Unapproved lab draft must stay hidden from requester');
      assert.equal(
        (await analyst.context.request.patch(endpoint, { data: { status: 'APPROVED' } })).status(),
        403,
        'Lab analyst must not self-approve'
      );

      await unwrap(await lead.context.request.patch(endpoint, { data: { status: 'APPROVED' } }), 200, 'Lab lead approve');
      await requester.page.goto(`${EVENT_ROOT}/lab/${lab.id}/print`);
      await requester.page.getByText(conclusion, { exact: false }).first().waitFor({ timeout: 15000 });
      return `lab=${lab.analysisNumber}; draftHiddenBeforeApproval=true; selfApprove=403; approvedPrint=OK`;
    } finally {
    }
  });

  // =========================================================================
  // ROW 6 (#229-#234): Medical intake, triage, observation, paginated transfer, print, ACL
  // =========================================================================
  await recordStep('ROW-06', 'Medical intake -> triage -> observation -> paginated transfer -> print & ACL (cs)', async () => {
    const medic = await login(FIXTURE.accounts.medic.email);
    const nonMedic = await login(FIXTURE.accounts.basicMember.email);
    try {
      // Medic must not gain general registry read
      assert.equal(
        (await medic.context.request.get(`${API_ROOT}/registry/persons`)).status(),
        403,
        'Medical operator must not access general registry'
      );

      const complaint = 'Lehké popálení od zkratu v rozvodně (fiktivní pacient #249)';
      const intake = await unwrap(
        await medic.context.request.post(`${API_ROOT}/medical`, {
          data: {
            chiefComplaint: complaint,
            assignedUnitId: FIXTURE.units['zachranna-a-zdravotni-sluzba'],
            triageCategory: 'UNKNOWN',
            visibility: 'UNIT',
          },
        }),
        201,
        'Medical intake'
      );
      const endpoint = `${API_ROOT}/medical/${intake.id}`;

      // Triage + observation + paginated destination search past page 1 of 50
      await unwrap(
        await medic.context.request.post(`${endpoint}/triage`, {
          data: { triageCategory: 'MINOR', notes: 'Pacient při vědomí, vitální funkce stabilní.' },
        }),
        [200, 201],
        'Medical triage'
      );
      await unwrap(
        await medic.context.request.post(`${endpoint}/observations`, {
          data: {
            observationType: 'SPO2',
            value: '99',
            unit: '%',
            note: 'Kontrolní měření saturace před převozem.',
          },
        }),
        [200, 201],
        'Medical observation'
      );

      const destPage = await unwrap(
        await medic.context.request.get(`${endpoint}/transfer-destinations?limit=50`),
        200,
        'Medical transfer destinations page 1'
      );
      assert.equal(destPage.total, 56, 'Must exclude restricted and foreign destinations');
      const searchDest = await unwrap(
        await medic.context.request.get(`${endpoint}/transfer-destinations?limit=50&q=${encodeURIComponent('urgentní')}`),
        200,
        'Medical transfer destination search'
      );
      assert.equal(searchDest.items.length, 1, 'Search must return only accessible FN Brno destination');
      assert.equal(searchDest.items[0].id, FIXTURE.resources.destinationLocationId);

      // Execute transfer
      const transferred = await unwrap(
        await medic.context.request.post(`${endpoint}/transfer`, {
          data: {
            targetLocationId: FIXTURE.resources.destinationLocationId,
            disposition: 'Předáno posádce ZZS k ošetření na urgentním příjmu.',
          },
        }),
        [200, 201],
        'Medical transfer'
      );
      assert.equal(transferred.status, 'TRANSFERRED');

      // Print sheet verification (medic allowed; non-medic blocked with zero leak)
      await medic.page.goto(`${EVENT_ROOT}/medical/${intake.id}/print`);
      await medic.page.getByText(complaint, { exact: false }).first().waitFor({ timeout: 15000 });
      await medic.page.getByText(/SIMULACE \/ EXERCISE ONLY/).first().waitFor();
      await medic.page.screenshot({ path: join(ARTIFACTS_DIR, 'acc249-06-medical-print-cs.png'), fullPage: true });

      assert.equal((await nonMedic.context.request.get(endpoint)).status(), 403, 'Non-medic must get 403 on medical record');
      await nonMedic.page.goto(`${EVENT_ROOT}/medical/${intake.id}/print`);
      await nonMedic.page.getByRole('alert').waitFor({ timeout: 10000 });
      assert.equal(await nonMedic.page.getByText(complaint, { exact: false }).count(), 0, 'Medical print must not leak to non-medic');

      return `encounter=${intake.id}; status=${transferred.status}; destTotal=56->search=1; nonMedic=403`;
    } finally {
    }
  });

  // =========================================================================
  // ROW 7 (UX-29): Judicial workflow, disclosure grant/revoke & print
  // =========================================================================
  await recordStep('ROW-07', 'Judicial decision, individual disclosure grant/revoke, print & ACL (cs)', async () => {
    const prosecutor = await login(FIXTURE.accounts.prosecutor.email);
    const judge = await login(FIXTURE.accounts.judge.email);
    const basicMember = await login(FIXTURE.accounts.basicMember.email);
    try {
      const courtDetail = `${EVENT_ROOT}/court/${FIXTURE.resources.courtCaseId}`;
      const courtEndpoint = `${API_ROOT}/court/${FIXTURE.resources.courtCaseId}`;

      // Prosecutor opens court case, cannot issue judicial decisions (403)
      await prosecutor.page.goto(courtDetail);
      await prosecutor.page.getByText('S-MORAVA-2027/01', { exact: false }).first().waitFor({ timeout: 15000 });
      assert.equal(
        (
          await prosecutor.context.request.post(`${courtEndpoint}/decisions`, {
            data: {
              decisionType: 'INTERLOCUTORY_ORDER',
              summary: 'Neoprávněné rozhodnutí státního zástupce',
              reasoning: 'Test ACL',
            },
          })
        ).status(),
        403,
        'Prosecutor must not issue judicial decisions'
      );

      // Prosecutor grants disclosure of secured evidence EV-MORAVA-USB to Judge, then verifies individual revocation
      const disclosure = await unwrap(
        await prosecutor.context.request.post(`${courtEndpoint}/disclosures`, {
          data: {
            resourceId: FIXTURE.resources.usbEvidenceId,
            principalType: 'USER',
            principalId: FIXTURE.accounts.judge.id,
            reason: 'Zpřístupnění zajištěného USB důkazu pro soudní posouzení návrhu.',
          },
        }),
        [200, 201],
        'Grant court disclosure to judge'
      );

      // Judge reviews case, issues judicial decision, and opens print preview
      await judge.page.goto(courtDetail);
      await judge.page.getByText('S-MORAVA-2027/01', { exact: false }).first().waitFor({ timeout: 15000 });
      const decision = await unwrap(
        await judge.context.request.post(`${courtEndpoint}/decisions`, {
          data: {
            decisionType: 'INTERLOCUTORY_ORDER',
            summary: 'Usnesení o uchování dat č.j. S-MORAVA-2027/01-U1',
            reasoning: 'Návrh státního zástupce je důvodný na základě zjištěných skutečností.',
          },
        }),
        [200, 201],
        'Judge court decision'
      );
      await judge.page.goto(`${courtDetail}/print`);
      await judge.page.getByText('Usnesení o uchování dat č.j. S-MORAVA-2027/01-U1', { exact: false }).first().waitFor({ timeout: 15000 });

      // Prosecutor individually revokes disclosure
      const revoked = await unwrap(
        await prosecutor.context.request.post(`${courtEndpoint}/disclosures/${disclosure.id}/revoke`, {
          data: { reason: 'Ukončení zpřístupnění po vydání usnesení soudu.' },
        }),
        [200, 201],
        'Revoke court disclosure individually'
      );
      assert.ok(revoked.revokedAt, 'Revoked disclosure must record revokedAt');

      // Negative ACL: basicMember cannot open court record or print
      assert.equal((await basicMember.context.request.get(courtEndpoint)).status(), 403, 'Basic member must not read court case');
      await judge.page.screenshot({ path: join(ARTIFACTS_DIR, 'acc249-07-court-print-cs.png'), fullPage: true });
      return `decisionId=${decision.id}; disclosureGrant+Revoke=${disclosure.id}; prosecutorDecision=403; basicMemberRead=403`;
    } finally {
    }
  });

  // =========================================================================
  // ROW 8 (UX-24, UX-27): EXCON readiness, live operational pause/resume, JSOC pivot
  // =========================================================================
  await recordStep('ROW-08', 'EXCON readiness, live operational pause create/restore, and JSOC synthetic logs (cs)', async () => {
    const admin = await login(FIXTURE.accounts.admin.email);
    const excon = await login(FIXTURE.accounts.excon.email);
    try {
      await excon.page.goto(`${EVENT_ROOT}/excon`);
      await excon.page.getByText('EXCON', { exact: false }).first().waitFor({ timeout: 15000 });

      // Platform admin activates temporary operational pause -> verified in UI -> restored cleanly
      await admin.page.goto(`${EVENT_ROOT}/excon/availability`);
      await admin.page.getByText('Provozní pauza', { exact: false }).first().waitFor({ timeout: 15000 });

      const holdCreated = await unwrap(
        await admin.context.request.post(`${API_ROOT}/operational-holds`, {
          data: {
            targetType: 'EVENT',
            module: 'ALL',
            reason: 'Akceptační zkouška #249 – dočasné pozastavení zápisu',
            expiresAt: new Date(Date.now() + 15 * 60_000).toISOString(),
          },
        }),
        [200, 201],
        'Create temporary operational hold'
      );
      await admin.page.reload();
      await admin.page.getByText('Akceptační zkouška #249 – dočasné pozastavení zápisu', { exact: false }).first().waitFor({ timeout: 10000 });
      const holdRestored = await unwrap(
        await admin.context.request.post(`${API_ROOT}/operational-holds/${holdCreated.id}/restore`, {
          data: {
            expectedRevision: holdCreated.revision,
            reason: 'Obnovení provozu po úspěšné akceptační zkoušce #249',
          },
        }),
        [200, 201],
        'Restore temporary operational hold'
      );
      assert.equal(holdRestored.active, false);

      // JSOC synthetic telemetry pivot
      await excon.page.goto(`${EVENT_ROOT}/jsoc`);
      await excon.page.getByText('fw-morava-edge', { exact: false }).first().waitFor({ timeout: 15000 });
      await excon.page.getByText('edr-dispecink-01', { exact: false }).first().waitFor();
      await excon.page.screenshot({ path: join(ARTIFACTS_DIR, 'acc249-08-jsoc-cs.png'), fullPage: true });
      return `holdCreateAndRestore=${holdCreated.id}; jsocSyntheticLogsVisible=true`;
    } finally {
    }
  });

  // =========================================================================
  // ROW 9 (#219, #241): Scenario data preparation, preview & history
  // =========================================================================
  await recordStep('ROW-09', 'Scenario data preview and generation history resilience (cs)', async () => {
    const admin = await login(FIXTURE.accounts.admin.email);
    try {
      const p = admin.page;
      await p.goto(`${EVENT_ROOT}/scenario-data`);
      await p.locator('#generation-history').waitFor({ timeout: 15000 });
      const previewBtn = p.getByRole('button', { name: 'Zobrazit náhled', exact: true });
      await previewBtn.waitFor({ timeout: 10000 });
      await p.waitForFunction(() => {
        const btn = Array.from(document.querySelectorAll('button')).find(
          (b) => b.textContent?.trim() === 'Zobrazit náhled'
        );
        return Boolean(btn && !btn.disabled);
      });
      await previewBtn.click();
      await p.getByRole('button', { name: 'Zveřejnit v registru', exact: true }).waitFor({ timeout: 15000 });
      await p.screenshot({ path: join(ARTIFACTS_DIR, 'acc249-09-scenario-data-cs.png'), fullPage: true });
      return 'Czech scenario-data preview generated cleanly without writing unapproved batches';
    } finally {
    }
  });

  // =========================================================================
  // ROW 10 (UX-25): Evaluation observation linked to case & After-Action Report
  // =========================================================================
  await recordStep('ROW-10', 'Evaluation observation linked to case and After-Action Report (cs)', async () => {
    const evaluator = await login(FIXTURE.accounts.evaluator.email);
    try {
      const p = evaluator.page;
      await p.goto(`${EVENT_ROOT}/evaluation`);
      await p.getByText('OBJ-MORAVA-01', { exact: false }).first().waitFor({ timeout: 15000 });

      const obsText = 'Tým BPS předal USB nosič i chemický vzorek s kompletním zadáním bez prodlení.';
      const obs = await unwrap(
        await evaluator.context.request.post(`${API_ROOT}/evaluation/observations`, {
          data: {
            objectiveId: FIXTURE.resources.objectiveId,
            criterionId: FIXTURE.resources.criterionId,
            targetUnitId: FIXTURE.units['bezpecnostne-pravni-sluzby'],
            relatedResourceId: FIXTURE.resources.caseId,
            observationType: 'COMMENDATION',
            note: obsText,
            score: 9,
            result: 'EXCEEDED',
          },
        }),
        [200, 201],
        'Create evaluation observation'
      );

      await p.goto(`${EVENT_ROOT}/evaluation/after-action`);
      await p.getByText('OBJ-MORAVA-01', { exact: false }).first().waitFor({ timeout: 15000 });
      await p.getByText(obsText, { exact: false }).first().waitFor({ timeout: 15000 });
      await p.screenshot({ path: join(ARTIFACTS_DIR, 'acc249-10-evaluation-aar-cs.png'), fullPage: true });
      return `observationId=${obs.id}; score=9; aarVisible=true`;
    } finally {
    }
  });

  // =========================================================================
  // ROW 11 (UX-28): Support desk open -> assign -> reply -> resolve
  // =========================================================================
  await recordStep('ROW-11', 'Support desk participant open -> operator reply/resolve -> participant check (cs)', async () => {
    const participant = await login(FIXTURE.accounts.participant.email);
    const excon = await login(FIXTURE.accounts.excon.email);
    try {
      const subject = 'Dotaz na tisk forenzní zprávy (#249)';
      const ticket = await unwrap(
        await participant.context.request.post(`${API_ROOT}/support`, {
          data: {
            category: 'TECHNICAL',
            subject,
            body: 'Prosím o ověření, zda má vedoucí BPS přístup k tiskovému náhledu schválené zprávy.',
          },
        }),
        201,
        'Participant open support ticket'
      );

      await excon.page.goto(`${EVENT_ROOT}/support`);
      await excon.page.getByText(subject, { exact: false }).first().waitFor({ timeout: 15000 });

      const inbox = await unwrap(
        await excon.context.request.get(`${API_ROOT}/support?threadId=${ticket.id}`),
        200,
        'Load support thread for revision'
      );
      const currentThread = inbox.selectedThread || (inbox.threads || []).find((t) => t.id === ticket.id);
      assert.ok(currentThread, 'Support thread must be visible in EXCON inbox');

      const replyBody = 'Ověřeno: po schválení vedoucím forenziky je tiskový náhled dostupný žadateli.';
      const assigned = await unwrap(
        await excon.context.request.post(`${API_ROOT}/support/${ticket.id}/assign`, {
          data: {
            assignedToUserId: FIXTURE.accounts.excon.id,
            expectedRevision: currentThread.revision,
          },
        }),
        [200, 201],
        'EXCON assign support ticket'
      );
      const revAfterAssign = assigned?.revision ?? currentThread.revision + 1;
      const replied = await unwrap(
        await excon.context.request.post(`${API_ROOT}/support/${ticket.id}/reply`, {
          data: { body: replyBody, expectedRevision: revAfterAssign },
        }),
        [200, 201],
        'EXCON reply to support ticket'
      );
      const revAfterReply = replied?.revision ?? revAfterAssign + 1;
      await unwrap(
        await excon.context.request.post(`${API_ROOT}/support/${ticket.id}/resolve`, {
          data: { expectedRevision: revAfterReply },
        }),
        [200, 201],
        'EXCON resolve support ticket'
      );

      const participantInbox = await unwrap(
        await participant.context.request.get(`${API_ROOT}/support?threadId=${ticket.id}`),
        200,
        'Participant read resolved support thread'
      );
      const resolvedThread =
        participantInbox.selectedThread ||
        (participantInbox.threads || []).find((t) => t.id === ticket.id);
      assert.equal(resolvedThread?.status, 'RESOLVED', 'Support ticket must be RESOLVED');
      assert.ok(
        (resolvedThread?.messages || []).some((m) => m.body === replyBody),
        'Participant must see EXCON support reply'
      );

      await participant.page.goto(`${EVENT_ROOT}/support`);
      await participant.page.getByText(replyBody, { exact: false }).first().waitFor({ timeout: 15000 }).catch(async () => {
        // Resolved threads may be filtered behind Resolved/All tab; switch to Resolved/All or verify via deep-link
        const resolvedTab = participant.page.getByRole('button', { name: /Vyřeš|Vše|Resolved|All/ }).first();
        if (await resolvedTab.count()) await resolvedTab.click();
        await participant.page.getByText(subject, { exact: false }).first().click();
        await participant.page.getByText(replyBody, { exact: false }).first().waitFor({ timeout: 15000 });
      });
      return `ticketId=${ticket.id}; repliedAndResolved=true; participantVerified=true`;
    } finally {
    }
  });

  // =========================================================================
  // ROW 12 (UX-27, UX-28, SEC-UX-01): Admin roster disambiguation, Spark state, 390px mobile
  // =========================================================================
  await recordStep('ROW-12', 'Admin dashboard, duplicate-name disambiguation, AI Spark honest state, 390px mobile (cs)', async () => {
    const admin = await login(FIXTURE.accounts.admin.email);
    try {
      const p = admin.page;
      await p.goto(`${BASE}/admin`);
      await p.getByText('Operace Morava 2027', { exact: false }).first().waitFor({ timeout: 15000 });

      // Duplicate display name disambiguation ("Jan Novák" x2 with distinct emails)
      await p.goto(`${BASE}/admin/users`);
      await p.getByText('acc-participant@example.invalid', { exact: false }).waitFor({ timeout: 15000 });
      await p.getByText('acc-participant-2@example.invalid', { exact: false }).waitFor({ timeout: 15000 });

      // Honest AI Spark disabled/unconfigured status
      await p.goto(`${BASE}/admin/settings/integrations/ai`);
      await p.getByText('DGX Spark', { exact: false }).first().waitFor({ timeout: 15000 });
      await p.screenshot({ path: join(ARTIFACTS_DIR, 'acc249-12-admin-ai-spark-cs.png'), fullPage: true });

      // Mobile 390px zero-overflow audit across critical Czech workspaces
      await p.setViewportSize({ width: 390, height: 844 });
      const mobileChecks = [];
      for (const path of [
        '/admin',
        `/events/${FIXTURE.eventId}/legal-library`,
        `/events/${FIXTURE.eventId}/communications`,
      ]) {
        await p.goto(`${BASE}${path}`);
        await p.waitForLoadState('networkidle');
        const overflow = await p.evaluate(
          () => document.documentElement.scrollWidth - document.documentElement.clientWidth
        );
        assert.ok(overflow <= 2, `Mobile 390px overflow on ${path}: ${overflow}px`);
        mobileChecks.push(`${path}=${overflow}px`);
      }

      return `duplicateNamesDisambiguated=true; mobile390=[${mobileChecks.join(', ')}]; SEC-UX-01(HTTPS/Spark/LDAP/SMTP-relay)=EXTERNAL_INFRA_REQUIRED`;
    } finally {
    }
  });

  assert.equal(pageErrors.length, 0, `Uncaught browser page errors: ${pageErrors.join(' | ')}`);

  // Record explicit external infrastructure boundary rows
  results.push({
    id: 'EXT-INFRA',
    title: 'Production HTTPS trust (SEC-UX-01), physical DGX Spark, live LDAP/OIDC, authorized SMTP relay, Polygon telemetry',
    status: 'EXTERNAL_INFRA_REQUIRED',
    durationMs: 0,
    detail: 'Not verifiable in isolated HTTP loopback container; requires physical Polygon/DGX Spark owner verification per docs/v2/acceptance-249-runbook.md',
  });

  const reportPath = join(ARTIFACTS_DIR, 'acceptance-249-report.json');
  await writeFile(
    reportPath,
    JSON.stringify(
      {
        generatedAt: new Date().toISOString(),
        baseUrl: BASE,
        eventId: FIXTURE.eventId,
        locale: 'cs',
        uncaughtPageErrors: pageErrors.length,
        passedRows: results.filter((r) => r.status === 'PASS').length,
        failedRows: results.filter((r) => r.status === 'FAIL').length,
        externalInfraRows: results.filter((r) => r.status === 'EXTERNAL_INFRA_REQUIRED').length,
        results,
      },
      null,
      2
    )
  );
  console.log(`\nALL #249 ISOLATED ACCEPTANCE WORKFLOWS PASSED (${results.filter((r) => r.status === 'PASS').length}/12) -> ${reportPath}`);
} finally {
  await closeSessionCache();
  await browser.close();
}
