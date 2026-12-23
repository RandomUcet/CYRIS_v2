import type { ScenarioDataCounts, ScenarioDataRequest } from '@cyris/contracts';

export type SupportedLocale = 'cs' | 'en' | 'de' | 'pl';
export type KindKey = keyof ScenarioDataCounts;

export function resolveLocale(locale: string | undefined): SupportedLocale {
  if (locale === 'cs' || locale === 'en' || locale === 'de' || locale === 'pl') return locale;
  return 'en';
}

type CopyTable = {
  breadcrumbOperations: string;
  breadcrumbScenarioData: string;
  openRegistry: string;
  permissionDenied: string;
  datasetHeading: string;
  generationModeAria: string;
  localTitle: string;
  localSubtitle: string;
  sparkTitle: string;
  sparkSubtitle: string;
  sparkModeLabel: string;
  strategyFastOption: string;
  strategyDetailedOption: string;
  strategyFastBadge: string;
  strategyDetailedBadge: string;
  sparkGuide: string;
  useBlueprint: string;
  loadingBlueprint: string;
  blueprintConfirm: string;
  blueprintCopiedPrefix: string;
  blueprintEditableSuffix: string;
  blueprintUnavailable: string;
  blueprintMissing: string;
  briefLabel: string;
  briefPlaceholder: string;
  sizeLabel: string;
  customCountsOption: string;
  seedAdvanced: string;
  seedLabel: string;
  newSeed: string;
  countsInvalid: string;
  seedInvalid: string;
  plannedRequestsLabel: string;
  plannedWavesUnit: string;
  notAnEta: string;
  previewAction: string;
  prepareSparkAction: string;
  activeJobsSummary: string;
  activeJobsHelp: string;
  openActiveDraft: string;
  workbenchAria: string;
  tabPreview: string;
  tabPreflight: string;
  tabDraftImages: string;
  creatingDraft: string;
  waitingDraft: string;
  progressAria: string;
  fastProgressNote: string;
  detailedProgressNote: string;
  elapsedAttempt: string;
  submittingJob: string;
  progressStale: string;
  lastJobUpdate: string;
  fastZeroNormal: string;
  emptyPreview: string;
  bornLabel: string;
  recordsUnit: string;
  linksUnit: string;
  imagesUnit: string;
  attemptsLabel: string;
  updatedLabel: string;
  phaseLabel: string;
  lastProgressLabel: string;
  etaLabel: string;
  metricsDetailsSummary: string;
  measuredWork: string;
  generationWaves: string;
  generationCalls: string;
  generationRetries: string;
  generationQueue: string;
  generationAdmission: string;
  generationInference: string;
  generationProcessing: string;
  pauseRequestedNote: string;
  pauseAction: string;
  resumeAction: string;
  publishAction: string;
  publishConfirm: string;
  publishedNoticeSuffix: string;
  jobSavedNotice: string;
  working: string;
  requestFailed: string;
  sparkUnavailable: string;
  draftUnavailable: string;
  queueFailed: string;
  previewFailed: string;
  generationFailed: string;
  pauseFailed: string;
  removalFailed: string;
  preflightTitle: string;
  preflightDescription: string;
  runPreflight: string;
  checkingPreflight: string;
  preflightFailed: string;
  advisoryScore: string;
  structurallyReady: string;
  resolveFailures: string;
  historyHeading: string;
  findDataset: string;
  findPlaceholder: string;
  statusFilterLabel: string;
  allStatuses: string;
  refreshHistory: string;
  loadingHistory: string;
  historyUnavailable: string;
  historyStale: string;
  noFilterMatches: string;
  clearHistoryFilters: string;
  noDatasetsYet: string;
  inspectAction: string;
  hideDetailAction: string;
  manageImagesAction: string;
  closeImagesAction: string;
  openDraftAction: string;
  discardAction: string;
  cleanupAction: string;
  removeConfirmPrefix: string;
  removeConfirmSuffix: string;
  fullBriefSummary: string;
  generatorLabel: string;
  sourceSpark: string;
  sourceLocal: string;
  seedPrefix: string;
  // Media managers
  batchMediaAria: string;
  batchMediaTitle: string;
  batchMediaDesc: string;
  draftMediaAria: string;
  draftMediaTitle: string;
  draftMediaDesc: string;
  refreshAction: string;
  registryEditRequired: string;
  draftMediaRightsRequired: string;
  recordTypeLabel: string;
  loadingRecords: string;
  noBatchRecords: string;
  noDraftRecords: string;
  openInRegistry: string;
  imageAttached: string;
  noImage: string;
  replaceImage: string;
  uploadImage: string;
  chooseImage: string;
  removeImage: string;
  removeImageConfirm: string;
  imageSaved: string;
  draftImageSaved: string;
  imageRemoved: string;
  draftImageRemoved: string;
  attachedCounter: string;
  attachedLimitNote: string;
  recordNumberPrefix: string;
  invalidImageType: string;
  invalidImageSize: string;
  invalidDraftImage: string;
  paginationAria: string;
  previousPage: string;
  nextPage: string;
  pageLabel: string;
  kinds: Record<KindKey, string>;
  presets: Record<ScenarioDataRequest['preset'], string>;
  batchStatus: Record<string, string>;
  jobState: Record<string, string>;
  phases: Record<string, string>;
  checkStatus: Record<string, string>;
  generationErrors: Record<string, string>;
  errorHints: Record<string, string>;
};

const COPY: Record<SupportedLocale, CopyTable> = {
  cs: {
    breadcrumbOperations: 'Operativa',
    breadcrumbScenarioData: 'Data scénáře',
    openRegistry: 'Otevřít registr',
    permissionDenied: 'Vyžadováno oprávnění správy scénáře',
    datasetHeading: 'Konfigurace sady',
    generationModeAria: 'Způsob generování dat',
    localTitle: 'Lokální generátor',
    localSubtitle: 'Deterministická sada bez AI',
    sparkTitle: 'DGX Spark · AI',
    sparkSubtitle: 'Řízené generování z vašeho zadání',
    sparkModeLabel: 'Režim Sparku',
    strategyFastOption: 'Rychlý · 1 AI návrh + lokální propojení',
    strategyDetailedOption: 'Detailní · adaptivní paralelní vlny',
    strategyFastBadge: 'Rychlý',
    strategyDetailedBadge: 'Detailní',
    sparkGuide: 'Rychlý režim vytvoří 1 AI scénářový návrh a ihned sestaví propojenou sadu; detailní režim generuje záznamy v adaptivních paralelních vlnách. Obrázky lze připojit přímo v konceptu.',
    useBlueprint: 'Načíst z EXCON Architect',
    loadingBlueprint: 'Načítám…',
    blueprintConfirm: 'Nahradit současné zadání textem z blueprintu?',
    blueprintCopiedPrefix: 'Revize',
    blueprintEditableSuffix: 'lze upravit',
    blueprintUnavailable: 'Blueprint není dostupný.',
    blueprintMissing: 'Nejprve uložte zadání v EXCON Architect.',
    briefLabel: 'Scénářové zadání',
    briefPlaceholder: 'Např. Železniční depo v Pardubicích během střídání směn. Zahrňte dispečery, dodavatele a techniku.',
    sizeLabel: 'Velikost sady',
    customCountsOption: 'Vlastní počty',
    seedAdvanced: 'Seed (pokročilé)',
    seedLabel: 'Seed',
    newSeed: 'Nový seed',
    countsInvalid: 'Zkontrolujte počty záznamů (1 až 12 000 celkem).',
    seedInvalid: 'Seed musí být celé 32bitové číslo.',
    plannedRequestsLabel: 'Plánované AI požadavky',
    plannedWavesUnit: 'fází',
    notAnEta: 'Nejde o časový odhad.',
    previewAction: 'Zobrazit náhled',
    prepareSparkAction: 'Připravit se Sparkem',
    activeJobsSummary: 'Aktivní generování na serveru',
    activeJobsHelp: 'Úloha běží na serveru nezávisle na prohlížeči.',
    openActiveDraft: 'Otevřít',
    workbenchAria: 'Pracovní pohled dávky',
    tabPreview: 'Náhled',
    tabPreflight: 'Kontrola kvality',
    tabDraftImages: 'Obrázky konceptu',
    creatingDraft: 'Zakládám koncept…',
    waitingDraft: 'Čekám na založení konceptu',
    progressAria: 'Průběh generování',
    fastProgressNote: 'Rychlý režim: 1 AI návrh + lokální sestavení',
    detailedProgressNote: 'Detailní režim: adaptivní vlny s ukládáním průběhu',
    elapsedAttempt: 'Čas požadavku',
    submittingJob: 'Odesílám úlohu',
    progressStale: 'Průběh se nepodařilo obnovit. Zobrazené hodnoty jsou poslední známé. Další kontrola proběhne automaticky.',
    lastJobUpdate: 'Poslední uložená aktualizace úlohy',
    fastZeroNormal: 'V rychlém režimu se počet aktualizuje po dokončení celé sady.',
    emptyPreview: 'Nastavte datovou sadu vlevo nebo otevřete rozpracovaný koncept z historie níže.',
    bornLabel: 'Nar.',
    recordsUnit: 'záznamů',
    linksUnit: 'vazeb',
    imagesUnit: 'obrázků',
    attemptsLabel: 'Pokus',
    updatedLabel: 'Aktualizace',
    phaseLabel: 'Fáze',
    lastProgressLabel: 'Poslední postup',
    etaLabel: 'Orientační zbývající čas',
    metricsDetailsSummary: 'Technické metriky běhu',
    measuredWork: 'Naměřené časy (součet operací)',
    generationWaves: 'Vlny',
    generationCalls: 'Volání modelu',
    generationRetries: 'Opakování',
    generationQueue: 'Fronta',
    generationAdmission: 'Čekání na model',
    generationInference: 'Inference',
    generationProcessing: 'Validace a zápis',
    pauseRequestedNote: 'pozastavení po aktuální vlně',
    pauseAction: 'Pozastavit',
    resumeAction: 'Pokračovat',
    publishAction: 'Zveřejnit v registru',
    publishConfirm: 'Opravdu zveřejnit tuto sadu v registru cvičení?',
    publishedNoticeSuffix: 'přidáno do registru. Obrázky záznamů lze spravovat v historii.',
    jobSavedNotice: 'Úloha je uložena na serveru. Průběh se aktualizuje automaticky.',
    working: 'Pracuji…',
    requestFailed: 'Operace selhala',
    sparkUnavailable: 'Spark není dostupný',
    draftUnavailable: 'Koncept není dostupný',
    queueFailed: 'Úlohu se nepodařilo zařadit.',
    previewFailed: 'Náhled se nepodařilo vytvořit',
    generationFailed: 'Vytvoření záznamů selhalo',
    pauseFailed: 'Pozastavení selhalo',
    removalFailed: 'Odstranění selhalo',
    preflightTitle: 'Kontrola kvality před publikací',
    preflightDescription: 'Ověří úplnost, duplicity a vazby. Orientační skóre negarantuje faktickou správnost AI obsahu.',
    runPreflight: 'Provést kontrolu',
    checkingPreflight: 'Kontroluji…',
    preflightFailed: 'Kontrola kvality selhala',
    advisoryScore: 'Orientační skóre',
    structurallyReady: 'Strukturálně připraveno',
    resolveFailures: 'Před publikací opravte zjištěné chyby',
    historyHeading: 'Historie generování',
    findDataset: 'Hledat',
    findPlaceholder: 'Kód dávky, zadání, seed…',
    statusFilterLabel: 'Stav',
    allStatuses: 'Všechny stavy',
    refreshHistory: 'Obnovit',
    loadingHistory: 'Načítám historii…',
    historyUnavailable: 'Historie není dostupná',
    historyStale: 'Historii se nepodařilo obnovit. Zobrazuji poslední načtený stav z:',
    noFilterMatches: 'Žádné dávky neodpovídají filtru.',
    clearHistoryFilters: 'Zrušit filtry',
    noDatasetsYet: 'Zatím nebyla vytvořena žádná dávka.',
    inspectAction: 'Detail',
    hideDetailAction: 'Skrýt detail',
    manageImagesAction: 'Obrázky',
    closeImagesAction: 'Zavřít obrázky',
    openDraftAction: 'Otevřít koncept',
    discardAction: 'Zahodit',
    cleanupAction: 'Odstranit',
    removeConfirmPrefix: 'Opravdu odstranit dávku',
    removeConfirmSuffix: 'z tohoto cvičení?',
    fullBriefSummary: 'Úplné zadání generování',
    generatorLabel: 'generátor',
    sourceSpark: 'Spark',
    sourceLocal: 'Lokální',
    seedPrefix: 'seed',
    batchMediaAria: 'Obrázky publikovaných záznamů',
    batchMediaTitle: 'Obrázky publikované dávky',
    batchMediaDesc: 'Přiřaďte vlastní obrázky publikovaným záznamům v registru (neodesílají se do AI).',
    draftMediaAria: 'Obrázky v konceptu',
    draftMediaTitle: 'Obrázky před publikací',
    draftMediaDesc: 'Soubory se uloží soukromě v CYRIS a při publikaci se automaticky přiřadí stejným záznamům.',
    refreshAction: 'Obnovit',
    registryEditRequired: 'K nahrání obrázků je potřeba oprávnění upravovat registr.',
    draftMediaRightsRequired: 'Pro úpravy jsou potřeba práva spravovat scénář a registr.',
    recordTypeLabel: 'Typ záznamu',
    loadingRecords: 'Načítám záznamy…',
    noBatchRecords: 'Tato dávka neobsahuje záznamy vybraného typu.',
    noDraftRecords: 'Pro tento typ zatím nejsou připravené záznamy.',
    openInRegistry: 'Otevřít v registru',
    imageAttached: 'Připojeno',
    noImage: 'Bez obrázku',
    replaceImage: 'Nahradit',
    uploadImage: 'Nahrát',
    chooseImage: 'Vybrat obrázek',
    removeImage: 'Odebrat',
    removeImageConfirm: 'Opravdu odstranit fotografii tohoto záznamu?',
    imageSaved: 'Obrázek byl uložen k záznamu.',
    draftImageSaved: 'Obrázek je uložen v konceptu a při publikaci se přiřadí záznamu.',
    imageRemoved: 'Obrázek byl odstraněn.',
    draftImageRemoved: 'Obrázek byl z konceptu odstraněn.',
    attachedCounter: 'Připojeno',
    attachedLimitNote: 'Max. 5 MB (JPEG, PNG, WebP, GIF).',
    recordNumberPrefix: 'Záznam',
    invalidImageType: 'Povoleny jsou pouze obrázky JPEG, PNG, WebP a GIF.',
    invalidImageSize: 'Obrázek musí mít maximálně 5 MB.',
    invalidDraftImage: 'Povoleny jsou obrázky JPEG, PNG, WebP nebo GIF do 5 MB.',
    paginationAria: 'Stránkování záznamů',
    previousPage: 'Předchozí',
    nextPage: 'Další',
    pageLabel: 'Strana',
    kinds: { persons: 'Osoby', organisations: 'Organizace', locations: 'Místa', vehicles: 'Vozidla', devices: 'Zařízení', weapons: 'Rekvizity' },
    presets: { SMALL: 'Malá', STANDARD: 'Standardní', LARGE: 'Velká', CUSTOM: 'Vlastní' },
    batchStatus: { DRAFT: 'Koncept', GENERATING: 'Generování', COMPLETED: 'Publikováno', FAILED: 'Chyba', CLEANED: 'Odstraněno' },
    jobState: { QUEUED: 'Ve frontě', RUNNING: 'Generuje se', PAUSED: 'Pozastaveno', FAILED: 'Chyba', INTERRUPTED: 'Přerušeno', COMPLETED: 'Připraveno' },
    phases: {
      BLUEPRINT: 'Návrh scénáře', LOCATIONS: 'Místa', ENTITIES: 'Organizace, vozidla a zařízení',
      PERSONS: 'Osoby', WEAPONS: 'Rekvizity', FINALIZING: 'Dokončování',
    },
    checkStatus: { PASS: 'OK', WARN: 'Upozornění', FAIL: 'Chyba' },
    generationErrors: {
      CAPACITY: 'Spark je vytížený', TIMEOUT: 'Časový limit inference', TRUNCATED: 'Překročen limit tokenů',
      EMPTY_OUTPUT: 'Prázdná odpověď', INVALID_OUTPUT: 'Neplatný formát výstupu', UNREACHABLE: 'Spark nedostupný',
      AUTH_FAILED: 'Chyba autentizace', SPARK_UNAVAILABLE: 'Spark nedostupný', LEASE_EXPIRED: 'Zpracování přerušeno',
      ACCESS_REVOKED: 'Oprávnění odebráno', CONTEXT_CHANGED: 'Kontext se změnil', NO_PROGRESS: 'Dávka nepostoupila',
      PROVIDER_ERROR: 'Chyba poskytovatele', GENERATION_FAILED: 'Generování selhalo',
    },
    errorHints: {
      CAPACITY: 'Systém automaticky zkusí pokračovat po krátkém odkladu, nebo zkuste později.',
      TIMEOUT: 'Dosavadní vlny jsou uloženy. Klikněte na Pokračovat — velikost dávky se automaticky zmenší.',
      TRUNCATED: 'Dosavadní záznamy jsou uloženy. Klikněte na Pokračovat pro menší velikost stránky.',
      LEASE_EXPIRED: 'Serverový běh byl přerušen. Uložený postup je zachován; klikněte na Pokračovat.',
      ACCESS_REVOKED: 'Zkontrolujte oprávnění správy scénáře u svého účtu.',
      CONTEXT_CHANGED: 'Cvičení bylo změněno nebo uzavřeno. Obnovte stránku.',
      SPARK_UNAVAILABLE: 'Ověřte dostupnost DGX Spark v administraci integrací nebo použijte Lokální generátor.',
      UNREACHABLE: 'Ověřte síťové spojení ke Sparku v administraci integrací.',
      AUTH_FAILED: 'Zkontrolujte přihlašovací token integrace DGX Spark.',
      INVALID_OUTPUT: 'Model vrátil neplatný JSON. Klikněte na Pokračovat pro opakování vlny.',
    },
  },
  en: {
    breadcrumbOperations: 'Operations',
    breadcrumbScenarioData: 'Scenario data',
    openRegistry: 'Open registry',
    permissionDenied: 'Scenario management permission required',
    datasetHeading: 'Dataset setup',
    generationModeAria: 'Dataset generation mode',
    localTitle: 'Local generator',
    localSubtitle: 'Deterministic dataset, no AI',
    sparkTitle: 'DGX Spark · AI',
    sparkSubtitle: 'Controlled generation from brief',
    sparkModeLabel: 'Spark mode',
    strategyFastOption: 'Fast · 1 AI blueprint + linked local assembly',
    strategyDetailedOption: 'Detailed · adaptive parallel waves',
    strategyFastBadge: 'Fast',
    strategyDetailedBadge: 'Detailed',
    sparkGuide: 'Fast mode builds 1 AI blueprint and assembles a linked local dataset; Detailed mode generates records in adaptive parallel waves. Attach images directly to records inside the draft.',
    useBlueprint: 'Import EXCON Architect',
    loadingBlueprint: 'Loading…',
    blueprintConfirm: 'Replace the current brief with the EXCON Architect blueprint?',
    blueprintCopiedPrefix: 'Rev.',
    blueprintEditableSuffix: 'editable',
    blueprintUnavailable: 'Blueprint unavailable.',
    blueprintMissing: 'Save an exercise blueprint in EXCON Architect first.',
    briefLabel: 'Scenario brief',
    briefPlaceholder: 'e.g. Regional rail depot during a shift change. Include dispatchers, contractors and equipment.',
    sizeLabel: 'Dataset size',
    customCountsOption: 'Custom counts',
    seedAdvanced: 'Seed (advanced)',
    seedLabel: 'Seed',
    newSeed: 'New seed',
    countsInvalid: 'Check record counts (1 to 12,000 total).',
    seedInvalid: 'Seed must be a 32-bit integer.',
    plannedRequestsLabel: 'Planned AI requests',
    plannedWavesUnit: 'stages',
    notAnEta: 'Not an ETA.',
    previewAction: 'Preview dataset',
    prepareSparkAction: 'Prepare with Spark',
    activeJobsSummary: 'Active server generation',
    activeJobsHelp: 'Jobs continue on the server independently of this tab.',
    openActiveDraft: 'Open',
    workbenchAria: 'Batch workspace view',
    tabPreview: 'Preview',
    tabPreflight: 'Preflight',
    tabDraftImages: 'Draft images',
    creatingDraft: 'Creating draft…',
    waitingDraft: 'Waiting for draft creation',
    progressAria: 'Generation progress',
    fastProgressNote: 'Fast mode: 1 AI blueprint + local assembly',
    detailedProgressNote: 'Detailed mode: adaptive parallel waves with saved checkpoints',
    elapsedAttempt: 'Request time',
    submittingJob: 'Submitting job',
    progressStale: 'Could not refresh progress. Showing the last known values. Retrying automatically.',
    lastJobUpdate: 'Last saved job update',
    fastZeroNormal: 'Fast mode updates record count once the full dataset is assembled.',
    emptyPreview: 'Configure a dataset on the left or open an existing draft from history below.',
    bornLabel: 'DOB',
    recordsUnit: 'records',
    linksUnit: 'links',
    imagesUnit: 'images',
    attemptsLabel: 'Attempt',
    updatedLabel: 'Updated',
    phaseLabel: 'Phase',
    lastProgressLabel: 'Last progress',
    etaLabel: 'Estimated remaining',
    metricsDetailsSummary: 'Technical run metrics',
    measuredWork: 'Measured time (sum of operations)',
    generationWaves: 'Waves',
    generationCalls: 'Model calls',
    generationRetries: 'Retries',
    generationQueue: 'Queue',
    generationAdmission: 'Model admission',
    generationInference: 'Inference',
    generationProcessing: 'Validation and write',
    pauseRequestedNote: 'pausing after current wave',
    pauseAction: 'Pause',
    resumeAction: 'Resume',
    publishAction: 'Add to registry',
    publishConfirm: 'Add this dataset to the exercise registry?',
    publishedNoticeSuffix: 'added to the registry. Manage record images from history.',
    jobSavedNotice: 'Job saved on server. Progress refreshes automatically.',
    working: 'Working…',
    requestFailed: 'Request failed',
    sparkUnavailable: 'Spark unavailable',
    draftUnavailable: 'Draft unavailable',
    queueFailed: 'Unable to queue job.',
    previewFailed: 'Preview failed',
    generationFailed: 'Generation failed',
    pauseFailed: 'Pause failed',
    removalFailed: 'Removal failed',
    preflightTitle: 'Scenario preflight',
    preflightDescription: 'Checks completeness, duplicates and links. The score is advisory, not a guarantee that AI facts are accurate.',
    runPreflight: 'Run preflight',
    checkingPreflight: 'Checking…',
    preflightFailed: 'Preflight check failed',
    advisoryScore: 'Advisory score',
    structurallyReady: 'Structurally ready',
    resolveFailures: 'Resolve structural failures before publishing',
    historyHeading: 'Generation history',
    findDataset: 'Find',
    findPlaceholder: 'Batch code, brief, seed…',
    statusFilterLabel: 'Status',
    allStatuses: 'All statuses',
    refreshHistory: 'Refresh',
    loadingHistory: 'Loading history…',
    historyUnavailable: 'History unavailable',
    historyStale: 'Could not refresh history. Showing the last loaded data from:',
    noFilterMatches: 'No batches match the current filter.',
    clearHistoryFilters: 'Clear filters',
    noDatasetsYet: 'No datasets generated yet.',
    inspectAction: 'Details',
    hideDetailAction: 'Hide details',
    manageImagesAction: 'Images',
    closeImagesAction: 'Close images',
    openDraftAction: 'Open draft',
    discardAction: 'Discard',
    cleanupAction: 'Clean up',
    removeConfirmPrefix: 'Remove batch',
    removeConfirmSuffix: 'from this exercise?',
    fullBriefSummary: 'Full generation brief',
    generatorLabel: 'generator',
    sourceSpark: 'Spark',
    sourceLocal: 'Local',
    seedPrefix: 'seed',
    batchMediaAria: 'Published record images',
    batchMediaTitle: 'Published batch images',
    batchMediaDesc: 'Attach images to published registry records (stored privately, never sent to AI).',
    draftMediaAria: 'Spark draft images',
    draftMediaTitle: 'Images before publication',
    draftMediaDesc: 'Files are stored privately in CYRIS and linked to matching registry records on publish.',
    refreshAction: 'Refresh',
    registryEditRequired: 'Registry edit permission is required to upload images.',
    draftMediaRightsRequired: 'Scenario management and registry update permissions are required.',
    recordTypeLabel: 'Record type',
    loadingRecords: 'Loading records…',
    noBatchRecords: 'This batch has no records of the selected type.',
    noDraftRecords: 'No prepared records of this type in the draft yet.',
    openInRegistry: 'Open in registry',
    imageAttached: 'Attached',
    noImage: 'No image',
    replaceImage: 'Replace',
    uploadImage: 'Upload',
    chooseImage: 'Choose image',
    removeImage: 'Remove',
    removeImageConfirm: 'Remove this record image?',
    imageSaved: 'Image saved to record.',
    draftImageSaved: 'Image saved in draft and will link automatically on publish.',
    imageRemoved: 'Image removed.',
    draftImageRemoved: 'Image removed from draft.',
    attachedCounter: 'Attached',
    attachedLimitNote: 'Max 5 MB (JPEG, PNG, WebP, GIF).',
    recordNumberPrefix: 'Record',
    invalidImageType: 'Only JPEG, PNG, WebP and GIF images are supported.',
    invalidImageSize: 'Image must be 5 MB or smaller.',
    invalidDraftImage: 'Only JPEG, PNG, WebP or GIF images up to 5 MB are supported.',
    paginationAria: 'Record pagination',
    previousPage: 'Previous',
    nextPage: 'Next',
    pageLabel: 'Page',
    kinds: { persons: 'Persons', organisations: 'Organisations', locations: 'Locations', vehicles: 'Vehicles', devices: 'Devices', weapons: 'Props' },
    presets: { SMALL: 'Small', STANDARD: 'Standard', LARGE: 'Large', CUSTOM: 'Custom' },
    batchStatus: { DRAFT: 'Draft', GENERATING: 'Generating', COMPLETED: 'Published', FAILED: 'Failed', CLEANED: 'Removed' },
    jobState: { QUEUED: 'Queued', RUNNING: 'Running', PAUSED: 'Paused', FAILED: 'Failed', INTERRUPTED: 'Interrupted', COMPLETED: 'Ready' },
    phases: {
      BLUEPRINT: 'Scenario blueprint', LOCATIONS: 'Locations', ENTITIES: 'Organisations, vehicles & devices',
      PERSONS: 'Persons', WEAPONS: 'Props', FINALIZING: 'Finalizing',
    },
    checkStatus: { PASS: 'Pass', WARN: 'Warning', FAIL: 'Fail' },
    generationErrors: {
      CAPACITY: 'Spark is busy', TIMEOUT: 'Inference timeout', TRUNCATED: 'Token limit exceeded',
      EMPTY_OUTPUT: 'Empty output', INVALID_OUTPUT: 'Invalid output format', UNREACHABLE: 'Spark unreachable',
      AUTH_FAILED: 'Authentication failed', SPARK_UNAVAILABLE: 'Spark unavailable', LEASE_EXPIRED: 'Processing interrupted',
      ACCESS_REVOKED: 'Access revoked', CONTEXT_CHANGED: 'Context changed', NO_PROGRESS: 'No progress',
      PROVIDER_ERROR: 'Provider error', GENERATION_FAILED: 'Generation failed',
    },
    errorHints: {
      CAPACITY: 'The job will retry automatically after a short backoff, or resume later.',
      TIMEOUT: 'Completed waves are saved. Click Resume to retry with a smaller adaptive page size.',
      TRUNCATED: 'Saved records are intact. Click Resume to retry with a smaller page size.',
      LEASE_EXPIRED: 'The server worker was interrupted. Saved progress is intact; click Resume.',
      ACCESS_REVOKED: 'Verify that your account still holds scenario management permissions.',
      CONTEXT_CHANGED: 'The exercise changed or became read-only. Refresh the page.',
      SPARK_UNAVAILABLE: 'Check DGX Spark availability in Admin Integrations or switch to Local generator.',
      UNREACHABLE: 'Check network reachability to Spark in Admin Integrations.',
      AUTH_FAILED: 'Check the configured DGX Spark integration credentials.',
      INVALID_OUTPUT: 'The model returned malformed JSON. Click Resume to retry this wave.',
    },
  },
  de: {
    breadcrumbOperations: 'Einsatzführung',
    breadcrumbScenarioData: 'Szenariodaten',
    openRegistry: 'Register öffnen',
    permissionDenied: 'Berechtigung zur Szenarioverwaltung erforderlich',
    datasetHeading: 'Datensatz konfigurieren',
    generationModeAria: 'Erzeugungsmodus',
    localTitle: 'Lokaler Generator',
    localSubtitle: 'Deterministisch, ohne KI',
    sparkTitle: 'DGX Spark · AI',
    sparkSubtitle: 'Gesteuerte Erstellung aus Briefing',
    sparkModeLabel: 'Spark-Modus',
    strategyFastOption: 'Schnell · 1 KI-Entwurf + lokale Verknüpfung',
    strategyDetailedOption: 'Detailliert · adaptive parallele Wellen',
    strategyFastBadge: 'Schnell',
    strategyDetailedBadge: 'Detailliert',
    sparkGuide: 'Im Schnellmodus erstellt Spark 1 Entwurf und baut lokal einen verknüpften Datensatz; der Detailmodus erzeugt Einträge in adaptiven parallelen Wellen. Bilder lassen sich direkt im Entwurf zuordnen.',
    useBlueprint: 'Aus EXCON Architect laden',
    loadingBlueprint: 'Lädt…',
    blueprintConfirm: 'Aktuelles Briefing durch den Entwurf aus EXCON Architect ersetzen?',
    blueprintCopiedPrefix: 'Rev.',
    blueprintEditableSuffix: 'bearbeitbar',
    blueprintUnavailable: 'Blueprint nicht verfügbar.',
    blueprintMissing: 'Speichern Sie zuerst einen Entwurf in EXCON Architect.',
    briefLabel: 'Szenario-Briefing',
    briefPlaceholder: 'z. B. Regionales Bahndepot beim Schichtwechsel inkl. Personal, Dienstleistern und Technik.',
    sizeLabel: 'Datensatzgröße',
    customCountsOption: 'Benutzerdefiniert',
    seedAdvanced: 'Seed (erweitert)',
    seedLabel: 'Seed',
    newSeed: 'Neuer Seed',
    countsInvalid: 'Prüfen Sie die Anzahl der Einträge (1 bis 12.000 gesamt).',
    seedInvalid: 'Der Seed muss eine 32-Bit-Ganzzahl sein.',
    plannedRequestsLabel: 'Geplante KI-Anfragen',
    plannedWavesUnit: 'Phasen',
    notAnEta: 'Keine Zeitschätzung.',
    previewAction: 'Vorschau anzeigen',
    prepareSparkAction: 'Mit Spark vorbereiten',
    activeJobsSummary: 'Aktive Server-Erzeugung',
    activeJobsHelp: 'Aufträge laufen unabhängig von diesem Tab auf dem Server weiter.',
    openActiveDraft: 'Öffnen',
    workbenchAria: 'Arbeitsbereich Datensatz',
    tabPreview: 'Vorschau',
    tabPreflight: 'Qualitätsprüfung',
    tabDraftImages: 'Entwurfsbilder',
    creatingDraft: 'Entwurf wird erstellt…',
    waitingDraft: 'Warte auf Entwurf',
    progressAria: 'Erzeugungsfortschritt',
    fastProgressNote: 'Schnellmodus: 1 KI-Entwurf + lokale Zusammenstellung',
    detailedProgressNote: 'Detailmodus: adaptive parallele Wellen mit Zwischenständen',
    elapsedAttempt: 'Anfragezeit',
    submittingJob: 'Auftrag wird übermittelt',
    progressStale: 'Der Fortschritt konnte nicht aktualisiert werden. Die zuletzt bekannten Werte werden angezeigt. Der Abruf wird automatisch wiederholt.',
    lastJobUpdate: 'Letzte gespeicherte Auftragsaktualisierung',
    fastZeroNormal: 'Im Schnellmodus wird der Zähler nach Abschluss des gesamten Satzes aktualisiert.',
    emptyPreview: 'Konfigurieren Sie links einen Datensatz oder öffnen Sie unten einen Entwurf aus dem Verlauf.',
    bornLabel: 'Geb.',
    recordsUnit: 'Einträge',
    linksUnit: 'Verknüpfungen',
    imagesUnit: 'Bilder',
    attemptsLabel: 'Versuch',
    updatedLabel: 'Stand',
    phaseLabel: 'Phase',
    lastProgressLabel: 'Letzter Fortschritt',
    etaLabel: 'Geschätzte Restzeit',
    metricsDetailsSummary: 'Technische Laufmetriken',
    measuredWork: 'Gemessene Zeiten (Summe der Vorgänge)',
    generationWaves: 'Wellen',
    generationCalls: 'Modellaufrufe',
    generationRetries: 'Wiederholungen',
    generationQueue: 'Warteschlange',
    generationAdmission: 'Modellfreigabe',
    generationInference: 'Inferenz',
    generationProcessing: 'Validierung und Schreiben',
    pauseRequestedNote: 'Pause nach aktueller Welle',
    pauseAction: 'Pausieren',
    resumeAction: 'Fortsetzen',
    publishAction: 'Im Register veröffentlichen',
    publishConfirm: 'Diesen Datensatz im Übungsregister veröffentlichen?',
    publishedNoticeSuffix: 'im Register veröffentlicht. Bilder können im Verlauf verwaltet werden.',
    jobSavedNotice: 'Auftrag auf dem Server gespeichert. Der Fortschritt wird automatisch aktualisiert.',
    working: 'Wird ausgeführt…',
    requestFailed: 'Anfrage fehlgeschlagen',
    sparkUnavailable: 'Spark nicht verfügbar',
    draftUnavailable: 'Entwurf nicht verfügbar',
    queueFailed: 'Auftrag konnte nicht eingereiht werden.',
    previewFailed: 'Vorschau fehlgeschlagen',
    generationFailed: 'Erzeugung fehlgeschlagen',
    pauseFailed: 'Pausieren fehlgeschlagen',
    removalFailed: 'Entfernen fehlgeschlagen',
    preflightTitle: 'Qualitätsprüfung vor Veröffentlichung',
    preflightDescription: 'Prüft Vollständigkeit, Duplikate und Verknüpfungen. Der Wert ist ein Richtwert, keine Garantie für faktische Richtigkeit.',
    runPreflight: 'Prüfung starten',
    checkingPreflight: 'Prüft…',
    preflightFailed: 'Qualitätsprüfung fehlgeschlagen',
    advisoryScore: 'Richtwert',
    structurallyReady: 'Strukturell bereit',
    resolveFailures: 'Strukturelle Fehler vor Veröffentlichung beheben',
    historyHeading: 'Verlauf',
    findDataset: 'Suche',
    findPlaceholder: 'Code, Briefing, Seed…',
    statusFilterLabel: 'Status',
    allStatuses: 'Alle Status',
    refreshHistory: 'Aktualisieren',
    loadingHistory: 'Verlauf wird geladen…',
    historyUnavailable: 'Verlauf nicht verfügbar',
    historyStale: 'Der Verlauf konnte nicht aktualisiert werden. Letzter geladener Stand:',
    noFilterMatches: 'Keine Datensätze entsprechen dem Filter.',
    clearHistoryFilters: 'Filter zurücksetzen',
    noDatasetsYet: 'Noch keine Datensätze erstellt.',
    inspectAction: 'Details',
    hideDetailAction: 'Details ausblenden',
    manageImagesAction: 'Bilder',
    closeImagesAction: 'Bilder schließen',
    openDraftAction: 'Entwurf öffnen',
    discardAction: 'Verwerfen',
    cleanupAction: 'Entfernen',
    removeConfirmPrefix: 'Datensatz',
    removeConfirmSuffix: 'aus dieser Übung entfernen?',
    fullBriefSummary: 'Vollständiges Briefing',
    generatorLabel: 'Generator',
    sourceSpark: 'Spark',
    sourceLocal: 'Lokal',
    seedPrefix: 'Seed',
    batchMediaAria: 'Bilder veröffentlichter Einträge',
    batchMediaTitle: 'Bilder des veröffentlichten Datensatzes',
    batchMediaDesc: 'Ordnen Sie veröffentlichten Registereinträgen Bilder zu (privat gespeichert, kein KI-Upload).',
    draftMediaAria: 'Bilder im Entwurf',
    draftMediaTitle: 'Bilder vor Veröffentlichung',
    draftMediaDesc: 'Dateien werden privat in CYRIS gespeichert und bei Veröffentlichung automatisch verknüpft.',
    refreshAction: 'Aktualisieren',
    registryEditRequired: 'Zum Hochladen ist die Berechtigung zum Bearbeiten des Registers erforderlich.',
    draftMediaRightsRequired: 'Erforderlich sind Rechte für Szenarioverwaltung und Registerbearbeitung.',
    recordTypeLabel: 'Eintragstyp',
    loadingRecords: 'Einträge werden geladen…',
    noBatchRecords: 'Dieser Datensatz enthält keine Einträge des gewählten Typs.',
    noDraftRecords: 'Für diesen Typ liegen noch keine vorbereiteten Einträge vor.',
    openInRegistry: 'Im Register öffnen',
    imageAttached: 'Angehängt',
    noImage: 'Kein Bild',
    replaceImage: 'Ersetzen',
    uploadImage: 'Hochladen',
    chooseImage: 'Bild wählen',
    removeImage: 'Entfernen',
    removeImageConfirm: 'Bild dieses Eintrags entfernen?',
    imageSaved: 'Bild am Eintrag gespeichert.',
    draftImageSaved: 'Bild im Entwurf gespeichert; wird bei Veröffentlichung verknüpft.',
    imageRemoved: 'Bild entfernt.',
    draftImageRemoved: 'Bild aus dem Entwurf entfernt.',
    attachedCounter: 'Angehängt',
    attachedLimitNote: 'Max. 5 MB (JPEG, PNG, WebP, GIF).',
    recordNumberPrefix: 'Eintrag',
    invalidImageType: 'Nur JPEG-, PNG-, WebP- und GIF-Bilder werden unterstützt.',
    invalidImageSize: 'Das Bild darf höchstens 5 MB groß sein.',
    invalidDraftImage: 'Nur JPEG-, PNG-, WebP- oder GIF-Bilder bis 5 MB sind zulässig.',
    paginationAria: 'Seitennavigation',
    previousPage: 'Zurück',
    nextPage: 'Weiter',
    pageLabel: 'Seite',
    kinds: { persons: 'Personen', organisations: 'Organisationen', locations: 'Orte', vehicles: 'Fahrzeuge', devices: 'Geräte', weapons: 'Requisiten' },
    presets: { SMALL: 'Klein', STANDARD: 'Standard', LARGE: 'Groß', CUSTOM: 'Benutzerdefiniert' },
    batchStatus: { DRAFT: 'Entwurf', GENERATING: 'Erzeugung', COMPLETED: 'Veröffentlicht', FAILED: 'Fehler', CLEANED: 'Entfernt' },
    jobState: { QUEUED: 'Warteschlange', RUNNING: 'Läuft', PAUSED: 'Pausiert', FAILED: 'Fehler', INTERRUPTED: 'Unterbrochen', COMPLETED: 'Bereit' },
    phases: {
      BLUEPRINT: 'Szenarioentwurf', LOCATIONS: 'Orte', ENTITIES: 'Organisationen, Fahrzeuge & Geräte',
      PERSONS: 'Personen', WEAPONS: 'Requisiten', FINALIZING: 'Abschluss',
    },
    checkStatus: { PASS: 'OK', WARN: 'Hinweis', FAIL: 'Fehler' },
    generationErrors: {
      CAPACITY: 'Spark ausgelastet', TIMEOUT: 'Inferenz-Zeitlimit', TRUNCATED: 'Token-Limit erreicht',
      EMPTY_OUTPUT: 'Leere Antwort', INVALID_OUTPUT: 'Ungültiges Ausgabeformat', UNREACHABLE: 'Spark nicht erreichbar',
      AUTH_FAILED: 'Authentifizierung fehlgeschlagen', SPARK_UNAVAILABLE: 'Spark nicht verfügbar', LEASE_EXPIRED: 'Verarbeitung unterbrochen',
      ACCESS_REVOKED: 'Zugriff entzogen', CONTEXT_CHANGED: 'Kontext geändert', NO_PROGRESS: 'Kein Fortschritt',
      PROVIDER_ERROR: 'Anbieterfehler', GENERATION_FAILED: 'Erzeugung fehlgeschlagen',
    },
    errorHints: {
      CAPACITY: 'Der Auftrag wird nach kurzer Pause automatisch fortgesetzt.',
      TIMEOUT: 'Abgeschlossene Wellen sind gespeichert. Klicken Sie auf Fortsetzen (kleinere Seitengröße).',
      TRUNCATED: 'Gespeicherte Einträge bleiben erhalten. Klicken Sie auf Fortsetzen.',
      LEASE_EXPIRED: 'Der Serverlauf wurde unterbrochen. Fortschritt gespeichert; klicken Sie auf Fortsetzen.',
      ACCESS_REVOKED: 'Prüfen Sie Ihre Berechtigung zur Szenarioverwaltung.',
      CONTEXT_CHANGED: 'Die Übung wurde geändert oder geschlossen. Seite neu laden.',
      SPARK_UNAVAILABLE: 'Prüfen Sie DGX Spark in den Integrationen oder nutzen Sie den lokalen Generator.',
      UNREACHABLE: 'Prüfen Sie die Netzwerkverbindung zu Spark.',
      AUTH_FAILED: 'Prüfen Sie die Zugangsdaten der DGX-Spark-Integration.',
      INVALID_OUTPUT: 'Ungültiges JSON erhalten. Klicken Sie auf Fortsetzen, um die Welle zu wiederholen.',
    },
  },
  pl: {
    breadcrumbOperations: 'Operacje',
    breadcrumbScenarioData: 'Dane scenariusza',
    openRegistry: 'Otwórz rejestr',
    permissionDenied: 'Wymagane uprawnienie zarządzania scenariuszem',
    datasetHeading: 'Konfiguracja zestawu',
    generationModeAria: 'Tryb generowania danych',
    localTitle: 'Generator lokalny',
    localSubtitle: 'Deterministyczny, bez AI',
    sparkTitle: 'DGX Spark · AI',
    sparkSubtitle: 'Kontrolowane generowanie z opisu',
    sparkModeLabel: 'Tryb Spark',
    strategyFastOption: 'Szybki · 1 szkic AI + lokalne powiązania',
    strategyDetailedOption: 'Szczegółowy · adaptacyjne fale równoległe',
    strategyFastBadge: 'Szybki',
    strategyDetailedBadge: 'Szczegółowy',
    sparkGuide: 'Tryb szybki tworzy 1 szkic AI i od razu składa powiązany zestaw lokalnie; tryb szczegółowy generuje rekordy w adaptacyjnych falach równoległych. Obrazy można dodać bezpośrednio w szkicu.',
    useBlueprint: 'Pobierz z EXCON Architect',
    loadingBlueprint: 'Ładowanie…',
    blueprintConfirm: 'Zastąpić obecny opis tekstem z EXCON Architect?',
    blueprintCopiedPrefix: 'Wersja',
    blueprintEditableSuffix: 'do edycji',
    blueprintUnavailable: 'Plan ćwiczenia niedostępny.',
    blueprintMissing: 'Najpierw zapisz plan w EXCON Architect.',
    briefLabel: 'Opis scenariusza',
    briefPlaceholder: 'Np. Regionalna zajezdnia kolejowa podczas zmiany warty. Uwzględnij dyspozytorów, dostawców i sprzęt.',
    sizeLabel: 'Wielkość zestawu',
    customCountsOption: 'Własne liczby',
    seedAdvanced: 'Ziarno / Seed (zaawansowane)',
    seedLabel: 'Seed',
    newSeed: 'Nowy seed',
    countsInvalid: 'Sprawdź liczbę rekordów (od 1 do 12 000 łącznie).',
    seedInvalid: 'Seed musi być 32-bitową liczbą całkowitą.',
    plannedRequestsLabel: 'Planowane zapytania AI',
    plannedWavesUnit: 'etapów',
    notAnEta: 'To nie jest estymacja czasu.',
    previewAction: 'Pokaż podgląd',
    prepareSparkAction: 'Przygotuj ze Spark',
    activeJobsSummary: 'Aktywne generowanie na serwerze',
    activeJobsHelp: 'Zadania działają na serwerze niezależnie od karty przeglądarki.',
    openActiveDraft: 'Otwórz',
    workbenchAria: 'Widok roboczy partii',
    tabPreview: 'Podgląd',
    tabPreflight: 'Kontrola jakości',
    tabDraftImages: 'Obrazy szkicu',
    creatingDraft: 'Tworzenie szkicu…',
    waitingDraft: 'Oczekiwanie na utworzenie szkicu',
    progressAria: 'Postęp generowania',
    fastProgressNote: 'Tryb szybki: 1 szkic AI + lokalne złożenie',
    detailedProgressNote: 'Tryb szczegółowy: adaptacyjne fale z zapisem postępu',
    elapsedAttempt: 'Czas żądania',
    submittingJob: 'Wysyłanie zadania',
    progressStale: 'Nie udało się odświeżyć postępu. Wyświetlane są ostatnie znane wartości. Ponowna próba nastąpi automatycznie.',
    lastJobUpdate: 'Ostatnia zapisana aktualizacja zadania',
    fastZeroNormal: 'W trybie szybkim licznik aktualizuje się po zapisaniu całego zestawu.',
    emptyPreview: 'Skonfiguruj zestaw po lewej lub otwórz istniejący szkic z historii poniżej.',
    bornLabel: 'Ur.',
    recordsUnit: 'rekordów',
    linksUnit: 'powiązań',
    imagesUnit: 'obrazów',
    attemptsLabel: 'Próba',
    updatedLabel: 'Aktualizacja',
    phaseLabel: 'Faza',
    lastProgressLabel: 'Ostatni postęp',
    etaLabel: 'Szacowany pozostały czas',
    metricsDetailsSummary: 'Metryki techniczne przebiegu',
    measuredWork: 'Zmierzony czas (suma operacji)',
    generationWaves: 'Fale',
    generationCalls: 'Wywołania modelu',
    generationRetries: 'Ponowienia',
    generationQueue: 'Kolejka',
    generationAdmission: 'Oczekiwanie na model',
    generationInference: 'Inferencja',
    generationProcessing: 'Walidacja i zapis',
    pauseRequestedNote: 'wstrzymanie po bieżącej fali',
    pauseAction: 'Wstrzymaj',
    resumeAction: 'Wznów',
    publishAction: 'Opublikuj w rejestrze',
    publishConfirm: 'Dodać ten zestaw do rejestru ćwiczenia?',
    publishedNoticeSuffix: 'dodano do rejestru. Obrazy rekordów można zarządzać w historii.',
    jobSavedNotice: 'Zadanie zapisane na serwerze. Postęp odświeża się automatycznie.',
    working: 'Przetwarzanie…',
    requestFailed: 'Operacja nie powiodła się',
    sparkUnavailable: 'Spark niedostępny',
    draftUnavailable: 'Szkic niedostępny',
    queueFailed: 'Nie udało się zakolejkować zadania.',
    previewFailed: 'Nie udało się utworzyć podglądu',
    generationFailed: 'Generowanie nie powiodło się',
    pauseFailed: 'Nie udało się wstrzymać',
    removalFailed: 'Usuwanie nie powiodło się',
    preflightTitle: 'Kontrola jakości przed publikacją',
    preflightDescription: 'Sprawdza kompletność, duplikaty i powiązania. Wynik ma charakter orientacyjny i nie gwarantuje poprawności faktów AI.',
    runPreflight: 'Uruchom kontrolę',
    checkingPreflight: 'Sprawdzanie…',
    preflightFailed: 'Kontrola jakości nie powiodła się',
    advisoryScore: 'Wynik orientacyjny',
    structurallyReady: 'Gotowe strukturalnie',
    resolveFailures: 'Usuń błędy strukturalne przed publikacją',
    historyHeading: 'Historia partii',
    findDataset: 'Szukaj',
    findPlaceholder: 'Kod partii, opis, seed…',
    statusFilterLabel: 'Status',
    allStatuses: 'Wszystkie statusy',
    refreshHistory: 'Odśwież',
    loadingHistory: 'Ładowanie historii…',
    historyUnavailable: 'Historia niedostępna',
    historyStale: 'Nie udało się odświeżyć historii. Ostatnie wczytane dane z:',
    noFilterMatches: 'Brak partii spełniających filtr.',
    clearHistoryFilters: 'Wyczyść filtry',
    noDatasetsYet: 'Nie wygenerowano jeszcze żadnych partii.',
    inspectAction: 'Szczegóły',
    hideDetailAction: 'Ukryj szczegóły',
    manageImagesAction: 'Obrazy',
    closeImagesAction: 'Zamknij obrazy',
    openDraftAction: 'Otwórz szkic',
    discardAction: 'Odrzuć',
    cleanupAction: 'Usuń',
    removeConfirmPrefix: 'Usunąć partię',
    removeConfirmSuffix: 'z tego ćwiczenia?',
    fullBriefSummary: 'Pełny opis generowania',
    generatorLabel: 'generator',
    sourceSpark: 'Spark',
    sourceLocal: 'Lokalny',
    seedPrefix: 'seed',
    batchMediaAria: 'Obrazy opublikowanych rekordów',
    batchMediaTitle: 'Obrazy opublikowanej partii',
    batchMediaDesc: 'Przypisz obrazy do opublikowanych rekordów rejestru (przechowywane prywatnie, nie trafiają do AI).',
    draftMediaAria: 'Obrazy w szkicu',
    draftMediaTitle: 'Obrazy przed publikacją',
    draftMediaDesc: 'Pliki są zapisywane prywatnie w CYRIS i automatycznie wiązane z rekordami przy publikacji.',
    refreshAction: 'Odśwież',
    registryEditRequired: 'Do przesyłania obrazów wymagane jest uprawnienie edycji rejestru.',
    draftMediaRightsRequired: 'Wymagane są uprawnienia zarządzania scenariuszem i edycji rejestru.',
    recordTypeLabel: 'Typ rekordu',
    loadingRecords: 'Ładowanie rekordów…',
    noBatchRecords: 'Ta partia nie zawiera rekordów wybranego typu.',
    noDraftRecords: 'Brak przygotowanych rekordów tego typu w szkicu.',
    openInRegistry: 'Otwórz w rejestrze',
    imageAttached: 'Załączono',
    noImage: 'Brak obrazu',
    replaceImage: 'Zamień',
    uploadImage: 'Prześlij',
    chooseImage: 'Wybierz obraz',
    removeImage: 'Usuń',
    removeImageConfirm: 'Usunąć obraz tego rekordu?',
    imageSaved: 'Obraz zapisany przy rekordzie.',
    draftImageSaved: 'Obraz zapisany w szkicu; zostanie powiązany przy publikacji.',
    imageRemoved: 'Obraz usunięty.',
    draftImageRemoved: 'Obraz usunięty ze szkicu.',
    attachedCounter: 'Załączono',
    attachedLimitNote: 'Maks. 5 MB (JPEG, PNG, WebP, GIF).',
    recordNumberPrefix: 'Rekord',
    invalidImageType: 'Obsługiwane są wyłącznie obrazy JPEG, PNG, WebP i GIF.',
    invalidImageSize: 'Obraz może mieć maksymalnie 5 MB.',
    invalidDraftImage: 'Obsługiwane są obrazy JPEG, PNG, WebP lub GIF do 5 MB.',
    paginationAria: 'Stronicowanie rekordów',
    previousPage: 'Poprzednia',
    nextPage: 'Następna',
    pageLabel: 'Strona',
    kinds: { persons: 'Osoby', organisations: 'Organizacje', locations: 'Lokalizacje', vehicles: 'Pojazdy', devices: 'Urządzenia', weapons: 'Rekwizyty' },
    presets: { SMALL: 'Mały', STANDARD: 'Standardowy', LARGE: 'Duży', CUSTOM: 'Własny' },
    batchStatus: { DRAFT: 'Szkic', GENERATING: 'Generowanie', COMPLETED: 'Opublikowano', FAILED: 'Błąd', CLEANED: 'Usunięto' },
    jobState: { QUEUED: 'W kolejce', RUNNING: 'W trakcie', PAUSED: 'Wstrzymano', FAILED: 'Błąd', INTERRUPTED: 'Przerwano', COMPLETED: 'Gotowe' },
    phases: {
      BLUEPRINT: 'Szkic scenariusza', LOCATIONS: 'Lokalizacje', ENTITIES: 'Organizacje, pojazdy i urządzenia',
      PERSONS: 'Osoby', WEAPONS: 'Rekwizyty', FINALIZING: 'Finalizacja',
    },
    checkStatus: { PASS: 'OK', WARN: 'Ostrzeżenie', FAIL: 'Błąd' },
    generationErrors: {
      CAPACITY: 'Spark jest obciążony', TIMEOUT: 'Przekroczono limit czasu inferencji', TRUNCATED: 'Przekroczono limit tokenów',
      EMPTY_OUTPUT: 'Pusta odpowiedź', INVALID_OUTPUT: 'Nieprawidłowy format odpowiedzi', UNREACHABLE: 'Spark nieosiągalny',
      AUTH_FAILED: 'Błąd uwierzytelniania', SPARK_UNAVAILABLE: 'Spark niedostępny', LEASE_EXPIRED: 'Przetwarzanie przerwane',
      ACCESS_REVOKED: 'Odebrano uprawnienia', CONTEXT_CHANGED: 'Zmieniono kontekst', NO_PROGRESS: 'Brak postępu',
      PROVIDER_ERROR: 'Błąd dostawcy', GENERATION_FAILED: 'Generowanie nie powiodło się',
    },
    errorHints: {
      CAPACITY: 'Zadanie zostanie automatycznie ponowione po krótkiej przerwie.',
      TIMEOUT: 'Ukończone fale są zapisane. Kliknij Wznów, aby spróbować z mniejszym rozmiarem strony.',
      TRUNCATED: 'Zapisane rekordy są bezpieczne. Kliknij Wznów.',
      LEASE_EXPIRED: 'Przebieg na serwerze został przerwany. Postęp jest zachowany; kliknij Wznów.',
      ACCESS_REVOKED: 'Sprawdź uprawnienia zarządzania scenariuszem na swoim koncie.',
      CONTEXT_CHANGED: 'Ćwiczenie zostało zmienione lub zamknięte. Odśwież stronę.',
      SPARK_UNAVAILABLE: 'Sprawdź dostępność DGX Spark w integracjach lub użyj generatora lokalnego.',
      UNREACHABLE: 'Sprawdź połączenie sieciowe ze Sparkiem.',
      AUTH_FAILED: 'Sprawdź dane uwierzytelniające integracji DGX Spark.',
      INVALID_OUTPUT: 'Model zwrócił nieprawidłowy JSON. Kliknij Wznów, aby ponowić falę.',
    },
  },
};

export function getScenarioCopy(locale: string | undefined): CopyTable {
  return COPY[resolveLocale(locale)];
}

/**
 * Mirrors the AG-AI01 (#140) dependency-stage wave batching sizes:
 * locations/organisations: 24, vehicles/devices/weapons: 25, persons: 20.
 * Strictly deterministic planned request count without retries — never an ETA.
 */
const WAVE_CAPS: Record<KindKey, number> = {
  locations: 24,
  organisations: 24,
  vehicles: 25,
  devices: 25,
  persons: 20,
  weapons: 25,
};

const DEPENDENCY_STAGES: readonly (readonly KindKey[])[] = [
  ['locations'],
  ['organisations', 'vehicles', 'devices'],
  ['persons'],
  ['weapons'],
];

export function plannedWaveSummary(
  counts: ScenarioDataCounts,
  strategy: 'FAST' | 'DETAILED',
): { calls: number; stages: number } {
  const keys = Object.keys(WAVE_CAPS) as KindKey[];
  const values = keys.map((k) => counts[k]);
  if (values.some((n) => !Number.isSafeInteger(n) || n < 0) || !values.some((n) => n > 0)) {
    return { calls: 0, stages: 0 };
  }
  if (strategy === 'FAST') return { calls: 1, stages: 1 };
  const calls = keys.reduce((sum, k) => sum + (counts[k] > 0 ? Math.ceil(counts[k] / WAVE_CAPS[k]) : 0), 0);
  const stages = DEPENDENCY_STAGES.filter((stage) => stage.some((k) => counts[k] > 0)).length;
  return { calls, stages };
}
