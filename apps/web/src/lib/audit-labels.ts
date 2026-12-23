/**
 * Stable, curated operator labels across CS/EN/DE/PL.
 * Unknown actions intentionally keep their exact raw code without inventing meaning.
 */
type LocaleTuple = readonly [cs: string, en: string, de: string, pl: string];

const actions: Record<string, LocaleTuple> = {
  // Auth & sessions
  'auth.login.success': ['Přihlášení', 'Sign in', 'Anmeldung', 'Logowanie'],
  'auth.login.failure': ['Neúspěšné přihlášení', 'Failed sign in', 'Fehlgeschlagene Anmeldung', 'Nieudane logowanie'],
  'auth.logout': ['Odhlášení', 'Sign out', 'Abmeldung', 'Wylogowanie'],
  'auth.session.revoked': ['Zrušení relace', 'Session revoked', 'Sitzung widerrufen', 'Unieważnienie sesji'],
  'authorization.denied': ['Zamítnutí přístupu', 'Access denied', 'Zugriff verweigert', 'Odmowa dostępu'],

  // Users & accounts
  'user.created': ['Vytvoření účtu', 'Account created', 'Konto erstellt', 'Utworzenie konta'],
  'user.updated': ['Úprava účtu', 'Account updated', 'Konto aktualisiert', 'Aktualizacja konta'],
  'user.disabled': ['Deaktivace účtu', 'Account disabled', 'Konto deaktiviert', 'Dezaktywacja konta'],
  'user.enabled': ['Aktivace účtu', 'Account enabled', 'Konto aktiviert', 'Aktywacja konta'],
  'account.created': ['Vytvoření účtu', 'Account created', 'Konto erstellt', 'Utworzenie konta'],
  'account.updated': ['Úprava účtu', 'Account updated', 'Konto aktualisiert', 'Aktualizacja konta'],
  'account.password_reset': ['Reset hesla', 'Password reset', 'Passwort zurückgesetzt', 'Reset hasła'],
  'account.sessions_revoked': ['Odvolání relací účtu', 'Account sessions revoked', 'Kontositzungen widerrufen', 'Unieważnienie sesji konta'],

  // Events, units, memberships & roles
  'event.created': ['Založení operace', 'Operation created', 'Operation erstellt', 'Utworzenie operacji'],
  'event.updated': ['Úprava operace', 'Operation updated', 'Operation aktualisiert', 'Aktualizacja operacji'],
  'event.archived': ['Archivace operace', 'Operation archived', 'Operation archiviert', 'Archiwizacja operacji'],
  'event.duplicated': ['Duplikace operace', 'Operation duplicated', 'Operation dupliziert', 'Duplikacja operacji'],
  'unit.created': ['Založení týmu', 'Team created', 'Team erstellt', 'Utworzenie zespołu'],
  'unit.updated': ['Úprava týmu', 'Team updated', 'Team aktualisiert', 'Aktualizacja zespołu'],
  'unit.archived': ['Archivace týmu', 'Team archived', 'Team archiviert', 'Archiwizacja zespołu'],
  'unit.capabilities_updated': ['Změna agend týmu', 'Team agendas updated', 'Team-Agenden geändert', 'Zmiana agend zespołu'],
  'membership.created': ['Přidání člena do operace', 'Member added to operation', 'Mitglied hinzugefügt', 'Dodanie członka do operacji'],
  'membership.updated': ['Změna členství', 'Membership updated', 'Mitgliedschaft geändert', 'Zmiana członkostwa'],
  'membership.unit_assigned': ['Zařazení do týmu', 'Added to team', 'Team zugewiesen', 'Przypisanie do zespołu'],
  'membership.unit_removed': ['Odebrání z týmu', 'Removed from team', 'Aus Team entfernt', 'Usunięcie z zespołu'],
  'role.created': ['Vytvoření role', 'Role created', 'Rolle erstellt', 'Utworzenie roli'],
  'role.updated': ['Úprava role', 'Role updated', 'Rolle aktualisiert', 'Aktualizacja roli'],
  'role.assigned': ['Přiřazení role', 'Role assigned', 'Rolle zugewiesen', 'Przypisanie roli'],
  'role.revoked': ['Odebrání role', 'Role revoked', 'Rolle entzogen', 'Odebranie roli'],

  // Registry, briefings & command
  'registry.vehicle.updated': ['Úprava vozidla', 'Vehicle updated', 'Fahrzeug aktualisiert', 'Aktualizacja pojazdu'],
  'registry.person.updated': ['Úprava osoby', 'Person updated', 'Person aktualisiert', 'Aktualizacja osoby'],
  'registry.location.updated': ['Úprava místa', 'Location updated', 'Ort aktualisiert', 'Aktualizacja lokalizacji'],
  'registry.device.updated': ['Úprava zařízení', 'Device updated', 'Gerät aktualisiert', 'Aktualizacja urządzenia'],
  'registry.licence.updated': ['Úprava povolení', 'Licence updated', 'Lizenz aktualisiert', 'Aktualizacja pozwolenia'],
  'briefing.acknowledged': ['Potvrzení briefingu', 'Briefing acknowledged', 'Briefing bestätigt', 'Potwierdzenie briefingu'],
  'briefing.published': ['Zveřejnění briefingu', 'Briefing published', 'Briefing veröffentlicht', 'Publikacja briefingu'],
  'command.defcon.changed': ['Změna stupně DEFCON', 'DEFCON level changed', 'DEFCON-Stufe geändert', 'Zmiana poziomu DEFCON'],

  // Evidence, incidents, cases, tasks, documents
  'evidence.created': ['Založení důkazu', 'Evidence created', 'Beweismittel erfasst', 'Utworzenie dowodu'],
  'evidence.updated': ['Úprava důkazu', 'Evidence updated', 'Beweismittel aktualisiert', 'Aktualizacja dowodu'],
  'evidence.transferred': ['Předání důkazu', 'Evidence transferred', 'Beweismittel übergeben', 'Przekazanie dowodu'],
  'incident.created': ['Založení incidentu', 'Incident created', 'Vorfall erstellt', 'Utworzenie incydentu'],
  'incident.updated': ['Úprava incidentu', 'Incident updated', 'Vorfall aktualisiert', 'Aktualizacja incydentu'],
  'case.created': ['Založení případu', 'Case created', 'Fall erstellt', 'Utworzenie sprawy'],
  'case.updated': ['Úprava případu', 'Case updated', 'Fall aktualisiert', 'Aktualizacja sprawy'],
  'case.closed': ['Uzavření případu', 'Case closed', 'Fall geschlossen', 'Zamknięcie sprawy'],
  'task.created': ['Založení úkolu', 'Task created', 'Aufgabe erstellt', 'Utworzenie zadania'],
  'task.assigned': ['Přiřazení úkolu', 'Task assigned', 'Aufgabe zugewiesen', 'Przypisanie zadania'],
  'task.updated': ['Úprava úkolu', 'Task updated', 'Aufgabe aktualisiert', 'Aktualizacja zadania'],
  'task.completed': ['Dokončení úkolu', 'Task completed', 'Aufgabe abgeschlossen', 'Zakończenie zadania'],
  'task.cancelled': ['Zrušení úkolu', 'Task cancelled', 'Aufgabe abgebrochen', 'Anulowanie zadania'],
  'task.reopened': ['Znovuotevření úkolu', 'Task reopened', 'Aufgabe wieder geöffnet', 'Ponowne otwarcie zadania'],
  'task.acknowledged': ['Přijetí úkolu', 'Task acknowledged', 'Aufgabe bestätigt', 'Potwierdzenie zadania'],
  'task.started': ['Zahájení úkolu', 'Task started', 'Aufgabe gestartet', 'Rozpoczęcie zadania'],
  'task.blocked': ['Zablokování úkolu', 'Task blocked', 'Aufgabe blockiert', 'Zablokowanie zadania'],
  'document.created': ['Založení dokumentu', 'Document created', 'Dokument erstellt', 'Utworzenie dokumentu'],
  'document.versioned': ['Nová verze dokumentu', 'Document version added', 'Dokumentversion hinzugefügt', 'Nowa wersja dokumentu'],

  // Court, scenario & maintenance
  'court.case.created': ['Založení soudního případu', 'Court case created', 'Gerichtsfall erstellt', 'Utworzenie sprawy sądowej'],
  'court.case.status_updated': ['Změna stavu soudního případu', 'Court case status updated', 'Verfahrensstatus geändert', 'Zmiana statusu sprawy'],
  'court.party.added': ['Přidání strany řízení', 'Court party added', 'Verfahrensbeteiligter hinzugefügt', 'Dodanie strony'],
  'court.charge.added': ['Přidání obvinění', 'Charge added', 'Anklage hinzugefügt', 'Dodanie zarzutu'],
  'court.exhibit.submitted': ['Předložení důkazu soudu', 'Exhibit submitted', 'Beweis eingereicht', 'Złożenie dowodu'],
  'court.hearing.scheduled': ['Nařízení jednání', 'Hearing scheduled', 'Verhandlung angesetzt', 'Wyznaczenie rozprawy'],
  'court.filing.created': ['Podání k soudu', 'Court filing created', 'Schriftsatz erstellt', 'Utworzenie pisma'],
  'court.decision.issued': ['Vydání rozhodnutí', 'Court decision issued', 'Entscheidung erlassen', 'Wydanie orzeczenia'],
  'scenario.inject.created': ['Založení scénářového vstupu', 'Inject created', 'Einspieler erstellt', 'Utworzenie zdarzenia'],
  'scenario.inject.prepared': ['Příprava scénářového vstupu', 'Inject prepared', 'Einspieler vorbereitet', 'Przygotowanie zdarzenia'],
  'exercise.advice.reviewed': ['Posouzení návrhu AI', 'AI proposal reviewed', 'KI-Vorschlag geprüft', 'Ocena propozycji AI'],
  'exercise.advice.inject_setup': ['Založení návrhu scénářových vstupů', 'Inject plan applied', 'Einspielerplan übernommen', 'Zastosowanie planu'],
  'platform.maintenance.check': ['Servisní kontrola', 'Maintenance check', 'Wartungsprüfung', 'Kontrola serwisowa'],
  'platform.maintenance.spark_probe': ['Test inference Sparku', 'Spark inference test', 'Spark-Inferenztest', 'Test inferencji Spark'],
};

const resourceTypes: Record<string, LocaleTuple> = {
  user: ['Uživatel', 'User', 'Benutzer', 'Użytkownik'],
  role: ['Role', 'Role', 'Rolle', 'Rola'],
  role_assignment: ['Přiřazení role', 'Role assignment', 'Rollenzuweisung', 'Przypisanie roli'],
  unit: ['Tým', 'Team', 'Team', 'Zespół'],
  organizational_unit: ['Tým', 'Team', 'Team', 'Zespół'],
  membership: ['Členství', 'Membership', 'Mitgliedschaft', 'Członkostwo'],
  event: ['Operace', 'Operation', 'Operation', 'Operacja'],
  session: ['Relace', 'Session', 'Sitzung', 'Sesja'],
  vehicle: ['Vozidlo', 'Vehicle', 'Fahrzeug', 'Pojazd'],
  briefing: ['Briefing', 'Briefing', 'Briefing', 'Briefing'],
  evidence: ['Důkaz', 'Evidence', 'Beweismittel', 'Dowód'],
  case: ['Případ', 'Case', 'Fall', 'Sprawa'],
  incident: ['Incident', 'Incident', 'Vorfall', 'Incydent'],
  operational_task: ['Úkol', 'Task', 'Aufgabe', 'Zadanie'],
  document: ['Dokument', 'Document', 'Dokument', 'Dokument'],
  permission: ['Oprávnění', 'Permission', 'Berechtigung', 'Uprawnienie'],
};

function localeIndex(localeOrCs: boolean | string): 0 | 1 | 2 | 3 {
  if (localeOrCs === true || localeOrCs === 'cs') return 0;
  if (localeOrCs === 'de') return 2;
  if (localeOrCs === 'pl') return 3;
  return 1;
}

export function auditActionLabel(action: string, localeOrCs: boolean | string): string {
  return Object.hasOwn(actions, action) ? actions[action]![localeIndex(localeOrCs)] : action;
}

export function auditOutcomeLabel(outcome: string, localeOrCs: boolean | string): string {
  const idx = localeIndex(localeOrCs);
  if (outcome === 'SUCCESS') return ['Úspěch', 'Success', 'Erfolg', 'Sukces'][idx]!;
  if (outcome === 'DENIED') return ['Zamítnuto', 'Denied', 'Verweigert', 'Odmowa'][idx]!;
  if (outcome === 'FAILURE') return ['Selhání', 'Failure', 'Fehler', 'Niepowodzenie'][idx]!;
  return outcome;
}

export function auditResourceTypeLabel(resourceType: string, localeOrCs: boolean | string): string {
  return Object.hasOwn(resourceTypes, resourceType)
    ? resourceTypes[resourceType]![localeIndex(localeOrCs)]
    : resourceType.replaceAll('_', ' ');
}
