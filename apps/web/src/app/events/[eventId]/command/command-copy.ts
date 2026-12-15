export type CommandLocale = 'cs' | 'en' | 'de' | 'pl';

export interface CommandCopy {
  breadcrumb: string;
  heading: string;
  subtitle: string;
  updatedLabel: string;
  lastVerified: string;
  stalePicture: string;
  refreshPicture: string;
  sitrepRequiresPicture: string;
  medicalNotIncluded: string;
  refresh: string;
  availability: string;
  runSheet: string;
  produceSitrep: string;
  medicalStatus: string;
  activeCasualties: string;
  transferred: string;
  stabilized: string;
  loading: string;
  loadError: string;
  networkError: string;
  emptyTitle: string;
  emptyDesc: string;
  incidentsHeading: string;
  viewAll: string;
  noIncidents: string;
  colCode: string;
  colTitle: string;
  colSeverity: string;
  colStatus: string;
  colReported: string;
  tasksHeading: string;
  noTasks: string;
  colIdentifier: string;
  colPriority: string;
  colAssignedUnit: string;
  blockedPrefix: string;
  recentHeading: string;
  fullTimeline: string;
  noEvents: string;
  sitrepAria: string;
  sitrepHeading: string;
  sitrepTitleLabel: string;
  sitrepTitleRequired: string;
  sitrepNotesLabel: string;
  sitrepNotesPlaceholder: string;
  sitrepAutoIncluded: string;
  sitrepIncidentsLine: (n: number) => string;
  sitrepTasksLine: (n: number) => string;
  sitrepMedicalLine: (n: number) => string;
  sitrepArchiveLine: string;
  sitrepCreated: (ref: string) => string;
  sitrepFailed: string;
  openSavedReport: string;
  cancel: string;
  publishing: string;
  generateArchive: string;
  close: string;
  showMore: (shown: number, total: number) => string;
  showLess: string;
}

const COPY: Record<CommandLocale, CommandCopy> = {
  cs: {
    breadcrumb: 'Velení',
    heading: 'Operační situace',
    subtitle: 'Aktuální přehled incidentů, prioritních úkolů a událostí ze zdrojových záznamů operace.',
    updatedLabel: 'Aktualizováno',
    lastVerified: 'Naposledy ověřeno',
    stalePicture: 'Zobrazuje se poslední ověřený přehled; aktuální stav se nepodařilo načíst.',
    refreshPicture: 'Načíst podklady zprávy',
    sitrepRequiresPicture: 'Zprávu lze uložit až po načtení aktuálních podkladů. Rozepsaný text zůstává.',
    medicalNotIncluded: 'Zdravotnický souhrn není k dispozici a nebude přiložen.',
    refresh: 'Obnovit',
    availability: 'Dostupnost',
    runSheet: 'Režie scénáře',
    produceSitrep: 'Vytvořit situační zprávu',
    medicalStatus: 'Zdravotnický stav',
    activeCasualties: 'aktivních pacientů',
    transferred: 'předaných',
    stabilized: 'stabilizovaných',
    loading: 'Načítám operační situaci…',
    loadError: 'Operační situaci se nepodařilo načíst.',
    networkError: 'Chyba sítě',
    emptyTitle: 'Žádná operační data',
    emptyDesc: 'Operační přehled zatím není k dispozici.',
    incidentsHeading: 'Kritické a závažné incidenty',
    viewAll: 'Zobrazit vše',
    noIncidents: 'Nejsou zaznamenány žádné kritické ani závažné incidenty.',
    colCode: 'Kód',
    colTitle: 'Název',
    colSeverity: 'Závažnost',
    colStatus: 'Stav',
    colReported: 'Nahlášeno',
    tasksHeading: 'Prioritní operační úkoly',
    noTasks: 'Žádné aktivní prioritní operační úkoly.',
    colIdentifier: 'Identifikátor',
    colPriority: 'Priorita',
    colAssignedUnit: 'Přidělená jednotka',
    blockedPrefix: 'Blokováno',
    recentHeading: 'Nedávné významné události',
    fullTimeline: 'Celá časová osa',
    noEvents: 'Zatím nebyly zaznamenány žádné nedávné události.',
    sitrepAria: 'Vytvořit situační zprávu',
    sitrepHeading: 'Vytvořit situační zprávu (SITREP)',
    sitrepTitleLabel: 'Název zprávy',
    sitrepTitleRequired: 'Název zprávy je povinný.',
    sitrepNotesLabel: 'Vyhodnocení velení / poznámky',
    sitrepNotesPlaceholder: 'Operační komentář, pokyny pro jednotky, vyhodnocení rizik…',
    sitrepAutoIncluded: 'Automaticky zahrnuto v situační zprávě:',
    sitrepIncidentsLine: (n) => `${n} kritických / závažných incidentů`,
    sitrepTasksLine: (n) => `${n} prioritních operačních úkolů`,
    sitrepMedicalLine: (n) => `Zdravotnický souhrn (${n} aktivních pacientů)`,
    sitrepArchiveLine: 'Uloženo jako verzovaný dokument SITREP s návaznostmi',
    sitrepCreated: (ref) => `SITREP vytvořen: ${ref}`,
    sitrepFailed: 'Publikování SITREP se nezdařilo.',
    openSavedReport: 'Otevřít uloženou zprávu',
    cancel: 'Zrušit',
    publishing: 'Publikuji…',
    generateArchive: 'Vytvořit a uložit SITREP',
    close: 'Zavřít',
    showMore: (shown, total) => `Zobrazit vše (${shown} z ${total})`,
    showLess: 'Zobrazit méně',
  },
  en: {
    breadcrumb: 'Command',
    heading: 'Command Operational Picture',
    subtitle: 'Live synthesis of critical incidents, priority tasks, and timeline activity from canonical operation records.',
    updatedLabel: 'Updated',
    lastVerified: 'Last verified',
    stalePicture: 'Showing the last verified picture; the current picture could not be loaded.',
    refreshPicture: 'Refresh report data',
    sitrepRequiresPicture: 'Load the current picture before saving. Your draft is kept.',
    medicalNotIncluded: 'The medical summary is unavailable and will not be included.',
    refresh: 'Refresh',
    availability: 'Availability',
    runSheet: 'Run sheet',
    produceSitrep: 'Produce SITREP',
    medicalStatus: 'Medical status',
    activeCasualties: 'active casualties',
    transferred: 'transferred',
    stabilized: 'stabilized',
    loading: 'Assembling operational picture…',
    loadError: 'Failed to load operational picture.',
    networkError: 'Network error',
    emptyTitle: 'No operational data',
    emptyDesc: 'No operational picture available.',
    incidentsHeading: 'Critical / High Incidents',
    viewAll: 'View all',
    noIncidents: 'No active critical or high severity incidents recorded.',
    colCode: 'Code',
    colTitle: 'Title',
    colSeverity: 'Severity',
    colStatus: 'Status',
    colReported: 'Reported',
    tasksHeading: 'Priority Operational Tasks',
    noTasks: 'No high priority operational tasks active.',
    colIdentifier: 'Identifier',
    colPriority: 'Priority',
    colAssignedUnit: 'Assigned Unit',
    blockedPrefix: 'Blocked',
    recentHeading: 'Recent Significant Events',
    fullTimeline: 'Full timeline',
    noEvents: 'No recent operational events recorded.',
    sitrepAria: 'Produce Situation Report',
    sitrepHeading: 'Produce Situation Report (SITREP)',
    sitrepTitleLabel: 'Report Title',
    sitrepTitleRequired: 'Title is required.',
    sitrepNotesLabel: 'Command Assessment / Notes',
    sitrepNotesPlaceholder: 'Operational commentary, unit directives, threat posture…',
    sitrepAutoIncluded: 'Auto-included in snapshot:',
    sitrepIncidentsLine: (n) => `${n} critical / high incidents`,
    sitrepTasksLine: (n) => `${n} priority operational tasks`,
    sitrepMedicalLine: (n) => `Medical summary (${n} active casualties)`,
    sitrepArchiveLine: 'Stored as canonical SITREP document with version tracking and relationships',
    sitrepCreated: (ref) => `SITREP created: ${ref}`,
    sitrepFailed: 'Failed to publish SITREP.',
    openSavedReport: 'Open saved report',
    cancel: 'Cancel',
    publishing: 'Publishing…',
    generateArchive: 'Generate & Archive SITREP',
    close: 'Close',
    showMore: (shown, total) => `Show all (${shown} of ${total})`,
    showLess: 'Show fewer',
  },
  de: {
    breadcrumb: 'Führung',
    heading: 'Operatives Lagebild',
    subtitle: 'Aktuelle Übersicht über kritische Vorfälle, prioritäre Aufgaben und Ereignisse des Einsatzes.',
    updatedLabel: 'Aktualisiert',
    lastVerified: 'Zuletzt bestätigt',
    stalePicture: 'Die letzte bestätigte Übersicht wird angezeigt; die aktuelle Übersicht konnte nicht geladen werden.',
    refreshPicture: 'Berichtsdaten neu laden',
    sitrepRequiresPicture: 'Zum Speichern muss die aktuelle Übersicht geladen werden. Ihr Entwurf bleibt erhalten.',
    medicalNotIncluded: 'Die medizinische Übersicht ist nicht verfügbar und wird nicht beigefügt.',
    refresh: 'Aktualisieren',
    availability: 'Verfügbarkeit',
    runSheet: 'Regieplan',
    produceSitrep: 'Lagebericht erstellen',
    medicalStatus: 'Sanitätslage',
    activeCasualties: 'aktive Patienten',
    transferred: 'verlegt',
    stabilized: 'stabilisiert',
    loading: 'Lagebild wird geladen…',
    loadError: 'Operatives Lagebild konnte nicht geladen werden.',
    networkError: 'Netzwerkfehler',
    emptyTitle: 'Keine Einsatzdaten',
    emptyDesc: 'Noch kein operatives Lagebild verfügbar.',
    incidentsHeading: 'Kritische / hohe Vorfälle',
    viewAll: 'Alle anzeigen',
    noIncidents: 'Keine kritischen oder hohen Vorfälle verzeichnet.',
    colCode: 'Code',
    colTitle: 'Titel',
    colSeverity: 'Schweregrad',
    colStatus: 'Status',
    colReported: 'Gemeldet',
    tasksHeading: 'Prioritäre Einsatzaufgaben',
    noTasks: 'Keine aktiven prioritären Einsatzaufgaben.',
    colIdentifier: 'Kennung',
    colPriority: 'Priorität',
    colAssignedUnit: 'Zugewiesene Einheit',
    blockedPrefix: 'Blockiert',
    recentHeading: 'Aktuelle wesentliche Ereignisse',
    fullTimeline: 'Gesamter Verlauf',
    noEvents: 'Keine aktuellen Einsatzereignisse verzeichnet.',
    sitrepAria: 'Lagebericht erstellen',
    sitrepHeading: 'Lagebericht erstellen (SITREP)',
    sitrepTitleLabel: 'Berichtstitel',
    sitrepTitleRequired: 'Titel ist erforderlich.',
    sitrepNotesLabel: 'Lagebeurteilung / Hinweise',
    sitrepNotesPlaceholder: 'Operativer Kommentar, Weisungen an Einheiten, Risikolage…',
    sitrepAutoIncluded: 'Automatisch enthalten:',
    sitrepIncidentsLine: (n) => `${n} kritische / hohe Vorfälle`,
    sitrepTasksLine: (n) => `${n} prioritäre Einsatzaufgaben`,
    sitrepMedicalLine: (n) => `Sanitätsübersicht (${n} aktive Patienten)`,
    sitrepArchiveLine: 'Gespeichert als versioniertes SITREP-Dokument mit Verknüpfungen',
    sitrepCreated: (ref) => `SITREP erstellt: ${ref}`,
    sitrepFailed: 'Veröffentlichung des SITREP fehlgeschlagen.',
    openSavedReport: 'Gespeicherten Bericht öffnen',
    cancel: 'Abbrechen',
    publishing: 'Wird veröffentlicht…',
    generateArchive: 'SITREP erstellen & archivieren',
    close: 'Schließen',
    showMore: (shown, total) => `Alle anzeigen (${shown} von ${total})`,
    showLess: 'Weniger anzeigen',
  },
  pl: {
    breadcrumb: 'Dowodzenie',
    heading: 'Obraz sytuacji operacyjnej',
    subtitle: 'Bieżący przegląd krytycznych incydentów, priorytetowych zadań i zdarzeń operacji.',
    updatedLabel: 'Zaktualizowano',
    lastVerified: 'Ostatnia weryfikacja',
    stalePicture: 'Wyświetlono ostatni zweryfikowany obraz sytuacji. Nie udało się wczytać aktualnego.',
    refreshPicture: 'Wczytaj dane raportu',
    sitrepRequiresPicture: 'Wczytaj aktualny obraz sytuacji przed zapisaniem. Szkic został zachowany.',
    medicalNotIncluded: 'Podsumowanie medyczne jest niedostępne i nie zostanie dołączone.',
    refresh: 'Odśwież',
    availability: 'Dostępność',
    runSheet: 'Harmonogram',
    produceSitrep: 'Utwórz raport SITREP',
    medicalStatus: 'Stan medyczny',
    activeCasualties: 'aktywnych pacjentów',
    transferred: 'przekazanych',
    stabilized: 'ustabilizowanych',
    loading: 'Ładowanie obrazu sytuacji…',
    loadError: 'Nie udało się załadować obrazu sytuacji operacyjnej.',
    networkError: 'Błąd sieci',
    emptyTitle: 'Brak danych operacyjnych',
    emptyDesc: 'Obraz sytuacji operacyjnej nie jest jeszcze dostępny.',
    incidentsHeading: 'Krytyczne i pilne incydenty',
    viewAll: 'Pokaż wszystkie',
    noIncidents: 'Brak zarejestrowanych krytycznych lub pilnych incydentów.',
    colCode: 'Kod',
    colTitle: 'Tytuł',
    colSeverity: 'Waga',
    colStatus: 'Status',
    colReported: 'Zgłoszono',
    tasksHeading: 'Priorytetowe zadania operacyjne',
    noTasks: 'Brak aktywnych priorytetowych zadań operacyjnych.',
    colIdentifier: 'Identyfikator',
    colPriority: 'Priorytet',
    colAssignedUnit: 'Przypisana jednostka',
    blockedPrefix: 'Zablokowane',
    recentHeading: 'Ostatnie istotne zdarzenia',
    fullTimeline: 'Pełna oś czasu',
    noEvents: 'Brak ostatnich zdarzeń operacyjnych.',
    sitrepAria: 'Utwórz raport sytuacyjny',
    sitrepHeading: 'Utwórz raport sytuacyjny (SITREP)',
    sitrepTitleLabel: 'Tytuł raportu',
    sitrepTitleRequired: 'Tytuł jest wymagany.',
    sitrepNotesLabel: 'Ocena dowództwa / uwagi',
    sitrepNotesPlaceholder: 'Komentarz operacyjny, wytyczne dla zespołów, ocena zagrożeń…',
    sitrepAutoIncluded: 'Automatycznie dołączone do raportu:',
    sitrepIncidentsLine: (n) => `${n} krytycznych / pilnych incydentów`,
    sitrepTasksLine: (n) => `${n} priorytetowych zadań operacyjnych`,
    sitrepMedicalLine: (n) => `Podsumowanie medyczne (${n} aktywnych pacjentów)`,
    sitrepArchiveLine: 'Zapisane jako wersjonowany dokument SITREP z powiązaniami',
    sitrepCreated: (ref) => `Utworzono SITREP: ${ref}`,
    sitrepFailed: 'Nie udało się opublikować raportu SITREP.',
    openSavedReport: 'Otwórz zapisany raport',
    cancel: 'Anuluj',
    publishing: 'Publikowanie…',
    generateArchive: 'Utwórz i zapisz SITREP',
    close: 'Zamknij',
    showMore: (shown, total) => `Pokaż wszystko (${shown} z ${total})`,
    showLess: 'Pokaż mniej',
  },
};

const ACTIVITY_LABELS: Record<CommandLocale, Record<string, string>> = {
  cs: {
    DEFCON_CHANGED: 'Změna DEFCON',
    INJECT_RELEASED: 'Vydání vstupu',
    INCIDENT_CREATED: 'Nový incident',
    INCIDENT_UPDATED: 'Aktualizace incidentu',
    TASK_CREATED: 'Nový úkol',
    TASK_COMPLETED: 'Dokončený úkol',
    SITREP_PUBLISHED: 'Vydán SITREP',
    HOLD_CREATED: 'Provozní blokace',
    HOLD_RESTORED: 'Obnovení provozu',
    BROADCAST_SENT: 'Odeslané oznámení',
  },
  en: {
    DEFCON_CHANGED: 'DEFCON change',
    INJECT_RELEASED: 'Inject released',
    INCIDENT_CREATED: 'Incident reported',
    INCIDENT_UPDATED: 'Incident updated',
    TASK_CREATED: 'Task created',
    TASK_COMPLETED: 'Task completed',
    SITREP_PUBLISHED: 'SITREP published',
    HOLD_CREATED: 'Operational hold',
    HOLD_RESTORED: 'Hold restored',
    BROADCAST_SENT: 'Broadcast sent',
  },
  de: {
    DEFCON_CHANGED: 'DEFCON-Änderung',
    INJECT_RELEASED: 'Einspielung freigegeben',
    INCIDENT_CREATED: 'Vorfall gemeldet',
    INCIDENT_UPDATED: 'Vorfall aktualisiert',
    TASK_CREATED: 'Aufgabe erstellt',
    TASK_COMPLETED: 'Aufgabe abgeschlossen',
    SITREP_PUBLISHED: 'SITREP veröffentlicht',
    HOLD_CREATED: 'Betriebssperre',
    HOLD_RESTORED: 'Sperre aufgehoben',
    BROADCAST_SENT: 'Meldung gesendet',
  },
  pl: {
    DEFCON_CHANGED: 'Zmiana DEFCON',
    INJECT_RELEASED: 'Wydanie zdarzenia',
    INCIDENT_CREATED: 'Zgłoszono incydent',
    INCIDENT_UPDATED: 'Aktualizacja incydentu',
    TASK_CREATED: 'Utworzono zadanie',
    TASK_COMPLETED: 'Zakończono zadanie',
    SITREP_PUBLISHED: 'Opublikowano SITREP',
    HOLD_CREATED: 'Blokada operacyjna',
    HOLD_RESTORED: 'Zniesiono blokadę',
    BROADCAST_SENT: 'Wysłano komunikat',
  },
};

export function resolveCommandLocale(locale: string | undefined): CommandLocale {
  if (locale === 'cs' || locale === 'en' || locale === 'de' || locale === 'pl') return locale;
  return 'en';
}

export function getCommandCopy(locale: string | undefined): CommandCopy {
  return COPY[resolveCommandLocale(locale)];
}

export function formatActivityType(raw: string, locale: string | undefined): string {
  const loc = resolveCommandLocale(locale);
  const key = raw.toUpperCase();
  if (ACTIVITY_LABELS[loc][key]) return ACTIVITY_LABELS[loc][key];
  return raw
    .replace(/[_-]+/g, ' ')
    .trim()
    .toLowerCase()
    .replace(/^./, (c) => c.toUpperCase());
}
