import { createHash, randomUUID } from 'node:crypto';
import { writeFile } from 'node:fs/promises';
import { argon2id, hash } from 'argon2';
import {
  addMissingEventTemplates,
  closeDatabaseConnection,
  getDbClient,
  sql,
} from '@cyris/db';
import { bootstrapSystem } from './system-bootstrap.js';

const sha = (value: string) => createHash('sha256').update(value).digest('hex');

async function main() {
  const url = process.env.DATABASE_URL;
  const output = process.env.CYRIS_ACCEPTANCE_FIXTURE_PATH;
  const password = process.env.CYRIS_ACCEPTANCE_FIXTURE_PASSWORD;

  if (
    process.env.CYRIS_TEST_DATABASE_ISOLATED !== 'true' ||
    !url ||
    !output ||
    !password
  ) {
    throw new Error(
      'Isolated acceptance database required (set CYRIS_TEST_DATABASE_ISOLATED=true, DATABASE_URL, CYRIS_ACCEPTANCE_FIXTURE_PATH, CYRIS_ACCEPTANCE_FIXTURE_PASSWORD)'
    );
  }

  const parsed = new URL(url);
  if (
    (parsed.hostname !== '127.0.0.1' && parsed.hostname !== 'localhost') ||
    parsed.pathname !== '/cyris_acceptance_249'
  ) {
    throw new Error(
      `Refusing non-isolated acceptance database target: ${parsed.hostname}${parsed.pathname} (expected loopback /cyris_acceptance_249)`
    );
  }

  const db = getDbClient();
  if (
    (await db.execute(sql`SELECT id FROM events LIMIT 1`)).length ||
    (await db.execute(sql`SELECT id FROM users LIMIT 1`)).length
  ) {
    throw new Error('Acceptance fixture database must be empty before seeding');
  }

  await bootstrapSystem(db, {});

  const eventId = randomUUID();
  const archivedEventId = randomUUID();
  const foreignEventId = randomUUID();

  const adminId = randomUUID();
  const exconId = randomUUID();
  const teamLeadId = randomUUID();
  const participantId = randomUUID();
  const participantDupId = randomUUID();
  const [forensicAnalystId, forensicLeadId] = [randomUUID(), randomUUID()].sort() as [string, string];
  const [labAnalystId, labLeadId] = [randomUUID(), randomUUID()].sort() as [string, string];
  const medicId = randomUUID();
  const prosecutorId = randomUUID();
  const judgeId = randomUUID();
  const evaluatorId = randomUUID();
  const basicMemberId = randomUUID();

  const accounts = {
    admin: { id: adminId, email: 'acc-admin@example.invalid', name: 'Správce Platformy' },
    excon: { id: exconId, email: 'acc-excon@example.invalid', name: 'Řídící Štáb EXCON' },
    teamLead: { id: teamLeadId, email: 'acc-bps-lead@example.invalid', name: 'Petra Králová' },
    participant: { id: participantId, email: 'acc-participant@example.invalid', name: 'Jan Novák' },
    participantDup: { id: participantDupId, email: 'acc-participant-2@example.invalid', name: 'Jan Novák' },
    forensicAnalyst: { id: forensicAnalystId, email: 'acc-cyber@example.invalid', name: 'Lukáš Dvořák' },
    forensicLead: { id: forensicLeadId, email: 'acc-cyber-lead@example.invalid', name: 'Markéta Černá' },
    labAnalyst: { id: labAnalystId, email: 'acc-chem@example.invalid', name: 'Tomáš Veselý' },
    labLead: { id: labLeadId, email: 'acc-chem-lead@example.invalid', name: 'Hana Svobodová' },
    medic: { id: medicId, email: 'acc-medic@example.invalid', name: 'MUDr. Pavel Horák' },
    prosecutor: { id: prosecutorId, email: 'acc-prosecutor@example.invalid', name: 'JUDr. Klára Benešová' },
    judge: { id: judgeId, email: 'acc-judge@example.invalid', name: 'JUDr. Martin Pokorný' },
    evaluator: { id: evaluatorId, email: 'acc-evaluator@example.invalid', name: 'Eva Němcová' },
    basicMember: { id: basicMemberId, email: 'acc-member@example.invalid', name: 'Ondřej Fiala' },
  };

  const incidentId = randomUUID();
  const caseId = randomUUID();
  const usbEvidenceId = randomUUID();
  const chemEvidenceId = randomUUID();
  const teamTaskId = randomUUID();
  const ownTaskId = randomUUID();
  const foreignTaskId = randomUUID();
  const destinationLocationId = randomUUID();
  const courtCaseId = randomUUID();
  const objectiveId = randomUUID();
  const criterionId = randomUUID();
  const quarantinedDispatchId = randomUUID();
  const snapshotId = `acc249-snap-${randomUUID().slice(0, 8)}`;

  const units: Record<string, string> = {};
  const passwordHash = await hash(password, {
    type: argon2id,
    memoryCost: 65536,
    timeCost: 3,
    parallelism: 4,
  });

  await db.transaction(async (tx) => {
    // 1. Events (Czech primary locale)
    await tx.execute(sql`
      INSERT INTO events (id, slug, name, description, status, default_locale) VALUES
        (${eventId}, 'operace-morava-2027', 'Operace Morava 2027', 'Izolovaný akceptační scénář #249 pro CzechCybertron 2027 (fiktivní data)', 'ACTIVE', 'cs'),
        (${archivedEventId}, 'operace-vltava-2026', 'Operace Vltava 2026 (archiv)', 'Archivované cvičení pro ověření filtru a archivní izolace', 'ARCHIVED', 'cs'),
        (${foreignEventId}, 'operace-labe-2027', 'Operace Labe 2027 (cizí)', 'Cizí aktivní cvičení pro negativní testy izolace', 'ACTIVE', 'cs')
    `);

    // 2. Fictional users with Czech locale preference
    for (const acc of Object.values(accounts)) {
      await tx.execute(sql`
        INSERT INTO users (id, email, display_name)
        VALUES (${acc.id}, ${acc.email}, ${acc.name})
      `);
      await tx.execute(sql`
        INSERT INTO user_identities (id, user_id, provider_type, provider_subject, password_hash)
        VALUES (gen_random_uuid(), ${acc.id}, 'LOCAL', ${acc.email}, ${passwordHash})
      `);
      await tx.execute(sql`
        INSERT INTO user_preferences (user_id, locale)
        VALUES (${acc.id}, 'cs')
      `);
    }

    // Platform administrator
    await tx.execute(sql`
      INSERT INTO role_assignments (id, role_id, user_id)
      SELECT gen_random_uuid(), id, ${adminId}
      FROM roles
      WHERE slug = 'platform-admin' AND event_id IS NULL
    `);

    // Canonical units and roles
    await addMissingEventTemplates(tx, eventId);

    const unitRows = await tx.execute(sql`
      SELECT id, slug FROM organizational_units WHERE event_id = ${eventId}
    `);
    for (const row of unitRows) {
      units[String(row.slug)] = String(row.id);
    }

    const requiredUnits = [
      'bezpecnostne-pravni-sluzby',
      'kyberneticky-forenzni-tym',
      'chemicky-forenzni-tym',
      'zachranna-a-zdravotni-sluzba',
      'soudni-senat',
      'juniorsky-krizovy-stab',
      'juniorska-zpravodajska-sluzba',
    ];
    for (const slug of requiredUnits) {
      if (!units[slug]) {
        throw new Error(`Missing canonical unit after template bootstrap: ${slug}`);
      }
    }

    // Custom event roles: BPS Team Leader (task assignment + coordination) and Dedicated Evaluator
    const teamLeadRoleId = randomUUID();
    await tx.execute(sql`
      INSERT INTO roles (id, event_id, name, slug, description)
      VALUES (${teamLeadRoleId}, ${eventId}, 'Vedoucí týmu BPS', 'bps-team-lead', 'Koordinace úkolů, případů a vyšetřování v rámci týmu BPS')
    `);
    for (const perm of [
      ['event.read', 'EVENT'],
      ['unit.read', 'EVENT'],
      ['membership.read', 'EVENT'],
      ['task.read', 'UNIT'],
      ['task.create', 'UNIT'],
      ['task.update', 'UNIT'],
      ['task.assign', 'UNIT'],
      ['task.acknowledge', 'UNIT'],
      ['task.work', 'UNIT'],
      ['task.complete', 'UNIT'],
    ] as const) {
      await tx.execute(sql`
        INSERT INTO role_permissions (id, role_id, permission_key, scope)
        VALUES (gen_random_uuid(), ${teamLeadRoleId}, ${perm[0]}, ${perm[1]})
      `);
    }

    const evaluatorRoleId = randomUUID();
    await tx.execute(sql`
      INSERT INTO roles (id, event_id, name, slug, description)
      VALUES (${evaluatorRoleId}, ${eventId}, 'Hodnotitel cvičení', 'exercise-evaluator', 'Pozorování, hodnocení cílů a tvorba AAR zprávy')
    `);
    for (const perm of [
      ['event.read', 'EVENT'],
      ['unit.read', 'EVENT'],
      ['timeline.read', 'EVENT'],
      ['case.read', 'EVENT'],
      ['incident.read', 'EVENT'],
      ['evidence.read', 'EVENT'],
      ['evaluation.read', 'EVENT'],
      ['evaluation.manage', 'EVENT'],
      ['evaluation.observe', 'EVENT'],
      ['evaluation.score', 'EVENT'],
      ['evaluation.lock', 'EVENT'],
      ['evaluation.publish', 'EVENT'],
    ] as const) {
      await tx.execute(sql`
        INSERT INTO role_permissions (id, role_id, permission_key, scope)
        VALUES (gen_random_uuid(), ${evaluatorRoleId}, ${perm[0]}, ${perm[1]})
      `);
    }

    // Memberships + Unit Assignments + Role Assignments
    const assignments: Array<{
      userId: string;
      unitSlug: string;
      roleSlugs: string[];
    }> = [
      { userId: exconId, unitSlug: 'juniorsky-krizovy-stab', roleSlugs: ['exercise-organizer', 'excon', 'exercise-command'] },
      { userId: teamLeadId, unitSlug: 'bezpecnostne-pravni-sluzby', roleSlugs: ['team-bps-operator', 'bps-team-lead'] },
      { userId: participantId, unitSlug: 'bezpecnostne-pravni-sluzby', roleSlugs: ['team-bps-operator'] },
      { userId: participantDupId, unitSlug: 'bezpecnostne-pravni-sluzby', roleSlugs: ['team-bps-operator'] },
      { userId: forensicAnalystId, unitSlug: 'kyberneticky-forenzni-tym', roleSlugs: ['team-cyber-forensic-operator'] },
      { userId: forensicLeadId, unitSlug: 'kyberneticky-forenzni-tym', roleSlugs: ['team-digital-forensic-lead'] },
      { userId: labAnalystId, unitSlug: 'chemicky-forenzni-tym', roleSlugs: ['team-chemical-forensic-operator'] },
      { userId: labLeadId, unitSlug: 'chemicky-forenzni-tym', roleSlugs: ['team-laboratory-lead'] },
      { userId: medicId, unitSlug: 'zachranna-a-zdravotni-sluzba', roleSlugs: ['team-medical-operator'] },
      { userId: prosecutorId, unitSlug: 'soudni-senat', roleSlugs: ['statni-zastupce'] },
      { userId: judgeId, unitSlug: 'soudni-senat', roleSlugs: ['soudce'] },
      { userId: evaluatorId, unitSlug: 'juniorsky-krizovy-stab', roleSlugs: ['exercise-evaluator'] },
      { userId: basicMemberId, unitSlug: 'juniorska-zpravodajska-sluzba', roleSlugs: ['team-member'] },
    ];

    for (const item of assignments) {
      const membershipId = randomUUID();
      const unitId = units[item.unitSlug]!;
      await tx.execute(sql`
        INSERT INTO event_memberships (id, event_id, user_id)
        VALUES (${membershipId}, ${eventId}, ${item.userId})
      `);
      await tx.execute(sql`
        INSERT INTO membership_unit_assignments (id, membership_id, unit_id)
        VALUES (gen_random_uuid(), ${membershipId}, ${unitId})
      `);
      for (const roleSlug of item.roleSlugs) {
        await tx.execute(sql`
          INSERT INTO role_assignments (id, role_id, membership_id, unit_id)
          SELECT gen_random_uuid(), id, ${membershipId}, ${unitId}
          FROM roles
          WHERE event_id = ${eventId} AND slug = ${roleSlug}
        `);
      }
    }

    // 3. Operational Incident, Case & Evidence (for BPS, Forensics, Lab, Court, Evaluation, Legal Notes)
    const bpsUnit = units['bezpecnostne-pravni-sluzby']!;
    await tx.execute(sql`
      INSERT INTO resources (id, event_id, resource_type, visibility, owning_unit_id, owner_user_id) VALUES
        (${incidentId}, ${eventId}, 'incident', 'EVENT', ${bpsUnit}, ${teamLeadId}),
        (${caseId}, ${eventId}, 'case', 'EVENT', ${bpsUnit}, ${teamLeadId}),
        (${usbEvidenceId}, ${eventId}, 'evidence', 'EVENT', ${bpsUnit}, ${teamLeadId}),
        (${chemEvidenceId}, ${eventId}, 'evidence', 'EVENT', ${bpsUnit}, ${teamLeadId})
    `);
    await tx.execute(sql`
      INSERT INTO incidents (id, incident_number, title, description, status, priority, occurred_at, detected_at, owning_unit_id, lead_user_id)
      VALUES (${incidentId}, 'INC-MORAVA-001', 'Neoprávněný přístup k dispečinku rozvodny', 'Fiktivní kybernetický incident v rámci akceptačního běhu #249.', 'ACTIVE', 'HIGH', NOW() - INTERVAL '2 hours', NOW() - INTERVAL '90 minutes', ${bpsUnit}, ${teamLeadId})
    `);
    await tx.execute(sql`
      INSERT INTO cases (id, case_number, title, summary, status, priority, owning_unit_id, lead_user_id)
      VALUES (${caseId}, 'CASE-MORAVA-001', 'Šetření průniku do řídicí sítě Morava', 'Hlavní vyšetřovací spis pro prověření právní kvalifikace dle § 230 TZ, forenzní analýzy a soudního řízení.', 'INVESTIGATING', 'HIGH', ${bpsUnit}, ${teamLeadId})
    `);
    await tx.execute(sql`
      INSERT INTO evidence (id, evidence_number, title, description, evidence_type, status, owning_unit_id, current_holder_id) VALUES
        (${usbEvidenceId}, 'EV-MORAVA-USB', 'Zajištěný USB nosič z rozvodny', 'Digitální důkaz určený k forenzní analýze (fiktivní vzorek)', 'DIGITAL', 'SECURED', ${bpsUnit}, ${teamLeadId}),
        (${chemEvidenceId}, 'EV-MORAVA-CHEM', 'Stěr z přístupové klávesnice', 'Fyzický vzorek určený k laboratorní analýze (fiktivní vzorek)', 'FINGERPRINT', 'SECURED', ${bpsUnit}, ${teamLeadId})
    `);

    // 4. Operational Tasks (team unassigned + participant assigned + foreign isolation)
    await tx.execute(sql`
      INSERT INTO resources (id, event_id, resource_type, visibility, owning_unit_id, owner_user_id) VALUES
        (${teamTaskId}, ${eventId}, 'operational_task', 'EVENT', ${bpsUnit}, ${teamLeadId}),
        (${ownTaskId}, ${eventId}, 'operational_task', 'EVENT', ${bpsUnit}, ${teamLeadId}),
        (${foreignTaskId}, ${foreignEventId}, 'operational_task', 'EVENT', NULL, ${adminId})
    `);
    await tx.execute(sql`
      INSERT INTO operational_tasks (id, event_id, task_number, title, description, status, priority, owning_unit_id, assigned_unit_id, assigned_user_id, source_type, created_by_user_id) VALUES
        (${teamTaskId}, ${eventId}, 'MORAVA-T01', 'Ověřit záznamy z vrátnice rozvodny', 'Týmový úkol připravený k převzetí nebo přeřazení vedoucím týmu.', 'OPEN', 'HIGH', ${bpsUnit}, ${bpsUnit}, NULL, 'MANUAL', ${teamLeadId}),
        (${ownTaskId}, ${eventId}, 'MORAVA-T02', 'Připravit podklad pro právní kvalifikaci', 'Úkol přiřazený účastníkovi Jan Novák.', 'OPEN', 'NORMAL', ${bpsUnit}, ${bpsUnit}, ${participantId}, 'MANUAL', ${teamLeadId}),
        (${foreignTaskId}, ${foreignEventId}, 'LABE-T99', 'Skrytý cizí úkol (nesmí být viditelný)', 'Kontrola izolace mezi operacemi.', 'OPEN', 'NORMAL', NULL, NULL, ${adminId}, 'MANUAL', ${adminId})
    `);

    // 5. Medical Transfer Locations (target past page 1 + foreign & restricted decoys)
    const foreignDestId = randomUUID();
    const hiddenDestId = randomUUID();
    await tx.execute(sql`
      INSERT INTO resources (id, event_id, resource_type, visibility) VALUES
        (${destinationLocationId}, ${eventId}, 'location', 'EVENT'),
        (${foreignDestId}, ${foreignEventId}, 'location', 'EVENT'),
        (${hiddenDestId}, ${eventId}, 'location', 'RESTRICTED')
    `);
    await tx.execute(sql`
      INSERT INTO locations (id, identifier, name, created_at) VALUES
        (${destinationLocationId}, 'LOC-MORAVA-URGENT', 'FN Brno – urgentní příjem', '2026-01-01T00:00:00Z'),
        (${foreignDestId}, 'LOC-FOREIGN-URGENT', 'Cizí nemocnice – urgentní příjem', '2026-01-01T00:00:00Z'),
        (${hiddenDestId}, 'LOC-HIDDEN-URGENT', 'Utajené stanoviště – urgentní příjem', '2026-01-01T00:00:00Z')
    `);
    for (let i = 1; i <= 55; i++) {
      const locId = randomUUID();
      await tx.execute(sql`
        INSERT INTO resources (id, event_id, resource_type, visibility)
        VALUES (${locId}, ${eventId}, 'location', 'EVENT')
      `);
      await tx.execute(sql`
        INSERT INTO locations (id, identifier, name, created_at)
        VALUES (${locId}, ${`LOC-MORAVA-ST-${String(i).padStart(2, '0')}`}, ${`Kontrolní stanoviště Morava ${i}`}, '2026-02-01T00:00:00Z')
      `);
    }

    // 6. Court Case (originating from CASE-MORAVA-001)
    await tx.execute(sql`
      INSERT INTO resources (id, event_id, resource_type, visibility, owning_unit_id, owner_user_id)
      VALUES (${courtCaseId}, ${eventId}, 'court_case', 'EVENT', ${units['soudni-senat']!}, ${prosecutorId})
    `);
    await tx.execute(sql`
      INSERT INTO court_cases (id, court_case_number, event_id, title, summary, status, originating_case_id)
      VALUES (${courtCaseId}, 'S-MORAVA-2027/01', ${eventId}, 'Návrh na předběžné opatření – průnik do rozvodny', 'Soudní spis pro ověření zpřístupnění, odebrání přístupu a tiskového náhledu.', 'PREPARATION', ${caseId})
    `);

    // 7. Evaluation Objective & Criterion
    await tx.execute(sql`
      INSERT INTO evaluation_objectives (id, event_id, code, title, description, category, target_unit_id, weight, status)
      VALUES (${objectiveId}, ${eventId}, 'OBJ-MORAVA-01', 'Koordinace předávání důkazů a úkolů', 'Ověření včasného předání zajištěných důkazů mezi BPS, forenzním týmem a laboratoří.', 'COORDINATION', ${bpsUnit}, 2, 'ACTIVE')
    `);
    await tx.execute(sql`
      INSERT INTO evaluation_criteria (id, objective_id, description, measurement_type, maximum_score, sequence)
      VALUES (${criterionId}, ${objectiveId}, 'Důkaz předán se správným popisem a návaznou zprávou.', 'SCORE', 10, 1)
    `);

    // 8. JSOC Synthetic Logs (synthetic only)
    await tx.execute(sql`
      INSERT INTO jsoc_synthetic_logs (id, event_id, observed_at, category, severity, source, message, source_address, destination_address, scenario, created_by_user_id) VALUES
        (gen_random_uuid(), ${eventId}, NOW() - INTERVAL '45 minutes', 'NETWORK', 'CRITICAL', 'fw-morava-edge', 'Detekováno opakované selhání ověření SSH na řídicím uzlu SCADA.', '198.51.100.42', '10.27.4.11', 'Operace Morava 2027', ${exconId}),
        (gen_random_uuid(), ${eventId}, NOW() - INTERVAL '30 minutes', 'ENDPOINT', 'HIGH', 'edr-dispecink-01', 'Spuštěn nepodepsaný skript z připojeného USB média.', '10.27.4.19', NULL, 'Operace Morava 2027', ${exconId}),
        (gen_random_uuid(), ${eventId}, NOW() - INTERVAL '15 minutes', 'AUTH', 'MEDIUM', 'idp-morava-01', 'Neobvyklé přihlášení servisního účtu mimo pracovní dobu.', '203.0.113.17', '10.27.1.5', 'Operace Morava 2027', ${exconId})
    `);

    // 9. Active 2-Version Czech Legal Corpus Snapshot (40/2009 Sb. Trestní zákoník)
    const p230OldText =
      'Kdo překoná bezpečnostní opatření, a tím neoprávněně získá přístup k počítačovému systému, bude potrestán odnětím svobody až na dvě léta. Viz též § 231 a zákon č. 141/1961 Sb.';
    const p230NewText =
      'Kdo překoná bezpečnostní opatření, a tím neoprávněně získá přístup k počítačovému systému, bude potrestán odnětím svobody až na tři léta; způsobí-li značnou škodu, až na pět let. Souvisí s § 231 a § 205.';
    const p231Text =
      'Kdo vyrobí nebo opatří zařízení nebo počítačový program k neoprávněnému přístupu dle § 230, bude potrestán odnětím svobody až na jeden rok.';
    const p205Text =
      'Kdo si přisvojí cizí věc tím, že se jí zmocní, bude potrestán odnětím svobody až na dvě léta. Srovnej též § 230.';

    await tx.execute(sql`
      INSERT INTO legal_corpus_snapshots (
        id, collection, status, source_channel, source_endpoint,
        raw_sha256, normalized_sha256, scope_date, act_count, provision_count, version_count, activated_at
      ) VALUES (
        ${snapshotId}, 'CZ_STATUTE', 'ACTIVE', 'ESBIRKA_SPARQL', 'https://e-sbirka.gov.cz/sparql',
        ${sha(`raw-${snapshotId}`)}, ${sha(`norm-${snapshotId}`)}, '2026-01-15', 1, 4, 2, NOW()
      )
    `);

    const provisions = [
      {
        id: randomUUID(),
        act: '40/2009',
        actTitle: 'Trestní zákoník',
        provision: '§ 230',
        heading: 'Neoprávněný přístup k počítačovému systému a nosiči informací',
        text: p230OldText,
        effectiveFrom: '2020-01-01',
        effectiveTo: '2025-01-01',
        hierarchyPath: 'Část zvláštní > Hlava V > Díl 2',
        sortOrderHex: '0001',
        crossRefs: JSON.stringify(['§ 231', '141/1961']),
        amendRefs: JSON.stringify(['287/2018 Sb.']),
      },
      {
        id: randomUUID(),
        act: '40/2009',
        actTitle: 'Trestní zákoník',
        provision: '§ 230',
        heading: 'Neoprávněný přístup k počítačovému systému a nosiči informací',
        text: p230NewText,
        effectiveFrom: '2025-01-01',
        effectiveTo: null,
        hierarchyPath: 'Část zvláštní > Hlava V > Díl 2',
        sortOrderHex: '0001',
        crossRefs: JSON.stringify(['§ 231', '§ 205']),
        amendRefs: JSON.stringify(['287/2018 Sb.', '412/2024 Sb.']),
      },
      {
        id: randomUUID(),
        act: '40/2009',
        actTitle: 'Trestní zákoník',
        provision: '§ 231',
        heading: 'Opatření a přechovávání přístupového zařízení a hesla',
        text: p231Text,
        effectiveFrom: '2025-01-01',
        effectiveTo: null,
        hierarchyPath: 'Část zvláštní > Hlava V > Díl 2',
        sortOrderHex: '0002',
        crossRefs: JSON.stringify(['§ 230']),
        amendRefs: JSON.stringify(['412/2024 Sb.']),
      },
      {
        id: randomUUID(),
        act: '40/2009',
        actTitle: 'Trestní zákoník',
        provision: '§ 205',
        heading: 'Krádež',
        text: p205Text,
        effectiveFrom: '2025-01-01',
        effectiveTo: null,
        hierarchyPath: 'Část zvláštní > Hlava V > Díl 1',
        sortOrderHex: '0000',
        crossRefs: JSON.stringify(['§ 230']),
        amendRefs: JSON.stringify([]),
      },
    ];

    for (const p of provisions) {
      await tx.execute(sql`
        INSERT INTO legal_corpus_provisions (
          id, snapshot_id, collection, act, act_title, provision, heading, text,
          effective_from, effective_to, source_url, eli_uri, version_uri, version_type,
          repealed, repeal_date, amendment_refs_json, cross_reference_ids_json,
          hierarchy_path, sort_order_hex, sha256, source_channel, captured_at, informative_notice
        ) VALUES (
          ${p.id}, ${snapshotId}, 'CZ_STATUTE', ${p.act}, ${p.actTitle}, ${p.provision}, ${p.heading}, ${p.text},
          ${p.effectiveFrom}, ${p.effectiveTo}, 'https://e-sbirka.gov.cz/sb/2009/40/2025-01-01',
          'https://e-sbirka.gov.cz/eli/cz/sb/2009/40', 'https://e-sbirka.gov.cz/sb/2009/40/2025-01-01', 'KONSOL',
          false, NULL, ${p.amendRefs}::jsonb, ${p.crossRefs}::jsonb,
          ${p.hierarchyPath}, ${p.sortOrderHex}, ${sha(p.text)}, 'ESBIRKA_SPARQL', NOW(), 'Akceptační fixture #249'
        )
      `);
    }

    // 10. Post-restore QUARANTINED outbound dispatch (simulates cyrisctl restore quarantine)
    await tx.execute(sql`
      INSERT INTO outbound_email_dispatches (
        id, event_id, sender_user_id, recipient_user_id, recipient_label, recipient_hash,
        subject_summary, notice_text, status, attempt_count, last_error,
        quarantined_at, quarantine_reason, last_attempt_at, created_at, updated_at
      ) VALUES (
        ${quarantinedDispatchId}, ${eventId}, ${adminId}, ${participantId}, 'Jan Novák (BPS)',
        ${sha(accounts.participant.email)}, 'Po-obnovová karanténa výstrahy',
        'Původní oznámení z fronty bylo při obnově ze zálohy převedeno do karantény, aby se zabránilo duplicitnímu doručení.',
        'QUARANTINED', 1, 'restored_snapshot', NOW(), 'restored_snapshot', NOW(), NOW(), NOW()
      )
    `);

    // Archived event metadata
    await tx.execute(sql`
      INSERT INTO organizational_units (id, event_id, name, slug)
      VALUES (gen_random_uuid(), ${archivedEventId}, 'Archivní tým Vltava', 'archival-team-vltava')
    `);
    await tx.execute(sql`
      INSERT INTO audit_events (id, event_id, actor_type, action, category)
      VALUES (gen_random_uuid(), ${archivedEventId}, 'SYSTEM', 'acceptance249.fixture', 'administration')
    `);
  });

  await writeFile(
    output,
    JSON.stringify(
      {
        eventId,
        archivedEventId,
        foreignEventId,
        accounts,
        units,
        resources: {
          incidentId,
          caseId,
          usbEvidenceId,
          chemEvidenceId,
          teamTaskId,
          ownTaskId,
          foreignTaskId,
          destinationLocationId,
          courtCaseId,
          objectiveId,
          criterionId,
          quarantinedDispatchId,
          snapshotId,
        },
      },
      null,
      2
    ),
    { mode: 0o600, flag: 'wx' }
  );

  console.log(`Seeded isolated Czech acceptance fixture #249 -> ${output}`);
}

main()
  .catch((error) => {
    console.error(error instanceof Error ? error.message : 'Acceptance fixture failed');
    process.exitCode = 1;
  })
  .finally(closeDatabaseConnection);
