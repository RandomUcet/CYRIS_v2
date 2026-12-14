import { isServiceModule, serviceModuleLabels } from '@cyris/contracts';

export type AvailabilityLocale = 'cs' | 'en' | 'de' | 'pl';

export function resolveAvailabilityLocale(locale: string | undefined): AvailabilityLocale {
  if (locale === 'cs' || locale === 'en' || locale === 'de' || locale === 'pl') return locale;
  return 'en';
}

const EXTRA_MODULE_LABELS: Record<AvailabilityLocale, Record<string, string>> = {
  cs: {
    all: 'Všechny funkce',
    tasks: 'Úkoly',
    incidents: 'Incidenty',
    cases: 'Případy',
    evidence: 'Důkazy a laboratoř',
    lab: 'Laboratoř',
    forensics: 'Forenzní analýza',
    documents: 'Dokumenty',
    registry: 'Registry',
    medical: 'Zdravotnická sekce',
    command: 'Krizové řízení',
    scenario: 'Scénář a režie',
    broadcast: 'Zprávy účastníkům',
    briefings: 'Briefingy',
    communications: 'Komunikace',
    court: 'Justice a právo',
    reports: 'Hlášení',
    support: 'Podpora týmů',
  },
  en: {
    all: 'All features',
    tasks: 'Tasks',
    incidents: 'Incidents',
    cases: 'Cases',
    evidence: 'Evidence & lab',
    lab: 'Laboratory',
    forensics: 'Forensics',
    documents: 'Documents',
    registry: 'Registries',
    medical: 'Medical',
    command: 'Command',
    scenario: 'Scenario control',
    broadcast: 'Broadcasts',
    briefings: 'Briefings',
    communications: 'Communications',
    court: 'Justice & legal',
    reports: 'Reports',
    support: 'Team support',
  },
  de: {
    all: 'Alle Funktionen',
    tasks: 'Aufgaben',
    incidents: 'Vorfälle',
    cases: 'Fälle',
    evidence: 'Beweise & Labor',
    lab: 'Labor',
    forensics: 'Forensik',
    documents: 'Dokumente',
    registry: 'Register',
    medical: 'Sanitätsdienst',
    command: 'Führung',
    scenario: 'Szenariosteuerung',
    broadcast: 'Meldungen',
    briefings: 'Briefings',
    communications: 'Kommunikation',
    court: 'Justiz & Recht',
    reports: 'Berichte',
    support: 'Team-Support',
  },
  pl: {
    all: 'Wszystkie funkcje',
    tasks: 'Zadania',
    incidents: 'Incydenty',
    cases: 'Sprawy',
    evidence: 'Dowody i laboratorium',
    lab: 'Laboratorium',
    forensics: 'Kryminalistyka',
    documents: 'Dokumenty',
    registry: 'Rejestry',
    medical: 'Medyczny',
    command: 'Dowodzenie',
    scenario: 'Scenariusz',
    broadcast: 'Komunikaty',
    briefings: 'Odprawy',
    communications: 'Komunikacja',
    court: 'Wymiar sprawiedliwości',
    reports: 'Raporty',
    support: 'Wsparcie zespołów',
  },
};

export function localizedModuleLabel(id: string, locale: string | undefined): string {
  const loc = resolveAvailabilityLocale(locale);
  const lower = id.toLowerCase();
  if (EXTRA_MODULE_LABELS[loc][lower]) return EXTRA_MODULE_LABELS[loc][lower];
  if (isServiceModule(id)) {
    const entry = serviceModuleLabels[id];
    return loc === 'cs' ? entry.cs : entry.en;
  }
  return id.replace(/[_-]+/g, ' ').replace(/^./, (c) => c.toUpperCase());
}

export interface HoldsCopy {
  badge: string;
  title: string;
  refresh: string;
  verifiedAt: string;
  intro: string;
  scope: string;
  entireOp: string;
  team: string;
  participant: string;
  target: string;
  select: string;
  feature: string;
  allWrites: string;
  autoEnd: string;
  presetClear: string;
  reasonLabel: string;
  reasonPlaceholder: string;
  confirmReal: string;
  activateBtn: string;
  loadError: string;
  endFutureError: string;
  activatedNotice: string;
  endedNotice: string;
  confirmRestore: string;
  currentHolds: string;
  notVerified: string;
  noActiveHolds: string;
  active: string;
  scheduled: string;
  untilManual: string;
  restoreReason: string;
  resumeBtn: string;
  cancel: string;
  endPauseBtn: string;
  historyHeading: string;
  restoredStatus: string;
  expiredStatus: string;
  restoredAtLabel: string;
  footerNote: string;
}

export interface ModuleAvailCopy {
  badge: string;
  title: string;
  explanation: string;
  module: string;
  mode: string;
  scope: string;
  entireEvent: string;
  team: string;
  participant: string;
  selectTeam: string;
  selectParticipant: string;
  starts: string;
  startsHint: string;
  ends: string;
  endsHint: string;
  tzLabel: string;
  internalReason: string;
  saveBtn: string;
  confirmStart: (mod: string, target: string) => string;
  confirmRestore: (mod: string, target: string) => string;
  endAfterStartError: string;
  saveFailed: string;
  savedNotice: string;
  endedNotice: string;
  loadRulesError: string;
  loadRosterError: string;
  tryAgain: string;
  activeHeading: string;
  verifiedAt: string;
  noActive: string;
  history: string;
  noHistory: string;
  recoveryObjectives: string;
  stateActive: string;
  statePlanned: string;
  stateExpired: string;
  stateRestored: string;
  nameUnavailable: string;
  cancelSchedule: string;
  restoreAvail: string;
  untilRestored: string;
  reasonForEnding: string;
  back: string;
}

const HOLDS_COPY: Record<AvailabilityLocale, HoldsCopy> = {
  cs: {
    badge: 'SKUTEČNÉ PROVOZNÍ OMEZENÍ',
    title: 'Provozní pauza – skutečné blokování zápisů',
    refresh: 'Obnovit',
    verifiedAt: 'Ověřeno',
    intro: 'Skutečná blokace zápisů pro přestávku nebo bezpečnostní zásah. Čtení, administrace a podpora zůstávají dostupné.',
    scope: 'Rozsah',
    entireOp: 'Celá operace',
    team: 'Tým',
    participant: 'Účastník',
    target: 'Cíl',
    select: 'Vyberte',
    feature: 'Funkce',
    allWrites: 'Všechny zápisy',
    autoEnd: 'Automatický konec (volitelné)',
    presetClear: 'Bez limitu',
    reasonLabel: 'Důvod viditelný účastníkům',
    reasonPlaceholder: 'Pauza na oběd – pokračujeme ve 13:00.',
    confirmReal: 'Potvrzuji, že jde o skutečné provozní omezení.',
    activateBtn: 'Aktivovat pauzu',
    loadError: 'Nelze načíst provozní pauzy.',
    endFutureError: 'Konec musí být v budoucnosti.',
    activatedNotice: 'Provozní pauza byla aktivována.',
    endedNotice: 'Pauza byla ukončena.',
    confirmRestore: 'Ukončit tuto provozní pauzu a okamžitě obnovit zápisy?',
    currentHolds: 'Aktivní omezení',
    notVerified: 'Stav omezení není ověřen.',
    noActiveHolds: 'Žádné aktivní pauzy.',
    active: 'Aktivní',
    scheduled: 'Naplánováno',
    untilManual: 'do ručního obnovení',
    restoreReason: 'Důvod obnovení',
    resumeBtn: 'Obnovit provoz',
    cancel: 'Zrušit',
    endPauseBtn: 'Ukončit pauzu',
    historyHeading: 'Historie provozních pauz',
    restoredStatus: 'Obnoveno',
    expiredStatus: 'Vypršela',
    restoredAtLabel: 'Obnoveno v',
    footerNote: 'Poznámka: blokování platí pro interaktivní API operace. Automatické injekce a externí integrace vyžadují další ověření.',
  },
  en: {
    badge: 'REAL OPERATIONAL RESTRICTION',
    title: 'Operational pause – real write lock',
    refresh: 'Refresh',
    verifiedAt: 'Verified',
    intro: 'Actual write lock for a break or safety intervention. Reading, administration and support remain available.',
    scope: 'Scope',
    entireOp: 'Entire operation',
    team: 'Team',
    participant: 'Participant',
    target: 'Target',
    select: 'Select',
    feature: 'Feature',
    allWrites: 'All writes',
    autoEnd: 'Automatic end (optional)',
    presetClear: 'Manual end',
    reasonLabel: 'Reason visible to participants',
    reasonPlaceholder: 'Lunch break – back at 13:00.',
    confirmReal: 'I confirm this is a real operational restriction.',
    activateBtn: 'Activate pause',
    loadError: 'Unable to load holds.',
    endFutureError: 'End must be in the future.',
    activatedNotice: 'Operational pause activated.',
    endedNotice: 'Hold ended.',
    confirmRestore: 'End this operational pause and immediately re-enable writes?',
    currentHolds: 'Current holds',
    notVerified: 'Hold status not verified.',
    noActiveHolds: 'No active holds.',
    active: 'Active',
    scheduled: 'Scheduled',
    untilManual: 'until manually restored',
    restoreReason: 'Reason to resume',
    resumeBtn: 'Resume',
    cancel: 'Cancel',
    endPauseBtn: 'End pause',
    historyHeading: 'Operational hold history',
    restoredStatus: 'Restored',
    expiredStatus: 'Expired',
    restoredAtLabel: 'Restored at',
    footerNote: 'Note: the lock controls interactive API operations. Automatic injects and external integrations require further verification.',
  },
  de: {
    badge: 'REALE BETRIEBSSPERRE',
    title: 'Betriebspause – echte Schreibsperre',
    refresh: 'Aktualisieren',
    verifiedAt: 'Geprüft',
    intro: 'Reale Schreibsperre für Pausen oder Sicherheitsmaßnahmen. Lesen, Administration und Support bleiben verfügbar.',
    scope: 'Bereich',
    entireOp: 'Gesamter Einsatz',
    team: 'Team',
    participant: 'Teilnehmer',
    target: 'Ziel',
    select: 'Auswählen',
    feature: 'Funktion',
    allWrites: 'Alle Schreibvorgänge',
    autoEnd: 'Automatisches Ende (optional)',
    presetClear: 'Manuelles Ende',
    reasonLabel: 'Für Teilnehmer sichtbarer Grund',
    reasonPlaceholder: 'Mittagspause – Fortsetzung um 13:00 Uhr.',
    confirmReal: 'Ich bestätige, dass dies eine reale Betriebseinschränkung ist.',
    activateBtn: 'Pause aktivieren',
    loadError: 'Betriebspausen konnten nicht geladen werden.',
    endFutureError: 'Das Ende muss in der Zukunft liegen.',
    activatedNotice: 'Betriebspause aktiviert.',
    endedNotice: 'Pause beendet.',
    confirmRestore: 'Diese Betriebspause beenden und Schreibvorgänge sofort wieder zulassen?',
    currentHolds: 'Aktive Sperren',
    notVerified: 'Sperrstatus nicht geprüft.',
    noActiveHolds: 'Keine aktiven Pausen.',
    active: 'Aktiv',
    scheduled: 'Geplant',
    untilManual: 'bis zur manuellen Freigabe',
    restoreReason: 'Grund für Wiederaufnahme',
    resumeBtn: 'Betrieb fortsetzen',
    cancel: 'Abbrechen',
    endPauseBtn: 'Pause beenden',
    historyHeading: 'Verlauf der Betriebspausen',
    restoredStatus: 'Aufgehoben',
    expiredStatus: 'Abgelaufen',
    restoredAtLabel: 'Aufgehoben am',
    footerNote: 'Hinweis: Die Sperre gilt für interaktive API-Vorgänge. Automatische Einspielungen und externe Integrationen erfordern separate Prüfung.',
  },
  pl: {
    badge: 'RZECZYWISTE OGRANICZENIE OPERACYJNE',
    title: 'Przerwa operacyjna – blokada zapisu',
    refresh: 'Odśwież',
    verifiedAt: 'Sprawdzono',
    intro: 'Rzeczywista blokada zapisów na czas przerwy lub interwencji bezpieczeństwa. Odczyt, administracja i wsparcie pozostają dostępne.',
    scope: 'Zakres',
    entireOp: 'Cała operacja',
    team: 'Zespół',
    participant: 'Uczestnik',
    target: 'Cel',
    select: 'Wybierz',
    feature: 'Funkcja',
    allWrites: 'Wszystkie zapisy',
    autoEnd: 'Automatyczny koniec (opcjonalnie)',
    presetClear: 'Koniec ręczny',
    reasonLabel: 'Powód widoczny dla uczestników',
    reasonPlaceholder: 'Przerwa obiadowa – wznowienie o 13:00.',
    confirmReal: 'Potwierdzam, że jest to rzeczywiste ograniczenie operacyjne.',
    activateBtn: 'Aktywuj przerwę',
    loadError: 'Nie udało się załadować przerw operacyjnych.',
    endFutureError: 'Czas zakończenia musi być w przyszłości.',
    activatedNotice: 'Przerwa operacyjna została aktywowana.',
    endedNotice: 'Przerwa została zakończona.',
    confirmRestore: 'Zakończyć tę przerwę operacyjną i natychmiast przywrócić zapis?',
    currentHolds: 'Aktywne ograniczenia',
    notVerified: 'Stan ograniczeń nie został zweryfikowany.',
    noActiveHolds: 'Brak aktywnych przerw.',
    active: 'Aktywna',
    scheduled: 'Zaplanowana',
    untilManual: 'do ręcznego przywrócenia',
    restoreReason: 'Powód wznowienia',
    resumeBtn: 'Wznów działanie',
    cancel: 'Anuluj',
    endPauseBtn: 'Zakończ przerwę',
    historyHeading: 'Historia przerw operacyjnych',
    restoredStatus: 'Przywrócona',
    expiredStatus: 'Wygasła',
    restoredAtLabel: 'Przywrócono',
    footerNote: 'Uwaga: blokada dotyczy interaktywnych operacji API. Automatyczne zdarzenia i integracje zewnętrzne wymagają osobnej weryfikacji.',
  },
};

const MODULE_AVAIL_COPY: Record<AvailabilityLocale, ModuleAvailCopy> = {
  cs: {
    badge: 'DOSTUPNOST V APLIKACI',
    title: 'Omezení dostupnosti modulu',
    explanation: 'Omezuje vybraný modul pro určené uživatele. Nemění skutečnou síť ani infrastrukturu.',
    module: 'Modul',
    mode: 'Režim',
    scope: 'Rozsah',
    entireEvent: 'Celá událost',
    team: 'Tým',
    participant: 'Účastník',
    selectTeam: 'Vyberte tým',
    selectParticipant: 'Vyberte účastníka',
    starts: 'Začátek',
    startsHint: 'Bez vyplnění začne ihned.',
    ends: 'Konec',
    endsHint: 'Bez vyplnění trvá do ručního obnovení.',
    tzLabel: 'Časové pásmo formuláře',
    internalReason: 'Interní důvod',
    saveBtn: 'Uložit omezení',
    confirmStart: (mod, target) => `Aktivovat omezení modulu „${mod}“ pro rozsah: ${target}?`,
    confirmRestore: (mod, target) => `Ukončit omezení modulu „${mod}“ pro rozsah: ${target}?`,
    endAfterStartError: 'Konec musí následovat po začátku omezení.',
    saveFailed: 'Uložení se nezdařilo.',
    savedNotice: 'Nastavení dostupnosti bylo uloženo.',
    endedNotice: 'Omezení bylo ukončeno.',
    loadRulesError: 'Seznam omezení se nepodařilo načíst.',
    loadRosterError: 'Seznam týmů a účastníků se nepodařilo načíst.',
    tryAgain: 'Zkusit znovu',
    activeHeading: 'Aktivní a plánovaná omezení',
    verifiedAt: 'Ověřeno',
    noActive: 'Žádná aktivní ani plánovaná omezení.',
    history: 'Historie změn',
    noHistory: 'Žádné předchozí změny.',
    recoveryObjectives: 'Cíle obnovy',
    stateActive: 'Aktivní',
    statePlanned: 'Naplánováno',
    stateExpired: 'Vypršelo',
    stateRestored: 'Ukončeno',
    nameUnavailable: 'Nedostupný název',
    cancelSchedule: 'Zrušit plán',
    restoreAvail: 'Obnovit dostupnost',
    untilRestored: 'do ručního obnovení',
    reasonForEnding: 'Důvod ukončení',
    back: 'Zpět',
  },
  en: {
    badge: 'APPLICATION AVAILABILITY',
    title: 'Module availability restriction',
    explanation: 'Restricts the selected application module for its audience. Does not alter the actual network or infrastructure.',
    module: 'Module',
    mode: 'Mode',
    scope: 'Scope',
    entireEvent: 'Entire event',
    team: 'Team',
    participant: 'Participant',
    selectTeam: 'Select a team',
    selectParticipant: 'Select a participant',
    starts: 'Starts',
    startsHint: 'Leave empty to start immediately.',
    ends: 'Ends',
    endsHint: 'Leave empty to restore manually.',
    tzLabel: 'Scheduling time zone',
    internalReason: 'Internal reason',
    saveBtn: 'Save restriction',
    confirmStart: (mod, target) => `Activate module restriction for "${mod}" (${target})?`,
    confirmRestore: (mod, target) => `End module restriction for "${mod}" (${target})?`,
    endAfterStartError: 'The end must be later than the start.',
    saveFailed: 'Unable to save the change.',
    savedNotice: 'Availability setting saved.',
    endedNotice: 'Restriction ended.',
    loadRulesError: 'Unable to load restrictions.',
    loadRosterError: 'Unable to load teams and participants.',
    tryAgain: 'Try again',
    activeHeading: 'Active and scheduled restrictions',
    verifiedAt: 'Verified',
    noActive: 'No active or scheduled restrictions.',
    history: 'Availability history',
    noHistory: 'No previous changes.',
    recoveryObjectives: 'Recovery objectives',
    stateActive: 'Active',
    statePlanned: 'Scheduled',
    stateExpired: 'Expired',
    stateRestored: 'Ended',
    nameUnavailable: 'Name unavailable',
    cancelSchedule: 'Cancel schedule',
    restoreAvail: 'Restore availability',
    untilRestored: 'until restored',
    reasonForEnding: 'Reason for ending',
    back: 'Back',
  },
  de: {
    badge: 'ANWENDUNGSVERFÜGBARKEIT',
    title: 'Modulverfügbarkeit einschränken',
    explanation: 'Schränkt das ausgewählte Modul für die gewählte Zielgruppe ein. Ändert nicht das reale Netzwerk oder die Infrastruktur.',
    module: 'Modul',
    mode: 'Modus',
    scope: 'Bereich',
    entireEvent: 'Gesamter Einsatz',
    team: 'Team',
    participant: 'Teilnehmer',
    selectTeam: 'Team auswählen',
    selectParticipant: 'Teilnehmer auswählen',
    starts: 'Beginn',
    startsHint: 'Leer lassen für sofortigen Beginn.',
    ends: 'Ende',
    endsHint: 'Leer lassen für manuelle Aufhebung.',
    tzLabel: 'Zeitzone des Formulars',
    internalReason: 'Interner Grund',
    saveBtn: 'Einschränkung speichern',
    confirmStart: (mod, target) => `Moduleinschränkung für „${mod}“ (${target}) aktivieren?`,
    confirmRestore: (mod, target) => `Moduleinschränkung für „${mod}“ (${target}) beenden?`,
    endAfterStartError: 'Das Ende muss nach dem Beginn liegen.',
    saveFailed: 'Änderung konnte nicht gespeichert werden.',
    savedNotice: 'Verfügbarkeitseinstellung gespeichert.',
    endedNotice: 'Einschränkung beendet.',
    loadRulesError: 'Einschränkungen konnten nicht geladen werden.',
    loadRosterError: 'Teams und Teilnehmer konnten nicht geladen werden.',
    tryAgain: 'Erneut versuchen',
    activeHeading: 'Aktive und geplante Einschränkungen',
    verifiedAt: 'Geprüft',
    noActive: 'Keine aktiven oder geplanten Einschränkungen.',
    history: 'Verlauf der Verfügbarkeit',
    noHistory: 'Keine früheren Änderungen.',
    recoveryObjectives: 'Wiederherstellungsziele',
    stateActive: 'Aktiv',
    statePlanned: 'Geplant',
    stateExpired: 'Abgelaufen',
    stateRestored: 'Beendet',
    nameUnavailable: 'Name nicht verfügbar',
    cancelSchedule: 'Plan abbrechen',
    restoreAvail: 'Verfügbarkeit wiederherstellen',
    untilRestored: 'bis zur Aufhebung',
    reasonForEnding: 'Grund für Beendigung',
    back: 'Zurück',
  },
  pl: {
    badge: 'DOSTĘPNOŚĆ W APLIKACJI',
    title: 'Ograniczenie dostępności modułu',
    explanation: 'Ogranicza wybrany moduł dla wskazanych odbiorców. Nie zmienia rzeczywistej sieci ani infrastruktury.',
    module: 'Moduł',
    mode: 'Tryb',
    scope: 'Zakres',
    entireEvent: 'Cała operacja',
    team: 'Zespół',
    participant: 'Uczestnik',
    selectTeam: 'Wybierz zespół',
    selectParticipant: 'Wybierz uczestnika',
    starts: 'Początek',
    startsHint: 'Pozostaw puste, aby rozpocząć natychmiast.',
    ends: 'Koniec',
    endsHint: 'Pozostaw puste do ręcznego przywrócenia.',
    tzLabel: 'Strefa czasowa formularza',
    internalReason: 'Powód wewnętrzny',
    saveBtn: 'Zapisz ograniczenie',
    confirmStart: (mod, target) => `Aktywować ograniczenie modułu „${mod}” (${target})?`,
    confirmRestore: (mod, target) => `Zakończyć ograniczenie modułu „${mod}” (${target})?`,
    endAfterStartError: 'Czas zakończenia musi być późniejszy niż początek.',
    saveFailed: 'Nie udało się zapisać zmiany.',
    savedNotice: 'Ustawienie dostępności zostało zapisane.',
    endedNotice: 'Ograniczenie zostało zakończone.',
    loadRulesError: 'Nie udało się załadować ograniczeń.',
    loadRosterError: 'Nie udało się załadować zespołów i uczestników.',
    tryAgain: 'Spróbuj ponownie',
    activeHeading: 'Aktywne i zaplanowane ograniczenia',
    verifiedAt: 'Sprawdzono',
    noActive: 'Brak aktywnych lub zaplanowanych ograniczeń.',
    history: 'Historia dostępności',
    noHistory: 'Brak wcześniejszych zmian.',
    recoveryObjectives: 'Cele odtwarzania',
    stateActive: 'Aktywne',
    statePlanned: 'Zaplanowane',
    stateExpired: 'Wygasłe',
    stateRestored: 'Zakończone',
    nameUnavailable: 'Nazwa niedostępna',
    cancelSchedule: 'Anuluj plan',
    restoreAvail: 'Przywróć dostępność',
    untilRestored: 'do ręcznego przywrócenia',
    reasonForEnding: 'Powód zakończenia',
    back: 'Wstecz',
  },
};

export function getHoldsCopy(locale: string | undefined): HoldsCopy {
  return HOLDS_COPY[resolveAvailabilityLocale(locale)];
}

export function getModuleAvailCopy(locale: string | undefined): ModuleAvailCopy {
  return MODULE_AVAIL_COPY[resolveAvailabilityLocale(locale)];
}
