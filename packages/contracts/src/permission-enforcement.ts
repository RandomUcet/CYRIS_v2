export type EventPermissionScope = 'EVENT' | 'UNIT' | 'OWN' | 'ASSIGNED';

export interface PermissionEnforcementSpec {
  permissionKey: string;
  /** Short localized agenda group key (matches capability/agenda labels). */
  agendaKey: string;
  /** Real scopes enforced by the corresponding API service (never PLATFORM). */
  allowedScopes: readonly EventPermissionScope[];
  /** Human-readable Czech/English/German/Polish action labels. */
  labels: { cs: string; en: string; de: string; pl: string };
}

/**
 * Platform-only permissions that must never appear in event-scoped role editors
 * or be persisted inside event roles. Kept in sync with @cyris/shared Permissions
 * (verified by integration test drift check).
 */
export const PLATFORM_ONLY_PERMISSION_KEYS: readonly string[] = [
  'platform.manage',
  'event.create',
  'identity.manage',
  'integration.manage',
];

/**
 * Canonical mapping from event-role permissions to the scopes actually enforced
 * by CYRIS backend services. Default grant for every new role is empty (no access).
 * Drift against @cyris/shared Permissions is verified by API regression test.
 */
export const EVENT_PERMISSION_SPECS: readonly PermissionEnforcementSpec[] = [
  // Tasks
  { permissionKey: 'task.read', agendaKey: 'tasks', allowedScopes: ['EVENT', 'UNIT', 'OWN', 'ASSIGNED'], labels: { cs: 'Číst úkoly', en: 'Read tasks', de: 'Aufgaben lesen', pl: 'Czytać zadania' } },
  { permissionKey: 'task.create', agendaKey: 'tasks', allowedScopes: ['EVENT', 'UNIT'], labels: { cs: 'Zakládat úkoly', en: 'Create tasks', de: 'Aufgaben erstellen', pl: 'Tworzyć zadania' } },
  { permissionKey: 'task.update', agendaKey: 'tasks', allowedScopes: ['EVENT', 'UNIT', 'OWN', 'ASSIGNED'], labels: { cs: 'Upravovat úkoly', en: 'Edit tasks', de: 'Aufgaben bearbeiten', pl: 'Edytować zadania' } },
  { permissionKey: 'task.assign', agendaKey: 'tasks', allowedScopes: ['EVENT', 'UNIT'], labels: { cs: 'Přiřazovat a přeřazovat úkoly', en: 'Assign and reassign tasks', de: 'Aufgaben zuweisen', pl: 'Przypisywać zadania' } },
  { permissionKey: 'task.acknowledge', agendaKey: 'tasks', allowedScopes: ['EVENT', 'UNIT', 'ASSIGNED'], labels: { cs: 'Přijímat úkoly', en: 'Acknowledge tasks', de: 'Aufgaben bestätigen', pl: 'Potwierdzać zadania' } },
  { permissionKey: 'task.work', agendaKey: 'tasks', allowedScopes: ['EVENT', 'UNIT', 'ASSIGNED'], labels: { cs: 'Zpracovávat úkoly', en: 'Work on tasks', de: 'Aufgaben bearbeiten (Ausführung)', pl: 'Realizować zadania' } },
  { permissionKey: 'task.complete', agendaKey: 'tasks', allowedScopes: ['EVENT', 'UNIT', 'ASSIGNED'], labels: { cs: 'Dokončovat úkoly', en: 'Complete tasks', de: 'Aufgaben abschließen', pl: 'Kończyć zadania' } },
  { permissionKey: 'task.cancel', agendaKey: 'tasks', allowedScopes: ['EVENT', 'UNIT', 'OWN'], labels: { cs: 'Rušit úkoly', en: 'Cancel tasks', de: 'Aufgaben abbrechen', pl: 'Anulować zadania' } },

  // Cases / Investigation
  { permissionKey: 'case.read', agendaKey: 'investigation', allowedScopes: ['EVENT', 'UNIT', 'OWN', 'ASSIGNED'], labels: { cs: 'Číst případy', en: 'Read cases', de: 'Fälle lesen', pl: 'Czytać sprawy' } },
  { permissionKey: 'case.create', agendaKey: 'investigation', allowedScopes: ['EVENT', 'UNIT'], labels: { cs: 'Zakládat případy', en: 'Create cases', de: 'Fälle erstellen', pl: 'Tworzyć sprawy' } },
  { permissionKey: 'case.update', agendaKey: 'investigation', allowedScopes: ['EVENT', 'UNIT', 'OWN', 'ASSIGNED'], labels: { cs: 'Upravovat případy', en: 'Edit cases', de: 'Fälle bearbeiten', pl: 'Edytować sprawy' } },
  { permissionKey: 'case.assign', agendaKey: 'investigation', allowedScopes: ['EVENT', 'UNIT'], labels: { cs: 'Přiřazovat případy', en: 'Assign cases', de: 'Fälle zuweisen', pl: 'Przypisywać sprawy' } },
  { permissionKey: 'case.close', agendaKey: 'investigation', allowedScopes: ['EVENT', 'UNIT'], labels: { cs: 'Uzavírat případy', en: 'Close cases', de: 'Fälle schließen', pl: 'Zamykać sprawy' } },

  // Incidents
  { permissionKey: 'incident.read', agendaKey: 'incident_operations', allowedScopes: ['EVENT', 'UNIT', 'OWN', 'ASSIGNED'], labels: { cs: 'Číst incidenty', en: 'Read incidents', de: 'Vorfälle lesen', pl: 'Czytać incydenty' } },
  { permissionKey: 'incident.create', agendaKey: 'incident_operations', allowedScopes: ['EVENT', 'UNIT'], labels: { cs: 'Hlásit incidenty', en: 'Create incidents', de: 'Vorfälle melden', pl: 'Zgłaszać incydenty' } },
  { permissionKey: 'incident.update', agendaKey: 'incident_operations', allowedScopes: ['EVENT', 'UNIT', 'OWN', 'ASSIGNED'], labels: { cs: 'Upravovat incidenty', en: 'Edit incidents', de: 'Vorfälle bearbeiten', pl: 'Edytować incydenty' } },
  { permissionKey: 'incident.assign', agendaKey: 'incident_operations', allowedScopes: ['EVENT', 'UNIT'], labels: { cs: 'Přiřazovat incidenty', en: 'Assign incidents', de: 'Vorfälle zuweisen', pl: 'Przypisywać incydenty' } },

  // Evidence
  { permissionKey: 'evidence.read', agendaKey: 'evidence', allowedScopes: ['EVENT', 'UNIT', 'OWN'], labels: { cs: 'Číst důkazy', en: 'Read evidence', de: 'Beweismittel lesen', pl: 'Czytać dowody' } },
  { permissionKey: 'evidence.create', agendaKey: 'evidence', allowedScopes: ['EVENT', 'UNIT'], labels: { cs: 'Zapisovat důkazy', en: 'Register evidence', de: 'Beweismittel erfassen', pl: 'Rejestrować dowody' } },
  { permissionKey: 'evidence.update', agendaKey: 'evidence', allowedScopes: ['EVENT', 'UNIT', 'OWN'], labels: { cs: 'Upravovat důkazy', en: 'Edit evidence', de: 'Beweismittel bearbeiten', pl: 'Edytować dowody' } },
  { permissionKey: 'evidence.transfer', agendaKey: 'evidence', allowedScopes: ['EVENT', 'UNIT'], labels: { cs: 'Předávat důkazy', en: 'Transfer evidence', de: 'Beweismittel übergeben', pl: 'Przekazywać dowody' } },

  // Registry
  { permissionKey: 'registry.read', agendaKey: 'registry', allowedScopes: ['EVENT', 'UNIT'], labels: { cs: 'Číst registr', en: 'Read registry', de: 'Register lesen', pl: 'Czytać rejestr' } },
  { permissionKey: 'registry.create', agendaKey: 'registry', allowedScopes: ['EVENT', 'UNIT'], labels: { cs: 'Přidávat záznamy do registru', en: 'Create registry records', de: 'Registereinträge anlegen', pl: 'Dodawać wpisy rejestru' } },
  { permissionKey: 'registry.update', agendaKey: 'registry', allowedScopes: ['EVENT', 'UNIT', 'OWN'], labels: { cs: 'Upravovat registr', en: 'Update registry records', de: 'Registereinträge bearbeiten', pl: 'Edytować rejestr' } },
  { permissionKey: 'registry.relationship.manage', agendaKey: 'registry', allowedScopes: ['EVENT', 'UNIT'], labels: { cs: 'Spravovat vazby záznamů', en: 'Manage record links', de: 'Verknüpfungen verwalten', pl: 'Zarządzać powiązaniami' } },

  // Documents
  { permissionKey: 'document.read', agendaKey: 'documents', allowedScopes: ['EVENT', 'UNIT', 'OWN'], labels: { cs: 'Číst dokumenty', en: 'Read documents', de: 'Dokumente lesen', pl: 'Czytać dokumenty' } },
  { permissionKey: 'document.create', agendaKey: 'documents', allowedScopes: ['EVENT', 'UNIT'], labels: { cs: 'Vytvářet dokumenty', en: 'Create documents', de: 'Dokumente erstellen', pl: 'Tworzyć dokumenty' } },
  { permissionKey: 'document.update', agendaKey: 'documents', allowedScopes: ['EVENT', 'UNIT', 'OWN'], labels: { cs: 'Upravovat dokumenty', en: 'Edit documents', de: 'Dokumente bearbeiten', pl: 'Edytować dokumenty' } },
  { permissionKey: 'document.version', agendaKey: 'documents', allowedScopes: ['EVENT', 'UNIT', 'OWN'], labels: { cs: 'Přidávat verze dokumentů', en: 'Version documents', de: 'Dokumentversionen erstellen', pl: 'Wersjonować dokumenty' } },
  { permissionKey: 'document.delete', agendaKey: 'documents', allowedScopes: ['EVENT', 'UNIT', 'OWN'], labels: { cs: 'Mazat dokumenty', en: 'Delete documents', de: 'Dokumente löschen', pl: 'Usuwać dokumenty' } },

  // Laboratory
  { permissionKey: 'lab.read', agendaKey: 'chemical_analysis', allowedScopes: ['EVENT', 'UNIT', 'OWN', 'ASSIGNED'], labels: { cs: 'Číst laboratorní žádanky', en: 'Read lab requests', de: 'Laboranfragen lesen', pl: 'Czytać zlecenia lab.' } },
  { permissionKey: 'lab.request', agendaKey: 'chemical_analysis', allowedScopes: ['EVENT', 'UNIT'], labels: { cs: 'Podávat laboratorní žádanky', en: 'Submit lab requests', de: 'Laboranfragen stellen', pl: 'Składać zlecenia lab.' } },
  { permissionKey: 'lab.accept', agendaKey: 'chemical_analysis', allowedScopes: ['EVENT', 'UNIT'], labels: { cs: 'Přijímat laboratorní žádanky', en: 'Accept lab requests', de: 'Laboranfragen annehmen', pl: 'Przyjmować zlecenia lab.' } },
  { permissionKey: 'lab.work', agendaKey: 'chemical_analysis', allowedScopes: ['EVENT', 'UNIT', 'ASSIGNED'], labels: { cs: 'Zpracovávat rozbory', en: 'Work on lab analyses', de: 'Analysen durchführen', pl: 'Prowadzić analizy' } },
  { permissionKey: 'lab.complete', agendaKey: 'chemical_analysis', allowedScopes: ['EVENT', 'UNIT', 'ASSIGNED'], labels: { cs: 'Dokončovat rozbory', en: 'Complete lab analyses', de: 'Analysen abschließen', pl: 'Kończyć analizy' } },
  { permissionKey: 'lab.approve', agendaKey: 'chemical_analysis', allowedScopes: ['EVENT', 'UNIT'], labels: { cs: 'Schvalovat protokoly', en: 'Approve lab reports', de: 'Laborberichte freigeben', pl: 'Zatwierdzać raporty lab.' } },
  { permissionKey: 'lab.reassign', agendaKey: 'chemical_analysis', allowedScopes: ['EVENT', 'UNIT'], labels: { cs: 'Přeřazovat rozbory', en: 'Reassign lab analyses', de: 'Analysen neu zuweisen', pl: 'Przekazywać analizy' } },
  { permissionKey: 'lab.correct', agendaKey: 'chemical_analysis', allowedScopes: ['EVENT', 'UNIT'], labels: { cs: 'Vydávat opravy protokolů', en: 'Issue report corrections', de: 'Berichtskorrekturen erstellen', pl: 'Wydawać korekty raportów' } },

  // Digital Forensics & JSOC
  { permissionKey: 'forensics.read', agendaKey: 'digital_forensics', allowedScopes: ['EVENT', 'UNIT', 'OWN', 'ASSIGNED'], labels: { cs: 'Číst forenzní žádanky', en: 'Read forensic requests', de: 'Forensikanfragen lesen', pl: 'Czytać zlecenia forenz.' } },
  { permissionKey: 'forensics.request', agendaKey: 'digital_forensics', allowedScopes: ['EVENT', 'UNIT'], labels: { cs: 'Podávat forenzní žádanky', en: 'Submit forensic requests', de: 'Forensikanfragen stellen', pl: 'Składać zlecenia forenz.' } },
  { permissionKey: 'forensics.accept', agendaKey: 'digital_forensics', allowedScopes: ['EVENT', 'UNIT'], labels: { cs: 'Přijímat forenzní žádanky', en: 'Accept forensic requests', de: 'Forensikanfragen annehmen', pl: 'Przyjmować zlecenia forenz.' } },
  { permissionKey: 'forensics.work', agendaKey: 'digital_forensics', allowedScopes: ['EVENT', 'UNIT', 'ASSIGNED'], labels: { cs: 'Zpracovávat forenzní rozbory', en: 'Work on forensic analyses', de: 'Forensische Analysen durchführen', pl: 'Prowadzić analizy forenz.' } },
  { permissionKey: 'forensics.complete', agendaKey: 'digital_forensics', allowedScopes: ['EVENT', 'UNIT', 'ASSIGNED'], labels: { cs: 'Dokončovat forenzní rozbory', en: 'Complete forensic analyses', de: 'Forensische Analysen abschließen', pl: 'Kończyć analizy forenz.' } },
  { permissionKey: 'forensics.approve', agendaKey: 'digital_forensics', allowedScopes: ['EVENT', 'UNIT'], labels: { cs: 'Schvalovat forenzní protokoly', en: 'Approve forensic reports', de: 'Forensikberichte freigeben', pl: 'Zatwierdzać raporty forenz.' } },
  { permissionKey: 'forensics.reassign', agendaKey: 'digital_forensics', allowedScopes: ['EVENT', 'UNIT'], labels: { cs: 'Předávat forenzní rozbory', en: 'Reassign forensic analyses', de: 'Analysen übergeben', pl: 'Przekazywać analizy' } },
  { permissionKey: 'indicator.read', agendaKey: 'technical_operations', allowedScopes: ['EVENT', 'UNIT'], labels: { cs: 'Číst technické indikátory', en: 'Read technical indicators', de: 'Indikatoren lesen', pl: 'Czytać wskaźniki' } },
  { permissionKey: 'indicator.create', agendaKey: 'technical_operations', allowedScopes: ['EVENT', 'UNIT'], labels: { cs: 'Přidávat indikátory', en: 'Create indicators', de: 'Indikatoren anlegen', pl: 'Tworzyć wskaźniki' } },
  { permissionKey: 'indicator.update', agendaKey: 'technical_operations', allowedScopes: ['EVENT', 'UNIT', 'OWN'], labels: { cs: 'Upravovat indikátory', en: 'Edit indicators', de: 'Indikatoren bearbeiten', pl: 'Edytować wskaźniki' } },

  // Medical
  { permissionKey: 'medical.read', agendaKey: 'medical_operations', allowedScopes: ['EVENT', 'UNIT', 'ASSIGNED'], labels: { cs: 'Číst zdravotnické záznamy', en: 'Read medical records', de: 'Medizinische Akten lesen', pl: 'Czytać dokumentację med.' } },
  { permissionKey: 'medical.create', agendaKey: 'medical_operations', allowedScopes: ['EVENT', 'UNIT'], labels: { cs: 'Zakládat záznamy ošetření', en: 'Create medical encounters', de: 'Behandlungen erfassen', pl: 'Tworzyć karty pacjenta' } },
  { permissionKey: 'medical.update', agendaKey: 'medical_operations', allowedScopes: ['EVENT', 'UNIT', 'ASSIGNED'], labels: { cs: 'Upravovat zdravotnické záznamy', en: 'Edit medical records', de: 'Medizinische Akten bearbeiten', pl: 'Edytować dokumentację med.' } },
  { permissionKey: 'medical.triage', agendaKey: 'medical_operations', allowedScopes: ['EVENT', 'UNIT'], labels: { cs: 'Provádět triáž', en: 'Perform triage', de: 'Triage durchführen', pl: 'Przeprowadzać triaż' } },
  { permissionKey: 'medical.observe', agendaKey: 'medical_operations', allowedScopes: ['EVENT', 'UNIT', 'ASSIGNED'], labels: { cs: 'Zapisovat pozorování', en: 'Record observations', de: 'Beobachtungen erfassen', pl: 'Zapisywać obserwacje' } },
  { permissionKey: 'medical.intervene', agendaKey: 'medical_operations', allowedScopes: ['EVENT', 'UNIT', 'ASSIGNED'], labels: { cs: 'Zapisovat zákroky', en: 'Record interventions', de: 'Maßnahmen erfassen', pl: 'Zapisywać interwencje' } },
  { permissionKey: 'medical.transfer', agendaKey: 'medical_operations', allowedScopes: ['EVENT', 'UNIT'], labels: { cs: 'Předávat pacienty', en: 'Transfer patients', de: 'Patienten übergeben', pl: 'Przekazywać pacjentów' } },
  { permissionKey: 'medical.close', agendaKey: 'medical_operations', allowedScopes: ['EVENT', 'UNIT'], labels: { cs: 'Uzavírat záznamy', en: 'Close encounters', de: 'Akten schließen', pl: 'Zamykać karty' } },

  // Court & Legal
  { permissionKey: 'court.read', agendaKey: 'court_proceedings', allowedScopes: ['EVENT', 'UNIT'], labels: { cs: 'Číst soudní případy', en: 'Read court cases', de: 'Gerichtsfälle lesen', pl: 'Czytać sprawy sądowe' } },
  { permissionKey: 'court.create', agendaKey: 'court_proceedings', allowedScopes: ['EVENT'], labels: { cs: 'Zakládat soudní případy', en: 'Create court cases', de: 'Gerichtsfälle anlegen', pl: 'Tworzyć sprawy sądowe' } },
  { permissionKey: 'court.update', agendaKey: 'court_proceedings', allowedScopes: ['EVENT', 'UNIT'], labels: { cs: 'Upravovat soudní případy', en: 'Edit court cases', de: 'Gerichtsfälle bearbeiten', pl: 'Edytować sprawy sądowe' } },
  { permissionKey: 'court.assign', agendaKey: 'court_proceedings', allowedScopes: ['EVENT'], labels: { cs: 'Přiřazovat senát / strany', en: 'Assign court roles', de: 'Parteien zuweisen', pl: 'Przypisywać strony' } },
  { permissionKey: 'court.charge.manage', agendaKey: 'prosecution', allowedScopes: ['EVENT', 'UNIT'], labels: { cs: 'Spravovat obvinění', en: 'Manage charges', de: 'Anklagen verwalten', pl: 'Zarządzać zarzutami' } },
  { permissionKey: 'court.exhibit.read', agendaKey: 'court_proceedings', allowedScopes: ['EVENT', 'UNIT'], labels: { cs: 'Číst důkazní návrhy', en: 'Read court exhibits', de: 'Beweisanträge lesen', pl: 'Czytać dowody sądowe' } },
  { permissionKey: 'court.exhibit.submit', agendaKey: 'court_proceedings', allowedScopes: ['EVENT', 'UNIT'], labels: { cs: 'Předkládat důkazy soudu', en: 'Submit exhibits', de: 'Beweise einreichen', pl: 'Składać dowody' } },
  { permissionKey: 'court.exhibit.decide', agendaKey: 'court_proceedings', allowedScopes: ['EVENT'], labels: { cs: 'Rozhodovat o přípustnosti důkazů', en: 'Rule on exhibits', de: 'Über Beweise entscheiden', pl: 'Decydować o dowodach' } },
  { permissionKey: 'court.hearing.manage', agendaKey: 'court_proceedings', allowedScopes: ['EVENT'], labels: { cs: 'Spravovat jednání', en: 'Manage hearings', de: 'Verhandlungen verwalten', pl: 'Zarządzać rozprawami' } },
  { permissionKey: 'court.filing.read', agendaKey: 'court_proceedings', allowedScopes: ['EVENT', 'UNIT'], labels: { cs: 'Číst podání', en: 'Read filings', de: 'Schriftsätze lesen', pl: 'Czytać pisma' } },
  { permissionKey: 'court.filing.create', agendaKey: 'court_proceedings', allowedScopes: ['EVENT', 'UNIT'], labels: { cs: 'Vytvářet podání', en: 'Create filings', de: 'Schriftsätze erstellen', pl: 'Tworzyć pisma' } },
  { permissionKey: 'court.decision.create', agendaKey: 'court_proceedings', allowedScopes: ['EVENT'], labels: { cs: 'Vydávat rozhodnutí', en: 'Issue decisions', de: 'Entscheidungen erlassen', pl: 'Wydawać orzeczenia' } },
  { permissionKey: 'court.decision.read', agendaKey: 'court_proceedings', allowedScopes: ['EVENT', 'UNIT'], labels: { cs: 'Číst rozhodnutí', en: 'Read decisions', de: 'Entscheidungen lesen', pl: 'Czytać orzeczenia' } },
  { permissionKey: 'court.request.read', agendaKey: 'court_proceedings', allowedScopes: ['EVENT', 'UNIT'], labels: { cs: 'Číst právní žádosti', en: 'Read legal requests', de: 'Rechtsanfragen lesen', pl: 'Czytać wnioski prawne' } },
  { permissionKey: 'court.request.create', agendaKey: 'court_proceedings', allowedScopes: ['EVENT', 'UNIT'], labels: { cs: 'Vytvářet právní žádosti', en: 'Create legal requests', de: 'Rechtsanfragen erstellen', pl: 'Tworzyć wnioski prawne' } },
  { permissionKey: 'court.request.respond', agendaKey: 'court_proceedings', allowedScopes: ['EVENT', 'UNIT'], labels: { cs: 'Odpovídat na právní žádosti', en: 'Respond to legal requests', de: 'Rechtsanfragen beantworten', pl: 'Odpowiadać na wnioski' } },

  // Command, Communications & Briefings
  { permissionKey: 'command.read', agendaKey: 'crisis_management', allowedScopes: ['EVENT'], labels: { cs: 'Číst operační situaci', en: 'Read operational picture', de: 'Lagebild lesen', pl: 'Czytać obraz sytuacji' } },
  { permissionKey: 'command.defcon.change', agendaKey: 'crisis_management', allowedScopes: ['EVENT'], labels: { cs: 'Měnit stupeň DEFCON', en: 'Change DEFCON level', de: 'DEFCON-Stufe ändern', pl: 'Zmieniać poziom DEFCON' } },
  { permissionKey: 'briefing.read', agendaKey: 'communications', allowedScopes: ['EVENT', 'UNIT'], labels: { cs: 'Číst briefingy', en: 'Read briefings', de: 'Briefings lesen', pl: 'Czytać briefingi' } },
  { permissionKey: 'briefing.acknowledge', agendaKey: 'communications', allowedScopes: ['EVENT', 'UNIT'], labels: { cs: 'Potvrzovat briefingy', en: 'Acknowledge briefings', de: 'Briefings bestätigen', pl: 'Potwierdzać briefingi' } },
  { permissionKey: 'communication.email.send', agendaKey: 'communications', allowedScopes: ['EVENT'], labels: { cs: 'Odesílat autorizovaný e-mail', en: 'Send authorized email', de: 'Autorisierte E-Mails senden', pl: 'Wysyłać autoryzowany e-mail' } },

  // EXCON, Scenario & Evaluation
  { permissionKey: 'scenario.read', agendaKey: 'scenario_control', allowedScopes: ['EVENT'], labels: { cs: 'Číst scénář a vstupy', en: 'Read scenario and injects', de: 'Szenario lesen', pl: 'Czytać scenariusz' } },
  { permissionKey: 'scenario.manage', agendaKey: 'scenario_control', allowedScopes: ['EVENT'], labels: { cs: 'Spravovat scénář a vysílání', en: 'Manage scenario and broadcasts', de: 'Szenario verwalten', pl: 'Zarządzać scenariuszem' } },
  { permissionKey: 'scenario.release', agendaKey: 'scenario_control', allowedScopes: ['EVENT'], labels: { cs: 'Vydávat připravené vstupy', en: 'Release ready injects', de: 'Einspieler freigeben', pl: 'Wydawać zdarzenia' } },
  { permissionKey: 'scenario.secret.read', agendaKey: 'scenario_control', allowedScopes: ['EVENT'], labels: { cs: 'Číst neveřejné poznámky EXCON', en: 'Read hidden controller notes', de: 'Interne Notizen lesen', pl: 'Czytać notatki EXCON' } },
  { permissionKey: 'scenario.override', agendaKey: 'scenario_control', allowedScopes: ['EVENT'], labels: { cs: 'Vynutit vydání vstupu', en: 'Override inject release', de: 'Freigabe erzwingen', pl: 'Wymuszać wydanie' } },
  { permissionKey: 'evaluation.read', agendaKey: 'evaluation', allowedScopes: ['EVENT'], labels: { cs: 'Číst hodnocení', en: 'Read evaluation', de: 'Bewertung lesen', pl: 'Czytać ocenę' } },
  { permissionKey: 'evaluation.manage', agendaKey: 'evaluation', allowedScopes: ['EVENT'], labels: { cs: 'Spravovat hodnocení', en: 'Manage evaluation', de: 'Bewertung verwalten', pl: 'Zarządzać oceną' } },
  { permissionKey: 'evaluation.observe', agendaKey: 'evaluation', allowedScopes: ['EVENT'], labels: { cs: 'Zapisovat pozorování', en: 'Record observations', de: 'Beobachtungen erfassen', pl: 'Zapisywać obserwacje' } },
  { permissionKey: 'evaluation.score', agendaKey: 'evaluation', allowedScopes: ['EVENT'], labels: { cs: 'Bodovat kritéria', en: 'Score criteria', de: 'Kriterien bewerten', pl: 'Oceniać kryteria' } },
  { permissionKey: 'evaluation.lock', agendaKey: 'evaluation', allowedScopes: ['EVENT'], labels: { cs: 'Uzamykat hodnocení', en: 'Lock evaluation', de: 'Bewertung sperren', pl: 'Blokować ocenę' } },
  { permissionKey: 'evaluation.publish', agendaKey: 'evaluation', allowedScopes: ['EVENT'], labels: { cs: 'Publikovat vyhodnocení', en: 'Publish evaluation', de: 'Auswertung veröffentlichen', pl: 'Publikować raport końcowy' } },

  // Operation overview, Timeline & Access Management
  { permissionKey: 'event.read', agendaKey: 'operation', allowedScopes: ['EVENT'], labels: { cs: 'Vstoupit do operace', en: 'Access operation', de: 'Operation öffnen', pl: 'Dostęp do operacji' } },
  { permissionKey: 'event.update', agendaKey: 'operation', allowedScopes: ['EVENT'], labels: { cs: 'Upravovat nastavení operace', en: 'Update operation settings', de: 'Operationseinstellungen ändern', pl: 'Edytować ustawienia operacji' } },
  { permissionKey: 'event.archive', agendaKey: 'operation', allowedScopes: ['EVENT'], labels: { cs: 'Archivovat operaci', en: 'Archive operation', de: 'Operation archivieren', pl: 'Archiwizować operację' } },
  { permissionKey: 'timeline.read', agendaKey: 'timeline', allowedScopes: ['EVENT', 'UNIT'], labels: { cs: 'Číst časovou osu', en: 'Read timeline', de: 'Zeitachse lesen', pl: 'Czytać oś czasu' } },
  { permissionKey: 'unit.read', agendaKey: 'administration', allowedScopes: ['EVENT'], labels: { cs: 'Číst týmy a jednotky', en: 'Read teams and units', de: 'Teams lesen', pl: 'Czytać zespoły' } },
  { permissionKey: 'unit.manage', agendaKey: 'administration', allowedScopes: ['EVENT'], labels: { cs: 'Spravovat týmy a agendy', en: 'Manage teams and agendas', de: 'Teams verwalten', pl: 'Zarządzać zespołami' } },
  { permissionKey: 'membership.read', agendaKey: 'administration', allowedScopes: ['EVENT'], labels: { cs: 'Číst členství operace', en: 'Read memberships', de: 'Mitgliedschaften lesen', pl: 'Czytać członkostwa' } },
  { permissionKey: 'membership.manage', agendaKey: 'administration', allowedScopes: ['EVENT'], labels: { cs: 'Spravovat členy operace', en: 'Manage memberships', de: 'Mitgliedschaften verwalten', pl: 'Zarządzać członkami' } },
  { permissionKey: 'role.read', agendaKey: 'administration', allowedScopes: ['EVENT'], labels: { cs: 'Číst role a oprávnění', en: 'Read roles and permissions', de: 'Rollen lesen', pl: 'Czytać role' } },
  { permissionKey: 'role.manage', agendaKey: 'administration', allowedScopes: ['EVENT'], labels: { cs: 'Spravovat role a přístupy', en: 'Manage roles and grants', de: 'Rollen verwalten', pl: 'Zarządzać rolami' } },
];

export const PERMISSION_SPEC_MAP: ReadonlyMap<string, PermissionEnforcementSpec> = new Map(
  EVENT_PERMISSION_SPECS.map((spec) => [spec.permissionKey, spec])
);

/**
 * Capability keys that imply visibility of each permission agenda in the sidebar.
 * Used only to warn administrators when a role grants a permission for a hidden
 * agenda or when an agenda is visible without any matching permission.
 */
export const AGENDA_TO_CAPABILITY_KEYS: Readonly<Record<string, readonly string[]>> = {
  investigation: ['investigation'],
  incident_operations: ['incident_operations'],
  evidence: ['evidence'],
  chemical_analysis: ['chemical_analysis'],
  digital_forensics: ['digital_forensics'],
  technical_operations: ['technical_operations'],
  crisis_management: ['crisis_management'],
  medical_operations: ['medical_operations'],
  court_proceedings: ['court_proceedings', 'prosecution', 'defence'],
  prosecution: ['prosecution'],
  scenario_control: ['scenario_control'],
  evaluation: ['evaluation'],
};
