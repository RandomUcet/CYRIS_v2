import type { EvidenceStatus } from '@cyris/contracts';

export type DomainLocale = 'cs' | 'en' | 'de' | 'pl';

export function resolveDomainLocale(locale?: string | null): DomainLocale {
  if (locale === 'cs' || locale === 'en' || locale === 'de' || locale === 'pl') return locale;
  return 'en';
}

export interface MedicalDomainCopy {
  printRunSheet: string;
  agendaAria: string;
  searchAria: string;
  triageFilterAria: string;
  tableRegionAria: string;
  openRecordAria: string;
  closeFormAria: string;
  colIdentifier: string;
  colCasualty: string;
  colComplaint: string;
  colTriage: string;
  colStatus: string;
  colDisposition: string;
  colOpened: string;
  unknownCasualty: string;
  noComplaint: string;
  mechanismPrefix: string;
  sceneFallback: string;
  teamLabel: string;
  selectTeam: string;
  selectTeamError: string;
  loadingTeams: string;
  loadTeamsError: string;
  triageImmediate: string;
  triageDelayed: string;
  triageMinor: string;
  triageExpectant: string;
  triageUnknown: string;
}

const MEDICAL_COPY: Record<DomainLocale, MedicalDomainCopy> = {
  cs: {
    printRunSheet: 'Tisk přehledu / PDF',
    agendaAria: 'Zdravotnická agenda',
    searchAria: 'Vyhledat zdravotnický záznam',
    triageFilterAria: 'Filtrovat podle triáže',
    tableRegionAria: 'Zdravotnické záznamy',
    openRecordAria: 'Otevřít zdravotnický záznam',
    closeFormAria: 'Zavřít formulář',
    colIdentifier: 'Identifikátor',
    colCasualty: 'Zraněný / osoba',
    colComplaint: 'Hlavní obtíže a nález',
    colTriage: 'Triáž',
    colStatus: 'Stav',
    colDisposition: 'Umístění / směřování',
    colOpened: 'Přijato',
    unknownCasualty: 'Neznámý zraněný',
    noComplaint: 'Prvotní obtíže nezaznamenány',
    mechanismPrefix: 'Mechanismus:',
    sceneFallback: 'Místo zásahu',
    teamLabel: 'Zdravotnický tým',
    selectTeam: 'Vyberte tým',
    selectTeamError: 'Vyberte zdravotnický tým pro tento záznam.',
    loadingTeams: 'Načítám týmy…',
    loadTeamsError: 'Nelze načíst týmy.',
    triageImmediate: 'Okamžitá',
    triageDelayed: 'Odložená',
    triageMinor: 'Lehká',
    triageExpectant: 'Kritická / očekávaná',
    triageUnknown: 'Neurčeno',
  },
  en: {
    printRunSheet: 'Print run sheet / PDF',
    agendaAria: 'Medical agenda',
    searchAria: 'Search medical encounters',
    triageFilterAria: 'Filter by triage',
    tableRegionAria: 'Medical encounters',
    openRecordAria: 'Open medical encounter',
    closeFormAria: 'Close form',
    colIdentifier: 'Identifier',
    colCasualty: 'Casualty / person',
    colComplaint: 'Chief complaint & presentation',
    colTriage: 'Triage',
    colStatus: 'Status',
    colDisposition: 'Disposition',
    colOpened: 'Opened',
    unknownCasualty: 'Unknown casualty',
    noComplaint: 'No initial complaint recorded',
    mechanismPrefix: 'Mechanism:',
    sceneFallback: 'Scene',
    teamLabel: 'Medical team',
    selectTeam: 'Select team',
    selectTeamError: 'Select the medical team for this record.',
    loadingTeams: 'Loading teams…',
    loadTeamsError: 'Unable to load teams.',
    triageImmediate: 'Immediate',
    triageDelayed: 'Delayed',
    triageMinor: 'Minor',
    triageExpectant: 'Expectant',
    triageUnknown: 'Unknown',
  },
  de: {
    printRunSheet: 'Übersicht drucken / PDF',
    agendaAria: 'Medizinische Ansicht',
    searchAria: 'Medizinische Fälle durchsuchen',
    triageFilterAria: 'Nach Triage filtern',
    tableRegionAria: 'Medizinische Fälle',
    openRecordAria: 'Medizinischen Fall öffnen',
    closeFormAria: 'Formular schließen',
    colIdentifier: 'Kennung',
    colCasualty: 'Patient / Person',
    colComplaint: 'Leitsymptom & Befund',
    colTriage: 'Triage',
    colStatus: 'Status',
    colDisposition: 'Verbleib / Ziel',
    colOpened: 'Aufgenommen',
    unknownCasualty: 'Unbekannter Patient',
    noComplaint: 'Keine Erstbeschwerde erfasst',
    mechanismPrefix: 'Mechanismus:',
    sceneFallback: 'Einsatzort',
    teamLabel: 'Medizinisches Team',
    selectTeam: 'Team wählen',
    selectTeamError: 'Wählen Sie das zuständige medizinische Team.',
    loadingTeams: 'Teams werden geladen…',
    loadTeamsError: 'Teams konnten nicht geladen werden.',
    triageImmediate: 'Sofort',
    triageDelayed: 'Verzögert',
    triageMinor: 'Leicht',
    triageExpectant: 'Abwartend',
    triageUnknown: 'Unbekannt',
  },
  pl: {
    printRunSheet: 'Drukuj zestawienie / PDF',
    agendaAria: 'Widok medyczny',
    searchAria: 'Szukaj kart medycznych',
    triageFilterAria: 'Filtruj według triażu',
    tableRegionAria: 'Karty medyczne',
    openRecordAria: 'Otwórz kartę medyczną',
    closeFormAria: 'Zamknij formularz',
    colIdentifier: 'Identyfikator',
    colCasualty: 'Poszkodowany / osoba',
    colComplaint: 'Główne objawy i obraz',
    colTriage: 'Triaż',
    colStatus: 'Status',
    colDisposition: 'Przekazanie / miejsce',
    colOpened: 'Przyjęto',
    unknownCasualty: 'Nieznany poszkodowany',
    noComplaint: 'Brak wstępnych objawów',
    mechanismPrefix: 'Mechanizm:',
    sceneFallback: 'Miejsce zdarzenia',
    teamLabel: 'Zespół medyczny',
    selectTeam: 'Wybierz zespół',
    selectTeamError: 'Wybierz zespół medyczny dla tego wpisu.',
    loadingTeams: 'Ładowanie zespołów…',
    loadTeamsError: 'Nie udało się załadować zespołów.',
    triageImmediate: 'Natychmiastowy',
    triageDelayed: 'Odroczony',
    triageMinor: 'Lekki',
    triageExpectant: 'Krytyczny',
    triageUnknown: 'Nieznany',
  },
};

export function getMedicalDomainCopy(locale?: string | null): MedicalDomainCopy {
  return MEDICAL_COPY[resolveDomainLocale(locale)];
}

export interface EvidenceDomainCopy {
  breadcrumbSection: string;
  breadcrumbPage: string;
  title: string;
  subtitle: string;
  refresh: string;
  registerBtn: string;
  searchPlaceholder: string;
  custodyLabel: string;
  custodyAll: string;
  custodyPending: string;
  custodyIncoming: string;
  custodyOutgoing: string;
  typeLabel: string;
  allTypes: string;
  statusLabel: string;
  allStatuses: string;
  colIdentifier: string;
  colTitleDesc: string;
  colType: string;
  colStatus: string;
  colHolder: string;
  colRegistered: string;
  holderUnavailable: string;
  receiptRequired: string;
  sentAwaiting: string;
  awaitingReceipt: string;
  loading: string;
  emptyTitle: string;
  emptyDesc: string;
  emptyAction: string;
  emptyFiltered: string;
  modalAria: string;
  modalTitle: string;
  closeLabel: string;
  fieldTitle: string;
  fieldTitlePlaceholder: string;
  registration: { typeLabel: string; descriptionLabel: string; descriptionPlaceholder: string; cancel: string; submit: string; submitting: string };
  titleRequired: string;
  loadError: string;
  createError: string;
  networkError: string;
  types: Record<string, string>;
  casePicker: {
    label: string; none: string; loading: string; failed: string;
    empty: string; unverified: string; retry: string; unlink: string;
  };
  statuses: Record<EvidenceStatus, string>;
}

const EVIDENCE_COPY: Record<DomainLocale, EvidenceDomainCopy> = {
  cs: {
    casePicker: {
      label: 'Propojený případ (nepovinné)',
      none: 'Bez propojeného případu',
      loading: 'Načítám dostupné případy…',
      failed: 'Případy se nepodařilo načíst.',
      empty: 'Nejsou k dispozici žádné případy k propojení.',
      unverified: 'Vybraný případ nelze ověřit.',
      retry: 'Načíst případy znovu',
      unlink: 'Pokračovat bez propojení',
    },
    breadcrumbSection: 'Vyšetřování a podpora',
    breadcrumbPage: 'Důkazy',
    title: 'Registr důkazů',
    subtitle: 'Fyzické a digitální důkazy, řetězec držby, předávání a laboratorní žádanky.',
    refresh: 'Obnovit',
    registerBtn: 'Zaregistrovat důkaz',
    searchPlaceholder: 'Hledat číslo, název, popis nebo držitele…',
    custodyLabel: 'Předání a držba',
    custodyAll: 'Všechna předání',
    custodyPending: 'Čeká na převzetí',
    custodyIncoming: 'K mému převzetí',
    custodyOutgoing: 'Moje odeslané',
    typeLabel: 'Typ',
    allTypes: 'Všechny typy',
    statusLabel: 'Stav',
    allStatuses: 'Všechny stavy',
    colIdentifier: 'Identifikátor',
    colTitleDesc: 'Název a popis',
    colType: 'Typ',
    colStatus: 'Stav',
    colHolder: 'Držitel / předání',
    colRegistered: 'Registrováno',
    holderUnavailable: 'Držitel není dostupný',
    receiptRequired: 'Vyžaduje vaše převzetí',
    sentAwaiting: 'Odesláno – čeká na převzetí',
    awaitingReceipt: 'Čeká na převzetí',
    loading: 'Načítám evidenci důkazů…',
    emptyTitle: 'Registr důkazů je prázdný',
    emptyDesc: 'V aktuální operaci zatím nebyly zaregistrovány žádné důkazy.',
    emptyAction: 'Zaregistrovat první důkaz',
    emptyFiltered: 'Aktuálním filtrům neodpovídají žádné důkazy.',
    modalAria: 'Zaregistrovat důkaz',
    modalTitle: 'Registrace důkazu do držby',
    closeLabel: 'Zavřít',
    fieldTitle: 'Název důkazu *',
    fieldTitlePlaceholder: 'Např. USB disk 64 GB zajištěný v serverovně',
    registration: {
      typeLabel: 'Typ důkazu',
      descriptionLabel: 'Popis / okolnosti zajištění',
      descriptionPlaceholder: 'Fyzický stav, sériová čísla, okolnosti zajištění…',
      cancel: 'Zrušit',
      submit: 'Zaregistrovat důkaz',
      submitting: 'Registruji…',
    },
    titleRequired: 'Název důkazu je povinný.',
    loadError: 'Nepodařilo se načíst registr důkazů.',
    createError: 'Nepodařilo se zaregistrovat důkaz.',
    networkError: 'Chyba sítě.',
    types: {
      DIGITAL: 'Digitální',
      PHYSICAL: 'Fyzický',
      FINGERPRINT: 'Daktyloskopická stopa',
      DOCUMENT: 'Dokument',
      BIOLOGICAL: 'Biologický',
      CHEMICAL: 'Chemický',
    },
    statuses: {
      REGISTERED: 'Registrován',
      SECURED: 'Zajištěn',
      IN_TRANSIT: 'V přepravě',
      STORED: 'Uložen',
      UNDER_ANALYSIS: 'Probíhá analýza',
      RELEASED: 'Vydán',
      DISPOSED: 'Zlikvidován',
    },
  },
  en: {
    casePicker: {
      label: 'Linked case (optional)',
      none: 'No linked case',
      loading: 'Loading available cases…',
      failed: 'Unable to load cases.',
      empty: 'No cases are available to link.',
      unverified: 'The selected case could not be verified.',
      retry: 'Retry loading cases',
      unlink: 'Continue without linking',
    },
    breadcrumbSection: 'Operations support',
    breadcrumbPage: 'Evidence',
    title: 'Evidence register',
    subtitle: 'Physical and digital evidence, chain of custody, transfers and laboratory requests.',
    refresh: 'Refresh',
    registerBtn: 'Register evidence',
    searchPlaceholder: 'Search evidence identifier, title or holder…',
    custodyLabel: 'Custody',
    custodyAll: 'All custody states',
    custodyPending: 'Awaiting receipt',
    custodyIncoming: 'My incoming receipts',
    custodyOutgoing: 'My outgoing dispatches',
    typeLabel: 'Type',
    allTypes: 'All types',
    statusLabel: 'Status',
    allStatuses: 'All statuses',
    colIdentifier: 'Identifier',
    colTitleDesc: 'Title & description',
    colType: 'Type',
    colStatus: 'Status',
    colHolder: 'Holder / dispatch',
    colRegistered: 'Registered',
    holderUnavailable: 'Holder unavailable',
    receiptRequired: 'Receipt required',
    sentAwaiting: 'Sent – awaiting receipt',
    awaitingReceipt: 'Awaiting receipt',
    loading: 'Loading evidence register…',
    emptyTitle: 'Evidence register is empty',
    emptyDesc: 'No evidence has been formally secured or registered yet.',
    emptyAction: 'Register evidence item',
    emptyFiltered: 'No evidence items match your active filters.',
    modalAria: 'Register evidence',
    modalTitle: 'Register evidence in custody',
    closeLabel: 'Close',
    fieldTitle: 'Evidence title *',
    fieldTitlePlaceholder: 'E.g. 64GB USB drive recovered from server room',
    registration: {
      typeLabel: 'Evidence type',
      descriptionLabel: 'Description / Seizure notes',
      descriptionPlaceholder: 'Physical condition, serial numbers, seizure circumstances…',
      cancel: 'Cancel',
      submit: 'Secure & Register',
      submitting: 'Registering…',
    },
    titleRequired: 'Evidence title is required.',
    loadError: 'Failed to load evidence register.',
    createError: 'Failed to register evidence.',
    networkError: 'Network error.',
    types: {
      DIGITAL: 'Digital',
      PHYSICAL: 'Physical',
      FINGERPRINT: 'Fingerprint',
      DOCUMENT: 'Document',
      BIOLOGICAL: 'Biological',
      CHEMICAL: 'Chemical',
    },
    statuses: {
      REGISTERED: 'Registered',
      SECURED: 'Secured',
      IN_TRANSIT: 'In transit',
      STORED: 'Stored',
      UNDER_ANALYSIS: 'Under analysis',
      RELEASED: 'Released',
      DISPOSED: 'Disposed',
    },
  },
  de: {
    casePicker: {
      label: 'Verknüpfter Fall (optional)',
      none: 'Kein verknüpfter Fall',
      loading: 'Verfügbare Fälle werden geladen…',
      failed: 'Fälle konnten nicht geladen werden.',
      empty: 'Keine Fälle zum Verknüpfen verfügbar.',
      unverified: 'Der ausgewählte Fall konnte nicht bestätigt werden.',
      retry: 'Fälle erneut laden',
      unlink: 'Ohne Verknüpfung fortfahren',
    },
    breadcrumbSection: 'Einsatzunterstützung',
    breadcrumbPage: 'Beweismittel',
    title: 'Beweismittelregister',
    subtitle: 'Physische und digitale Beweismittel, Verwahrkette, Übergaben und Laboraufträge.',
    refresh: 'Aktualisieren',
    registerBtn: 'Beweismittel erfassen',
    searchPlaceholder: 'Kennung, Titel oder Verwahrer suchen…',
    custodyLabel: 'Verwahrung',
    custodyAll: 'Alle Übergaben',
    custodyPending: 'Übergabe ausstehend',
    custodyIncoming: 'Meine Eingänge',
    custodyOutgoing: 'Meine Ausgänge',
    typeLabel: 'Typ',
    allTypes: 'Alle Typen',
    statusLabel: 'Status',
    allStatuses: 'Alle Status',
    colIdentifier: 'Kennung',
    colTitleDesc: 'Titel & Beschreibung',
    colType: 'Typ',
    colStatus: 'Status',
    colHolder: 'Verwahrer / Übergabe',
    colRegistered: 'Erfasst',
    holderUnavailable: 'Verwahrer nicht verfügbar',
    receiptRequired: 'Empfang bestätigen',
    sentAwaiting: 'Gesendet – wartet auf Empfang',
    awaitingReceipt: 'Wartet auf Empfang',
    loading: 'Beweismittelregister wird geladen…',
    emptyTitle: 'Beweismittelregister ist leer',
    emptyDesc: 'Es wurden bisher keine Beweismittel formal gesichert oder erfasst.',
    emptyAction: 'Erstes Beweismittel erfassen',
    emptyFiltered: 'Keine Beweismittel entsprechen den aktiven Filtern.',
    modalAria: 'Beweismittel erfassen',
    modalTitle: 'Beweismittel in Verwahrung erfassen',
    closeLabel: 'Schließen',
    fieldTitle: 'Bezeichnung *',
    fieldTitlePlaceholder: 'Z. B. USB-Stick 64 GB aus dem Serverraum',
    registration: {
      typeLabel: 'Art des Beweismittels',
      descriptionLabel: 'Beschreibung / Umstände der Sicherstellung',
      descriptionPlaceholder: 'Physischer Zustand, Seriennummern, Umstände der Sicherstellung…',
      cancel: 'Abbrechen',
      submit: 'Beweismittel erfassen',
      submitting: 'Wird erfasst…',
    },
    titleRequired: 'Bezeichnung ist erforderlich.',
    loadError: 'Beweismittelregister konnte nicht geladen werden.',
    createError: 'Beweismittel konnte nicht erfasst werden.',
    networkError: 'Netzwerkfehler.',
    types: {
      DIGITAL: 'Digital',
      PHYSICAL: 'Physisch',
      FINGERPRINT: 'Fingerabdruck',
      DOCUMENT: 'Dokument',
      BIOLOGICAL: 'Biologisch',
      CHEMICAL: 'Chemisch',
    },
    statuses: {
      REGISTERED: 'Registriert',
      SECURED: 'Gesichert',
      IN_TRANSIT: 'Im Transport',
      STORED: 'Eingelagert',
      UNDER_ANALYSIS: 'In Analyse',
      RELEASED: 'Freigegeben',
      DISPOSED: 'Vernichtet',
    },
  },
  pl: {
    casePicker: {
      label: 'Powiązana sprawa (opcjonalnie)',
      none: 'Brak powiązanej sprawy',
      loading: 'Wczytywanie dostępnych spraw…',
      failed: 'Nie udało się wczytać spraw.',
      empty: 'Brak spraw dostępnych do powiązania.',
      unverified: 'Nie można potwierdzić wybranej sprawy.',
      retry: 'Wczytaj sprawy ponownie',
      unlink: 'Kontynuuj bez powiązania',
    },
    breadcrumbSection: 'Wsparcie operacyjne',
    breadcrumbPage: 'Dowody',
    title: 'Rejestr dowodów',
    subtitle: 'Dowody fizyczne i cyfrowe, łańcuch dowodowy, przekazania i zlecenia laboratoryjne.',
    refresh: 'Odśwież',
    registerBtn: 'Zarejestruj dowód',
    searchPlaceholder: 'Szukaj numeru, nazwy lub dysponenta…',
    custodyLabel: 'Przekazanie',
    custodyAll: 'Wszystkie przekazania',
    custodyPending: 'Oczekuje na odbiór',
    custodyIncoming: 'Do mojego odbioru',
    custodyOutgoing: 'Moje wysłane',
    typeLabel: 'Typ',
    allTypes: 'Wszystkie typy',
    statusLabel: 'Status',
    allStatuses: 'Wszystkie statusy',
    colIdentifier: 'Identyfikator',
    colTitleDesc: 'Nazwa i opis',
    colType: 'Typ',
    colStatus: 'Status',
    colHolder: 'Dysponent / przekazanie',
    colRegistered: 'Zarejestrowano',
    holderUnavailable: 'Dysponent niedostępny',
    receiptRequired: 'Wymaga potwierdzenia odbioru',
    sentAwaiting: 'Wysłano – oczekuje na odbiór',
    awaitingReceipt: 'Oczekuje na odbiór',
    loading: 'Ładowanie rejestru dowodów…',
    emptyTitle: 'Rejestr dowodów jest pusty',
    emptyDesc: 'W tej operacji nie zarejestrowano jeszcze żadnych dowodów.',
    emptyAction: 'Zarejestruj pierwszy dowód',
    emptyFiltered: 'Brak dowodów spełniających aktywne filtry.',
    modalAria: 'Zarejestruj dowód',
    modalTitle: 'Rejestracja dowodu w ewidencji',
    closeLabel: 'Zamknij',
    fieldTitle: 'Nazwa dowodu *',
    fieldTitlePlaceholder: 'Np. Pendrive 64 GB zabezpieczony w serwerowni',
    registration: {
      typeLabel: 'Rodzaj dowodu',
      descriptionLabel: 'Opis / okoliczności zabezpieczenia',
      descriptionPlaceholder: 'Stan fizyczny, numery seryjne, okoliczności zabezpieczenia…',
      cancel: 'Anuluj',
      submit: 'Zarejestruj dowód',
      submitting: 'Rejestrowanie…',
    },
    titleRequired: 'Nazwa dowodu jest wymagana.',
    loadError: 'Nie udało się załadować rejestru dowodów.',
    createError: 'Nie udało się zarejestrować dowodu.',
    networkError: 'Błąd sieci.',
    types: {
      DIGITAL: 'Cyfrowy',
      PHYSICAL: 'Fizyczny',
      FINGERPRINT: 'Ślad daktyloskopijny',
      DOCUMENT: 'Dokument',
      BIOLOGICAL: 'Biologiczny',
      CHEMICAL: 'Chemiczny',
    },
    statuses: {
      REGISTERED: 'Zarejestrowany',
      SECURED: 'Zabezpieczony',
      IN_TRANSIT: 'W transporcie',
      STORED: 'W magazynie',
      UNDER_ANALYSIS: 'W analizie',
      RELEASED: 'Wydany',
      DISPOSED: 'Zutylizowany',
    },
  },
};

export function getEvidenceDomainCopy(locale?: string | null): EvidenceDomainCopy {
  return EVIDENCE_COPY[resolveDomainLocale(locale)];
}

export interface LabDomainCopy {
  breadcrumbSection: string;
  breadcrumbPage: string;
  title: string;
  subtitle: string;
  refresh: string;
  requestBtn: string;
  searchPlaceholder: string;
  stageLabel: string;
  allStages: string;
  stages: Record<string, string>;
  workViewAria: string;
  views: Record<'all' | 'mine' | 'requested' | 'unassigned' | 'unit' | 'completed', string>;
  labUnitAria: string;
  allUnits: string;
  colIdentifier: string;
  colTitleObjective: string;
  colStage: string;
  colAnalyst: string;
  colRequested: string;
  assignedAnalyst: string;
  unassignedAnalyst: string;
  loading: string;
  emptyTitle: string;
  emptyDesc: string;
  emptyAction: string;
  emptyFiltered: string;
  modalTitle: string;
  responsibleLab: string;
  selectLab: string;
  autoAssign: string;
  analysisTypeLabel: string;
  analysisTypePlaceholder: string;
  presets: string[];
  evidenceLabel: string;
  changeEvidence: string;
  purposeLabel: string;
  purposePlaceholder: string;
  cancel: string;
  submit: string;
  typeRequired: string;
  evidenceRequired: string;
  evidenceLoadError: string;
  loadError: string;
  createError: string;
  networkError: string;
}

const LAB_COPY: Record<DomainLocale, LabDomainCopy> = {
  cs: {
    breadcrumbSection: 'Odborná podpora',
    breadcrumbPage: 'Laboratoř',
    title: 'Laboratorní požadavky',
    subtitle: 'Zadání rozborů, přidělené vzorky, průběh zpracování a schválené protokoly.',
    refresh: 'Obnovit',
    requestBtn: 'Zadat rozbor',
    searchPlaceholder: 'Hledat identifikátor, typ rozboru nebo účel…',
    stageLabel: 'Fáze zpracování',
    allStages: 'Všechny fáze',
    stages: { REQUESTED: 'Požadováno', ACCEPTED: 'Přijato', IN_PROGRESS: 'Zpracovává se', COMPLETED: 'Dokončeno', APPROVED: 'Schváleno' },
    workViewAria: 'Pracovní pohled laboratoře',
    views: { all: 'Vše dostupné', mine: 'Moje práce', requested: 'Moje žádanky', unassigned: 'Bez technika', unit: 'Podle pracoviště', completed: 'Dokončené' },
    labUnitAria: 'Laboratorní pracoviště',
    allUnits: 'Všechna laboratorní pracoviště',
    colIdentifier: 'Identifikátor',
    colTitleObjective: 'Typ rozboru a zadání',
    colStage: 'Stav',
    colAnalyst: 'Zpracovatel',
    colRequested: 'Zadáno',
    assignedAnalyst: 'Přiřazený analytik',
    unassignedAnalyst: 'Nepřevzato',
    loading: 'Načítám laboratorní frontu…',
    emptyTitle: 'Žádné laboratorní požadavky',
    emptyDesc: 'Fronta laboratorních rozborů je aktuálně prázdná.',
    emptyAction: 'Zadat první rozbor',
    emptyFiltered: 'Aktuálnímu filtru neodpovídají žádné laboratorní rozbory.',
    modalTitle: 'Nový laboratorní požadavek',
    responsibleLab: 'Odpovědná laboratoř',
    selectLab: 'Vyberte laboratoř',
    autoAssign: 'Automatické přiřazení',
    analysisTypeLabel: 'Typ rozboru *',
    analysisTypePlaceholder: 'Např. daktyloskopie, DNA, toxikologie…',
    presets: ['Daktyloskopie', 'DNA analýza', 'Toxikologie', 'Chemický rozbor', 'Biologický rozbor', 'Balistický rozbor', 'Analýza stop'],
    evidenceLabel: 'Vzorek / důkaz',
    changeEvidence: 'Změnit vzorek',
    purposeLabel: 'Co má laboratoř zjistit?',
    purposePlaceholder: 'Např. porovnat otisky ze vzorku s referenčním vzorkem.',
    cancel: 'Zrušit',
    submit: 'Odeslat požadavek',
    typeRequired: 'Typ rozboru je povinný.',
    evidenceRequired: 'Vyberte alespoň jeden důkazní vzorek.',
    evidenceLoadError: 'Vzorek se nepodařilo načíst.',
    loadError: 'Nepodařilo se načíst laboratorní frontu.',
    createError: 'Nepodařilo se odeslat laboratorní požadavek.',
    networkError: 'Chyba sítě.',
  },
  en: {
    breadcrumbSection: 'Operations support',
    breadcrumbPage: 'Laboratory',
    title: 'Laboratory requests',
    subtitle: 'Analysis requests, assigned samples, examination progress and approved reports.',
    refresh: 'Refresh',
    requestBtn: 'Request analysis',
    searchPlaceholder: 'Search identifier, analysis type or objective…',
    stageLabel: 'Workflow stage',
    allStages: 'All stages',
    stages: { REQUESTED: 'Requested', ACCEPTED: 'Accepted', IN_PROGRESS: 'In progress', COMPLETED: 'Completed', APPROVED: 'Approved' },
    workViewAria: 'Laboratory work view',
    views: { all: 'All accessible', mine: 'My work', requested: 'My requests', unassigned: 'No analyst', unit: 'By laboratory unit', completed: 'Completed' },
    labUnitAria: 'Laboratory unit',
    allUnits: 'All laboratory units',
    colIdentifier: 'Identifier',
    colTitleObjective: 'Analysis & objective',
    colStage: 'Stage',
    colAnalyst: 'Analyst',
    colRequested: 'Requested',
    assignedAnalyst: 'Assigned analyst',
    unassignedAnalyst: 'Unassigned',
    loading: 'Loading laboratory queue…',
    emptyTitle: 'No laboratory analyses requested',
    emptyDesc: 'Laboratory queues and examination taskings are currently clear.',
    emptyAction: 'Request first analysis',
    emptyFiltered: 'No laboratory analyses match your active filter.',
    modalTitle: 'New laboratory request',
    responsibleLab: 'Responsible laboratory',
    selectLab: 'Select a laboratory',
    autoAssign: 'Automatic assignment',
    analysisTypeLabel: 'Analysis type *',
    analysisTypePlaceholder: 'E.g. fingerprints, DNA, toxicology…',
    presets: ['Fingerprint comparison', 'DNA analysis', 'Toxicology', 'Chemical analysis', 'Biological analysis', 'Ballistics', 'Trace evidence analysis'],
    evidenceLabel: 'Evidence sample',
    changeEvidence: 'Change evidence',
    purposeLabel: 'What should the laboratory determine?',
    purposePlaceholder: 'E.g. compare the submitted prints with a reference sample.',
    cancel: 'Cancel',
    submit: 'Submit request',
    typeRequired: 'Analysis type is required.',
    evidenceRequired: 'Select at least one evidence item.',
    evidenceLoadError: 'Unable to access the evidence.',
    loadError: 'Failed to load laboratory queue.',
    createError: 'Failed to request analysis.',
    networkError: 'Network error.',
  },
  de: {
    breadcrumbSection: 'Fachunterstützung',
    breadcrumbPage: 'Labor',
    title: 'Laboraufträge',
    subtitle: 'Analyseaufträge, zugewiesene Proben, Bearbeitungsstand und freigegebene Berichte.',
    refresh: 'Aktualisieren',
    requestBtn: 'Analyse anfordern',
    searchPlaceholder: 'Kennung, Analysetyp oder Ziel suchen…',
    stageLabel: 'Bearbeitungsphase',
    allStages: 'Alle Phasen',
    stages: { REQUESTED: 'Angefordert', ACCEPTED: 'Angenommen', IN_PROGRESS: 'In Bearbeitung', COMPLETED: 'Abgeschlossen', APPROVED: 'Freigegeben' },
    workViewAria: 'Laboransicht',
    views: { all: 'Alle verfügbaren', mine: 'Meine Arbeit', requested: 'Meine Anträge', unassigned: 'Ohne Analyst', unit: 'Nach Laboreinheit', completed: 'Abgeschlossen' },
    labUnitAria: 'Laboreinheit',
    allUnits: 'Alle Laboreinheiten',
    colIdentifier: 'Kennung',
    colTitleObjective: 'Analyse & Fragestellung',
    colStage: 'Phase',
    colAnalyst: 'Bearbeiter',
    colRequested: 'Angefordert',
    assignedAnalyst: 'Zugewiesen',
    unassignedAnalyst: 'Nicht zugewiesen',
    loading: 'Laborwarteschlange wird geladen…',
    emptyTitle: 'Keine Laboranalysen angefordert',
    emptyDesc: 'Die Laborwarteschlange ist derzeit leer.',
    emptyAction: 'Erste Analyse anfordern',
    emptyFiltered: 'Keine Laboranalysen entsprechen den aktiven Filtern.',
    modalTitle: 'Neuer Laborauftrag',
    responsibleLab: 'Zuständiges Labor',
    selectLab: 'Labor auswählen',
    autoAssign: 'Automatische Zuweisung',
    analysisTypeLabel: 'Analysetyp *',
    analysisTypePlaceholder: 'Z. B. Daktyloskopie, DNA, Toxikologie…',
    presets: ['Daktyloskopie', 'DNA-Analyse', 'Toxikologie', 'Chemische Analyse', 'Biologische Analyse', 'Ballistik', 'Spurenanalyse'],
    evidenceLabel: 'Beweisprobe',
    changeEvidence: 'Probe ändern',
    purposeLabel: 'Was soll das Labor klären?',
    purposePlaceholder: 'Z. B. Abgleich der Spuren mit einer Referenzprobe.',
    cancel: 'Abbrechen',
    submit: 'Auftrag absenden',
    typeRequired: 'Analysetyp ist erforderlich.',
    evidenceRequired: 'Mindestens ein Beweismittel auswählen.',
    evidenceLoadError: 'Beweismittel konnte nicht geladen werden.',
    loadError: 'Laborwarteschlange konnte nicht geladen werden.',
    createError: 'Laborauftrag konnte nicht erstellt werden.',
    networkError: 'Netzwerkfehler.',
  },
  pl: {
    breadcrumbSection: 'Wsparcie specjalistyczne',
    breadcrumbPage: 'Laboratorium',
    title: 'Zlecenia laboratoryjne',
    subtitle: 'Zlecenia badań, przypisane próbki, postęp prac i zatwierdzone raporty.',
    refresh: 'Odśwież',
    requestBtn: 'Zleć badanie',
    searchPlaceholder: 'Szukaj identyfikatora, typu badania lub celu…',
    stageLabel: 'Etap pracy',
    allStages: 'Wszystkie etapy',
    stages: { REQUESTED: 'Zlecono', ACCEPTED: 'Przyjęto', IN_PROGRESS: 'W trakcie', COMPLETED: 'Zakończono', APPROVED: 'Zatwierdzono' },
    workViewAria: 'Widok pracy laboratorium',
    views: { all: 'Wszystkie dostępne', mine: 'Moja praca', requested: 'Moje zlecenia', unassigned: 'Bez analityka', unit: 'Według jednostki', completed: 'Zakończone' },
    labUnitAria: 'Jednostka laboratoryjna',
    allUnits: 'Wszystkie jednostki laboratoryjne',
    colIdentifier: 'Identyfikator',
    colTitleObjective: 'Typ badania i cel',
    colStage: 'Etap',
    colAnalyst: 'Analityk',
    colRequested: 'Zlecono',
    assignedAnalyst: 'Przypisany analityk',
    unassignedAnalyst: 'Nieprzypisano',
    loading: 'Ładowanie kolejki laboratoryjnej…',
    emptyTitle: 'Brak zleceń laboratoryjnych',
    emptyDesc: 'Kolejka badań laboratoryjnych jest obecnie pusta.',
    emptyAction: 'Zleć pierwsze badanie',
    emptyFiltered: 'Brak badań laboratoryjnych spełniających filtry.',
    modalTitle: 'Nowe zlecenie laboratoryjne',
    responsibleLab: 'Odpowiedzialne laboratorium',
    selectLab: 'Wybierz laboratorium',
    autoAssign: 'Przypisanie automatyczne',
    analysisTypeLabel: 'Typ badania *',
    analysisTypePlaceholder: 'Np. daktyloskopia, DNA, toksykologia…',
    presets: ['Daktyloskopia', 'Analiza DNA', 'Toksykologia', 'Analiza chemiczna', 'Analiza biologiczna', 'Balistyka', 'Analiza śladów'],
    evidenceLabel: 'Próbka / dowód',
    changeEvidence: 'Zmień dowód',
    purposeLabel: 'Co ma ustalić laboratorium?',
    purposePlaceholder: 'Np. porównanie śladów z próbką referencyjną.',
    cancel: 'Anuluj',
    submit: 'Wyślij zlecenie',
    typeRequired: 'Typ badania jest wymagany.',
    evidenceRequired: 'Wybierz co najmniej jeden dowód.',
    evidenceLoadError: 'Nie udało się pobrać dowodu.',
    loadError: 'Nie udało się załadować kolejki laboratoryjnej.',
    createError: 'Nie udało się utworzyć zlecenia.',
    networkError: 'Błąd sieci.',
  },
};

export function getLabDomainCopy(locale?: string | null): LabDomainCopy {
  return LAB_COPY[resolveDomainLocale(locale)];
}
