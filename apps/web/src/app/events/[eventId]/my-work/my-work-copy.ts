import type { MyWorkKind } from '@cyris/contracts';

export type ParticipantLocale = 'cs' | 'en' | 'de' | 'pl';

export function resolveParticipantLocale(locale: string | undefined): ParticipantLocale {
  if (locale === 'cs' || locale === 'en' || locale === 'de' || locale === 'pl') return locale;
  return 'en';
}

export interface MyWorkCopy {
  breadcrumbOps: string;
  title: string;
  teamWorkspacesAria: string;
  openTeamDisplay: string;
  briefingsLink: string;
  statusUnavailable: string;
  allServicesAvailable: string;
  workViewAria: string;
  selectTeamAria: string;
  selectTeamPlaceholder: string;
  filterKindAria: string;
  allKinds: string;
  refreshing: string;
  updated: string;
  accessibleRecords: string;
  loadError: string;
  selectTeamTitle: string;
  selectTeamDesc: string;
  clearFilterDesc: string;
  noRecordsDesc: string;
  clearFilterBtn: string;
  nextActionsAria: string;
  teamWorkBtn: string;
  myRequestsBtn: string;
  patientHandover: string;
  medicalEncounter: string;
  approvedReport: string;
  due: string;
  paginationAria: string;
  guidanceAria: string;
  howToStart: string;
  howToStartBody: string;
  needHelp: string;
  teamGuidesSummary: string;
  teamGuidesNote: string;
  searchPlaceholder: string;
  sortAria: string;
  sortUrgency: string;
  sortUpdated: string;
  urgentFilterBtn: string;
  overdueBadge: string;
  briefingsPendingBtn: string;
  unreadMessagesBtn: string;
  resultsReadyBtn: string;
  awaitingReceiptFilterBtn: string;
  awaitingReceiptBadge: string;
  acknowledgedBadge: string;
  legacyReceiptBadge: string;
  nextStepAcknowledge: string;
  sourceCasePrefix: string;
  approvedAtPrefix: string;
  messagesLink: string;
  serviceNormalCompact: string;
  kindLabels: Record<MyWorkKind, string>;
  kindItemLabels: Record<MyWorkKind, string>;
}

const COPY: Record<ParticipantLocale, MyWorkCopy> = {
  cs: {
    breadcrumbOps: 'Operace',
    title: 'Moje práce',
    teamWorkspacesAria: 'Pracoviště týmu',
    openTeamDisplay: 'Otevřít týmovou obrazovku',
    briefingsLink: 'Briefingy',
    statusUnavailable: 'Stav není dostupný',
    allServicesAvailable: 'Všechny vaše služby jsou dostupné',
    workViewAria: 'Pracovní pohled',
    selectTeamAria: 'Vybrat tým',
    selectTeamPlaceholder: 'Vyber tým',
    filterKindAria: 'Filtrovat agendu',
    allKinds: 'Všechny agendy',
    refreshing: 'Obnovuji…',
    updated: 'Aktualizováno',
    accessibleRecords: 'Dostupné záznamy:',
    loadError: 'Nepodařilo se načíst pracovní frontu.',
    selectTeamTitle: 'Vyber tým',
    selectTeamDesc: 'Zobrazí se dostupné úkoly a odborné rozbory vybraného týmu.',
    clearFilterDesc: 'Zkuste odstranit filtr agendy.',
    noRecordsDesc: 'Momentálně zde nejsou žádné dostupné záznamy.',
    clearFilterBtn: 'Zrušit filtr',
    nextActionsAria: 'Další pracovní kroky',
    teamWorkBtn: 'Práce týmu',
    myRequestsBtn: 'Moje žádanky a výsledky',
    patientHandover: 'Pacient čeká na převzetí',
    medicalEncounter: 'Zdravotnický případ',
    approvedReport: 'Schválený protokol',
    due: 'Do',
    paginationAria: 'Stránkování výsledků',
    guidanceAria: 'Pracovní pomůcky',
    howToStart: 'Jak začít pracovat',
    howToStartBody: 'Zde najdete přidělenou práci i vlastní odeslané žádanky a výsledky. Otevřete záznam a pracujte podle jeho dostupných akcí. Nové pokyny najdete v části Briefingy.',
    needHelp: 'Potřebujete pomoc? Obraťte se na podporu.',
    teamGuidesSummary: 'Metodiky a checklisty týmu',
    teamGuidesNote: 'Orientační metodiky a kontrolní body pro tým. Nenahrazují schválené odborné postupy ani oficiální záznam splnění.',
    searchPlaceholder: 'Hledat úkol, žádanku, ID nebo tým…',
    sortAria: 'Řazení práce',
    sortUrgency: 'Podle naléhavosti',
    sortUpdated: 'Nejnovější',
    urgentFilterBtn: 'Po termínu',
    overdueBadge: 'Po termínu',
    briefingsPendingBtn: 'Briefingy k potvrzení',
    unreadMessagesBtn: 'Nepřečtené zprávy',
    resultsReadyBtn: 'Schválené výsledky',
    awaitingReceiptFilterBtn: 'K převzetí',
    awaitingReceiptBadge: 'Čeká na převzetí',
    acknowledgedBadge: 'Převzato',
    legacyReceiptBadge: 'Převzetí neevidováno',
    nextStepAcknowledge: 'Potvrdit převzetí',
    sourceCasePrefix: 'Spis',
    approvedAtPrefix: 'Schváleno',
    messagesLink: 'Zprávy',
    serviceNormalCompact: 'Služby v provozu',
    kindLabels: {
      TASK: 'Úkoly',
      LAB_ANALYSIS: 'Laboratoř',
      FORENSIC_ANALYSIS: 'Digitální forenzika',
      COURT_REQUEST: 'Právní žádosti',
      MEDICAL_ENCOUNTER: 'Zdravotnictví',
    },
    kindItemLabels: {
      TASK: 'Úkol',
      LAB_ANALYSIS: 'Laboratorní požadavek',
      FORENSIC_ANALYSIS: 'Digitální forenzní analýza',
      COURT_REQUEST: 'Právní žádost',
      MEDICAL_ENCOUNTER: 'Zdravotnictví',
    },
  },
  en: {
    breadcrumbOps: 'Operations',
    title: 'My Work',
    teamWorkspacesAria: 'Team workspaces',
    openTeamDisplay: 'Open team display',
    briefingsLink: 'Briefings',
    statusUnavailable: 'Status unavailable',
    allServicesAvailable: 'All your services are available',
    workViewAria: 'Work view',
    selectTeamAria: 'Select unit',
    selectTeamPlaceholder: 'Select unit',
    filterKindAria: 'Filter work type',
    allKinds: 'All work types',
    refreshing: 'Refreshing…',
    updated: 'Updated',
    accessibleRecords: 'Accessible records:',
    loadError: 'Unable to load My Work.',
    selectTeamTitle: 'Select a team',
    selectTeamDesc: 'See the selected team’s accessible tasks and specialist requests.',
    clearFilterDesc: 'Try clearing the work type filter.',
    noRecordsDesc: 'There are currently no accessible records here.',
    clearFilterBtn: 'Clear filter',
    nextActionsAria: 'Next actions',
    teamWorkBtn: 'Team work',
    myRequestsBtn: 'My requests and results',
    patientHandover: 'Patient awaiting handover',
    medicalEncounter: 'Medical encounter',
    approvedReport: 'Approved report',
    due: 'Due',
    paginationAria: 'Result pagination',
    guidanceAria: 'Work guidance',
    howToStart: 'How to get started',
    howToStartBody: 'Find assigned work, outgoing requests and results here. Open a record and use its available actions. Open Briefings for incoming operational instructions.',
    needHelp: 'Need help? Contact support.',
    teamGuidesSummary: 'Team guides and checklists',
    teamGuidesNote: 'Reference checklists for your unit. They do not replace approved operational procedures or formal completion records.',
    searchPlaceholder: 'Search task, request, ID, or unit…',
    sortAria: 'Sort work',
    sortUrgency: 'By urgency',
    sortUpdated: 'Most recent',
    urgentFilterBtn: 'Overdue only',
    overdueBadge: 'Overdue',
    briefingsPendingBtn: 'Briefings to ack',
    unreadMessagesBtn: 'Unread messages',
    resultsReadyBtn: 'Results ready',
    awaitingReceiptFilterBtn: 'Awaiting receipt',
    awaitingReceiptBadge: 'Awaiting receipt',
    acknowledgedBadge: 'Acknowledged',
    legacyReceiptBadge: 'Receipt not recorded',
    nextStepAcknowledge: 'Confirm receipt',
    sourceCasePrefix: 'Case',
    approvedAtPrefix: 'Approved',
    messagesLink: 'Messages',
    serviceNormalCompact: 'Services operational',
    kindLabels: {
      TASK: 'Tasks',
      LAB_ANALYSIS: 'Laboratory',
      FORENSIC_ANALYSIS: 'Digital forensics',
      COURT_REQUEST: 'Legal requests',
      MEDICAL_ENCOUNTER: 'Medical',
    },
    kindItemLabels: {
      TASK: 'Task',
      LAB_ANALYSIS: 'Laboratory request',
      FORENSIC_ANALYSIS: 'Digital forensic analysis',
      COURT_REQUEST: 'Legal request',
      MEDICAL_ENCOUNTER: 'Medical',
    },
  },
  de: {
    breadcrumbOps: 'Einsatz',
    title: 'Meine Aufgaben',
    teamWorkspacesAria: 'Team-Arbeitsbereiche',
    openTeamDisplay: 'Team-Anzeige öffnen',
    briefingsLink: 'Briefings',
    statusUnavailable: 'Status nicht verfügbar',
    allServicesAvailable: 'Alle Ihre Dienste sind verfügbar',
    workViewAria: 'Arbeitsansicht',
    selectTeamAria: 'Team auswählen',
    selectTeamPlaceholder: 'Team wählen',
    filterKindAria: 'Aufgabenbereich filtern',
    allKinds: 'Alle Bereiche',
    refreshing: 'Aktualisiere…',
    updated: 'Aktualisiert',
    accessibleRecords: 'Verfügbare Einträge:',
    loadError: 'Arbeitsliste konnte nicht geladen werden.',
    selectTeamTitle: 'Team auswählen',
    selectTeamDesc: 'Zeigt verfügbare Aufgaben und Fachanfragen des gewählten Teams.',
    clearFilterDesc: 'Versuchen Sie, den Bereichsfilter zurückzusetzen.',
    noRecordsDesc: 'Derzeit sind hier keine verfügbaren Einträge vorhanden.',
    clearFilterBtn: 'Filter zurücksetzen',
    nextActionsAria: 'Nächste Schritte',
    teamWorkBtn: 'Team-Aufgaben',
    myRequestsBtn: 'Meine Anfragen & Ergebnisse',
    patientHandover: 'Patient wartet auf Übergabe',
    medicalEncounter: 'Sanitätsfall',
    approvedReport: 'Freigegebener Bericht',
    due: 'Frist',
    paginationAria: 'Seitennavigation',
    guidanceAria: 'Arbeitshilfen',
    howToStart: 'Erste Schritte',
    howToStartBody: 'Hier finden Sie zugewiesene Aufgaben sowie gesendete Anfragen und Ergebnisse. Öffnen Sie einen Eintrag für verfügbare Aktionen. Neue Anweisungen finden Sie unter Briefings.',
    needHelp: 'Brauchen Sie Hilfe? Kontaktieren Sie den Support.',
    teamGuidesSummary: 'Team-Leitfäden und Checklisten',
    teamGuidesNote: 'Orientierungshilfen und Checklisten für Ihre Einheit. Sie ersetzen keine freigegebenen Fachverfahren oder Nachweise.',
    searchPlaceholder: 'Aufgabe, Anfrage, ID oder Team suchen…',
    sortAria: 'Sortierung',
    sortUrgency: 'Nach Dringlichkeit',
    sortUpdated: 'Zuletzt aktualisiert',
    urgentFilterBtn: 'Nur überfällige',
    overdueBadge: 'Überfällig',
    briefingsPendingBtn: 'Offene Briefings',
    unreadMessagesBtn: 'Ungelesene Nachrichten',
    resultsReadyBtn: 'Ergebnisse bereit',
    awaitingReceiptFilterBtn: 'Zur Übernahme',
    awaitingReceiptBadge: 'Wartet auf Übernahme',
    acknowledgedBadge: 'Übernommen',
    legacyReceiptBadge: 'Übernahme nicht erfasst',
    nextStepAcknowledge: 'Übernahme bestätigen',
    sourceCasePrefix: 'Fall',
    approvedAtPrefix: 'Freigegeben',
    messagesLink: 'Nachrichten',
    serviceNormalCompact: 'Dienste betriebsbereit',
    kindLabels: {
      TASK: 'Aufgaben',
      LAB_ANALYSIS: 'Labor',
      FORENSIC_ANALYSIS: 'Digitale Forensik',
      COURT_REQUEST: 'Rechtsanfragen',
      MEDICAL_ENCOUNTER: 'Sanitätsdienst',
    },
    kindItemLabels: {
      TASK: 'Aufgabe',
      LAB_ANALYSIS: 'Laboranfrage',
      FORENSIC_ANALYSIS: 'Digitale Forensik-Analyse',
      COURT_REQUEST: 'Rechtsanfrage',
      MEDICAL_ENCOUNTER: 'Sanitätsdienst',
    },
  },
  pl: {
    breadcrumbOps: 'Operacja',
    title: 'Moja praca',
    teamWorkspacesAria: 'Stanowiska zespołu',
    openTeamDisplay: 'Otwórz ekran zespołu',
    briefingsLink: 'Odprawy',
    statusUnavailable: 'Status niedostępny',
    allServicesAvailable: 'Wszystkie Twoje usługi są dostępne',
    workViewAria: 'Widok pracy',
    selectTeamAria: 'Wybierz zespół',
    selectTeamPlaceholder: 'Wybierz zespół',
    filterKindAria: 'Filtruj typ pracy',
    allKinds: 'Wszystkie typy',
    refreshing: 'Odświeżanie…',
    updated: 'Zaktualizowano',
    accessibleRecords: 'Dostępne zapisy:',
    loadError: 'Nie udało się załadować kolejki pracy.',
    selectTeamTitle: 'Wybierz zespół',
    selectTeamDesc: 'Wyświetla dostępne zadania i zlecenia wybranego zespołu.',
    clearFilterDesc: 'Spróbuj usunąć filtr typu pracy.',
    noRecordsDesc: 'Obecnie brak dostępnych zapisów w tym widoku.',
    clearFilterBtn: 'Wyczyść filtr',
    nextActionsAria: 'Kolejne kroki',
    teamWorkBtn: 'Praca zespołu',
    myRequestsBtn: 'Moje zlecenia i wyniki',
    patientHandover: 'Pacjent oczekuje na przekazanie',
    medicalEncounter: 'Przypadek medyczny',
    approvedReport: 'Zatwierdzony protokół',
    due: 'Do',
    paginationAria: 'Stronicowanie wyników',
    guidanceAria: 'Pomoc robocza',
    howToStart: 'Jak rozpocząć pracę',
    howToStartBody: 'Tutaj znajdziesz przypisane zadania oraz wysłane zlecenia i wyniki. Otwórz zapis i skorzystaj z dostępnych działań. Nowe wytyczne znajdziesz w dziale Odprawy.',
    needHelp: 'Potrzebujesz pomocy? Skontaktuj się ze wsparciem.',
    teamGuidesSummary: 'Wytyczne i listy kontrolne zespołu',
    teamGuidesNote: 'Materiały pomocnicze i listy kontrolne dla zespołu. Nie zastępują zatwierdzonych procedur ani oficjalnego potwierdzenia wykonania.',
    searchPlaceholder: 'Szukaj zadania, zlecenia, ID lub zespołu…',
    sortAria: 'Sortowanie',
    sortUrgency: 'Według pilności',
    sortUpdated: 'Najnowsze',
    urgentFilterBtn: 'Tylko po terminie',
    overdueBadge: 'Po terminie',
    briefingsPendingBtn: 'Odprawy do potw.',
    unreadMessagesBtn: 'Nieprzeczytane wiadomości',
    resultsReadyBtn: 'Gotowe wyniki',
    awaitingReceiptFilterBtn: 'Do odbioru',
    awaitingReceiptBadge: 'Oczekuje na odbiór',
    acknowledgedBadge: 'Odebrano',
    legacyReceiptBadge: 'Odbiór niezaewidencjonowany',
    nextStepAcknowledge: 'Potwierdź odbiór',
    sourceCasePrefix: 'Sprawa',
    approvedAtPrefix: 'Zatwierdzono',
    messagesLink: 'Wiadomości',
    serviceNormalCompact: 'Usługi sprawne',
    kindLabels: {
      TASK: 'Zadania',
      LAB_ANALYSIS: 'Laboratorium',
      FORENSIC_ANALYSIS: 'Kryminalistyka cyfrowa',
      COURT_REQUEST: 'Wnioski prawne',
      MEDICAL_ENCOUNTER: 'Medycyna',
    },
    kindItemLabels: {
      TASK: 'Zadanie',
      LAB_ANALYSIS: 'Zlecenie laboratoryjne',
      FORENSIC_ANALYSIS: 'Analiza kryminalistyczna',
      COURT_REQUEST: 'Wniosek prawny',
      MEDICAL_ENCOUNTER: 'Medycyna',
    },
  },
};

export function getMyWorkCopy(locale: string | undefined): MyWorkCopy {
  return COPY[resolveParticipantLocale(locale)];
}
