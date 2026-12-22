export type ExconOpsLocale = 'cs' | 'en' | 'de' | 'pl';

export interface ExconOpsCopy {
  operationBreadcrumb: string;
  deniedTitle: string;
  deniedBody: string;
  loadingOperation: string;
  loadingSnapshot: string;
  loadError: string;
  connectionError: string;
  showingLastSnapshot: string;
  liveRefresh: string;
  updated: string;
  refreshInfo: string;
  refresh: string;
  freshCurrent: string;
  freshPaused: string;
  freshStale: string;
  autoRefreshPausedNote: string;
  activeAccountsNote: string;
  infraLabel: string;
  infraOperational: string;
  infraDegraded: string;
  infraUnavailable: string;
  infraChecking: string;
  infraStale: string;
  infraHint: string;
  exerciseScopeTag: string;
  holdsActive: string;
  affectedModules: string;
  holdsDeliveryNote: string;
  manageAvailability: string;
  needsAttention: string;
  clockPauseConfirm: string;
  clockResumeConfirm: string;
  clockChangeFailed: string;
  operationStatusLabel: string;
  defconLabel: string;
  defconNotSet: string;
  defconNoChange: string;
  scenarioClockLabel: string;
  clockPaused: string;
  clockRealTime: string;
  clockScenarioMode: string;
  clockActiveState: string;
  clockModeScenario: string;
  activePhaseLabel: string;
  noActivePhase: string;
  teamsAndMembersLabel: string;
  teamsWord: string;
  accountsWord: string;
  tabFeedLabel: string;
  tabUpcomingInjects: string;
  tabScheduledMessages: string;
  tabRecentBroadcasts: string;
  injectScheduleNote: string;
  noPendingInjects: string;
  messageScheduleNote: string;
  noScheduledMessages: string;
  allAudience: string;
  teamAudience: string;
  recentAggregateNote: string;
  noRecentBroadcasts: string;
  readLabel: string;
  pipelineHeading: string;
  openRunSheet: string;
  total: string;
  ready: string;
  blocked: string;
  scheduled: string;
  released: string;
  drafts: string;
  releasedInjects: string;
  messagingHeading: string;
  manageNotices: string;
  sent: string;
  failed: string;
  noticesRead: string;
  briefingsRead: string;
  briefingsAck: string;
  footerNote: string;
  timelineAria: string;
  timelineHeading: string;
  timelineScenarioTime: string;
  timelineSnapshotTime: string;
  timelineNotLiveClock: string;
  timelineNote: string;
  timelinePlan: string;
  timelineEmpty: string;
  jobQueued: string;
  jobRunning: string;
  opsStripLabel: string;
  opsOpenTasks: string;
  opsOverdueTasks: string;
  opsUnassignedTasks: string;
  opsCriticalIncidents: string;
  opsOpenCases: string;
  opsSpecialistQueues: string;
  opsLabForensics: string;
  opsMedicalCourt: string;
  opsEvaluationLabel: string;
  opsObservationsWord: string;
  tabLiveActivity: string;
  activityNote: string;
  noRecentActivity: string;
  openTimeline: string;
  teamProgressHeading: string;
  teamColumn: string;
  membersColumn: string;
  tasksColumn: string;
  blockedOverdueColumn: string;
  holdsColumn: string;
  briefingAckColumn: string;
  noTeamsYet: string;
  releaseNow: string;
  releaseConfirmTitle: string;
  releaseInjectFailed: string;
  cancel: string;
  releasingNow: string;
  releaseConfirmPrompt: (code: string, title: string) => string;
  releaseSuccess: (code: string) => string;
  releaseAlreadyReleased: (code: string) => string;
  releaseBlockedStale: string;
  releaseBlockedAutoRefreshStale: string;
  releaseBlockedOutage: string;
  releaseBlockedOperationalHold: string;
  releaseBlockedServiceReadOnly: string;
  releaseBlockedServiceUnavailable: string;
  releaseBlockedPermission: string;
  releaseBlockedViewAs: string;
  releaseBlockedEventClosed: string;
  releaseCancelledTargetChanged: (code: string) => string;
  releaseCancelledPermission: string;
  releaseCancelledRestriction: string;
  releaseCancelledStale: string;
  releaseTimeoutChecking: (code: string) => string;
  releaseTimeoutConfirmedGone: (code: string) => string;
  releaseTimeoutStillReady: (code: string) => string;
  releaseTimeoutRefreshFailed: (code: string) => string;
  releaseRefreshFailedAfterSuccess: (code: string) => string;
  clockPausedManualReleaseNote: string;
  timelineLink: string;
  evaluationLink: string;
  observationsLink: string;
  afterActionLink: string;
  composeNoticeLink: string;
  unitHoldsNote: (unitCount: number, userCount: number) => string;
  attentionLabels: Record<string, string>;
}

const COPY: Record<ExconOpsLocale, ExconOpsCopy> = {
  cs: {
    operationBreadcrumb: 'Operace',
    deniedTitle: 'EXCON – řízení operace',
    deniedBody: 'K souhrnu mají přístup pouze organizátoři s oprávněním spravovat scénář. Náhled účastníka zůstává oddělený.',
    loadingOperation: 'Načítání operace…',
    loadingSnapshot: 'Načítám stav scénáře, zpráv a zapojení týmů…',
    loadError: 'Přehled EXCON není dostupný',
    connectionError: 'Připojení není dostupné',
    showingLastSnapshot: 'Zobrazuji poslední dostupný stav.',
    liveRefresh: 'Živá aktualizace',
    updated: 'Aktualizováno',
    refreshInfo: 'Obnovit informace',
    refresh: 'Obnovit',
    freshCurrent: 'Aktuální snímek',
    freshPaused: 'Automatická aktualizace pozastavena',
    freshStale: 'Zobrazený stav nemusí být aktuální',
    autoRefreshPausedNote: 'Automatická aktualizace snímku je vypnutá (hodiny scénáře ani provozní omezení tím nejsou dotčeny). Ruční tlačítko Obnovit funguje dál.',
    activeAccountsNote: 'Aktivní účty označují členství, nikoli právě připojené uživatele.',
    infraLabel: 'Infrastruktura platformy',
    infraOperational: 'Provozní',
    infraDegraded: 'Omezený provoz',
    infraUnavailable: 'Stav nelze ověřit',
    infraChecking: 'Ověřování…',
    infraStale: 'Stav už není aktuální',
    infraHint: 'Skutečný stav služeb CYRIS (odděleno od cvičných blokací a DEFCON)',
    exerciseScopeTag: 'Řízení cvičení',
    holdsActive: 'Aktivní provozní blokace',
    affectedModules: 'Dotčené oblasti',
    holdsDeliveryNote: 'Automatické odesílání respektuje aktivní blokace.',
    manageAvailability: 'Spravovat dostupnost',
    needsAttention: 'Vyžaduje pozornost',
    clockPauseConfirm: 'Pozastavit operační čas a automatické vydávání vstupů?',
    clockResumeConfirm: 'Obnovit operační čas a automatické vydávání vstupů?',
    clockChangeFailed: 'Změna času se nezdařila.',
    operationStatusLabel: 'Stav operace',
    defconLabel: 'DEFCON',
    defconNotSet: 'Nenastaven',
    defconNoChange: 'Zatím bez změny',
    scenarioClockLabel: 'Scénářový čas',
    clockPaused: 'Pozastaveno',
    clockRealTime: 'Reálný čas',
    clockScenarioMode: 'Scénářový režim',
    clockActiveState: 'Aktivní',
    clockModeScenario: 'Scénářový čas',
    activePhaseLabel: 'Fáze scénáře',
    noActivePhase: 'Žádná aktivní fáze',
    teamsAndMembersLabel: 'Týmy a členství',
    teamsWord: 'týmů',
    accountsWord: 'účtů',
    tabFeedLabel: 'Provozní fronty EXCON',
    tabUpcomingInjects: 'Nejbližší vstupy',
    tabScheduledMessages: 'Plánované zprávy',
    tabRecentBroadcasts: 'Odeslaná oznámení',
    injectScheduleNote: 'Plánovaný čas vstupu se řídí scénářovými hodinami.',
    noPendingInjects: 'Žádné čekající vstupy scénáře.',
    messageScheduleNote: 'Skutečný čas automatického odeslání.',
    noScheduledMessages: 'Žádné naplánované zprávy.',
    allAudience: 'Všichni',
    teamAudience: 'Tým',
    recentAggregateNote: 'Souhrnná doručení bez osobních údajů příjemců.',
    noRecentBroadcasts: 'Zatím nebyla odeslána žádná zpráva.',
    readLabel: 'Přečteno',
    pipelineHeading: 'Scénář a vstupy',
    openRunSheet: 'Otevřít režii',
    total: 'Celkem',
    ready: 'Připravené',
    blocked: 'Blokované',
    scheduled: 'Plánované',
    released: 'Vydané',
    drafts: 'Koncepty',
    releasedInjects: 'Vydané vstupy',
    messagingHeading: 'Notifikace a zapojení',
    manageNotices: 'Spravovat zprávy',
    sent: 'Odeslané',
    failed: 'Chyby',
    noticesRead: 'Přečtení zpráv EXCON',
    briefingsRead: 'Přečtení briefingů',
    briefingsAck: 'Potvrzení briefingů',
    footerNote: 'Údaje pocházejí z databáze CYRIS, obnovují se při otevřené stránce přibližně každých 20 sekund. Nejde o potvrzení skutečného fyzického splnění úkolů.',
    timelineAria: 'Scénářové hodiny a fáze',
    timelineHeading: 'Čas a průběh scénáře',
    timelineScenarioTime: 'Scénářový čas při načtení',
    timelineSnapshotTime: 'Skutečný čas snímku',
    timelineNotLiveClock: 'Nejde o živý čas',
    timelineNote: 'Časy odpovídají časovému pásmu operace. Stav hodin sám nepotvrzuje, že automatické vydávání vstupů právě probíhá.',
    timelinePlan: 'Plán',
    timelineEmpty: 'Fáze scénáře dosud nejsou vytvořené.',
    jobQueued: 'Ve frontě',
    jobRunning: 'Zpracovává se',
    opsStripLabel: 'Provozní statistiky operace',
    opsOpenTasks: 'Aktivní úkoly',
    opsOverdueTasks: 'Po termínu',
    opsUnassignedTasks: 'Nepřiřazené',
    opsCriticalIncidents: 'Kritické incidenty',
    opsOpenCases: 'Otevřené spisy',
    opsSpecialistQueues: 'Odborné fronty',
    opsLabForensics: 'Lab / Forenzní',
    opsMedicalCourt: 'Zdravotníci / Soud',
    opsEvaluationLabel: 'Hodnocení',
    opsObservationsWord: 'záznamů',
    tabLiveActivity: 'Živá aktivita',
    activityNote: 'Poslední zaznamenané operační události účastníků.',
    noRecentActivity: 'Zatím nebyly zaznamenány žádné operační události.',
    openTimeline: 'Celá časová osa',
    teamProgressHeading: 'Výkon a zátěž týmů',
    teamColumn: 'Tým',
    membersColumn: 'Členové',
    tasksColumn: 'Aktivní úkoly',
    blockedOverdueColumn: 'Blok. / Po term.',
    holdsColumn: 'Blokace',
    briefingAckColumn: 'Briefingy (potvrz.)',
    noTeamsYet: 'Zatím nejsou definovány aktivní týmy.',
    releaseNow: 'Vydat ihned',
    releaseConfirmTitle: 'Potvrdit okamžité vydání připraveného vstupu účastníkům?',
    releaseInjectFailed: 'Vstup se nepodařilo vydat.',
    cancel: 'Zrušit',
    releasingNow: 'Vydávám…',
    releaseConfirmPrompt: (code, title) => `Potvrdit okamžité vydání vstupu ${code} (${title}) účastníkům?`,
    releaseSuccess: (code) => `Vstup ${code} byl vydán a stav EXCON byl obnoven.`,
    releaseAlreadyReleased: (code) => `Vstup ${code} už byl vydán dříve. Stav EXCON byl obnoven.`,
    releaseBlockedStale: 'Rychlé vydání je zablokováno: snímek stavu je zastaralý (starší než 60 s). Klikněte na Obnovit.',
    releaseBlockedAutoRefreshStale: 'Rychlé vydání je zablokováno: automatická aktualizace je vypnutá a poslední snímek je zastaralý (starší než 60 s). Použijte ruční Obnovit.',
    releaseBlockedOutage: 'Rychlé vydání je zablokováno kvůli výpadku nebo chybě načítání stavu. Po obnovení spojení klikněte na Obnovit.',
    releaseBlockedOperationalHold: 'Rychlé vydání je zablokováno aktivním provozním omezením pro scénář. Nejde o pozastavené hodiny scénáře ani vypnutou automatickou aktualizaci.',
    releaseBlockedServiceReadOnly: 'Rychlé vydání je zablokováno: modul scénáře je momentálně v režimu pouze ke čtení.',
    releaseBlockedServiceUnavailable: 'Rychlé vydání je zablokováno: modul scénáře je momentálně nedostupný.',
    releaseBlockedPermission: 'Rychlé vydání vyžaduje aktivní oprávnění k vydávání vstupů scénáře.',
    releaseBlockedViewAs: 'V režimu náhledu účastníka nelze vydávat vstupy scénáře.',
    releaseBlockedEventClosed: 'Operace je uzavřena nebo archivována; nové vstupy nelze vydat.',
    releaseCancelledTargetChanged: (code) => `Potvrzení vydání vstupu ${code} bylo zrušeno, protože položka už není ve stavu Připraveno.`,
    releaseCancelledPermission: 'Potvrzení vydání bylo zrušeno kvůli ztrátě oprávnění nebo přepnutí do režimu pouze ke čtení.',
    releaseCancelledRestriction: 'Potvrzení vydání bylo zrušeno kvůli aktivnímu provoznímu omezení nebo nedostupnosti modulu scénáře.',
    releaseCancelledStale: 'Potvrzení vydání bylo zrušeno, protože zobrazená data zastarala nebo došlo k výpadku. Obnovte stav před dalším pokusem.',
    releaseTimeoutChecking: (code) => `Požadavek na vydání vstupu ${code} vypršel bez jednoznačného potvrzení. Akce se automaticky neposílá znovu – ověřuji skutečný stav ze serveru…`,
    releaseTimeoutConfirmedGone: (code) => `Stav byl znovu načten: vstup ${code} už není mezi čekajícími připravenými vstupy. Zkontrolujte stav scénáře, akci neposílejte znovu.`,
    releaseTimeoutStillReady: (code) => `Stav byl znovu načten: vstup ${code} je stále ve stavu Připraveno. Po kontrole jej můžete vydat ručně.`,
    releaseTimeoutRefreshFailed: (code) => `Po vypršení požadavku pro vstup ${code} se nepodařilo znovu načíst stav. Akci neposílejte automaticky znovu a nejprve klikněte na Obnovit.`,
    releaseRefreshFailedAfterSuccess: (code) => `Vstup ${code} byl serverem přijat, ale následné obnovení přehledu se nezdařilo. Klikněte na Obnovit pro kontrolu stavu.`,
    clockPausedManualReleaseNote: 'Hodiny scénáře jsou pozastavené (automatické vydávání stojí). Ruční vydání připraveného vstupu zůstává oddělené a je možné, pokud neplatí provozní omezení.',
    timelineLink: 'Časová osa',
    evaluationLink: 'Cíle hodnocení',
    observationsLink: 'Pozorování',
    afterActionLink: 'Poakční zpráva',
    composeNoticeLink: 'Odeslat oznámení',
    unitHoldsNote: (u, usr) => `Týmové blokace: ${u} · Uživatelské: ${usr}`,
    attentionLabels: {
      holds: 'Provozní blokace cvičení',
      failed: 'Neúspěšné plánované zprávy',
      urgent: 'Nepřečtená urgentní doručení',
      ready: 'Vstupy připravené k vydání',
      blocked: 'Vstupy čekající na podmínky',
    },
  },
  en: {
    operationBreadcrumb: 'Operation',
    deniedTitle: 'EXCON – operations control',
    deniedBody: 'This overview requires exercise scenario management rights. Participant preview remains restricted.',
    loadingOperation: 'Loading operation…',
    loadingSnapshot: 'Loading scenario, messaging and team engagement…',
    loadError: 'Unable to load EXCON overview',
    connectionError: 'Connection unavailable',
    showingLastSnapshot: 'Showing the last available snapshot.',
    liveRefresh: 'Live refresh',
    updated: 'Updated',
    refreshInfo: 'Refresh information',
    refresh: 'Refresh',
    freshCurrent: 'Current snapshot',
    freshPaused: 'Automatic refresh paused',
    freshStale: 'Snapshot may be stale',
    autoRefreshPausedNote: 'Automatic snapshot refresh is turned off (this does not pause the scenario clock or add operational holds). Manual Refresh remains available.',
    activeAccountsNote: 'Active accounts indicate membership, not currently connected users.',
    infraLabel: 'Platform infrastructure',
    infraOperational: 'Operational',
    infraDegraded: 'Degraded',
    infraUnavailable: 'Status could not be verified',
    infraChecking: 'Checking…',
    infraStale: 'Status is out of date',
    infraHint: 'Live CYRIS service health (separate from exercise holds and DEFCON)',
    exerciseScopeTag: 'Exercise control',
    holdsActive: 'Active operational holds',
    affectedModules: 'Affected modules',
    holdsDeliveryNote: 'Automatic deliveries respect active holds.',
    manageAvailability: 'Manage availability',
    needsAttention: 'Needs attention',
    clockPauseConfirm: 'Pause operational time and automatic releases?',
    clockResumeConfirm: 'Resume operational time and automatic releases?',
    clockChangeFailed: 'Clock change failed.',
    operationStatusLabel: 'Operation status',
    defconLabel: 'DEFCON',
    defconNotSet: 'Not set',
    defconNoChange: 'No change yet',
    scenarioClockLabel: 'Scenario clock',
    clockPaused: 'Paused',
    clockRealTime: 'Real time',
    clockScenarioMode: 'Scenario mode',
    clockActiveState: 'Active',
    clockModeScenario: 'Scenario time',
    activePhaseLabel: 'Scenario phases',
    noActivePhase: 'No active phase',
    teamsAndMembersLabel: 'Teams & memberships',
    teamsWord: 'teams',
    accountsWord: 'accounts',
    tabFeedLabel: 'EXCON live operational queues',
    tabUpcomingInjects: 'Next injects',
    tabScheduledMessages: 'Scheduled messages',
    tabRecentBroadcasts: 'Recent broadcasts',
    injectScheduleNote: 'Inject schedules follow scenario time, not real-world clock.',
    noPendingInjects: 'No pending injects.',
    messageScheduleNote: 'Real-world automatic delivery time.',
    noScheduledMessages: 'No scheduled messages.',
    allAudience: 'All',
    teamAudience: 'Team',
    recentAggregateNote: 'Aggregate receipts only; no individual recipient identities.',
    noRecentBroadcasts: 'No participant announcements have been sent yet.',
    readLabel: 'Read',
    pipelineHeading: 'Scenario injects',
    openRunSheet: 'Open run sheet',
    total: 'Total',
    ready: 'Ready',
    blocked: 'Blocked',
    scheduled: 'Scheduled',
    released: 'Released',
    drafts: 'Drafts',
    releasedInjects: 'Released injects',
    messagingHeading: 'Messaging & engagement',
    manageNotices: 'Manage notices',
    sent: 'Sent',
    failed: 'Failed',
    noticesRead: 'EXCON notices read',
    briefingsRead: 'Briefing receipts read',
    briefingsAck: 'Briefings acknowledged',
    footerNote: 'Metrics come from CYRIS records and refresh about every 20 seconds while the page is visible. They do not independently verify real-world task completion.',
    timelineAria: 'Scenario clock and phases',
    timelineHeading: 'Scenario time and progression',
    timelineScenarioTime: 'Scenario time at snapshot',
    timelineSnapshotTime: 'Real snapshot time',
    timelineNotLiveClock: 'Not a live clock',
    timelineNote: 'Times use the operation timezone. Clock state does not confirm automatic inject release is actively running.',
    timelinePlan: 'Plan',
    timelineEmpty: 'No scenario phases have been created yet.',
    jobQueued: 'Queued',
    jobRunning: 'Running',
    opsStripLabel: 'Operational workload & evaluation statistics',
    opsOpenTasks: 'Active tasks',
    opsOverdueTasks: 'Overdue',
    opsUnassignedTasks: 'Unassigned',
    opsCriticalIncidents: 'Critical incidents',
    opsOpenCases: 'Open cases',
    opsSpecialistQueues: 'Specialist queues',
    opsLabForensics: 'Lab / Forensics',
    opsMedicalCourt: 'Medical / Court',
    opsEvaluationLabel: 'Evaluation',
    opsObservationsWord: 'observations',
    tabLiveActivity: 'Live activity',
    activityNote: 'Most recent logged participant and operational events.',
    noRecentActivity: 'No operational activity recorded yet.',
    openTimeline: 'Full timeline',
    teamProgressHeading: 'Team Progress & Workload',
    teamColumn: 'Team',
    membersColumn: 'Members',
    tasksColumn: 'Active tasks',
    blockedOverdueColumn: 'Blocked / Overdue',
    holdsColumn: 'Holds',
    briefingAckColumn: 'Briefings (ack)',
    noTeamsYet: 'No active exercise teams configured yet.',
    releaseNow: 'Release now',
    releaseConfirmTitle: 'Confirm immediate release of ready inject to targeted participants?',
    releaseInjectFailed: 'Failed to release inject.',
    cancel: 'Cancel',
    releasingNow: 'Releasing…',
    releaseConfirmPrompt: (code, title) => `Confirm immediate release of inject ${code} (${title}) to targeted participants?`,
    releaseSuccess: (code) => `Inject ${code} was released and the EXCON snapshot was refreshed.`,
    releaseAlreadyReleased: (code) => `Inject ${code} had already been released. The EXCON snapshot was refreshed.`,
    releaseBlockedStale: 'Quick release is blocked: the snapshot is stale (older than 60s). Click Refresh first.',
    releaseBlockedAutoRefreshStale: 'Quick release is blocked: automatic refresh is off and the snapshot is stale (older than 60s). Use manual Refresh.',
    releaseBlockedOutage: 'Quick release is blocked due to a loading error or outage. Click Refresh once connectivity returns.',
    releaseBlockedOperationalHold: 'Quick release is blocked by an active operational hold on the scenario module. This is separate from a paused scenario clock or disabled auto-refresh.',
    releaseBlockedServiceReadOnly: 'Quick release is blocked: the scenario module is currently read-only.',
    releaseBlockedServiceUnavailable: 'Quick release is blocked: the scenario module is currently unavailable.',
    releaseBlockedPermission: 'Quick release requires active permission to release scenario injects.',
    releaseBlockedViewAs: 'Scenario injects cannot be released in participant preview mode.',
    releaseBlockedEventClosed: 'The operation is closed or archived; injects can no longer be released.',
    releaseCancelledTargetChanged: (code) => `Release confirmation for ${code} was cancelled because the item is no longer Ready.`,
    releaseCancelledPermission: 'Release confirmation was cancelled due to lost permissions or read-only preview mode.',
    releaseCancelledRestriction: 'Release confirmation was cancelled due to an active operational hold or module unavailability.',
    releaseCancelledStale: 'Release confirmation was cancelled because the displayed data became stale or unavailable. Refresh before trying again.',
    releaseTimeoutChecking: (code) => `Release request for ${code} timed out without a clear confirmation. It will not be retried automatically — verifying current server state…`,
    releaseTimeoutConfirmedGone: (code) => `State reloaded: inject ${code} is no longer listed as pending Ready. Verify scenario status before taking further action.`,
    releaseTimeoutStillReady: (code) => `State reloaded: inject ${code} is still Ready. You may release it manually after reviewing.`,
    releaseTimeoutRefreshFailed: (code) => `After timeout for ${code}, reloading state failed. Do not auto-retry; click Refresh to verify the actual outcome.`,
    releaseRefreshFailedAfterSuccess: (code) => `Inject ${code} was accepted by the server, but refreshing the overview failed. Click Refresh to verify the updated state.`,
    clockPausedManualReleaseNote: 'The scenario clock is paused (automatic releases are halted). Manual release of Ready injects remains separate and is allowed unless restricted by an operational hold.',
    timelineLink: 'Live timeline',
    evaluationLink: 'Evaluation',
    observationsLink: 'Observations',
    afterActionLink: 'After Action Review',
    composeNoticeLink: 'Broadcast / Notices',
    unitHoldsNote: (u, usr) => `Team holds: ${u} · User holds: ${usr}`,
    attentionLabels: {
      holds: 'Exercise operational holds',
      failed: 'Failed scheduled broadcasts',
      urgent: 'Unread urgent deliveries',
      ready: 'Injects ready for release',
      blocked: 'Injects awaiting conditions',
    },
  },
  de: {
    operationBreadcrumb: 'Einsatz',
    deniedTitle: 'EXCON – Einsatzleitung',
    deniedBody: 'Diese Übersicht erfordert Berechtigungen zur Szenarioverwaltung. Die Teilnehmeransicht bleibt getrennt.',
    loadingOperation: 'Einsatz wird geladen…',
    loadingSnapshot: 'Szenario, Nachrichten und Teamstatus werden geladen…',
    loadError: 'EXCON-Übersicht nicht verfügbar',
    connectionError: 'Verbindung nicht verfügbar',
    showingLastSnapshot: 'Letzter verfügbarer Stand wird angezeigt.',
    liveRefresh: 'Live-Aktualisierung',
    updated: 'Aktualisiert',
    refreshInfo: 'Daten aktualisieren',
    refresh: 'Aktualisieren',
    freshCurrent: 'Aktueller Stand',
    freshPaused: 'Automatische Aktualisierung pausiert',
    freshStale: 'Angezeigter Stand möglicherweise veraltet',
    autoRefreshPausedNote: 'Die automatische Aktualisierung ist ausgeschaltet (Szenariouhr und Betriebssperren bleiben davon unberührt). Manuelles Aktualisieren funktioniert weiterhin.',
    activeAccountsNote: 'Aktive Konten zeigen Mitgliedschaften, nicht aktuell verbundene Nutzer.',
    infraLabel: 'Plattform-Infrastruktur',
    infraOperational: 'Betriebsbereit',
    infraDegraded: 'Eingeschränkt',
    infraUnavailable: 'Status nicht überprüfbar',
    infraChecking: 'Prüfung…',
    infraStale: 'Status ist nicht mehr aktuell',
    infraHint: 'Realer CYRIS-Dienststatus (getrennt von Übungssperren und DEFCON)',
    exerciseScopeTag: 'Übungsleitung',
    holdsActive: 'Aktive Betriebssperren',
    affectedModules: 'Betroffene Bereiche',
    holdsDeliveryNote: 'Automatische Zustellungen beachten aktive Sperren.',
    manageAvailability: 'Verfügbarkeit verwalten',
    needsAttention: 'Erfordert Aufmerksamkeit',
    clockPauseConfirm: 'Einsatzzeit und automatische Auslösung pausieren?',
    clockResumeConfirm: 'Einsatzzeit und automatische Auslösung fortsetzen?',
    clockChangeFailed: 'Zeitänderung fehlgeschlagen.',
    operationStatusLabel: 'Einsatzstatus',
    defconLabel: 'DEFCON',
    defconNotSet: 'Nicht gesetzt',
    defconNoChange: 'Noch keine Änderung',
    scenarioClockLabel: 'Szenariozeit',
    clockPaused: 'Pausiert',
    clockRealTime: 'Echtzeit',
    clockScenarioMode: 'Szenariomodus',
    clockActiveState: 'Aktiv',
    clockModeScenario: 'Szenariozeit',
    activePhaseLabel: 'Szenariophasen',
    noActivePhase: 'Keine aktive Phase',
    teamsAndMembersLabel: 'Teams & Konten',
    teamsWord: 'Teams',
    accountsWord: 'Konten',
    tabFeedLabel: 'EXCON-Betriebswarteschlangen',
    tabUpcomingInjects: 'Nächste Einspielungen',
    tabScheduledMessages: 'Geplante Meldungen',
    tabRecentBroadcasts: 'Gesendete Meldungen',
    injectScheduleNote: 'Geplante Einspielungen richten sich nach der Szenariouhr.',
    noPendingInjects: 'Keine ausstehenden Einspielungen.',
    messageScheduleNote: 'Realer Zeitpunkt der automatischen Zustellung.',
    noScheduledMessages: 'Keine geplanten Meldungen.',
    allAudience: 'Alle',
    teamAudience: 'Team',
    recentAggregateNote: 'Aggregierte Empfangszahlen ohne personenbezogene Angaben.',
    noRecentBroadcasts: 'Bisher wurden keine Teilnehmermeldungen gesendet.',
    readLabel: 'Gelesen',
    pipelineHeading: 'Szenario & Einspielungen',
    openRunSheet: 'Regieplan öffnen',
    total: 'Gesamt',
    ready: 'Bereit',
    blocked: 'Blockiert',
    scheduled: 'Geplant',
    released: 'Freigegeben',
    drafts: 'Entwürfe',
    releasedInjects: 'Freigegebene Einspielungen',
    messagingHeading: 'Meldungen & Beteiligung',
    manageNotices: 'Meldungen verwalten',
    sent: 'Gesendet',
    failed: 'Fehler',
    noticesRead: 'EXCON-Meldungen gelesen',
    briefingsRead: 'Briefings gelesen',
    briefingsAck: 'Briefings bestätigt',
    footerNote: 'Kennzahlen stammen aus CYRIS-Datensätzen und aktualisieren sich bei sichtbarer Seite etwa alle 20 Sekunden. Sie bestätigen keine reale Aufgabenerfüllung.',
    timelineAria: 'Szenariouhr und Phasen',
    timelineHeading: 'Szenariozeit und Verlauf',
    timelineScenarioTime: 'Szenariozeit beim Abruf',
    timelineSnapshotTime: 'Reale Abrufzeit',
    timelineNotLiveClock: 'Keine Live-Uhr',
    timelineNote: 'Zeitangaben nutzen die Einsatzzeitzone. Der Uhrstatus bestätigt nicht automatisch laufende Freigaben.',
    timelinePlan: 'Plan',
    timelineEmpty: 'Noch keine Szenariophasen angelegt.',
    jobQueued: 'In Warteschlange',
    jobRunning: 'Läuft',
    opsStripLabel: 'Operative Auslastungs- und Bewertungsstatistik',
    opsOpenTasks: 'Aktive Aufgaben',
    opsOverdueTasks: 'Überfällig',
    opsUnassignedTasks: 'Nicht zugewiesen',
    opsCriticalIncidents: 'Kritische Vorfälle',
    opsOpenCases: 'Offene Akten',
    opsSpecialistQueues: 'Fachwarteschlangen',
    opsLabForensics: 'Labor / Forensik',
    opsMedicalCourt: 'Sanität / Gericht',
    opsEvaluationLabel: 'Bewertung',
    opsObservationsWord: 'Beobachtungen',
    tabLiveActivity: 'Live-Aktivität',
    activityNote: 'Zuletzt protokollierte Teilnehmer- und Einsatzereignisse.',
    noRecentActivity: 'Noch keine Einsatzaktivitäten protokolliert.',
    openTimeline: 'Vollständige Zeitachse',
    teamProgressHeading: 'Teamfortschritt & Auslastung',
    teamColumn: 'Team',
    membersColumn: 'Mitglieder',
    tasksColumn: 'Aktive Aufg.',
    blockedOverdueColumn: 'Block. / Überf.',
    holdsColumn: 'Sperren',
    briefingAckColumn: 'Briefings (best.)',
    noTeamsYet: 'Noch keine aktiven Teams konfiguriert.',
    releaseNow: 'Jetzt auslösen',
    releaseConfirmTitle: 'Sofortige Auslösung dieser bereiten Einspielung bestätigen?',
    releaseInjectFailed: 'Einspielung konnte nicht ausgelöst werden.',
    cancel: 'Abbrechen',
    releasingNow: 'Wird ausgelöst…',
    releaseConfirmPrompt: (code, title) => `Sofortige Auslösung von ${code} (${title}) für die Zielteilnehmer bestätigen?`,
    releaseSuccess: (code) => `Einspielung ${code} wurde ausgelöst und der EXCON-Stand aktualisiert.`,
    releaseAlreadyReleased: (code) => `Einspielung ${code} war bereits freigegeben. Der EXCON-Stand wurde aktualisiert.`,
    releaseBlockedStale: 'Schnellfreigabe gesperrt: Der Stand ist veraltet (älter als 60 s). Bitte zuerst aktualisieren.',
    releaseBlockedAutoRefreshStale: 'Schnellfreigabe gesperrt: Automatische Aktualisierung ist aus und der Stand ist veraltet (älter als 60 s). Bitte manuell aktualisieren.',
    releaseBlockedOutage: 'Schnellfreigabe gesperrt wegen eines Ladefehlers oder Ausfalls. Nach Wiederherstellung manuell aktualisieren.',
    releaseBlockedOperationalHold: 'Schnellfreigabe gesperrt durch eine aktive Betriebssperre für das Szenario. Dies ist getrennt von einer pausierten Szenariouhr oder deaktivierter Aktualisierung.',
    releaseBlockedServiceReadOnly: 'Schnellfreigabe gesperrt: Das Szenariomodul ist derzeit schreibgeschützt.',
    releaseBlockedServiceUnavailable: 'Schnellfreigabe gesperrt: Das Szenariomodul ist derzeit nicht verfügbar.',
    releaseBlockedPermission: 'Für die Schnellfreigabe ist eine aktive Berechtigung zur Szenariofreigabe erforderlich.',
    releaseBlockedViewAs: 'In der Teilnehmervorschau können keine Einspielungen ausgelöst werden.',
    releaseBlockedEventClosed: 'Der Einsatz ist geschlossen oder archiviert; es können keine Einspielungen ausgelöst werden.',
    releaseCancelledTargetChanged: (code) => `Freigabebestätigung für ${code} wurde abgebrochen, da der Eintrag nicht mehr im Status Bereit ist.`,
    releaseCancelledPermission: 'Freigabebestätigung wurde wegen fehlender Berechtigung oder Schreibschutz-Vorschau abgebrochen.',
    releaseCancelledRestriction: 'Freigabebestätigung wurde wegen einer aktiven Betriebssperre oder Modulstörung abgebrochen.',
    releaseCancelledStale: 'Freigabebestätigung wurde abgebrochen, da die Daten veraltet oder nicht verfügbar sind. Bitte zuerst aktualisieren.',
    releaseTimeoutChecking: (code) => `Freigabeanfrage für ${code} hat das Zeitlimit überschritten. Kein automatischer Neuversuch — aktueller Serverstand wird geprüft…`,
    releaseTimeoutConfirmedGone: (code) => `Stand neu geladen: Einspielung ${code} steht nicht mehr als Bereit aus. Prüfen Sie den Szenariostatus.`,
    releaseTimeoutStillReady: (code) => `Stand neu geladen: Einspielung ${code} ist weiterhin Bereit. Sie können sie nach Prüfung manuell auslösen.`,
    releaseTimeoutRefreshFailed: (code) => `Nach Zeitüberschreitung für ${code} konnte der Stand nicht neu geladen werden. Nicht automatisch erneut senden; bitte manuell aktualisieren.`,
    releaseRefreshFailedAfterSuccess: (code) => `Einspielung ${code} wurde vom Server angenommen, aber das Aktualisieren der Übersicht ist fehlgeschlagen. Bitte aktualisieren.`,
    clockPausedManualReleaseNote: 'Die Szenariouhr ist pausiert (automatische Freigaben stehen still). Manuelle Freigaben bereiter Einspielungen bleiben davon getrennt und sind ohne Betriebssperre zulässig.',
    timelineLink: 'Zeitachse',
    evaluationLink: 'Bewertung',
    observationsLink: 'Beobachtungen',
    afterActionLink: 'Auswertungsbericht',
    composeNoticeLink: 'Meldung senden',
    unitHoldsNote: (u, usr) => `Teamsperren: ${u} · Nutzersperren: ${usr}`,
    attentionLabels: {
      holds: 'Betriebssperren der Übung',
      failed: 'Fehlgeschlagene geplante Meldungen',
      urgent: 'Ungelesene dringende Zustellungen',
      ready: 'Freigabebereite Einspielungen',
      blocked: 'Blockierte Einspielungen',
    },
  },
  pl: {
    operationBreadcrumb: 'Operacja',
    deniedTitle: 'EXCON – kierowanie operacją',
    deniedBody: 'Ten widok wymaga uprawnień do zarządzania scenariuszem. Podgląd uczestnika pozostaje oddzielony.',
    loadingOperation: 'Ładowanie operacji…',
    loadingSnapshot: 'Ładowanie stanu scenariusza, komunikatów i zespołów…',
    loadError: 'Przegląd EXCON jest niedostępny',
    connectionError: 'Połączenie jest niedostępne',
    showingLastSnapshot: 'Wyświetlany jest ostatni dostępny stan.',
    liveRefresh: 'Odświeżanie na żywo',
    updated: 'Zaktualizowano',
    refreshInfo: 'Odśwież dane',
    refresh: 'Odśwież',
    freshCurrent: 'Aktualny stan',
    freshPaused: 'Automatyczne odświeżanie wstrzymane',
    freshStale: 'Wyświetlany stan może być nieaktualny',
    autoRefreshPausedNote: 'Automatyczne odświeżanie widoku jest wyłączone (nie zatrzymuje to zegara scenariusza ani nie wprowadza blokad operacyjnych). Ręczne Odśwież nadal działa.',
    activeAccountsNote: 'Aktywne konta oznaczają członkostwo, nie aktualnie zalogowanych użytkowników.',
    infraLabel: 'Infrastruktura platformy',
    infraOperational: 'Sprawna',
    infraDegraded: 'Ograniczona',
    infraUnavailable: 'Nie można potwierdzić stanu',
    infraChecking: 'Sprawdzanie…',
    infraStale: 'Stan jest nieaktualny',
    infraHint: 'Rzeczywisty stan usług CYRIS (oddzielony od blokad ćwiczenia i DEFCON)',
    exerciseScopeTag: 'Kierowanie ćwiczeniem',
    holdsActive: 'Aktywne blokady operacyjne',
    affectedModules: 'Objęte moduły',
    holdsDeliveryNote: 'Automatyczne wysyłki uwzględniają aktywne blokady.',
    manageAvailability: 'Zarządzaj dostępnością',
    needsAttention: 'Wymaga uwagi',
    clockPauseConfirm: 'Wstrzymać czas operacyjny i automatyczne wydawanie zdarzeń?',
    clockResumeConfirm: 'Wznowić czas operacyjny i automatyczne wydawanie zdarzeń?',
    clockChangeFailed: 'Zmiana zegara nie powiodła się.',
    operationStatusLabel: 'Stan operacji',
    defconLabel: 'DEFCON',
    defconNotSet: 'Nieustawiony',
    defconNoChange: 'Bez zmian',
    scenarioClockLabel: 'Czas scenariusza',
    clockPaused: 'Wstrzymany',
    clockRealTime: 'Czas rzeczywisty',
    clockScenarioMode: 'Tryb scenariusza',
    clockActiveState: 'Aktywny',
    clockModeScenario: 'Czas scenariusza',
    activePhaseLabel: 'Fazy scenariusza',
    noActivePhase: 'Brak aktywnej fazy',
    teamsAndMembersLabel: 'Zespoły i konta',
    teamsWord: 'zespołów',
    accountsWord: 'kont',
    tabFeedLabel: 'Kolejki operacyjne EXCON',
    tabUpcomingInjects: 'Najbliższe zdarzenia',
    tabScheduledMessages: 'Zaplanowane komunikaty',
    tabRecentBroadcasts: 'Wysłane komunikaty',
    injectScheduleNote: 'Planowany czas zdarzeń zależy od zegara scenariusza.',
    noPendingInjects: 'Brak oczekujących zdarzeń scenariusza.',
    messageScheduleNote: 'Rzeczywisty czas automatycznej wysyłki.',
    noScheduledMessages: 'Brak zaplanowanych komunikatów.',
    allAudience: 'Wszyscy',
    teamAudience: 'Zespół',
    recentAggregateNote: 'Zbiorcze potwierdzenia odbioru bez danych osobowych.',
    noRecentBroadcasts: 'Nie wysłano jeszcze żadnego komunikatu.',
    readLabel: 'Przeczytano',
    pipelineHeading: 'Scenariusz i zdarzenia',
    openRunSheet: 'Otwórz harmonogram',
    total: 'Razem',
    ready: 'Gotowe',
    blocked: 'Zablokowane',
    scheduled: 'Zaplanowane',
    released: 'Wydane',
    drafts: 'Szkice',
    releasedInjects: 'Wydane zdarzenia',
    messagingHeading: 'Komunikaty i odbiór',
    manageNotices: 'Zarządzaj komunikatami',
    sent: 'Wysłane',
    failed: 'Błędy',
    noticesRead: 'Przeczytane komunikaty EXCON',
    briefingsRead: 'Przeczytane odprawy',
    briefingsAck: 'Potwierdzone odprawy',
    footerNote: 'Dane pochodzą z rejestru CYRIS i odświeżają się co ok. 20 sekund przy widocznej karcie. Nie stanowią potwierdzenia fizycznego wykonania zadań.',
    timelineAria: 'Zegar scenariusza i fazy',
    timelineHeading: 'Czas i przebieg scenariusza',
    timelineScenarioTime: 'Czas scenariusza w chwili odczytu',
    timelineSnapshotTime: 'Rzeczywisty czas odczytu',
    timelineNotLiveClock: 'Nie jest to zegar na żywo',
    timelineNote: 'Czasy podane są w strefie czasowej operacji. Stan zegara nie potwierdza automatycznego wydawania zdarzeń.',
    timelinePlan: 'Plan',
    timelineEmpty: 'Nie utworzono jeszcze faz scenariusza.',
    jobQueued: 'W kolejce',
    jobRunning: 'Przetwarzanie',
    opsStripLabel: 'Statystyki operacyjne i ewaluacja',
    opsOpenTasks: 'Aktywne zadania',
    opsOverdueTasks: 'Po terminie',
    opsUnassignedTasks: 'Nieprzypisane',
    opsCriticalIncidents: 'Krytyczne incydenty',
    opsOpenCases: 'Otwarte sprawy',
    opsSpecialistQueues: 'Kolejki specjalistyczne',
    opsLabForensics: 'Lab / Kryminalistyka',
    opsMedicalCourt: 'Medyczny / Sąd',
    opsEvaluationLabel: 'Ewaluacja',
    opsObservationsWord: 'obserwacji',
    tabLiveActivity: 'Aktywność na żywo',
    activityNote: 'Ostatnio zarejestrowane zdarzenia operacyjne uczestników.',
    noRecentActivity: 'Nie zarejestrowano jeszcze żadnych zdarzeń.',
    openTimeline: 'Pełna oś czasu',
    teamProgressHeading: 'Postęp i obciążenie zespołów',
    teamColumn: 'Zespół',
    membersColumn: 'Członkowie',
    tasksColumn: 'Aktywne zad.',
    blockedOverdueColumn: 'Zabl. / Po term.',
    holdsColumn: 'Blokady',
    briefingAckColumn: 'Odprawy (potw.)',
    noTeamsYet: 'Brak skonfigurowanych aktywnych zespołów.',
    releaseNow: 'Wydaj teraz',
    releaseConfirmTitle: 'Potwierdzić natychmiastowe wydanie gotowego zdarzenia uczestnikom?',
    releaseInjectFailed: 'Nie udało się wydać zdarzenia.',
    cancel: 'Anuluj',
    releasingNow: 'Wydawanie…',
    releaseConfirmPrompt: (code, title) => `Potwierdzić natychmiastowe wydanie zdarzenia ${code} (${title}) uczestnikom?`,
    releaseSuccess: (code) => `Zdarzenie ${code} zostało wydane, a stan EXCON został odświeżony.`,
    releaseAlreadyReleased: (code) => `Zdarzenie ${code} było już wcześniej wydane. Stan EXCON został odświeżony.`,
    releaseBlockedStale: 'Szybkie wydanie zablokowane: dane są nieaktualne (starsze niż 60 s). Najpierw kliknij Odśwież.',
    releaseBlockedAutoRefreshStale: 'Szybkie wydanie zablokowane: automatyczne odświeżanie jest wyłączone, a dane są nieaktualne (starsze niż 60 s). Użyj ręcznego Odśwież.',
    releaseBlockedOutage: 'Szybkie wydanie zablokowane z powodu błędu odczytu lub awarii. Po odzyskaniu połączenia kliknij Odśwież.',
    releaseBlockedOperationalHold: 'Szybkie wydanie zablokowane przez aktywną blokadę operacyjną dla scenariusza. Jest to niezależne od wstrzymanego zegara scenariusza i wyłączonego odświeżania.',
    releaseBlockedServiceReadOnly: 'Szybkie wydanie zablokowane: moduł scenariusza jest obecnie w trybie tylko do odczytu.',
    releaseBlockedServiceUnavailable: 'Szybkie wydanie zablokowane: moduł scenariusza jest obecnie niedostępny.',
    releaseBlockedPermission: 'Szybkie wydanie wymaga aktywnych uprawnień do wydawania zdarzeń scenariusza.',
    releaseBlockedViewAs: 'W trybie podglądu uczestnika nie można wydawać zdarzeń scenariusza.',
    releaseBlockedEventClosed: 'Operacja jest zamknięta lub zarchiwizowana; nie można wydawać zdarzeń.',
    releaseCancelledTargetChanged: (code) => `Potwierdzenie wydania ${code} zostało anulowane, ponieważ pozycja nie ma już statusu Gotowe.`,
    releaseCancelledPermission: 'Potwierdzenie wydania zostało anulowane z powodu utraty uprawnień lub trybu podglądu.',
    releaseCancelledRestriction: 'Potwierdzenie wydania zostało anulowane z powodu aktywnej blokady operacyjnej lub niedostępności modułu.',
    releaseCancelledStale: 'Potwierdzenie wydania zostało anulowane, ponieważ dane stały się nieaktualne lub niedostępne. Odśwież przed kolejną próbą.',
    releaseTimeoutChecking: (code) => `Żądanie wydania zdarzenia ${code} przekroczyło limit czasu. Brak automatycznego ponowienia — sprawdzam rzeczywisty stan na serwerze…`,
    releaseTimeoutConfirmedGone: (code) => `Stan odświeżony: zdarzenie ${code} nie znajduje się już na liście gotowych zdarzeń. Sprawdź stan scenariusza.`,
    releaseTimeoutStillReady: (code) => `Stan odświeżony: zdarzenie ${code} nadal ma status Gotowe. Po sprawdzeniu możesz wydać je ręcznie.`,
    releaseTimeoutRefreshFailed: (code) => `Po przekroczeniu czasu dla ${code} nie udało się odświeżyć stanu. Nie ponawiaj automatycznie; kliknij Odśwież.`,
    releaseRefreshFailedAfterSuccess: (code) => `Zdarzenie ${code} zostało przyjęte przez serwer, ale odświeżenie przeglądu nie powiodło się. Kliknij Odśwież, aby zweryfikować stan.`,
    clockPausedManualReleaseNote: 'Zegar scenariusza jest wstrzymany (automatyczne wydawanie zatrzymane). Ręczne wydanie gotowych zdarzeń pozostaje oddzielne i dozwolone, jeśli nie obowiązuje blokada operacyjna.',
    timelineLink: 'Oś czasu',
    evaluationLink: 'Ewaluacja',
    observationsLink: 'Obserwacje',
    afterActionLink: 'Raport poakcyjny',
    composeNoticeLink: 'Wyślij komunikat',
    unitHoldsNote: (u, usr) => `Blokady zespołów: ${u} · Użytkowników: ${usr}`,
    attentionLabels: {
      holds: 'Blokady operacyjne ćwiczenia',
      failed: 'Nieudane zaplanowane komunikaty',
      urgent: 'Nieprzeczytane pilne komunikaty',
      ready: 'Zdarzenia gotowe do wydania',
      blocked: 'Zdarzenia oczekujące na warunki',
    },
  },
};

export function resolveExconLocale(locale: string | undefined): ExconOpsLocale {
  if (locale === 'en' || locale === 'de' || locale === 'pl' || locale === 'cs') return locale;
  return 'cs';
}

export function getExconOpsCopy(locale: string | undefined): ExconOpsCopy {
  return COPY[resolveExconLocale(locale)];
}

const PRIORITY_LABELS: Record<ExconOpsLocale, Record<string, string>> = {
  cs: { CRITICAL: 'Kritická', HIGH: 'Vysoká', NORMAL: 'Běžná', MEDIUM: 'Střední', LOW: 'Nízká' },
  en: { CRITICAL: 'Critical', HIGH: 'High', NORMAL: 'Normal', MEDIUM: 'Medium', LOW: 'Low' },
  de: { CRITICAL: 'Kritisch', HIGH: 'Hoch', NORMAL: 'Normal', MEDIUM: 'Mittel', LOW: 'Niedrig' },
  pl: { CRITICAL: 'Krytyczny', HIGH: 'Wysoki', NORMAL: 'Zwykły', MEDIUM: 'Średni', LOW: 'Niski' },
};

const INJECT_STATUS_LABELS: Record<ExconOpsLocale, Record<string, string>> = {
  cs: { DRAFT: 'Koncept', READY: 'Připraveno', SCHEDULED: 'Plánováno', BLOCKED: 'Blokováno', RELEASED: 'Vydáno', CANCELLED: 'Zrušeno', PAUSED: 'Pozastaveno' },
  en: { DRAFT: 'Draft', READY: 'Ready', SCHEDULED: 'Scheduled', BLOCKED: 'Blocked', RELEASED: 'Released', CANCELLED: 'Cancelled', PAUSED: 'Paused' },
  de: { DRAFT: 'Entwurf', READY: 'Bereit', SCHEDULED: 'Geplant', BLOCKED: 'Blockiert', RELEASED: 'Freigegeben', CANCELLED: 'Abgebrochen', PAUSED: 'Pausiert' },
  pl: { DRAFT: 'Szkic', READY: 'Gotowe', SCHEDULED: 'Zaplanowane', BLOCKED: 'Zablokowane', RELEASED: 'Wydane', CANCELLED: 'Anulowane', PAUSED: 'Wstrzymane' },
};

const BROADCAST_KIND_LABELS: Record<ExconOpsLocale, Record<string, string>> = {
  cs: {
    GENERAL: 'Obecné oznámení',
    OPERATIONAL_UPDATE: 'Provozní aktualizace',
    URGENT_NOTICE: 'Urgentní oznámení',
    ALERT: 'Výstraha',
    DIRECTIVE: 'Pokyn vedení',
    BRIEFING: 'Briefing',
    PAUSE_NOTICE: 'Oznámení o pauze',
  },
  en: {
    GENERAL: 'General notice',
    OPERATIONAL_UPDATE: 'Operational update',
    URGENT_NOTICE: 'Urgent notice',
    ALERT: 'Alert',
    DIRECTIVE: 'Directive',
    BRIEFING: 'Briefing',
    PAUSE_NOTICE: 'Pause notice',
  },
  de: {
    GENERAL: 'Allgemeine Meldung',
    OPERATIONAL_UPDATE: 'Betriebsupdate',
    URGENT_NOTICE: 'Dringende Meldung',
    ALERT: 'Warnung',
    DIRECTIVE: 'Weisung',
    BRIEFING: 'Briefing',
    PAUSE_NOTICE: 'Pausenmeldung',
  },
  pl: {
    GENERAL: 'Komunikat ogólny',
    OPERATIONAL_UPDATE: 'Aktualizacja operacyjna',
    URGENT_NOTICE: 'Pilny komunikat',
    ALERT: 'Alert',
    DIRECTIVE: 'Wytyczna',
    BRIEFING: 'Odprawa',
    PAUSE_NOTICE: 'Komunikat o przerwie',
  },
};

const PHASE_STATUS_LABELS: Record<ExconOpsLocale, Record<string, string>> = {
  cs: { DRAFT: 'Koncept', PLANNED: 'Plánováno', ACTIVE: 'Aktivní', COMPLETED: 'Dokončeno', CANCELLED: 'Zrušeno' },
  en: { DRAFT: 'Draft', PLANNED: 'Planned', ACTIVE: 'Active', COMPLETED: 'Completed', CANCELLED: 'Cancelled' },
  de: { DRAFT: 'Entwurf', PLANNED: 'Geplant', ACTIVE: 'Aktiv', COMPLETED: 'Abgeschlossen', CANCELLED: 'Abgebrochen' },
  pl: { DRAFT: 'Szkic', PLANNED: 'Zaplanowana', ACTIVE: 'Aktywna', COMPLETED: 'Zakończona', CANCELLED: 'Anulowana' },
};

const MODULE_LABELS: Record<ExconOpsLocale, Record<string, string>> = {
  cs: {
    evidence: 'Důkazy a laboratoř',
    broadcast: 'Zprávy účastníkům',
    scenario: 'Scénář a režie',
    command: 'Krizové řízení',
    support: 'Podpora týmů',
    registry: 'Registry',
    medical: 'Zdravotnická sekce',
    briefings: 'Briefingy',
    tasks: 'Úkoly',
    reports: 'Hlášení',
    court: 'Justice a právo',
    communications: 'Komunikace',
    all: 'Celá operace',
  },
  en: {
    evidence: 'Evidence & lab',
    broadcast: 'Broadcasts',
    scenario: 'Scenario control',
    command: 'Command',
    support: 'Team support',
    registry: 'Registries',
    medical: 'Medical',
    briefings: 'Briefings',
    tasks: 'Tasks',
    reports: 'Reports',
    court: 'Justice & legal',
    communications: 'Communications',
    all: 'Entire operation',
  },
  de: {
    evidence: 'Beweise & Labor',
    broadcast: 'Meldungen',
    scenario: 'Szenariosteuerung',
    command: 'Führung',
    support: 'Team-Support',
    registry: 'Register',
    medical: 'Sanitätsdienst',
    briefings: 'Briefings',
    tasks: 'Aufgaben',
    reports: 'Berichte',
    court: 'Justiz & Recht',
    communications: 'Kommunikation',
    all: 'Gesamter Einsatz',
  },
  pl: {
    evidence: 'Dowody i laboratorium',
    broadcast: 'Komunikaty',
    scenario: 'Scenariusz',
    command: 'Dowodzenie',
    support: 'Wsparcie zespołów',
    registry: 'Rejestry',
    medical: 'Medyczny',
    briefings: 'Odprawy',
    tasks: 'Zadania',
    reports: 'Raporty',
    court: 'Wymiar sprawiedliwości',
    communications: 'Komunikacja',
    all: 'Cała operacja',
  },
};

function humanizeToken(raw: string): string {
  return raw
    .replace(/[_-]+/g, ' ')
    .trim()
    .toLowerCase()
    .replace(/^./, (ch) => ch.toUpperCase());
}

export function formatPriority(priority: string, locale: string | undefined): string {
  const loc = resolveExconLocale(locale);
  return PRIORITY_LABELS[loc][priority.toUpperCase()] ?? humanizeToken(priority);
}

export function formatInjectStatus(status: string, locale: string | undefined): string {
  const loc = resolveExconLocale(locale);
  return INJECT_STATUS_LABELS[loc][status.toUpperCase()] ?? humanizeToken(status);
}

export function formatBroadcastKind(kind: string, locale: string | undefined): string {
  const loc = resolveExconLocale(locale);
  return BROADCAST_KIND_LABELS[loc][kind.toUpperCase()] ?? humanizeToken(kind);
}

export function formatPhaseStatus(status: string, locale: string | undefined): string {
  const loc = resolveExconLocale(locale);
  return PHASE_STATUS_LABELS[loc][status.toUpperCase()] ?? humanizeToken(status);
}

export function formatHoldModule(moduleKey: string, locale: string | undefined): string {
  const loc = resolveExconLocale(locale);
  return MODULE_LABELS[loc][moduleKey.toLowerCase()] ?? humanizeToken(moduleKey);
}

export function intlLocaleTag(locale: string | undefined): string {
  const loc = resolveExconLocale(locale);
  if (loc === 'cs') return 'cs-CZ';
  if (loc === 'de') return 'de-DE';
  if (loc === 'pl') return 'pl-PL';
  return 'en-GB';
}
