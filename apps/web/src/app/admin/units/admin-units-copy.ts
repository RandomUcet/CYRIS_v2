export type AdminLocale = 'cs' | 'en' | 'de' | 'pl';

export function resolveAdminLocale(locale: string | undefined): AdminLocale {
  if (locale === 'cs' || locale === 'en' || locale === 'de' || locale === 'pl') return locale;
  return 'en';
}

export interface AdminUnitsCopy {
  breadcrumbAdmin: string;
  breadcrumbUnits: string;
  title: string;
  subtitle: string;
  selectEventAria: string;
  searchPlaceholder: string;
  searchAria: string;
  updated: string;
  refresh: string;
  createUnit: string;
  loading: string;
  loadError: string;
  networkError: string;
  emptyTitle: string;
  emptyDesc: string;
  noMatchTitle: string;
  noMatchDesc: string;
  clearSearch: string;
  colUnit: string;
  colType: string;
  colCapabilities: string;
  colActions: string;
  technicalCode: string;
  team: string;
  subteam: string;
  noCapabilities: string;
  capabilitiesCount: (n: number) => string;
  viewList: string;
  editCapabilities: string;
  createDialogAria: string;
  createDialogTitle: string;
  close: string;
  nameRequiredError: string;
  createFailed: string;
  updateCapsFailed: string;
  unitNameLabel: string;
  unitNamePlaceholder: string;
  unitTypeLabel: string;
  parentTeamLabel: string;
  parentNone: string;
  slugLabel: string;
  slugPlaceholder: string;
  scopeLabel: string;
  scopePlaceholder: string;
  cancel: string;
  registering: string;
  registerUnit: string;
  capsDialogAria: string;
  capsDialogTitle: string;
  capsInfoStrong: string;
  capsInfoBody: string;
  capsSelected: (n: number) => string;
  saving: string;
  saveCaps: string;
}

const COPY: Record<AdminLocale, AdminUnitsCopy> = {
  cs: {
    breadcrumbAdmin: 'Administrace',
    breadcrumbUnits: 'Jednotky a týmy',
    title: 'Jednotky a týmy',
    subtitle: 'Správa organizačních jednotek a jejich pracovních kompetencí.',
    selectEventAria: 'Vybrat operaci',
    searchPlaceholder: 'Hledat jednotku podle názvu nebo kódu…',
    searchAria: 'Hledat jednotky',
    updated: 'Aktualizováno',
    refresh: 'Obnovit',
    createUnit: 'Vytvořit jednotku',
    loading: 'Načítám organizační jednotky…',
    loadError: 'Nepodařilo se načíst organizační jednotky.',
    networkError: 'Chyba sítě',
    emptyTitle: 'Žádné jednotky ani týmy',
    emptyDesc: 'Vytvořte první odborný tým.',
    noMatchTitle: 'Žádná odpovídající jednotka',
    noMatchDesc: 'Zkuste upravit hledaný výraz.',
    clearSearch: 'Vymazat hledání',
    colUnit: 'Jednotka / tým',
    colType: 'Typ / nadřazená jednotka',
    colCapabilities: 'Kompetence',
    colActions: 'Akce',
    technicalCode: 'Technický kód',
    team: 'Tým',
    subteam: 'Podřízený tým',
    noCapabilities: 'Bez kompetencí',
    capabilitiesCount: (n) => `${n} kompetencí`,
    viewList: 'Zobrazit seznam',
    editCapabilities: 'Upravit kompetence',
    createDialogAria: 'Vytvořit organizační jednotku',
    createDialogTitle: 'Přidat organizační jednotku',
    close: 'Zavřít',
    nameRequiredError: 'Název jednotky a technický kód jsou povinné.',
    createFailed: 'Vytvoření jednotky se nezdařilo.',
    updateCapsFailed: 'Aktualizace kompetencí se nezdařila.',
    unitNameLabel: 'Název jednotky *',
    unitNamePlaceholder: 'např. Digitální forenzika',
    unitTypeLabel: 'Typ jednotky',
    parentTeamLabel: 'Nadřazený tým',
    parentNone: 'Žádný — hlavní tým',
    slugLabel: 'Technický kód (slug) *',
    slugPlaceholder: 'např. digitalni-forenzika',
    scopeLabel: 'Operační rozsah a mandát',
    scopePlaceholder: 'Mandát, analytické zaměření, oblast působnosti…',
    cancel: 'Zrušit',
    registering: 'Vytvářím…',
    registerUnit: 'Vytvořit jednotku',
    capsDialogAria: 'Upravit kompetence jednotky',
    capsDialogTitle: 'Kompetence jednotky',
    capsInfoStrong: 'Kompetence určují dostupné agendy v navigaci.',
    capsInfoBody: 'Oprávnění řídí skutečnou pravomoc. Přiřazením kompetencí zpřístupníte odpovídající moduly členům této jednotky.',
    capsSelected: (n) => `Vybráno kompetencí: ${n}`,
    saving: 'Ukládám…',
    saveCaps: 'Uložit kompetence',
  },
  en: {
    breadcrumbAdmin: 'Administration',
    breadcrumbUnits: 'Units & Teams',
    title: 'Units & teams',
    subtitle: 'Manage organizational units and workspace capabilities.',
    selectEventAria: 'Select operation',
    searchPlaceholder: 'Search units by name or code…',
    searchAria: 'Search units',
    updated: 'Updated',
    refresh: 'Refresh',
    createUnit: 'Create unit',
    loading: 'Loading organizational units…',
    loadError: 'Failed to load organizational units.',
    networkError: 'Network error',
    emptyTitle: 'No organizational units',
    emptyDesc: 'Create your first specialist team.',
    noMatchTitle: 'No matching units',
    noMatchDesc: 'Try adjusting your search query.',
    clearSearch: 'Clear search',
    colUnit: 'Unit / team',
    colType: 'Type / parent',
    colCapabilities: 'Capabilities',
    colActions: 'Actions',
    technicalCode: 'Technical code',
    team: 'Team',
    subteam: 'Subteam',
    noCapabilities: 'No capabilities assigned',
    capabilitiesCount: (n) => `${n} capabilities`,
    viewList: 'View list',
    editCapabilities: 'Edit capabilities',
    createDialogAria: 'Create organizational unit',
    createDialogTitle: 'Add Organizational Unit',
    close: 'Close',
    nameRequiredError: 'Unit name and slug are required.',
    createFailed: 'Failed to create unit.',
    updateCapsFailed: 'Failed to update capabilities.',
    unitNameLabel: 'Unit Name *',
    unitNamePlaceholder: 'e.g. Digital Forensics',
    unitTypeLabel: 'Unit Type',
    parentTeamLabel: 'Parent Team',
    parentNone: 'None — top-level team',
    slugLabel: 'Slug Identifier *',
    slugPlaceholder: 'e.g. digital-forensics',
    scopeLabel: 'Operational Scope & Mandate',
    scopePlaceholder: 'Mandate, analytical capabilities, triage scope…',
    cancel: 'Cancel',
    registering: 'Registering…',
    registerUnit: 'Register Unit',
    capsDialogAria: 'Edit unit capabilities',
    capsDialogTitle: 'Unit Capabilities',
    capsInfoStrong: 'Capability controls workspace relevance.',
    capsInfoBody: 'Permissions control authority. Assigning capabilities makes relevant workspaces available in navigation for members of this unit.',
    capsSelected: (n) => `${n} capabilities selected`,
    saving: 'Saving…',
    saveCaps: 'Save Capabilities',
  },
  de: {
    breadcrumbAdmin: 'Verwaltung',
    breadcrumbUnits: 'Einheiten & Teams',
    title: 'Einheiten & Teams',
    subtitle: 'Organisationseinheiten und Arbeitsbereichs-Fähigkeiten verwalten.',
    selectEventAria: 'Einsatz auswählen',
    searchPlaceholder: 'Einheit nach Name oder Code suchen…',
    searchAria: 'Einheiten durchsuchen',
    updated: 'Aktualisiert',
    refresh: 'Aktualisieren',
    createUnit: 'Einheit erstellen',
    loading: 'Organisationseinheiten werden geladen…',
    loadError: 'Organisationseinheiten konnten nicht geladen werden.',
    networkError: 'Netzwerkfehler',
    emptyTitle: 'Keine Organisationseinheiten',
    emptyDesc: 'Erstellen Sie Ihr erstes Fachteam.',
    noMatchTitle: 'Keine passenden Einheiten',
    noMatchDesc: 'Passen Sie den Suchbegriff an.',
    clearSearch: 'Suche löschen',
    colUnit: 'Einheit / Team',
    colType: 'Typ / übergeordnet',
    colCapabilities: 'Fähigkeiten',
    colActions: 'Aktionen',
    technicalCode: 'Technischer Code',
    team: 'Team',
    subteam: 'Unterteam',
    noCapabilities: 'Keine Fähigkeiten zugewiesen',
    capabilitiesCount: (n) => `${n} Fähigkeiten`,
    viewList: 'Liste anzeigen',
    editCapabilities: 'Fähigkeiten bearbeiten',
    createDialogAria: 'Organisationseinheit erstellen',
    createDialogTitle: 'Organisationseinheit hinzufügen',
    close: 'Schließen',
    nameRequiredError: 'Name der Einheit und technischer Code sind erforderlich.',
    createFailed: 'Einheit konnte nicht erstellt werden.',
    updateCapsFailed: 'Fähigkeiten konnten nicht aktualisiert werden.',
    unitNameLabel: 'Name der Einheit *',
    unitNamePlaceholder: 'z. B. Digitale Forensik',
    unitTypeLabel: 'Einheitentyp',
    parentTeamLabel: 'Übergeordnetes Team',
    parentNone: 'Keines — Hauptteam',
    slugLabel: 'Technischer Code (Slug) *',
    slugPlaceholder: 'z. B. digitale-forensik',
    scopeLabel: 'Aufgabenbereich & Mandat',
    scopePlaceholder: 'Mandat, analytische Schwerpunkte, Zuständigkeit…',
    cancel: 'Abbrechen',
    registering: 'Wird erstellt…',
    registerUnit: 'Einheit anlegen',
    capsDialogAria: 'Fähigkeiten der Einheit bearbeiten',
    capsDialogTitle: 'Fähigkeiten der Einheit',
    capsInfoStrong: 'Fähigkeiten steuern sichtbare Arbeitsbereiche.',
    capsInfoBody: 'Berechtigungen steuern Befugnisse. Zugewiesene Fähigkeiten blenden passende Module in der Navigation ein.',
    capsSelected: (n) => `${n} Fähigkeiten ausgewählt`,
    saving: 'Wird gespeichert…',
    saveCaps: 'Fähigkeiten speichern',
  },
  pl: {
    breadcrumbAdmin: 'Administracja',
    breadcrumbUnits: 'Jednostki i zespoły',
    title: 'Jednostki i zespoły',
    subtitle: 'Zarządzanie jednostkami organizacyjnymi i kompetencjami obszarów roboczych.',
    selectEventAria: 'Wybierz operację',
    searchPlaceholder: 'Szukaj jednostki po nazwie lub kodzie…',
    searchAria: 'Szukaj jednostek',
    updated: 'Zaktualizowano',
    refresh: 'Odśwież',
    createUnit: 'Utwórz jednostkę',
    loading: 'Ładowanie jednostek organizacyjnych…',
    loadError: 'Nie udało się załadować jednostek organizacyjnych.',
    networkError: 'Błąd sieci',
    emptyTitle: 'Brak jednostek i zespołów',
    emptyDesc: 'Utwórz pierwszy zespół specjalistyczny.',
    noMatchTitle: 'Brak pasujących jednostek',
    noMatchDesc: 'Zmień wyszukiwaną frazę.',
    clearSearch: 'Wyczyść wyszukiwanie',
    colUnit: 'Jednostka / zespół',
    colType: 'Typ / jednostka nadrzędna',
    colCapabilities: 'Kompetencje',
    colActions: 'Akcje',
    technicalCode: 'Kod techniczny',
    team: 'Zespół',
    subteam: 'Podzespół',
    noCapabilities: 'Brak przypisanych kompetencji',
    capabilitiesCount: (n) => `${n} kompetencji`,
    viewList: 'Pokaż listę',
    editCapabilities: 'Edytuj kompetencje',
    createDialogAria: 'Utwórz jednostkę organizacyjną',
    createDialogTitle: 'Dodaj jednostkę organizacyjną',
    close: 'Zamknij',
    nameRequiredError: 'Nazwa jednostki i kod techniczny są wymagane.',
    createFailed: 'Nie udało się utworzyć jednostki.',
    updateCapsFailed: 'Nie udało się zaktualizować kompetencji.',
    unitNameLabel: 'Nazwa jednostki *',
    unitNamePlaceholder: 'np. Kryminalistyka cyfrowa',
    unitTypeLabel: 'Typ jednostki',
    parentTeamLabel: 'Zespół nadrzędny',
    parentNone: 'Brak — zespół główny',
    slugLabel: 'Kod techniczny (slug) *',
    slugPlaceholder: 'np. kryminalistyka-cyfrowa',
    scopeLabel: 'Zakres operacyjny i mandat',
    scopePlaceholder: 'Mandat, zdolności analityczne, zakres działań…',
    cancel: 'Anuluj',
    registering: 'Tworzenie…',
    registerUnit: 'Zarejestruj jednostkę',
    capsDialogAria: 'Edytuj kompetencje jednostki',
    capsDialogTitle: 'Kompetencje jednostki',
    capsInfoStrong: 'Kompetencje określają widoczne obszary robocze.',
    capsInfoBody: 'Uprawnienia kontrolują dostęp. Przypisanie kompetencji udostępnia odpowiednie moduły w nawigacji członkom jednostki.',
    capsSelected: (n) => `Wybrano kompetencji: ${n}`,
    saving: 'Zapisywanie…',
    saveCaps: 'Zapisz kompetencje',
  },
};

export function getAdminUnitsCopy(locale: string | undefined): AdminUnitsCopy {
  return COPY[resolveAdminLocale(locale)];
}
