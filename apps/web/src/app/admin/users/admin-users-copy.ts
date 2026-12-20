import { resolveAdminLocale, type AdminLocale } from '../units/admin-units-copy';

export interface AdminUsersCopy {
  pageTitle: string;
  previewTitle: string;
  previewBlockedDesc: string;
  loadMembersError: string;
  membersUnavailable: string;
  refreshingRoster: string;
  staleRoster: string;
  loadRolesError: string;
  confirmRevokeRole: string;
  roleUpdateFailed: string;
  removeCommandRole: string;
  grantCommandRole: string;
  confirmRevokeCommand: string;
  confirmGrantCommand: string;
  previewOpenError: string;
  previewFailed: string;
  confirmReactivate: (target: string, ev: string) => string;
  activateError: string;
  confirmPause: (name: string, ev: string) => string;
  pauseError: string;
  colParticipant: string;
  unnamedAccount: string;
  localTempAccount: string;
  colTeams: string;
  noTeam: string;
  colOpRoles: string;
  inactiveTeam: string;
  noAssignedRole: string;
  manageRoles: string;
  colPlatformRoles: string;
  colStatus: string;
  accountUnavailable: string;
  active: string;
  inactiveMembership: string;
  pauseMembership: string;
  activateMembership: string;
  colJoined: string;
  colActions: string;
  previewTooltip: string;
  opening: string;
  viewAs: string;
  operationLabel: string;
  selectOpAria: string;
  allLdapOption: string;
  selectOpOption: string;
  searchAria: string;
  searchPlaceholder: string;
  statusFilterAria: string;
  allStatuses: string;
  unavailableAccount: string;
  teamFilterAria: string;
  allTeams: string;
  roleFilterAria: string;
  allRoles: string;
  clearFilters: string;
  refresh: string;
  updated: string;
  ldapGlobalHint: string;
  selectOpTitle: string;
  selectOpDesc: string;
  overviewAria: string;
  inactiveMemberships: string;
  unavailableAccounts: string;
  participantsWord: string;
  noParticipants: string;
  tryDiffFilter: string;
  noParticipantsYet: string;
  roleModalTitle: string;
  close: string;
  noAssignedRolesPeriod: string;
  inactiveTeamIneffective: string;
  notBoundTeam: string;
  remove: string;
  addRole: string;
  loadingRoles: string;
  roleLabel: string;
  selectRole: string;
  teamBinding: string;
  noTeamBinding: string;
  teamBindingNote: string;
  permissionsInRole: string;
  duplicateGrant: string;
  assignRole: string;
  previewDialogDesc: string;
  previewReason: string;
  cancel: string;
  startPreview: string;
  accountsTab: string;
  confirmActionTitle: string;
  confirmAction: string;
  compactListLabel: string;
}

const COPY: Record<AdminLocale, AdminUsersCopy> = {
  cs: {
    pageTitle: 'Uživatelé a přístupy',
    previewTitle: 'Náhled účastníka',
    previewBlockedDesc: 'Správa uživatelů není v režimu náhledu dostupná. Ukončete náhled pro návrat do administrace.',
    loadMembersError: 'Účastníky se nepodařilo načíst.',
    membersUnavailable: 'Seznam účastníků je nedostupný.',
    refreshingRoster: 'Seznam se ověřuje. Změny jsou dočasně vypnuté.',
    staleRoster: 'Seznam se nepodařilo obnovit. Zobrazený stav je z posledního načtení; změny jsou vypnuté.',
    loadRolesError: 'Role se nepodařilo načíst.',
    confirmRevokeRole: 'Odebrat toto konkrétní přiřazení role?',
    roleUpdateFailed: 'Změna role se nezdařila.',
    removeCommandRole: 'Odebrat roli štábu',
    grantCommandRole: 'Pověřit řízením operace',
    confirmRevokeCommand: 'Odebrat roli štábu účastníkovi ',
    confirmGrantCommand: 'Přidělit roli řízení operace účastníkovi ',
    previewOpenError: 'Náhled nelze otevřít.',
    previewFailed: 'Náhled selhal.',
    confirmReactivate: (target, ev) => `Znovu aktivovat členství uživatele ${target} v operaci ${ev}?`,
    activateError: 'Aktivace členství se nezdařila.',
    confirmPause: (name, ev) => `Pozastavit členství uživatele ${name} v operaci ${ev}? Účet CYRIS zůstane aktivní.`,
    pauseError: 'Pozastavení členství selhalo.',
    colParticipant: 'Účastník',
    unnamedAccount: 'Účet bez jména',
    localTempAccount: 'Lokální dočasný účet',
    colTeams: 'Týmy',
    noTeam: 'Bez týmu',
    colOpRoles: 'Role v operaci',
    inactiveTeam: 'neaktivní tým',
    noAssignedRole: 'Bez přidělené role',
    manageRoles: 'Spravovat role',
    colPlatformRoles: 'Role platformy',
    colStatus: 'Stav',
    accountUnavailable: 'Účet nedostupný',
    active: 'Aktivní',
    inactiveMembership: 'Neaktivní členství',
    pauseMembership: 'Pozastavit členství',
    activateMembership: 'Aktivovat členství',
    colJoined: 'Přidán',
    colActions: 'Akce',
    previewTooltip: 'Zobrazit operaci s oprávněními účastníka, pouze pro čtení',
    opening: 'Otevírám…',
    viewAs: 'Zobrazit jako',
    operationLabel: 'Operace',
    selectOpAria: 'Vybrat operaci',
    allLdapOption: 'Všechna LDAP konta (bez operace)',
    selectOpOption: 'Vyber operaci',
    searchAria: 'Hledat účastníka, tým nebo roli',
    searchPlaceholder: 'Jméno, e-mail, tým nebo role…',
    statusFilterAria: 'Filtrovat podle stavu',
    allStatuses: 'Všechny stavy',
    unavailableAccount: 'Nedostupný účet',
    teamFilterAria: 'Filtrovat podle týmu',
    allTeams: 'Všechny týmy',
    roleFilterAria: 'Filtrovat podle role',
    allRoles: 'Všechny role',
    clearFilters: 'Vymazat filtry',
    refresh: 'Obnovit',
    updated: 'Aktualizováno',
    ldapGlobalHint: 'LDAP účty lze vyhledávat a aktivovat/deaktivovat i bez operace. Pro týmy a role zvolte operaci výše.',
    selectOpTitle: 'Vyber operaci',
    selectOpDesc: 'Zobrazí se její účastníci, týmy a přidělené role.',
    overviewAria: 'Přehled účastníků',
    inactiveMemberships: 'Neaktivní členství',
    unavailableAccounts: 'Nedostupné účty',
    participantsWord: 'účastníků',
    noParticipants: 'Žádní účastníci',
    tryDiffFilter: 'Zkus změnit hledání nebo filtr.',
    noParticipantsYet: 'V této operaci zatím není žádný účastník.',
    roleModalTitle: 'Role účastníka',
    close: 'Zavřít',
    noAssignedRolesPeriod: 'Bez přidělené role.',
    inactiveTeamIneffective: 'Neaktivní tým – oprávnění neplatí',
    notBoundTeam: 'Bez vazby na tým',
    remove: 'Odebrat',
    addRole: 'Přidat roli',
    loadingRoles: 'Načítám role…',
    roleLabel: 'Role',
    selectRole: 'Vyberte roli',
    teamBinding: 'Vazba na tým',
    noTeamBinding: 'Bez vazby na tým',
    teamBindingNote: 'Vazba na tým zaniká při odebrání členství v týmu. Rozsah jednotlivých oprávnění určuje samotná role.',
    permissionsInRole: 'oprávnění v roli',
    duplicateGrant: 'Tato role je již takto přiřazena.',
    assignRole: 'Přidělit roli',
    previewDialogDesc: 'Po dobu 15 minut použijete oprávnění tohoto účastníka v jediné operaci. Změny a exporty jsou zakázané. Začátek a ukončení se zaznamenají do auditu.',
    previewReason: 'Důvod náhledu',
    cancel: 'Zrušit',
    startPreview: 'Spustit náhled',
    accountsTab: 'Lokální a platformní účty',
    confirmActionTitle: 'Potvrdit akci',
    confirmAction: 'Potvrdit',
    compactListLabel: 'Seznam účastníků',
  },
  en: {
    pageTitle: 'Users & access',
    previewTitle: 'Participant preview',
    previewBlockedDesc: 'User management is unavailable in participant preview. Exit preview to return to administration.',
    loadMembersError: 'Unable to load participants.',
    membersUnavailable: 'Participant list unavailable.',
    refreshingRoster: 'Checking the roster. Changes are temporarily disabled.',
    staleRoster: 'The roster could not be refreshed. Showing the last loaded roster; changes are disabled.',
    loadRolesError: 'Unable to load roles.',
    confirmRevokeRole: 'Remove this specific role assignment?',
    roleUpdateFailed: 'Role update failed.',
    removeCommandRole: 'Remove command role',
    grantCommandRole: 'Grant exercise command',
    confirmRevokeCommand: 'Revoke command role for ',
    confirmGrantCommand: 'Grant exercise command to ',
    previewOpenError: 'Unable to open preview.',
    previewFailed: 'Preview failed.',
    confirmReactivate: (target, ev) => `Reactivate ${target} in operation ${ev}?`,
    activateError: 'Could not activate membership.',
    confirmPause: (name, ev) => `Pause ${name} in operation ${ev}? Their CYRIS login remains active.`,
    pauseError: 'Unable to pause membership.',
    colParticipant: 'Participant',
    unnamedAccount: 'Unnamed account',
    localTempAccount: 'Local temporary account',
    colTeams: 'Teams',
    noTeam: 'No team',
    colOpRoles: 'Operation roles',
    inactiveTeam: 'inactive team',
    noAssignedRole: 'No assigned role',
    manageRoles: 'Manage roles',
    colPlatformRoles: 'Platform roles',
    colStatus: 'Status',
    accountUnavailable: 'Account unavailable',
    active: 'Active',
    inactiveMembership: 'Inactive membership',
    pauseMembership: 'Pause membership',
    activateMembership: 'Activate membership',
    colJoined: 'Joined',
    colActions: 'Actions',
    previewTooltip: 'Inspect this operation with the participant’s permissions, read only',
    opening: 'Opening…',
    viewAs: 'View as',
    operationLabel: 'Operation',
    selectOpAria: 'Select operation',
    allLdapOption: 'All LDAP accounts (no operation)',
    selectOpOption: 'Select an operation',
    searchAria: 'Search participant, team or role',
    searchPlaceholder: 'Name, email, team or role…',
    statusFilterAria: 'Filter by status',
    allStatuses: 'All statuses',
    unavailableAccount: 'Unavailable account',
    teamFilterAria: 'Filter by team',
    allTeams: 'All teams',
    roleFilterAria: 'Filter by role',
    allRoles: 'All roles',
    clearFilters: 'Clear filters',
    refresh: 'Refresh',
    updated: 'Updated',
    ldapGlobalHint: 'LDAP account status is available globally. Select an operation above to manage teams and roles.',
    selectOpTitle: 'Select an operation',
    selectOpDesc: 'See its participants, teams and assigned roles.',
    overviewAria: 'Participant overview',
    inactiveMemberships: 'Inactive memberships',
    unavailableAccounts: 'Unavailable accounts',
    participantsWord: 'participants',
    noParticipants: 'No participants',
    tryDiffFilter: 'Try a different search or filter.',
    noParticipantsYet: 'This operation has no participants yet.',
    roleModalTitle: 'Participant roles',
    close: 'Close',
    noAssignedRolesPeriod: 'No assigned roles.',
    inactiveTeamIneffective: 'Inactive team – grant ineffective',
    notBoundTeam: 'Not bound to a team',
    remove: 'Remove',
    addRole: 'Add a role',
    loadingRoles: 'Loading roles…',
    roleLabel: 'Role',
    selectRole: 'Select role',
    teamBinding: 'Team binding',
    noTeamBinding: 'No team binding',
    teamBindingNote: 'Team-bound grants become ineffective when the team membership ends. Individual permission scopes are defined by the role.',
    permissionsInRole: 'permissions in role',
    duplicateGrant: 'This exact grant already exists.',
    assignRole: 'Assign role',
    previewDialogDesc: 'For 15 minutes you will use this participant’s permissions in one operation. Changes and exports are blocked. Start and exit are audited.',
    previewReason: 'Reason for preview',
    cancel: 'Cancel',
    startPreview: 'Start preview',
    accountsTab: 'Local & platform accounts',
    confirmActionTitle: 'Confirm action',
    confirmAction: 'Confirm',
    compactListLabel: 'Participant list',
  },
  de: {
    pageTitle: 'Benutzer & Zugriffe',
    previewTitle: 'Teilnehmervorschau',
    previewBlockedDesc: 'Die Benutzerverwaltung ist im Vorschaumodus nicht verfügbar. Beenden Sie die Vorschau, um zurückzukehren.',
    loadMembersError: 'Teilnehmer konnten nicht geladen werden.',
    membersUnavailable: 'Teilnehmerliste nicht verfügbar.',
    refreshingRoster: 'Teilnehmerliste wird geprüft. Änderungen sind vorübergehend deaktiviert.',
    staleRoster: 'Die Teilnehmerliste konnte nicht aktualisiert werden. Der letzte Stand wird angezeigt; Änderungen sind deaktiviert.',
    loadRolesError: 'Rollen konnten nicht geladen werden.',
    confirmRevokeRole: 'Diese spezifische Rollenzuweisung entfernen?',
    roleUpdateFailed: 'Rollenänderung fehlgeschlagen.',
    removeCommandRole: 'Führungsrolle entfernen',
    grantCommandRole: 'Einsatzleitung erteilen',
    confirmRevokeCommand: 'Führungsrolle entziehen für ',
    confirmGrantCommand: 'Einsatzleitung erteilen an ',
    previewOpenError: 'Vorschau konnte nicht geöffnet werden.',
    previewFailed: 'Vorschau fehlgeschlagen.',
    confirmReactivate: (target, ev) => `Mitgliedschaft von ${target} im Einsatz ${ev} wieder aktivieren?`,
    activateError: 'Aktivierung der Mitgliedschaft fehlgeschlagen.',
    confirmPause: (name, ev) => `Mitgliedschaft von ${name} im Einsatz ${ev} pausieren? Das CYRIS-Konto bleibt aktiv.`,
    pauseError: 'Pausieren der Mitgliedschaft fehlgeschlagen.',
    colParticipant: 'Teilnehmer',
    unnamedAccount: 'Unbenanntes Konto',
    localTempAccount: 'Lokales temporäres Konto',
    colTeams: 'Teams',
    noTeam: 'Kein Team',
    colOpRoles: 'Einsatzrollen',
    inactiveTeam: 'inaktives Team',
    noAssignedRole: 'Keine Rolle zugewiesen',
    manageRoles: 'Rollen verwalten',
    colPlatformRoles: 'Plattformrollen',
    colStatus: 'Status',
    accountUnavailable: 'Konto nicht verfügbar',
    active: 'Aktiv',
    inactiveMembership: 'Inaktive Mitgliedschaft',
    pauseMembership: 'Mitgliedschaft pausieren',
    activateMembership: 'Mitgliedschaft aktivieren',
    colJoined: 'Beigetreten',
    colActions: 'Aktionen',
    previewTooltip: 'Diesen Einsatz mit den Rechten des Teilnehmers schreibgeschützt ansehen',
    opening: 'Wird geöffnet…',
    viewAs: 'Ansehen als',
    operationLabel: 'Einsatz',
    selectOpAria: 'Einsatz auswählen',
    allLdapOption: 'Alle LDAP-Konten (ohne Einsatz)',
    selectOpOption: 'Einsatz auswählen',
    searchAria: 'Teilnehmer, Team oder Rolle suchen',
    searchPlaceholder: 'Name, E-Mail, Team oder Rolle…',
    statusFilterAria: 'Nach Status filtern',
    allStatuses: 'Alle Status',
    unavailableAccount: 'Nicht verfügbares Konto',
    teamFilterAria: 'Nach Team filtern',
    allTeams: 'Alle Teams',
    roleFilterAria: 'Nach Rolle filtern',
    allRoles: 'Alle Rollen',
    clearFilters: 'Filter zurücksetzen',
    refresh: 'Aktualisieren',
    updated: 'Aktualisiert',
    ldapGlobalHint: 'Der LDAP-Kontostatus ist global verfügbar. Wählen Sie oben einen Einsatz für Teams und Rollen.',
    selectOpTitle: 'Einsatz auswählen',
    selectOpDesc: 'Zeigt Teilnehmer, Teams und zugewiesene Rollen.',
    overviewAria: 'Teilnehmerübersicht',
    inactiveMemberships: 'Inaktive Mitgliedschaften',
    unavailableAccounts: 'Nicht verfügbare Konten',
    participantsWord: 'Teilnehmer',
    noParticipants: 'Keine Teilnehmer',
    tryDiffFilter: 'Ändern Sie Suche oder Filter.',
    noParticipantsYet: 'Dieser Einsatz hat noch keine Teilnehmer.',
    roleModalTitle: 'Rollen des Teilnehmers',
    close: 'Schließen',
    noAssignedRolesPeriod: 'Keine zugewiesenen Rollen.',
    inactiveTeamIneffective: 'Inaktives Team – Zuweisung unwirksam',
    notBoundTeam: 'Nicht an ein Team gebunden',
    remove: 'Entfernen',
    addRole: 'Rolle hinzufügen',
    loadingRoles: 'Rollen werden geladen…',
    roleLabel: 'Rolle',
    selectRole: 'Rolle auswählen',
    teamBinding: 'Teambindung',
    noTeamBinding: 'Keine Teambindung',
    teamBindingNote: 'Teamgebundene Rollen werden bei Beendigung der Teammitgliedschaft unwirksam.',
    permissionsInRole: 'Berechtigungen in der Rolle',
    duplicateGrant: 'Diese Zuweisung existiert bereits.',
    assignRole: 'Rolle zuweisen',
    previewDialogDesc: 'Für 15 Minuten nutzen Sie die Rechte dieses Teilnehmers in einem Einsatz. Änderungen und Exporte sind gesperrt.',
    previewReason: 'Grund für die Vorschau',
    cancel: 'Abbrechen',
    startPreview: 'Vorschau starten',
    accountsTab: 'Lokale & Plattformkonten',
    confirmActionTitle: 'Aktion bestätigen',
    confirmAction: 'Bestätigen',
    compactListLabel: 'Teilnehmerliste',
  },
  pl: {
    pageTitle: 'Użytkownicy i dostępy',
    previewTitle: 'Podgląd uczestnika',
    previewBlockedDesc: 'Zarządzanie użytkownikami jest niedostępne w trybie podglądu. Zakończ podgląd, aby wrócić do administracji.',
    loadMembersError: 'Nie udało się załadować uczestników.',
    membersUnavailable: 'Lista uczestników jest niedostępna.',
    refreshingRoster: 'Trwa sprawdzanie listy uczestników. Zmiany są tymczasowo wyłączone.',
    staleRoster: 'Nie udało się odświeżyć listy. Wyświetlana jest ostatnia wczytana lista; zmiany są wyłączone.',
    loadRolesError: 'Nie udało się załadować ról.',
    confirmRevokeRole: 'Usunąć to konkretne przypisanie roli?',
    roleUpdateFailed: 'Zmiana roli nie powiodła się.',
    removeCommandRole: 'Odbierz rolę sztabu',
    grantCommandRole: 'Nadaj rolę dowodzenia',
    confirmRevokeCommand: 'Odebrać rolę sztabu użytkownikowi ',
    confirmGrantCommand: 'Przyznać rolę dowodzenia użytkownikowi ',
    previewOpenError: 'Nie można otworzyć podglądu.',
    previewFailed: 'Podgląd nie powiódł się.',
    confirmReactivate: (target, ev) => `Ponownie aktywować członkostwo użytkownika ${target} w operacji ${ev}?`,
    activateError: 'Nie udało się aktywować członkostwa.',
    confirmPause: (name, ev) => `Wstrzymać członkostwo użytkownika ${name} w operacji ${ev}? Konto CYRIS pozostanie aktywne.`,
    pauseError: 'Nie udało się wstrzymać członkostwa.',
    colParticipant: 'Uczestnik',
    unnamedAccount: 'Konto bez nazwy',
    localTempAccount: 'Lokalne konto tymczasowe',
    colTeams: 'Zespoły',
    noTeam: 'Bez zespołu',
    colOpRoles: 'Role w operacji',
    inactiveTeam: 'nieaktywny zespół',
    noAssignedRole: 'Brak przypisanej roli',
    manageRoles: 'Zarządzaj rolami',
    colPlatformRoles: 'Role platformy',
    colStatus: 'Status',
    accountUnavailable: 'Konto niedostępne',
    active: 'Aktywny',
    inactiveMembership: 'Nieaktywne członkostwo',
    pauseMembership: 'Wstrzymaj członkostwo',
    activateMembership: 'Aktywuj członkostwo',
    colJoined: 'Dodano',
    colActions: 'Akcje',
    previewTooltip: 'Zobacz operację z uprawnieniami uczestnika, tylko do odczytu',
    opening: 'Otwieranie…',
    viewAs: 'Zobacz jako',
    operationLabel: 'Operacja',
    selectOpAria: 'Wybierz operację',
    allLdapOption: 'Wszystkie konta LDAP (bez operacji)',
    selectOpOption: 'Wybierz operację',
    searchAria: 'Szukaj uczestnika, zespołu lub roli',
    searchPlaceholder: 'Imię, e-mail, zespół lub rola…',
    statusFilterAria: 'Filtruj według statusu',
    allStatuses: 'Wszystkie statusy',
    unavailableAccount: 'Niedostępne konto',
    teamFilterAria: 'Filtruj według zespołu',
    allTeams: 'Wszystkie zespoły',
    roleFilterAria: 'Filtruj według roli',
    allRoles: 'Wszystkie role',
    clearFilters: 'Wyczyść filtry',
    refresh: 'Odśwież',
    updated: 'Zaktualizowano',
    ldapGlobalHint: 'Status kont LDAP jest dostępny globalnie. Wybierz operację powyżej, aby zarządzać zespołami i rolami.',
    selectOpTitle: 'Wybierz operację',
    selectOpDesc: 'Wyświetli uczestników, zespoły i przypisane role.',
    overviewAria: 'Przegląd uczestników',
    inactiveMemberships: 'Nieaktywne członkostwa',
    unavailableAccounts: 'Niedostępne konta',
    participantsWord: 'uczestników',
    noParticipants: 'Brak uczestników',
    tryDiffFilter: 'Spróbuj zmienić wyszukiwanie lub filtr.',
    noParticipantsYet: 'Ta operacja nie ma jeszcze uczestników.',
    roleModalTitle: 'Role uczestnika',
    close: 'Zamknij',
    noAssignedRolesPeriod: 'Brak przypisanych ról.',
    inactiveTeamIneffective: 'Nieaktywny zespół – uprawnienie nieaktywne',
    notBoundTeam: 'Bez powiązania z zespołem',
    remove: 'Usuń',
    addRole: 'Dodaj rolę',
    loadingRoles: 'Ładowanie ról…',
    roleLabel: 'Rola',
    selectRole: 'Wybierz rolę',
    teamBinding: 'Powiązanie z zespołem',
    noTeamBinding: 'Bez powiązania z zespołem',
    teamBindingNote: 'Uprawnienia przypisane do zespołu wygasają po zakończeniu członkostwa w zespole.',
    permissionsInRole: 'uprawnień w roli',
    duplicateGrant: 'To przypisanie roli już istnieje.',
    assignRole: 'Przypisz rolę',
    previewDialogDesc: 'Przez 15 minut użyjesz uprawnień tego uczestnika w jednej operacji. Zmiany i eksporty są zablokowane.',
    previewReason: 'Powód podglądu',
    cancel: 'Anuluj',
    startPreview: 'Uruchom podgląd',
    accountsTab: 'Konta lokalne i platformowe',
    confirmActionTitle: 'Potwierdź akcję',
    confirmAction: 'Potwierdź',
    compactListLabel: 'Lista uczestników',
  },
};

export function getAdminUsersCopy(locale: string | undefined): AdminUsersCopy {
  return COPY[resolveAdminLocale(locale)];
}
