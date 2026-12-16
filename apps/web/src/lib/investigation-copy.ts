export type InvestigationLocale = 'cs' | 'en' | 'de' | 'pl';

export function resolveInvestigationLocale(locale?: string | null): InvestigationLocale {
  if (locale === 'cs' || locale === 'en' || locale === 'de' || locale === 'pl') return locale;
  return 'en';
}

export const ENTITY_TYPE_COLORS: Record<string, string> = {
  person: '#0284c7',
  organisation: '#6366f1',
  organization: '#6366f1',
  vehicle: '#d97706',
  device: '#65a30d',
  location: '#059669',
  weapon: '#dc2626',
  licence: '#0891b2',
  incident: '#e11d48',
  case: '#ea580c',
  evidence: '#0d9488',
  lab_analysis: '#9333ea',
  forensic_analysis: '#7c3aed',
  medical_encounter: '#0ea5e9',
  court_case: '#b45309',
  document: '#475569',
  task: '#2563eb',
  technical_indicator: '#0f766e',
  resource: '#64748b',
};

export function normalizeEntityType(type?: string | null): string {
  if (!type) return 'resource';
  const cleaned = type.toLowerCase().trim().replace(/[\s-]+/g, '_').replace(/^registry_/, '');
  if (cleaned === 'organization') return 'organisation';
  if (cleaned === 'persons') return 'person';
  if (cleaned === 'organisations' || cleaned === 'organizations') return 'organisation';
  if (cleaned === 'vehicles') return 'vehicle';
  if (cleaned === 'devices') return 'device';
  if (cleaned === 'locations') return 'location';
  if (cleaned === 'weapons') return 'weapon';
  if (cleaned === 'licences' || cleaned === 'licenses' || cleaned === 'license') return 'licence';
  if (cleaned === 'cases') return 'case';
  if (cleaned === 'incidents') return 'incident';
  if (cleaned === 'operational_task' || cleaned === 'tasks') return 'task';
  if (cleaned === 'documents') return 'document';
  return cleaned || 'resource';
}

const ENTITY_LABELS: Record<InvestigationLocale, Record<string, string>> = {
  cs: {
    person: 'Osoba',
    organisation: 'Organizace',
    vehicle: 'Vozidlo',
    device: 'Zařízení',
    location: 'Místo',
    weapon: 'Zbraň',
    licence: 'Oprávnění',
    incident: 'Incident',
    case: 'Případ',
    evidence: 'Důkaz',
    lab_analysis: 'Laboratorní rozbor',
    forensic_analysis: 'Forenzní analýza',
    medical_encounter: 'Zdravotnický záznam',
    court_case: 'Soudní řízení',
    document: 'Dokument',
    task: 'Úkol',
    technical_indicator: 'Technický indikátor',
    resource: 'Záznam',
  },
  en: {
    person: 'Person',
    organisation: 'Organisation',
    vehicle: 'Vehicle',
    device: 'Device',
    location: 'Location',
    weapon: 'Weapon',
    licence: 'Licence',
    incident: 'Incident',
    case: 'Case',
    evidence: 'Evidence',
    lab_analysis: 'Lab analysis',
    forensic_analysis: 'Forensic analysis',
    medical_encounter: 'Medical record',
    court_case: 'Court case',
    document: 'Document',
    task: 'Task',
    technical_indicator: 'Technical indicator',
    resource: 'Record',
  },
  de: {
    person: 'Person',
    organisation: 'Organisation',
    vehicle: 'Fahrzeug',
    device: 'Gerät',
    location: 'Ort',
    weapon: 'Waffe',
    licence: 'Lizenz',
    incident: 'Vorfall',
    case: 'Fall',
    evidence: 'Beweismittel',
    lab_analysis: 'Laboranalyse',
    forensic_analysis: 'Forensische Analyse',
    medical_encounter: 'Medizinischer Fall',
    court_case: 'Gerichtsverfahren',
    document: 'Dokument',
    task: 'Aufgabe',
    technical_indicator: 'Technischer Indikator',
    resource: 'Datensatz',
  },
  pl: {
    person: 'Osoba',
    organisation: 'Organizacja',
    vehicle: 'Pojazd',
    device: 'Urządzenie',
    location: 'Lokalizacja',
    weapon: 'Broń',
    licence: 'Uprawnienie',
    incident: 'Incydent',
    case: 'Sprawa',
    evidence: 'Dowód',
    lab_analysis: 'Analiza laboratoryjna',
    forensic_analysis: 'Analiza kryminalistyczna',
    medical_encounter: 'Karta medyczna',
    court_case: 'Sprawa sądowa',
    document: 'Dokument',
    task: 'Zadanie',
    technical_indicator: 'Wskaźnik techniczny',
    resource: 'Rekord',
  },
};

const RELATION_LABELS: Record<InvestigationLocale, Record<string, string>> = {
  cs: {
    RELATED_TO: 'Souvisí s',
    ATTACHED_TO: 'Připojeno k',
    INVESTIGATES: 'Vyšetřuje',
    AFFECTS: 'Ovlivňuje',
    USED_IN: 'Použito v',
    EXTRACTED_FROM: 'Získáno z',
    FOUND_AT: 'Nalezeno na',
    BELONGS_TO: 'Patří k',
    TARGETS: 'Cílí na',
    ORIGINATED_FROM: 'Pochází z',
    EMPLOYED_BY: 'Zaměstnán u',
    OWNS: 'Vlastní',
    LOCATED_AT: 'Nachází se na',
    COMMUNICATED_WITH: 'Komunikoval s',
    ASSOCIATED_WITH: 'Spojen s',
    SUSPECT_IN: 'Podezřelý v',
    WITNESS_TO: 'Svědek v',
    VICTIM_OF: 'Poškozený v',
    LINKED_TO: 'Propojen s',
    ASSIGNED_TO: 'Přiřazen k',
    CONTAINS: 'Obsahuje',
    REFERENCES: 'Odkazuje na',
    ISSUED_BY: 'Vydáno',
    HELD_BY: 'Držitel',
    AUTHORIZES: 'Opravňuje',
    LICENSED_FOR: 'Povoleno pro',
    SUPPORTED_BY: 'Doloženo',
  },
  en: {
    RELATED_TO: 'Related to',
    ATTACHED_TO: 'Attached to',
    INVESTIGATES: 'Investigates',
    AFFECTS: 'Affects',
    USED_IN: 'Used in',
    EXTRACTED_FROM: 'Extracted from',
    FOUND_AT: 'Found at',
    BELONGS_TO: 'Belongs to',
    TARGETS: 'Targets',
    ORIGINATED_FROM: 'Originated from',
    EMPLOYED_BY: 'Employed by',
    OWNS: 'Owns',
    LOCATED_AT: 'Located at',
    COMMUNICATED_WITH: 'Communicated with',
    ASSOCIATED_WITH: 'Associated with',
    SUSPECT_IN: 'Suspect in',
    WITNESS_TO: 'Witness to',
    VICTIM_OF: 'Victim of',
    LINKED_TO: 'Linked to',
    ASSIGNED_TO: 'Assigned to',
    CONTAINS: 'Contains',
    REFERENCES: 'References',
    ISSUED_BY: 'Issued by',
    HELD_BY: 'Held by',
    AUTHORIZES: 'Authorizes',
    LICENSED_FOR: 'Licensed for',
    SUPPORTED_BY: 'Supported by',
  },
  de: {
    RELATED_TO: 'Verbunden mit',
    ATTACHED_TO: 'Angehängt an',
    INVESTIGATES: 'Untersucht',
    AFFECTS: 'Betrifft',
    USED_IN: 'Verwendet in',
    EXTRACTED_FROM: 'Extrahiert aus',
    FOUND_AT: 'Gefunden bei',
    BELONGS_TO: 'Gehört zu',
    TARGETS: 'Zielt auf',
    ORIGINATED_FROM: 'Stammt aus',
    EMPLOYED_BY: 'Beschäftigt bei',
    OWNS: 'Besitzt',
    LOCATED_AT: 'Befindet sich in',
    COMMUNICATED_WITH: 'Kommunizierte mit',
    ASSOCIATED_WITH: 'Assoziiert mit',
    SUSPECT_IN: 'Verdächtig in',
    WITNESS_TO: 'Zeuge in',
    VICTIM_OF: 'Geschädigter in',
    LINKED_TO: 'Verknüpft mit',
    ASSIGNED_TO: 'Zugewiesen an',
    CONTAINS: 'Enthält',
    REFERENCES: 'Verweist auf',
    ISSUED_BY: 'Ausgestellt von',
    HELD_BY: 'Inhaber',
    AUTHORIZES: 'Berechtigt',
    LICENSED_FOR: 'Zugelassen für',
    SUPPORTED_BY: 'Gestützt durch',
  },
  pl: {
    RELATED_TO: 'Powiązany z',
    ATTACHED_TO: 'Dołączono do',
    INVESTIGATES: 'Bada',
    AFFECTS: 'Dotyczy',
    USED_IN: 'Użyto w',
    EXTRACTED_FROM: 'Pozyskano z',
    FOUND_AT: 'Znaleziono w',
    BELONGS_TO: 'Należy do',
    TARGETS: 'Jest skierowane na',
    ORIGINATED_FROM: 'Pochodzi z',
    EMPLOYED_BY: 'Zatrudniony w',
    OWNS: 'Posiada',
    LOCATED_AT: 'Zlokalizowany w',
    COMMUNICATED_WITH: 'Komunikował się z',
    ASSOCIATED_WITH: 'Skojarzony z',
    SUSPECT_IN: 'Podejrzany w',
    WITNESS_TO: 'Świadek w',
    VICTIM_OF: 'Poszkodowany w',
    LINKED_TO: 'Połączony z',
    ASSIGNED_TO: 'Przypisany do',
    CONTAINS: 'Zawiera',
    REFERENCES: 'Odwołuje się do',
    ISSUED_BY: 'Wydany przez',
    HELD_BY: 'Posiadacz',
    AUTHORIZES: 'Uprawnia',
    LICENSED_FOR: 'Licencja na',
    SUPPORTED_BY: 'Poparte przez',
  },
};

export function entityTypeLabel(locale: string | undefined, rawType?: string | null): string {
  const loc = resolveInvestigationLocale(locale);
  const norm = normalizeEntityType(rawType);
  return ENTITY_LABELS[loc][norm] ?? norm.replace(/_/g, ' ');
}

export function relationshipTypeLabel(locale: string | undefined, rawType?: string | null): string {
  const loc = resolveInvestigationLocale(locale);
  const key = (rawType || 'RELATED_TO').toUpperCase().trim();
  const known = RELATION_LABELS[loc][key];
  if (known) return known;
  return key.toLowerCase().replace(/_/g, ' ');
}

export interface RelationshipsCopy {
  breadcrumbSection: string;
  breadcrumbPage: string;
  title: string;
  subtitle: string;
  refresh: string;
  newLink: string;
  closeComposer: string;
  searchLabel: string;
  searchPlaceholder: string;
  relationFilter: string;
  allRelations: string;
  entityFilter: string;
  allEntities: string;
  clusterFilter: string;
  allClusters: string;
  multiNodeClusters: string;
  isolatedLinks: string;
  clusterOption: (index: number, hubTitle: string, nodeCount: number, edgeCount: number) => string;
  viewAria: string;
  graphView: string;
  listView: string;
  visibleLinks: string;
  connectedRecords: string;
  clustersCount: string;
  isolatedCount: string;
  clearFilters: string;
  focusLabel: string;
  depthLabel: string;
  directLinks: string;
  twoHops: string;
  wholeNetwork: string;
  largeNetworkNotice: string;
  loading: string;
  caseLinksUnavailable: string;
  emptyTitle: string;
  emptyFiltered: string;
  emptyNone: string;
  sourceCol: string;
  relationCol: string;
  targetCol: string;
  actionsCol: string;
  openRecord: string;
  linkFromSelected: string;
  inspect: string;
  exploreConnections: string;
  paginationAria: string;
  previous: string;
  next: string;
  inspectorTitle: string;
  inspectorEmptyTitle: string;
  inspectorEmptyHint: string;
  keyHubsTitle: string;
  isolatedPairsTitle: string;
  outgoingLinks: string;
  incomingLinks: string;
  noLinksInDirection: string;
  linksBadge: (n: number) => string;
  closeInspector: string;
  noLinkedPage: string;
  composerHeading: string;
  composerHint: string;
  sourceRecord: string;
  targetRecord: string;
  searchMinChars: string;
  searching: string;
  noMatches: string;
  change: string;
  sameRecordError: string;
  cancel: string;
  creating: string;
  createLink: string;
  createdSuccess: string;
  fitView: string;
  zoomIn: string;
  zoomOut: string;
  resetView: string;
  edgeLabels: string;
  entitiesLegend: string;
  highlightNeighbors: string;
  removeRelation: string;
  confirmRemove: string;
  removing: string;
  removeFailed: string;
}

const RELATIONSHIPS_COPY: Record<InvestigationLocale, RelationshipsCopy> = {
  cs: {
    breadcrumbSection: 'Vyšetřování',
    breadcrumbPage: 'Vztahy a souvislosti',
    title: 'Síť souvislostí',
    subtitle: 'Prozkoumávejte vazby mezi osobami, organizacemi, případy, incidenty a důkazy.',
    refresh: 'Obnovit',
    newLink: 'Nová vazba',
    closeComposer: 'Zavřít formulář',
    searchLabel: 'Hledat v síti',
    searchPlaceholder: 'Osoba, organizace, případ, identifikátor…',
    relationFilter: 'Typ vazby',
    allRelations: 'Všechny typy vazeb',
    entityFilter: 'Typ subjektu',
    allEntities: 'Všechny subjekty',
    clusterFilter: 'Skupina / komponenta',
    allClusters: 'Celá síť (všechny skupiny)',
    multiNodeClusters: 'Větší skupiny (3+ záznamů)',
    isolatedLinks: 'Izolované dvojice',
    clusterOption: (idx, hub, nodes, edges) => `Skupina ${idx}: ${hub} (${nodes} zázn., ${edges} vaz.)`,
    viewAria: 'Režim zobrazení',
    graphView: 'Graf',
    listView: 'Tabulka vazeb',
    visibleLinks: 'Vazby',
    connectedRecords: 'Záznamy',
    clustersCount: 'Skupiny',
    isolatedCount: 'Izolované',
    clearFilters: 'Vymazat filtry',
    focusLabel: 'Zaměřený subjekt',
    depthLabel: 'Okruh',
    directLinks: 'Přímé vazby (1 krok)',
    twoHops: 'Rozšířené okolí (2 kroky)',
    wholeNetwork: 'Celá síť',
    largeNetworkNotice: 'Síť přesahuje čitelný limit grafu. Zobrazuji kompletní stránkovanou tabulku — vyberte skupinu, zúžte filtry nebo zaměřte konkrétní záznam.',
    loading: 'Načítám síť souvislostí…',
    caseLinksUnavailable: 'Vazby případu teď nejsou dostupné.',
    emptyTitle: 'Žádné odpovídající vazby',
    emptyFiltered: 'Upravte vyhledávání, výběr skupiny nebo vymažte aktivní filtry.',
    emptyNone: 'Zatím nebyly zaznamenány žádné propojené záznamy.',
    sourceCol: 'Zdroj',
    relationCol: 'Vazba',
    targetCol: 'Cíl',
    actionsCol: 'Akce',
    openRecord: 'Otevřít záznam',
    linkFromSelected: 'Propojit z vybraného',
    inspect: 'Detail',
    exploreConnections: 'Zaměřit okolí',
    paginationAria: 'Stránkování tabulky vazeb',
    previous: 'Předchozí',
    next: 'Další',
    inspectorTitle: 'Detail subjektu',
    inspectorEmptyTitle: 'Vyberte uzel v grafu nebo tabulce',
    inspectorEmptyHint: 'Kliknutím zobrazíte všechny vazby a rychlé akce bez opuštění aktuálního pohledu.',
    keyHubsTitle: 'Klíčové uzly sítě',
    isolatedPairsTitle: 'Izolované dvojice',
    outgoingLinks: 'Odchozí vazby',
    incomingLinks: 'Příchozí vazby',
    noLinksInDirection: 'Žádné vazby v tomto směru',
    linksBadge: (n) => `${n} vaz.`,
    closeInspector: 'Zavřít detail',
    noLinkedPage: 'Pro tento typ záznamu není k dispozici samostatná karta.',
    composerHeading: 'Propojení záznamů',
    composerHint: 'Vytvořte vazbu mezi dvěma oprávněnými záznamy.',
    sourceRecord: 'Zdrojový záznam',
    targetRecord: 'Cílový záznam',
    searchMinChars: 'Zadejte alespoň 2 znaky…',
    searching: 'Hledám…',
    noMatches: 'Žádné odpovídající záznamy',
    change: 'Změnit',
    sameRecordError: 'Záznam nelze propojit se sebou samým.',
    cancel: 'Zrušit',
    creating: 'Vytvářím…',
    createLink: 'Vytvořit vazbu',
    createdSuccess: 'Vazba byla vytvořena.',
    fitView: 'Přizpůsobit oknu',
    zoomIn: 'Přiblížit',
    zoomOut: 'Oddálit',
    resetView: 'Resetovat pohled',
    edgeLabels: 'Popisky vazeb',
    entitiesLegend: 'Subjekty',
    highlightNeighbors: 'Zvýraznit okolí',
    removeRelation: 'Odebrat vazbu',
    confirmRemove: 'Potvrdit odebrání',
    removing: 'Odebírám…',
    removeFailed: 'Vazbu se nepodařilo odebrat.',
  },
  en: {
    breadcrumbSection: 'Investigation',
    breadcrumbPage: 'Relationships',
    title: 'Relationship network',
    subtitle: 'Explore links between people, organisations, cases, incidents and evidence.',
    refresh: 'Refresh',
    newLink: 'New relationship',
    closeComposer: 'Close form',
    searchLabel: 'Find in network',
    searchPlaceholder: 'Person, organisation, case, identifier…',
    relationFilter: 'Relationship type',
    allRelations: 'All relationship types',
    entityFilter: 'Entity type',
    allEntities: 'All entity types',
    clusterFilter: 'Cluster / component',
    allClusters: 'Whole network (all clusters)',
    multiNodeClusters: 'Multi-node clusters (3+ records)',
    isolatedLinks: 'Isolated pairs',
    clusterOption: (idx, hub, nodes, edges) => `Cluster ${idx}: ${hub} (${nodes} rec., ${edges} links)`,
    viewAria: 'View mode',
    graphView: 'Graph',
    listView: 'Link table',
    visibleLinks: 'Links',
    connectedRecords: 'Records',
    clustersCount: 'Clusters',
    isolatedCount: 'Isolated',
    clearFilters: 'Clear filters',
    focusLabel: 'Focused subject',
    depthLabel: 'Depth',
    directLinks: 'Direct links (1 hop)',
    twoHops: 'Extended neighborhood (2 hops)',
    wholeNetwork: 'Whole network',
    largeNetworkNotice: 'Network exceeds readable graph limits. Showing the complete paginated table — select a cluster, narrow filters, or focus a specific record.',
    loading: 'Loading relationship network…',
    caseLinksUnavailable: 'Case relationships are not available right now.',
    emptyTitle: 'No matching relationships',
    emptyFiltered: 'Adjust your search, cluster selection, or clear active filters.',
    emptyNone: 'No linked records have been created yet.',
    sourceCol: 'Source',
    relationCol: 'Relationship',
    targetCol: 'Target',
    actionsCol: 'Actions',
    openRecord: 'Open record',
    linkFromSelected: 'Link from selected',
    inspect: 'Inspect',
    exploreConnections: 'Focus neighborhood',
    paginationAria: 'Relationship table pagination',
    previous: 'Previous',
    next: 'Next',
    inspectorTitle: 'Subject detail',
    inspectorEmptyTitle: 'Select a node in the graph or table',
    inspectorEmptyHint: 'Click any subject to review all linked records and actions without leaving the graph.',
    keyHubsTitle: 'Key network hubs',
    isolatedPairsTitle: 'Isolated pairs',
    outgoingLinks: 'Outgoing links',
    incomingLinks: 'Incoming links',
    noLinksInDirection: 'No links in this direction',
    linksBadge: (n) => `${n} links`,
    closeInspector: 'Close detail',
    noLinkedPage: 'No dedicated detail page for this record type.',
    composerHeading: 'Connect records',
    composerHint: 'Create a relationship between two authorized records.',
    sourceRecord: 'Source record',
    targetRecord: 'Target record',
    searchMinChars: 'Enter at least 2 characters…',
    searching: 'Searching…',
    noMatches: 'No matching records',
    change: 'Change',
    sameRecordError: 'A record cannot be linked to itself.',
    cancel: 'Cancel',
    creating: 'Creating…',
    createLink: 'Create relationship',
    createdSuccess: 'Relationship created.',
    fitView: 'Fit to view',
    zoomIn: 'Zoom in',
    zoomOut: 'Zoom out',
    resetView: 'Reset view',
    edgeLabels: 'Edge labels',
    entitiesLegend: 'Entities',
    highlightNeighbors: 'Highlight neighbors',
    removeRelation: 'Remove',
    confirmRemove: 'Confirm remove',
    removing: 'Removing…',
    removeFailed: 'Unable to remove relationship.',
  },
  de: {
    breadcrumbSection: 'Ermittlung',
    breadcrumbPage: 'Beziehungen',
    title: 'Beziehungsnetzwerk',
    subtitle: 'Verbindungen zwischen Personen, Organisationen, Fällen, Vorfällen und Beweismitteln analysieren.',
    refresh: 'Aktualisieren',
    newLink: 'Neue Verbindung',
    closeComposer: 'Formular schließen',
    searchLabel: 'Im Netzwerk suchen',
    searchPlaceholder: 'Person, Organisation, Fall, Kennung…',
    relationFilter: 'Verbindungstyp',
    allRelations: 'Alle Verbindungstypen',
    entityFilter: 'Objekttyp',
    allEntities: 'Alle Objekttypen',
    clusterFilter: 'Gruppe / Komponente',
    allClusters: 'Gesamtes Netzwerk',
    multiNodeClusters: 'Mehrknoten-Gruppen (3+ Einträge)',
    isolatedLinks: 'Isolierte Paare',
    clusterOption: (idx, hub, nodes, edges) => `Gruppe ${idx}: ${hub} (${nodes} Eintr., ${edges} Verb.)`,
    viewAria: 'Ansichtsmodus',
    graphView: 'Graph',
    listView: 'Verbindungstabelle',
    visibleLinks: 'Verbindungen',
    connectedRecords: 'Datensätze',
    clustersCount: 'Gruppen',
    isolatedCount: 'Isoliert',
    clearFilters: 'Filter zurücksetzen',
    focusLabel: 'Fokussiertes Objekt',
    depthLabel: 'Tiefe',
    directLinks: 'Direkte Verbindungen (1 Schritt)',
    twoHops: 'Erweitertes Umfeld (2 Schritte)',
    wholeNetwork: 'Gesamtes Netzwerk',
    largeNetworkNotice: 'Das Netzwerk überschreitet die übersichtliche Graph-Größe. Es wird die vollständige paginierte Tabelle angezeigt — wählen Sie eine Gruppe oder fokussieren Sie einen Datensatz.',
    loading: 'Beziehungsnetzwerk wird geladen…',
    caseLinksUnavailable: 'Die Fallbeziehungen sind derzeit nicht verfügbar.',
    emptyTitle: 'Keine passenden Verbindungen',
    emptyFiltered: 'Passen Sie Suche oder Gruppenauswahl an oder setzen Sie Filter zurück.',
    emptyNone: 'Bisher wurden keine verknüpften Datensätze angelegt.',
    sourceCol: 'Quelle',
    relationCol: 'Beziehung',
    targetCol: 'Ziel',
    actionsCol: 'Aktionen',
    openRecord: 'Datensatz öffnen',
    linkFromSelected: 'Von Auswahl verknüpfen',
    inspect: 'Details',
    exploreConnections: 'Umfeld fokussieren',
    paginationAria: 'Seitennavigation der Tabelle',
    previous: 'Zurück',
    next: 'Weiter',
    inspectorTitle: 'Objektdetails',
    inspectorEmptyTitle: 'Knoten im Graph oder in der Tabelle wählen',
    inspectorEmptyHint: 'Klicken Sie auf ein Objekt, um alle verknüpften Datensätze im Kontext zu prüfen.',
    keyHubsTitle: 'Zentrale Knoten',
    isolatedPairsTitle: 'Isolierte Paare',
    outgoingLinks: 'Ausgehende Verbindungen',
    incomingLinks: 'Eingehende Verbindungen',
    noLinksInDirection: 'Keine Verbindungen in dieser Richtung',
    linksBadge: (n) => `${n} Verb.`,
    closeInspector: 'Details schließen',
    noLinkedPage: 'Für diesen Datensatztyp gibt es keine Detailseite.',
    composerHeading: 'Datensätze verknüpfen',
    composerHint: 'Verbindung zwischen zwei berechtigten Datensätzen erstellen.',
    sourceRecord: 'Quelldatensatz',
    targetRecord: 'Zieldatensatz',
    searchMinChars: 'Mindestens 2 Zeichen eingeben…',
    searching: 'Suche läuft…',
    noMatches: 'Keine passenden Datensätze',
    change: 'Ändern',
    sameRecordError: 'Ein Datensatz kann nicht mit sich selbst verknüpft werden.',
    cancel: 'Abbrechen',
    creating: 'Wird erstellt…',
    createLink: 'Verbindung erstellen',
    createdSuccess: 'Verbindung wurde erstellt.',
    fitView: 'Einpassen',
    zoomIn: 'Vergrößern',
    zoomOut: 'Verkleinern',
    resetView: 'Ansicht zurücksetzen',
    edgeLabels: 'Kantenbeschriftung',
    entitiesLegend: 'Objekte',
    highlightNeighbors: 'Nachbarn hervorheben',
    removeRelation: 'Entfernen',
    confirmRemove: 'Entfernen bestätigen',
    removing: 'Wird entfernt…',
    removeFailed: 'Beziehung konnte nicht entfernt werden.',
  },
  pl: {
    breadcrumbSection: 'Dochodzenie',
    breadcrumbPage: 'Powiązania',
    title: 'Sieć powiązań',
    subtitle: 'Analizuj relacje między osobami, organizacjami, sprawami, incydentami i dowodami.',
    refresh: 'Odśwież',
    newLink: 'Nowe powiązanie',
    closeComposer: 'Zamknij formularz',
    searchLabel: 'Szukaj w sieci',
    searchPlaceholder: 'Osoba, organizacja, sprawa, identyfikator…',
    relationFilter: 'Typ relacji',
    allRelations: 'Wszystkie typy relacji',
    entityFilter: 'Typ podmiotu',
    allEntities: 'Wszystkie podmioty',
    clusterFilter: 'Klaster / grupa',
    allClusters: 'Cała sieć (wszystkie grupy)',
    multiNodeClusters: 'Większe grupy (3+ rekordy)',
    isolatedLinks: 'Odizolowane pary',
    clusterOption: (idx, hub, nodes, edges) => `Grupa ${idx}: ${hub} (${nodes} rek., ${edges} pow.)`,
    viewAria: 'Tryb widoku',
    graphView: 'Graf',
    listView: 'Tabela powiązań',
    visibleLinks: 'Powiązania',
    connectedRecords: 'Rekordy',
    clustersCount: 'Grupy',
    isolatedCount: 'Izolowane',
    clearFilters: 'Wyczyść filtry',
    focusLabel: 'Wybrany obiekt',
    depthLabel: 'Zasięg',
    directLinks: 'Bezpośrednie (1 krok)',
    twoHops: 'Rozszerzone otoczenie (2 kroki)',
    wholeNetwork: 'Cała sieć',
    largeNetworkNotice: 'Sieć przekracza czytelny limit grafu. Wyświetlono pełną stronicowaną tabelę — wybierz grupę, zawęź filtry lub skup się na konkretnym rekordzie.',
    loading: 'Ładowanie sieci powiązań…',
    caseLinksUnavailable: 'Powiązania sprawy są teraz niedostępne.',
    emptyTitle: 'Brak pasujących powiązań',
    emptyFiltered: 'Zmień wyszukiwanie, wybór grupy lub wyczyść aktywne filtry.',
    emptyNone: 'Nie utworzono jeszcze żadnych powiązanych rekordów.',
    sourceCol: 'Źródło',
    relationCol: 'Relacja',
    targetCol: 'Cel',
    actionsCol: 'Akcje',
    openRecord: 'Otwórz rekord',
    linkFromSelected: 'Połącz z wybranym',
    inspect: 'Szczegóły',
    exploreConnections: 'Skup otoczenie',
    paginationAria: 'Stronicowanie tabeli powiązań',
    previous: 'Poprzednia',
    next: 'Następna',
    inspectorTitle: 'Szczegóły podmiotu',
    inspectorEmptyTitle: 'Wybierz węzeł na grafie lub w tabeli',
    inspectorEmptyHint: 'Kliknij podmiot, aby zobaczyć jego powiązania i szybkie akcje bez utraty kontekstu grafu.',
    keyHubsTitle: 'Kluczowe węzły sieci',
    isolatedPairsTitle: 'Odizolowane pary',
    outgoingLinks: 'Powiązania wychodzące',
    incomingLinks: 'Powiązania przychodzące',
    noLinksInDirection: 'Brak powiązań w tym kierunku',
    linksBadge: (n) => `${n} pow.`,
    closeInspector: 'Zamknij szczegóły',
    noLinkedPage: 'Brak osobnej karty dla tego typu rekordu.',
    composerHeading: 'Łączenie rekordów',
    composerHint: 'Utwórz powiązanie między dwoma uprawnionymi rekordami.',
    sourceRecord: 'Rekord źródłowy',
    targetRecord: 'Rekord docelowy',
    searchMinChars: 'Wpisz co najmniej 2 znaki…',
    searching: 'Wyszukiwanie…',
    noMatches: 'Brak pasujących rekordów',
    change: 'Zmień',
    sameRecordError: 'Rekord nie może być powiązany sam ze sobą.',
    cancel: 'Anuluj',
    creating: 'Tworzenie…',
    createLink: 'Utwórz powiązanie',
    createdSuccess: 'Powiązanie zostało utworzone.',
    fitView: 'Dopasuj widok',
    zoomIn: 'Powiększ',
    zoomOut: 'Pomniejsz',
    resetView: 'Resetuj widok',
    edgeLabels: 'Etykiety krawędzi',
    entitiesLegend: 'Podmioty',
    highlightNeighbors: 'Wyróżnij sąsiadów',
    removeRelation: 'Usuń',
    confirmRemove: 'Potwierdź usunięcie',
    removing: 'Usuwanie…',
    removeFailed: 'Nie udało się usunąć powiązania.',
  },
};

export function getRelationshipsCopy(locale?: string | null): RelationshipsCopy {
  return RELATIONSHIPS_COPY[resolveInvestigationLocale(locale)];
}

export interface CasesCopy {
  breadcrumbSection: string;
  breadcrumbPage: string;
  title: string;
  subtitle: string;
  refresh: string;
  newCase: string;
  openGraph: string;
  searchPlaceholder: string;
  statusLabel: string;
  allStatuses: string;
  priorityLabel: string;
  allPriorities: string;
  statuses: Record<string, string>;
  priorities: Record<string, string>;
  colIdentifier: string;
  colTitleSummary: string;
  colStatus: string;
  colPriority: string;
  colOpened: string;
  loading: string;
  emptyTitle: string;
  emptyDesc: string;
  emptyAction: string;
  emptyFiltered: string;
  modalAria: string;
  modalTitle: string;
  fieldTitle: string;
  fieldTitlePlaceholder: string;
  fieldPriority: string;
  fieldSummary: string;
  fieldSummaryPlaceholder: string;
  writingAssist: string;
  cancel: string;
  creating: string;
  createSubmit: string;
  titleRequired: string;
  loadError: string;
  listUnavailable: string;
  createError: string;
  networkError: string;
}

const CASES_COPY: Record<InvestigationLocale, CasesCopy> = {
  cs: {
    breadcrumbSection: 'Vyšetřování',
    breadcrumbPage: 'Případy',
    title: 'Operační případy',
    subtitle: 'Aktivní a uzavřené vyšetřovací spisy, priority a návaznosti.',
    refresh: 'Obnovit',
    newCase: 'Nový případ',
    openGraph: 'Síť souvislostí',
    searchPlaceholder: 'Hledat číslo spisu, název nebo shrnutí…',
    statusLabel: 'Stav',
    allStatuses: 'Všechny stavy',
    priorityLabel: 'Priorita',
    allPriorities: 'Všechny priority',
    statuses: { OPEN: 'Otevřený', INVESTIGATING: 'V šetření', PENDING: 'Čeká', REFERRED: 'Postoupeno', CLOSED: 'Uzavřený', ARCHIVED: 'Archivovaný' },
    priorities: { CRITICAL: 'Kritická', HIGH: 'Vysoká', MEDIUM: 'Střední', LOW: 'Nízká' },
    colIdentifier: 'Identifikátor',
    colTitleSummary: 'Název a shrnutí',
    colStatus: 'Stav',
    colPriority: 'Priorita',
    colOpened: 'Založeno',
    loading: 'Načítám evidenci případů…',
    emptyTitle: 'Žádné evidované případy',
    emptyDesc: 'V aktuální operaci zatím nejsou založeny žádné případy.',
    emptyAction: 'Založit první případ',
    emptyFiltered: 'Aktuálnímu filtru neodpovídají žádné případy.',
    modalAria: 'Vytvořit případ',
    modalTitle: 'Založit nový případ',
    fieldTitle: 'Název případu *',
    fieldTitlePlaceholder: 'Stručný věcný název spisu…',
    fieldPriority: 'Priorita',
    fieldSummary: 'Operační shrnutí',
    fieldSummaryPlaceholder: 'Výchozí zjištění, rozsah šetření a další postup…',
    writingAssist: 'Asistence psaní',
    cancel: 'Zrušit',
    creating: 'Zakládám…',
    createSubmit: 'Založit případ',
    titleRequired: 'Název případu je povinný.',
    loadError: 'Nepodařilo se načíst případy.',
    listUnavailable: 'Seznam případů není pro tento přístup dostupný.',
    createError: 'Nepodařilo se založit případ.',
    networkError: 'Chyba sítě.',
  },
  en: {
    breadcrumbSection: 'Investigation',
    breadcrumbPage: 'Cases',
    title: 'Operational cases',
    subtitle: 'Active and closed investigation files, priorities and cross-domain work.',
    refresh: 'Refresh',
    newCase: 'New case',
    openGraph: 'Relationships',
    searchPlaceholder: 'Search case identifier, title or summary…',
    statusLabel: 'Status',
    allStatuses: 'All statuses',
    priorityLabel: 'Priority',
    allPriorities: 'All priorities',
    statuses: { OPEN: 'Open', INVESTIGATING: 'Investigating', PENDING: 'Pending', REFERRED: 'Referred', CLOSED: 'Closed', ARCHIVED: 'Archived' },
    priorities: { CRITICAL: 'Critical', HIGH: 'High', MEDIUM: 'Medium', LOW: 'Low' },
    colIdentifier: 'Identifier',
    colTitleSummary: 'Title & summary',
    colStatus: 'Status',
    colPriority: 'Priority',
    colOpened: 'Opened',
    loading: 'Loading operational cases…',
    emptyTitle: 'No cases registered',
    emptyDesc: 'There are currently no active or archived cases in this operation.',
    emptyAction: 'Open first case',
    emptyFiltered: 'No cases match your active filter criteria.',
    modalAria: 'Create case',
    modalTitle: 'Create operational case',
    fieldTitle: 'Case title *',
    fieldTitlePlaceholder: 'Concise factual case title…',
    fieldPriority: 'Priority',
    fieldSummary: 'Operational summary',
    fieldSummaryPlaceholder: 'Initial findings, scope and next steps…',
    writingAssist: 'Writing assist',
    cancel: 'Cancel',
    creating: 'Creating…',
    createSubmit: 'Create case',
    titleRequired: 'Title is required.',
    loadError: 'Failed to load cases.',
    listUnavailable: 'The case list is not available with the current access.',
    createError: 'Failed to create case.',
    networkError: 'Network error.',
  },
  de: {
    breadcrumbSection: 'Ermittlung',
    breadcrumbPage: 'Fälle',
    title: 'Operative Fälle',
    subtitle: 'Aktive und abgeschlossene Ermittlungsakten, Prioritäten und Zuweisungen.',
    refresh: 'Aktualisieren',
    newCase: 'Neuer Fall',
    openGraph: 'Beziehungen',
    searchPlaceholder: 'Aktenzeichen, Titel oder Zusammenfassung suchen…',
    statusLabel: 'Status',
    allStatuses: 'Alle Status',
    priorityLabel: 'Priorität',
    allPriorities: 'Alle Prioritäten',
    statuses: { OPEN: 'Offen', INVESTIGATING: 'In Ermittlung', PENDING: 'Ausstehend', REFERRED: 'Abgegeben', CLOSED: 'Geschlossen', ARCHIVED: 'Archiviert' },
    priorities: { CRITICAL: 'Kritisch', HIGH: 'Hoch', MEDIUM: 'Mittel', LOW: 'Niedrig' },
    colIdentifier: 'Kennung',
    colTitleSummary: 'Titel & Zusammenfassung',
    colStatus: 'Status',
    colPriority: 'Priorität',
    colOpened: 'Eröffnet',
    loading: 'Fallregister wird geladen…',
    emptyTitle: 'Keine Fälle registriert',
    emptyDesc: 'In diesem Vorgang sind derzeit keine aktiven oder archivierten Fälle angelegt.',
    emptyAction: 'Ersten Fall anlegen',
    emptyFiltered: 'Keine Fälle entsprechen den aktiven Filtern.',
    modalAria: 'Fall erstellen',
    modalTitle: 'Neuen Fall anlegen',
    fieldTitle: 'Falltitel *',
    fieldTitlePlaceholder: 'Kurzer sachlicher Titel…',
    fieldPriority: 'Priorität',
    fieldSummary: 'Zusammenfassung',
    fieldSummaryPlaceholder: 'Erste Erkenntnisse, Umfang und nächste Schritte…',
    writingAssist: 'Schreibhilfe',
    cancel: 'Abbrechen',
    creating: 'Wird angelegt…',
    createSubmit: 'Fall anlegen',
    titleRequired: 'Titel ist erforderlich.',
    loadError: 'Fälle konnten nicht geladen werden.',
    listUnavailable: 'Die Fallliste ist mit dem aktuellen Zugriff nicht verfügbar.',
    createError: 'Fall konnte nicht erstellt werden.',
    networkError: 'Netzwerkfehler.',
  },
  pl: {
    breadcrumbSection: 'Dochodzenie',
    breadcrumbPage: 'Sprawy',
    title: 'Sprawy operacyjne',
    subtitle: 'Aktywne i zamknięte akta dochodzeniowe, priorytety i powiązania.',
    refresh: 'Odśwież',
    newCase: 'Nowa sprawa',
    openGraph: 'Powiązania',
    searchPlaceholder: 'Szukaj numeru sprawy, tytułu lub opisu…',
    statusLabel: 'Status',
    allStatuses: 'Wszystkie statusy',
    priorityLabel: 'Priorytet',
    allPriorities: 'Wszystkie priorytety',
    statuses: { OPEN: 'Otwarta', INVESTIGATING: 'W toku', PENDING: 'Oczekuje', REFERRED: 'Przekazana', CLOSED: 'Zamknięta', ARCHIVED: 'Zarchiwizowana' },
    priorities: { CRITICAL: 'Krytyczny', HIGH: 'Wysoki', MEDIUM: 'Średni', LOW: 'Niski' },
    colIdentifier: 'Identyfikator',
    colTitleSummary: 'Tytuł i podsumowanie',
    colStatus: 'Status',
    colPriority: 'Priorytet',
    colOpened: 'Otwarto',
    loading: 'Ładowanie rejestru spraw…',
    emptyTitle: 'Brak zarejestrowanych spraw',
    emptyDesc: 'W bieżącej operacji nie ma jeszcze aktywnych ani zarchiwizowanych spraw.',
    emptyAction: 'Otwórz pierwszą sprawę',
    emptyFiltered: 'Brak spraw spełniających kryteria filtrowania.',
    modalAria: 'Utwórz sprawę',
    modalTitle: 'Utwórz sprawę operacyjną',
    fieldTitle: 'Tytuł sprawy *',
    fieldTitlePlaceholder: 'Zwięzły, rzeczowy tytuł sprawy…',
    fieldPriority: 'Priorytet',
    fieldSummary: 'Podsumowanie operacyjne',
    fieldSummaryPlaceholder: 'Wstępne ustalenia, zakres i dalsze kroki…',
    writingAssist: 'Asystent pisania',
    cancel: 'Anuluj',
    creating: 'Tworzenie…',
    createSubmit: 'Utwórz sprawę',
    titleRequired: 'Tytuł jest wymagany.',
    loadError: 'Nie udało się załadować spraw.',
    listUnavailable: 'Lista spraw nie jest dostępna przy obecnych uprawnieniach.',
    createError: 'Nie udało się utworzyć sprawy.',
    networkError: 'Błąd sieci.',
  },
};

export function getCasesCopy(locale?: string | null): CasesCopy {
  return CASES_COPY[resolveInvestigationLocale(locale)];
}

export interface IncidentsCopy {
  breadcrumbSection: string;
  breadcrumbPage: string;
  openGraph: string;
  statusLabel: string;
  allStatuses: string;
  priorityLabel: string;
  allPriorities: string;
  statuses: Record<string, string>;
  priorities: Record<string, string>;
  colIdentifier: string;
  colTitleImpact: string;
  colStatus: string;
  colPriority: string;
  colOccurred: string;
  modalAria: string;
  modalTitle: string;
  fieldTitle: string;
  fieldTitlePlaceholder: string;
  fieldPriority: string;
  fieldOccurredAt: string;
  fieldSummary: string;
  fieldSummaryPlaceholder: string;
  cancel: string;
  submitting: string;
  submit: string;
  titleRequired: string;
  createError: string;
  emptyFiltered: string;
  listUnavailable: string;
  listForbidden: string;
}

const INCIDENTS_COPY: Record<InvestigationLocale, IncidentsCopy> = {
  cs: {
    breadcrumbSection: 'Vyšetřování',
    breadcrumbPage: 'Incidenty',
    openGraph: 'Síť souvislostí',
    statusLabel: 'Stav',
    allStatuses: 'Všechny stavy',
    priorityLabel: 'Priorita',
    allPriorities: 'Všechny priority',
    listUnavailable: 'Seznam incidentů se nepodařilo načíst.',
    listForbidden: 'Seznam incidentů není přístupný.',
    statuses: { NEW: 'Nový', ACTIVE: 'Aktivní', CONTAINED: 'Izolováno', RESOLVED: 'Vyřešeno', CLOSED: 'Uzavřeno' },
    priorities: { CRITICAL: 'Kritická', HIGH: 'Vysoká', MEDIUM: 'Střední', LOW: 'Nízká' },
    colIdentifier: 'Identifikátor',
    colTitleImpact: 'Název a dopad incidentu',
    colStatus: 'Stav',
    colPriority: 'Priorita',
    colOccurred: 'Vznik / detekce',
    modalAria: 'Nahlásit operační incident',
    modalTitle: 'Nahlásit operační incident',
    fieldTitle: 'Název incidentu *',
    fieldTitlePlaceholder: 'Stručný popis zjištěného incidentu…',
    fieldPriority: 'Priorita',
    fieldOccurredAt: 'Čas vzniku',
    fieldSummary: 'Popis a dopad',
    fieldSummaryPlaceholder: 'Zasažené systémy, příznaky, prvotní opatření…',
    cancel: 'Zrušit',
    submitting: 'Odesílám…',
    submit: 'Nahlásit incident',
    titleRequired: 'Název incidentu je povinný.',
    createError: 'Nepodařilo se nahlásit incident.',
    emptyFiltered: 'Aktuálnímu filtru neodpovídají žádné incidenty.',
  },
  en: {
    breadcrumbSection: 'Investigation',
    breadcrumbPage: 'Incidents',
    openGraph: 'Relationships',
    statusLabel: 'Status',
    allStatuses: 'All statuses',
    priorityLabel: 'Priority',
    allPriorities: 'All priorities',
    listUnavailable: 'The incident list could not be loaded.',
    listForbidden: 'The incident list is not accessible.',
    statuses: { NEW: 'New', ACTIVE: 'Active', CONTAINED: 'Contained', RESOLVED: 'Resolved', CLOSED: 'Closed' },
    priorities: { CRITICAL: 'Critical', HIGH: 'High', MEDIUM: 'Medium', LOW: 'Low' },
    colIdentifier: 'Identifier',
    colTitleImpact: 'Incident title & impact',
    colStatus: 'Status',
    colPriority: 'Priority',
    colOccurred: 'Occurred / detected',
    modalAria: 'Report operational incident',
    modalTitle: 'Report operational incident',
    fieldTitle: 'Incident title *',
    fieldTitlePlaceholder: 'Concise description of the detected incident…',
    fieldPriority: 'Priority',
    fieldOccurredAt: 'Occurred at',
    fieldSummary: 'Impact & details',
    fieldSummaryPlaceholder: 'Affected systems, indicators, initial response…',
    cancel: 'Cancel',
    submitting: 'Submitting…',
    submit: 'Report incident',
    titleRequired: 'Incident title is required.',
    createError: 'Failed to report incident.',
    emptyFiltered: 'No incidents match your active filters.',
  },
  de: {
    breadcrumbSection: 'Ermittlung',
    breadcrumbPage: 'Vorfälle',
    openGraph: 'Beziehungen',
    statusLabel: 'Status',
    allStatuses: 'Alle Status',
    priorityLabel: 'Priorität',
    allPriorities: 'Alle Prioritäten',
    listUnavailable: 'Die Vorfallliste konnte nicht geladen werden.',
    listForbidden: 'Die Vorfallliste ist nicht zugänglich.',
    statuses: { NEW: 'Neu', ACTIVE: 'Aktiv', CONTAINED: 'Eingedämmt', RESOLVED: 'Behoben', CLOSED: 'Geschlossen' },
    priorities: { CRITICAL: 'Kritisch', HIGH: 'Hoch', MEDIUM: 'Mittel', LOW: 'Niedrig' },
    colIdentifier: 'Kennung',
    colTitleImpact: 'Vorfall & Auswirkung',
    colStatus: 'Status',
    colPriority: 'Priorität',
    colOccurred: 'Aufgetreten / erkannt',
    modalAria: 'Operativen Vorfall melden',
    modalTitle: 'Operativen Vorfall melden',
    fieldTitle: 'Vorfallstitel *',
    fieldTitlePlaceholder: 'Kurze Beschreibung des Vorfalls…',
    fieldPriority: 'Priorität',
    fieldOccurredAt: 'Zeitpunkt',
    fieldSummary: 'Auswirkung & Details',
    fieldSummaryPlaceholder: 'Betroffene Systeme, Indikatoren, Erstmaßnahmen…',
    cancel: 'Abbrechen',
    submitting: 'Wird gemeldet…',
    submit: 'Vorfall melden',
    titleRequired: 'Vorfallstitel ist erforderlich.',
    createError: 'Vorfall konnte nicht gemeldet werden.',
    emptyFiltered: 'Keine Vorfälle entsprechen den aktiven Filtern.',
  },
  pl: {
    breadcrumbSection: 'Dochodzenie',
    breadcrumbPage: 'Incydenty',
    openGraph: 'Powiązania',
    statusLabel: 'Status',
    allStatuses: 'Wszystkie statusy',
    priorityLabel: 'Priorytet',
    allPriorities: 'Wszystkie priorytety',
    listUnavailable: 'Nie udało się wczytać listy incydentów.',
    listForbidden: 'Lista incydentów jest niedostępna.',
    statuses: { NEW: 'Nowy', ACTIVE: 'Aktywny', CONTAINED: 'Odizolowany', RESOLVED: 'Rozwiązany', CLOSED: 'Zamknięty' },
    priorities: { CRITICAL: 'Krytyczny', HIGH: 'Wysoki', MEDIUM: 'Średni', LOW: 'Niski' },
    colIdentifier: 'Identyfikator',
    colTitleImpact: 'Tytuł i wpływ incydentu',
    colStatus: 'Status',
    colPriority: 'Priorytet',
    colOccurred: 'Wystąpienie / wykrycie',
    modalAria: 'Zgłoś incydent operacyjny',
    modalTitle: 'Zgłoś incydent operacyjny',
    fieldTitle: 'Tytuł incydentu *',
    fieldTitlePlaceholder: 'Zwięzły opis wykrytego incydentu…',
    fieldPriority: 'Priorytet',
    fieldOccurredAt: 'Czas wystąpienia',
    fieldSummary: 'Wpływ i szczegóły',
    fieldSummaryPlaceholder: 'Dotknięte systemy, wskaźniki, wstępna reakcja…',
    cancel: 'Anuluj',
    submitting: 'Wysyłanie…',
    submit: 'Zgłoś incydent',
    titleRequired: 'Tytuł incydentu jest wymagany.',
    createError: 'Nie udało się zgłosić incydentu.',
    emptyFiltered: 'Brak incydentów spełniających kryteria filtrowania.',
  },
};

export function getIncidentsCopy(locale?: string | null): IncidentsCopy {
  return INCIDENTS_COPY[resolveInvestigationLocale(locale)];
}

export interface RegistryCopy {
  breadcrumbSection: string;
  breadcrumbPage: string;
  categoriesAria: string;
  tabs: Record<'persons' | 'organisations' | 'vehicles' | 'devices' | 'locations' | 'weapons', string>;
  newRecord: string;
  openGraph: string;
  searchPlaceholder: string;
  provenanceLabel: string;
  provenanceAll: string;
  provenanceManual: string;
  provenanceInitial: string;
  provenanceImported: string;
  provenanceSystem: string;
  loading: (tabLabel: string) => string;
  emptyTitle: (tabLabel: string) => string;
  emptyDesc: (tabLabel: string) => string;
  emptyAction: (tabLabel: string) => string;
  emptyFiltered: (tabLabel: string) => string;
  paginationAria: string;
  showingRange: (start: number, end: number, total: number) => string;
  previous: string;
  next: string;
  modalAria: string;
  modalTitle: (tabLabel: string) => string;
  cols: {
    identifier: string;
    fullName: string;
    contactEmail: string;
    dateOfBirth: string;
    aliasesNotes: string;
    orgName: string;
    regNumber: string;
    entityType: string;
    notes: string;
    category: string;
    makeModel: string;
    serial: string;
    status: string;
    licensePlate: string;
    color: string;
    vin: string;
    deviceType: string;
    hardwareSpecs: string;
    serialNumber: string;
    ipMac: string;
    locationName: string;
    streetAddress: string;
    city: string;
    coordinates: string;
  };
}

const REGISTRY_COPY: Record<InvestigationLocale, RegistryCopy> = {
  cs: {
    breadcrumbSection: 'Zpravodajství',
    breadcrumbPage: 'Registr entit',
    categoriesAria: 'Kategorie registru',
    tabs: { persons: 'Osoby', organisations: 'Organizace', vehicles: 'Vozidla', devices: 'Zařízení', locations: 'Místa', weapons: 'Zbraně' },
    newRecord: 'Nový záznam',
    openGraph: 'Síť souvislostí',
    searchPlaceholder: 'Hledat název, identifikátor nebo údaj…',
    provenanceLabel: 'Původ záznamu',
    provenanceAll: 'Všechny zdroje',
    provenanceManual: 'Ruční záznam',
    provenanceInitial: 'Počáteční evidence',
    provenanceImported: 'Importováno',
    provenanceSystem: 'Systémový záznam',
    loading: (tab) => `Načítám evidenci: ${tab}…`,
    emptyTitle: (tab) => `Žádné záznamy v kategorii ${tab}`,
    emptyDesc: (tab) => `V kategorii ${tab} zatím nejsou evidovány žádné záznamy.`,
    emptyAction: (tab) => `Přidat záznam (${tab})`,
    emptyFiltered: (tab) => `Aktuálnímu filtru neodpovídá žádný záznam v kategorii ${tab}.`,
    paginationAria: 'Stránkování registru',
    showingRange: (s, e, t) => `Zobrazeno ${s}–${e} z ${t}`,
    previous: 'Předchozí',
    next: 'Další',
    modalAria: 'Registrovat subjekt v registru',
    modalTitle: (tab) => `Nový záznam — ${tab}`,
    cols: {
      identifier: 'Identifikátor',
      fullName: 'Celé jméno',
      contactEmail: 'Kontakt / e-mail',
      dateOfBirth: 'Datum narození',
      aliasesNotes: 'Aliasy / poznámky',
      orgName: 'Název organizace',
      regNumber: 'IČO / registrační číslo',
      entityType: 'Typ subjektu',
      notes: 'Poznámky',
      category: 'Kategorie',
      makeModel: 'Výrobce / model',
      serial: 'Sériové číslo',
      status: 'Stav',
      licensePlate: 'Registrační značka (SPZ)',
      color: 'Barva',
      vin: 'VIN',
      deviceType: 'Typ zařízení',
      hardwareSpecs: 'Výrobce a model',
      serialNumber: 'Sériové číslo',
      ipMac: 'IP / MAC adresa',
      locationName: 'Název místa',
      streetAddress: 'Adresa',
      city: 'Město',
      coordinates: 'Souřadnice',
    },
  },
  en: {
    breadcrumbSection: 'Intelligence',
    breadcrumbPage: 'Registry',
    categoriesAria: 'Registry categories',
    tabs: { persons: 'Persons', organisations: 'Organisations', vehicles: 'Vehicles', devices: 'Devices', locations: 'Locations', weapons: 'Weapons' },
    newRecord: 'New record',
    openGraph: 'Relationships',
    searchPlaceholder: 'Search name, identifier or attribute…',
    provenanceLabel: 'Source',
    provenanceAll: 'All sources',
    provenanceManual: 'Manual',
    provenanceInitial: 'Initial record',
    provenanceImported: 'Imported',
    provenanceSystem: 'System',
    loading: (tab) => `Loading ${tab} directory…`,
    emptyTitle: (tab) => `No ${tab} registered`,
    emptyDesc: (tab) => `The ${tab} directory is currently empty for this operation.`,
    emptyAction: (tab) => `Add record (${tab})`,
    emptyFiltered: (tab) => `No ${tab} match your active filter.`,
    paginationAria: 'Registry pagination',
    showingRange: (s, e, t) => `Showing ${s}–${e} of ${t}`,
    previous: 'Previous',
    next: 'Next',
    modalAria: 'Register intelligence entity',
    modalTitle: (tab) => `New record — ${tab}`,
    cols: {
      identifier: 'Identifier',
      fullName: 'Full name',
      contactEmail: 'Contact / email',
      dateOfBirth: 'Date of birth',
      aliasesNotes: 'Aliases / notes',
      orgName: 'Organisation name',
      regNumber: 'Reg. number / ID',
      entityType: 'Entity type',
      notes: 'Notes',
      category: 'Category',
      makeModel: 'Make & model',
      serial: 'Serial',
      status: 'Status',
      licensePlate: 'Registration plate',
      color: 'Color',
      vin: 'VIN',
      deviceType: 'Device type',
      hardwareSpecs: 'Hardware specs',
      serialNumber: 'Serial number',
      ipMac: 'IP / MAC address',
      locationName: 'Location name',
      streetAddress: 'Street address',
      city: 'City',
      coordinates: 'Coordinates',
    },
  },
  de: {
    breadcrumbSection: 'Aufklärung',
    breadcrumbPage: 'Register',
    categoriesAria: 'Registerkategorien',
    tabs: { persons: 'Personen', organisations: 'Organisationen', vehicles: 'Fahrzeuge', devices: 'Geräte', locations: 'Orte', weapons: 'Waffen' },
    newRecord: 'Neuer Eintrag',
    openGraph: 'Beziehungen',
    searchPlaceholder: 'Name, Kennung oder Merkmal suchen…',
    provenanceLabel: 'Quelle',
    provenanceAll: 'Alle Quellen',
    provenanceManual: 'Manuell',
    provenanceInitial: 'Ausgangseintrag',
    provenanceImported: 'Importiert',
    provenanceSystem: 'System',
    loading: (tab) => `Verzeichnis ${tab} wird geladen…`,
    emptyTitle: (tab) => `Keine Einträge in ${tab}`,
    emptyDesc: (tab) => `Das Verzeichnis ${tab} enthält derzeit keine Einträge.`,
    emptyAction: (tab) => `Eintrag anlegen (${tab})`,
    emptyFiltered: (tab) => `Keine Einträge in ${tab} entsprechen dem aktiven Filter.`,
    paginationAria: 'Register-Seitennavigation',
    showingRange: (s, e, t) => `${s}–${e} von ${t} angezeigt`,
    previous: 'Zurück',
    next: 'Weiter',
    modalAria: 'Registereintrag anlegen',
    modalTitle: (tab) => `Neuer Eintrag — ${tab}`,
    cols: {
      identifier: 'Kennung',
      fullName: 'Vollständiger Name',
      contactEmail: 'Kontakt / E-Mail',
      dateOfBirth: 'Geburtsdatum',
      aliasesNotes: 'Aliase / Hinweise',
      orgName: 'Organisationsname',
      regNumber: 'Registernummer',
      entityType: 'Einheitstyp',
      notes: 'Hinweise',
      category: 'Kategorie',
      makeModel: 'Hersteller / Modell',
      serial: 'Seriennummer',
      status: 'Status',
      licensePlate: 'Kennzeichen',
      color: 'Farbe',
      vin: 'FIN / VIN',
      deviceType: 'Gerätetyp',
      hardwareSpecs: 'Hardware',
      serialNumber: 'Seriennummer',
      ipMac: 'IP- / MAC-Adresse',
      locationName: 'Ortsbezeichnung',
      streetAddress: 'Anschrift',
      city: 'Ort',
      coordinates: 'Koordinaten',
    },
  },
  pl: {
    breadcrumbSection: 'Rozpoznanie',
    breadcrumbPage: 'Rejestr',
    categoriesAria: 'Kategorie rejestru',
    tabs: { persons: 'Osoby', organisations: 'Organizacje', vehicles: 'Pojazdy', devices: 'Urządzenia', locations: 'Lokalizacje', weapons: 'Broń' },
    newRecord: 'Nowy rekord',
    openGraph: 'Powiązania',
    searchPlaceholder: 'Szukaj nazwy, identyfikatora lub cechy…',
    provenanceLabel: 'Źródło',
    provenanceAll: 'Wszystkie źródła',
    provenanceManual: 'Ręczny',
    provenanceInitial: 'Wpis początkowy',
    provenanceImported: 'Zaimportowany',
    provenanceSystem: 'Systemowy',
    loading: (tab) => `Ładowanie rejestru: ${tab}…`,
    emptyTitle: (tab) => `Brak rekordów w kategorii ${tab}`,
    emptyDesc: (tab) => `Rejestr ${tab} jest obecnie pusty w tej operacji.`,
    emptyAction: (tab) => `Dodaj rekord (${tab})`,
    emptyFiltered: (tab) => `Brak rekordów w kategorii ${tab} pasujących do filtra.`,
    paginationAria: 'Stronicowanie rejestru',
    showingRange: (s, e, t) => `Wyświetlono ${s}–${e} z ${t}`,
    previous: 'Poprzednia',
    next: 'Następna',
    modalAria: 'Dodaj wpis do rejestru',
    modalTitle: (tab) => `Nowy rekord — ${tab}`,
    cols: {
      identifier: 'Identyfikator',
      fullName: 'Imię i nazwisko',
      contactEmail: 'Kontakt / e-mail',
      dateOfBirth: 'Data urodzenia',
      aliasesNotes: 'Aliasy / uwagi',
      orgName: 'Nazwa organizacji',
      regNumber: 'Numer rejestrowy',
      entityType: 'Typ podmiotu',
      notes: 'Uwagi',
      category: 'Kategoria',
      makeModel: 'Producent / model',
      serial: 'Numer seryjny',
      status: 'Status',
      licensePlate: 'Numer rejestracyjny',
      color: 'Kolor',
      vin: 'VIN',
      deviceType: 'Typ urządzenia',
      hardwareSpecs: 'Sprzęt',
      serialNumber: 'Numer seryjny',
      ipMac: 'Adres IP / MAC',
      locationName: 'Nazwa lokalizacji',
      streetAddress: 'Adres',
      city: 'Miasto',
      coordinates: 'Współrzędne',
    },
  },
};

export function getRegistryCopy(locale?: string | null): RegistryCopy {
  return REGISTRY_COPY[resolveInvestigationLocale(locale)];
}
