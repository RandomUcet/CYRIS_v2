'use client';

import { useEffect, useState, type FormEvent } from 'react';
import Link from 'next/link';
import { AlertTriangle, Check, LockKeyhole, RefreshCw, Search, ShieldCheck, UserRoundCheck, UserRoundX } from 'lucide-react';
import type { EventResponse, LdapTeamAccount, LdapTeamAssignment } from '@cyris/contracts';
import { useAuth } from '@/contexts/AuthContext';
import { usePreferences } from '@/contexts/PreferencesContext';
import { apiClient } from '@/lib/api-client';
import { isLdapStatusConfirmationValid, ldapAccountAction } from '@/lib/ldap-account-policy';
import { resolveAdminLocale, type AdminLocale } from '@/app/admin/units/admin-units-copy';
import { ExerciseTeamRoles, useTeamCatalogs } from './ExerciseTeamRoles';
import styles from './LdapTeams.module.css';

type StatusFilter = 'ALL' | 'ACTIVE' | 'DISABLED';

interface LdapCopy {
  saveAssignErr: string;
  assignSaved: string;
  saveFailed: string;
  statusChangeErr: string;
  reactivatedMsg: string;
  disabledMsg: string;
  statusFailed: string;
  activeAccount: string;
  disabledAccount: string;
  detailAria: string;
  kicker: string;
  providerPrefix: string;
  providerDisabled: string;
  providerEnabled: string;
  lastSignInPrefix: string;
  noneRecorded: string;
  accessHeading: string;
  accessScope: string;
  viewAudit: string;
  providerMissingWarn: string;
  providerDisabledWarn: string;
  platformAdminWarn: string;
  multiIdentityWarn: string;
  selfWarn: string;
  disableBtn: string;
  reactivateBtn: string;
  confirmDisable: string;
  confirmEnable: string;
  confirmDisableDesc: string;
  confirmEnableDesc: string;
  reasonLabel: string;
  reasonPlaceholder: string;
  emailConfirmLabel: string;
  saving: string;
  confirmStatus: string;
  cancel: string;
  exerciseSectionTitle: string;
  activeMembership: string;
  inactiveMembership: string;
  noMembership: string;
  currentTeamsPrefix: string;
  none: string;
  providerMissingAssign: string;
  closedAssign: string;
  disabledAssign: string;
  assignmentSource: string;
  modeDirectory: string;
  modeManual: string;
  modeUnassigned: string;
  modeDirectoryDesc: string;
  modeUnassignedDesc: string;
  saveAssignment: string;
  noExerciseTitle: string;
  noExerciseDesc: string;
  loadErr: string;
  workspaceAria: string;
  heading: string;
  subtitle: string;
  refresh: string;
  searchAria: string;
  searchPlaceholder: string;
  statusFilter: string;
  allAccounts: string;
  active: string;
  disabled: string;
  withoutTeam: string;
  retry: string;
  pageLabel: string;
  accountsCountLabel: string;
  loadingList: string;
  listAria: string;
  adminBadge: string;
  inExerciseBadge: string;
  noMatches: string;
  prev: string;
  next: string;
  selectTitle: string;
  selectDesc: string;
}

const COPY: Record<AdminLocale, LdapCopy> = {
  cs: {
    saveAssignErr: 'Nepodařilo se uložit přiřazení.',
    assignSaved: 'Zařazení uživatele bylo uloženo.',
    saveFailed: 'Uložení selhalo.',
    statusChangeErr: 'Změna stavu účtu selhala.',
    reactivatedMsg: 'LDAP účet byl znovu aktivován.',
    disabledMsg: 'LDAP účet byl deaktivován. Platné relace uživateli přístup neumožní.',
    statusFailed: 'Změna stavu selhala.',
    activeAccount: 'Aktivní účet',
    disabledAccount: 'Deaktivovaný účet',
    detailAria: 'Detail LDAP účtu',
    kicker: 'Identita v adresáři',
    providerPrefix: 'Poskytovatel: ',
    providerDisabled: 'Přihlášení přes něj je vypnuto',
    providerEnabled: 'LDAP přihlášení povoleno',
    lastSignInPrefix: 'Poslední přihlášení: ',
    noneRecorded: 'dosud žádné',
    accessHeading: 'Přístup do CYRIS',
    accessScope: 'Toto nastavení platí pro celou platformu, nikoliv jen pro vybrané cvičení.',
    viewAudit: 'Zobrazit audit změn tohoto účtu',
    providerMissingWarn: 'Původní LDAP poskytovatel byl odstraněn. Účet a audit zůstávají v CYRIS. Pro další přihlášení je nutné obnovit správnou identitu.',
    providerDisabledWarn: 'Poskytovatel LDAP je vypnutý. Aktivace uživatelského účtu sama o sobě neobnoví možnost přihlášení.',
    platformAdminWarn: 'Účet má oprávnění správce platformy. Před deaktivací mu nejprve odeberte tuto roli.',
    multiIdentityWarn: 'Účet má více přihlašovacích identit. Globální stav nejde bezpečně změnit v tomto editoru.',
    selfWarn: 'Vlastní účet není možné deaktivovat.',
    disableBtn: 'Deaktivovat účet',
    reactivateBtn: 'Znovu aktivovat účet',
    confirmDisable: 'Potvrzení deaktivace',
    confirmEnable: 'Potvrzení reaktivace',
    confirmDisableDesc: 'Uživatel ztratí přístup ke všem cvičením. Záznamy a audit zůstanou zachovány.',
    confirmEnableDesc: 'Uživatel se bude moci znovu přihlásit, pokud jeho LDAP přihlášení platí.',
    reasonLabel: 'Důvod změny (min. 8 znaků)',
    reasonPlaceholder: 'Např. ukončení účasti na cvičení',
    emailConfirmLabel: 'Pro potvrzení opište e-mail účtu',
    saving: 'Ukládám…',
    confirmStatus: 'Potvrdit změnu stavu',
    cancel: 'Zrušit',
    exerciseSectionTitle: 'Zařazení v aktuálním cvičení',
    activeMembership: 'Aktivní členství',
    inactiveMembership: 'Neaktivní členství',
    noMembership: 'Bez členství',
    currentTeamsPrefix: 'Současné týmy: ',
    none: 'žádné',
    providerMissingAssign: 'Původní LDAP poskytovatel již neexistuje. Týmy a role nelze měnit, dokud nebude identita obnovena.',
    closedAssign: 'Cvičení je uzavřené, přiřazení nelze měnit.',
    disabledAssign: 'Nejdříve znovu aktivujte uživatelský účet.',
    assignmentSource: 'Zdroj přiřazení',
    modeDirectory: 'Automaticky podle LDAP skupin',
    modeManual: 'Ručně vybraný tým a role',
    modeUnassigned: 'Bez automatického zařazení',
    modeDirectoryDesc: 'Použijí se známé LDAP skupiny. Příští úspěšné přihlášení aktualizuje jejich stav.',
    modeUnassignedDesc: 'Odebere se jen automatické LDAP zařazení pro toto cvičení. Ruční oprávnění zůstávají.',
    saveAssignment: 'Uložit zařazení',
    noExerciseTitle: 'Zařazení do cvičení',
    noExerciseDesc: 'Vyberte cvičení nahoře, pokud chcete spravovat týmy a role. Stav LDAP účtu můžete spravovat i bez něj.',
    loadErr: 'Účty nelze načíst.',
    workspaceAria: 'Správa LDAP účtů',
    heading: 'LDAP účty a přístupy',
    subtitle: 'Účty přihlášené alespoň jednou přes LDAP. Správa přihlášení je oddělená od členství v cvičení.',
    refresh: 'Obnovit',
    searchAria: 'Hledat LDAP uživatele',
    searchPlaceholder: 'Jméno nebo e-mail…',
    statusFilter: 'Stav účtu',
    allAccounts: 'Všechny účty',
    active: 'Aktivní',
    disabled: 'Deaktivované',
    withoutTeam: 'Bez aktivního týmu v cvičení',
    retry: 'Zkusit znovu',
    pageLabel: 'Strana',
    accountsCountLabel: 'Účtů',
    loadingList: 'Načítání LDAP účtů…',
    listAria: 'LDAP účty',
    adminBadge: 'Správce',
    inExerciseBadge: 'V cvičení',
    noMatches: 'Žádný účet neodpovídá filtrům.',
    prev: 'Předchozí',
    next: 'Další',
    selectTitle: 'Vyberte účet vlevo',
    selectDesc: 'Vyberte uživatele pro kontrolu přístupu, posledního přihlášení a změnu stavu účtu. Týmy a role se spravují v konkrétním cvičení.',
  },
  en: {
    saveAssignErr: 'Unable to save assignment.',
    assignSaved: 'User assignment saved.',
    saveFailed: 'Save failed.',
    statusChangeErr: 'Account status change failed.',
    reactivatedMsg: 'LDAP account reactivated.',
    disabledMsg: 'LDAP account disabled. Existing sessions can no longer authorize access.',
    statusFailed: 'Status change failed.',
    activeAccount: 'Active account',
    disabledAccount: 'Disabled account',
    detailAria: 'LDAP account detail',
    kicker: 'Directory identity',
    providerPrefix: 'Provider: ',
    providerDisabled: 'Provider disabled',
    providerEnabled: 'LDAP sign-in enabled',
    lastSignInPrefix: 'Last sign-in: ',
    noneRecorded: 'none recorded',
    accessHeading: 'CYRIS account access',
    accessScope: 'This status applies to the entire platform, not just this exercise.',
    viewAudit: 'View this account’s change history',
    providerMissingWarn: 'The original LDAP provider was removed. This CYRIS account and its audit history remain, but sign-in requires a valid identity provider.',
    providerDisabledWarn: 'This LDAP provider is disabled. Enabling the CYRIS user account alone will not restore sign-in.',
    platformAdminWarn: 'Account has platform administration access. Revoke its administrator role before disabling it.',
    multiIdentityWarn: 'This user has multiple sign-in identities. Global account status cannot safely be changed here.',
    selfWarn: 'You cannot disable your own account.',
    disableBtn: 'Disable account',
    reactivateBtn: 'Reactivate account',
    confirmDisable: 'Confirm account deactivation',
    confirmEnable: 'Confirm reactivation',
    confirmDisableDesc: 'The user loses access to all exercises. Records and audit history are retained.',
    confirmEnableDesc: 'The user can sign in again if their directory credentials are valid.',
    reasonLabel: 'Reason for change (min. 8 characters)',
    reasonPlaceholder: 'E.g. exercise participation ended',
    emailConfirmLabel: 'Type the account email to confirm',
    saving: 'Saving…',
    confirmStatus: 'Confirm status change',
    cancel: 'Cancel',
    exerciseSectionTitle: 'Assignment in selected exercise',
    activeMembership: 'Active membership',
    inactiveMembership: 'Inactive membership',
    noMembership: 'No membership',
    currentTeamsPrefix: 'Current teams: ',
    none: 'none',
    providerMissingAssign: 'The original LDAP provider no longer exists. Restore the identity provider before changing teams or roles.',
    closedAssign: 'Exercise is closed; assignments cannot change.',
    disabledAssign: 'Reactivate the user account before changing assignments.',
    assignmentSource: 'Assignment source',
    modeDirectory: 'Automatic from LDAP groups',
    modeManual: 'Manual team and role',
    modeUnassigned: 'No automatic assignment',
    modeDirectoryDesc: 'Known LDAP groups apply; the next successful sign-in refreshes them.',
    modeUnassignedDesc: 'Only the directory-managed assignment for this exercise is removed; independent grants remain.',
    saveAssignment: 'Save assignment',
    noExerciseTitle: 'Exercise assignment',
    noExerciseDesc: 'Choose an exercise above to manage teams and roles. LDAP account status is available globally.',
    loadErr: 'Could not load accounts.',
    workspaceAria: 'LDAP account management',
    heading: 'LDAP accounts & access',
    subtitle: 'Accounts that have signed in through LDAP. Global sign-in status is separate from exercise membership.',
    refresh: 'Refresh',
    searchAria: 'Search LDAP users',
    searchPlaceholder: 'Name or email…',
    statusFilter: 'Account status',
    allAccounts: 'All accounts',
    active: 'Active',
    disabled: 'Disabled',
    withoutTeam: 'Without an active team in exercise',
    retry: 'Retry',
    pageLabel: 'Page',
    accountsCountLabel: 'Accounts',
    loadingList: 'Loading LDAP accounts…',
    listAria: 'LDAP accounts',
    adminBadge: 'Admin',
    inExerciseBadge: 'In exercise',
    noMatches: 'No accounts match these filters.',
    prev: 'Previous',
    next: 'Next',
    selectTitle: 'Select an account',
    selectDesc: 'Select a user to inspect access, last sign-in and account state. Team and role assignments require an exercise.',
  },
  de: {
    saveAssignErr: 'Zuweisung konnte nicht gespeichert werden.',
    assignSaved: 'Benutzerzuweisung gespeichert.',
    saveFailed: 'Speichern fehlgeschlagen.',
    statusChangeErr: 'Statusänderung fehlgeschlagen.',
    reactivatedMsg: 'LDAP-Konto wurde reaktiviert.',
    disabledMsg: 'LDAP-Konto wurde deaktiviert. Bestehende Sitzungen ermöglichen keinen Zugriff mehr.',
    statusFailed: 'Statusänderung fehlgeschlagen.',
    activeAccount: 'Aktives Konto',
    disabledAccount: 'Deaktiviertes Konto',
    detailAria: 'Details zum LDAP-Konto',
    kicker: 'Verzeichnisidentität',
    providerPrefix: 'Anbieter: ',
    providerDisabled: 'Anbieter deaktiviert',
    providerEnabled: 'LDAP-Anmeldung aktiviert',
    lastSignInPrefix: 'Letzte Anmeldung: ',
    noneRecorded: 'noch keine',
    accessHeading: 'CYRIS-Kontozugriff',
    accessScope: 'Dieser Status gilt plattformweit, nicht nur für diese Übung.',
    viewAudit: 'Änderungshistorie dieses Kontos anzeigen',
    providerMissingWarn: 'Der ursprüngliche LDAP-Anbieter wurde entfernt. Konto und Audit bleiben erhalten, für die Anmeldung ist jedoch ein gültiger Anbieter erforderlich.',
    providerDisabledWarn: 'Dieser LDAP-Anbieter ist deaktiviert. Das Aktivieren des Kontos allein stellt die Anmeldung nicht wieder her.',
    platformAdminWarn: 'Das Konto besitzt Plattformadministratorrechte. Entziehen Sie diese Rolle vor der Deaktivierung.',
    multiIdentityWarn: 'Dieser Benutzer hat mehrere Anmeldeidentitäten. Der globale Kontostatus kann hier nicht sicher geändert werden.',
    selfWarn: 'Sie können Ihr eigenes Konto nicht deaktivieren.',
    disableBtn: 'Konto deaktivieren',
    reactivateBtn: 'Konto reaktivieren',
    confirmDisable: 'Deaktivierung bestätigen',
    confirmEnable: 'Reaktivierung bestätigen',
    confirmDisableDesc: 'Der Benutzer verliert den Zugriff auf alle Übungen. Datensätze und Audit bleiben erhalten.',
    confirmEnableDesc: 'Der Benutzer kann sich wieder anmelden, sofern seine Verzeichnisdaten gültig sind.',
    reasonLabel: 'Grund für die Änderung (mind. 8 Zeichen)',
    reasonPlaceholder: 'Z. B. Teilnahme an der Übung beendet',
    emailConfirmLabel: 'Geben Sie zur Bestätigung die E-Mail des Kontos ein',
    saving: 'Wird gespeichert…',
    confirmStatus: 'Statusänderung bestätigen',
    cancel: 'Abbrechen',
    exerciseSectionTitle: 'Zuweisung in der ausgewählten Übung',
    activeMembership: 'Aktive Mitgliedschaft',
    inactiveMembership: 'Inaktive Mitgliedschaft',
    noMembership: 'Keine Mitgliedschaft',
    currentTeamsPrefix: 'Aktuelle Teams: ',
    none: 'keine',
    providerMissingAssign: 'Der ursprüngliche LDAP-Anbieter existiert nicht mehr. Stellen Sie ihn wieder her, bevor Sie Teams oder Rollen ändern.',
    closedAssign: 'Übung ist geschlossen; Zuweisungen können nicht geändert werden.',
    disabledAssign: 'Reaktivieren Sie zuerst das Benutzerkonto.',
    assignmentSource: 'Zuweisungsquelle',
    modeDirectory: 'Automatisch aus LDAP-Gruppen',
    modeManual: 'Manuelles Team und Rolle',
    modeUnassigned: 'Keine automatische Zuweisung',
    modeDirectoryDesc: 'Bekannte LDAP-Gruppen gelten; die nächste Anmeldung aktualisiert ihren Stand.',
    modeUnassignedDesc: 'Nur die automatisch verwaltete LDAP-Zuweisung für diese Übung wird entfernt; manuelle Berechtigungen bleiben erhalten.',
    saveAssignment: 'Zuweisung speichern',
    noExerciseTitle: 'Übungszuweisung',
    noExerciseDesc: 'Wählen Sie oben eine Übung für Teams und Rollen. Der LDAP-Kontostatus ist global verfügbar.',
    loadErr: 'Konten konnten nicht geladen werden.',
    workspaceAria: 'LDAP-Kontoverwaltung',
    heading: 'LDAP-Konten & Zugriffe',
    subtitle: 'Konten, die sich mindestens einmal über LDAP angemeldet haben. Der Anmeldestatus ist von der Übungsmitgliedschaft getrennt.',
    refresh: 'Aktualisieren',
    searchAria: 'LDAP-Benutzer suchen',
    searchPlaceholder: 'Name oder E-Mail…',
    statusFilter: 'Kontostatus',
    allAccounts: 'Alle Konten',
    active: 'Aktiv',
    disabled: 'Deaktiviert',
    withoutTeam: 'Ohne aktives Team in der Übung',
    retry: 'Erneut versuchen',
    pageLabel: 'Seite',
    accountsCountLabel: 'Konten',
    loadingList: 'LDAP-Konten werden geladen…',
    listAria: 'LDAP-Konten',
    adminBadge: 'Admin',
    inExerciseBadge: 'In Übung',
    noMatches: 'Keine Konten entsprechen diesen Filtern.',
    prev: 'Zurück',
    next: 'Weiter',
    selectTitle: 'Konto links auswählen',
    selectDesc: 'Wählen Sie einen Benutzer aus, um Zugriff, letzte Anmeldung und Kontostatus zu prüfen.',
  },
  pl: {
    saveAssignErr: 'Nie udało się zapisać przypisania.',
    assignSaved: 'Przypisanie użytkownika zostało zapisane.',
    saveFailed: 'Zapis nie powiódł się.',
    statusChangeErr: 'Nie udało się zmienić statusu konta.',
    reactivatedMsg: 'Konto LDAP zostało ponownie aktywowane.',
    disabledMsg: 'Konto LDAP zostało wyłączone. Istniejące sesje nie pozwalają już na dostęp.',
    statusFailed: 'Zmiana statusu nie powiodła się.',
    activeAccount: 'Aktywne konto',
    disabledAccount: 'Wyłączone konto',
    detailAria: 'Szczegóły konta LDAP',
    kicker: 'Tożsamość w katalogu',
    providerPrefix: 'Dostawca: ',
    providerDisabled: 'Dostawca wyłączony',
    providerEnabled: 'Logowanie LDAP włączone',
    lastSignInPrefix: 'Ostatnie logowanie: ',
    noneRecorded: 'brak zapisu',
    accessHeading: 'Dostęp do konta CYRIS',
    accessScope: 'Ten status dotyczy całej platformy, nie tylko wybranego ćwiczenia.',
    viewAudit: 'Zobacz historię zmian tego konta',
    providerMissingWarn: 'Oryginalny dostawca LDAP został usunięty. Konto i audyt pozostają w CYRIS, ale logowanie wymaga ważnego dostawcy tożsamości.',
    providerDisabledWarn: 'Ten dostawca LDAP jest wyłączony. Samo włączenie konta CYRIS nie przywróci logowania.',
    platformAdminWarn: 'Konto posiada uprawnienia administratora platformy. Odbierz tę rolę przed wyłączeniem.',
    multiIdentityWarn: 'Użytkownik ma wiele metod logowania. Globalnego statusu nie można tu bezpiecznie zmienić.',
    selfWarn: 'Nie możesz wyłączyć własnego konta.',
    disableBtn: 'Wyłącz konto',
    reactivateBtn: 'Aktywuj ponownie konto',
    confirmDisable: 'Potwierdź wyłączenie konta',
    confirmEnable: 'Potwierdź ponowną aktywację',
    confirmDisableDesc: 'Użytkownik utraci dostęp do wszystkich ćwiczeń. Dane i historia audytu zostaną zachowane.',
    confirmEnableDesc: 'Użytkownik będzie mógł się ponownie zalogować, jeśli jego dane katalogowe są ważne.',
    reasonLabel: 'Powód zmiany (min. 8 znaków)',
    reasonPlaceholder: 'Np. zakończenie udziału w ćwiczeniu',
    emailConfirmLabel: 'Wpisz e-mail konta, aby potwierdzić',
    saving: 'Zapisywanie…',
    confirmStatus: 'Potwierdź zmianę statusu',
    cancel: 'Anuluj',
    exerciseSectionTitle: 'Przypisanie w wybranym ćwiczeniu',
    activeMembership: 'Aktywne członkostwo',
    inactiveMembership: 'Nieaktywne członkostwo',
    noMembership: 'Brak członkostwa',
    currentTeamsPrefix: 'Obecne zespoły: ',
    none: 'brak',
    providerMissingAssign: 'Oryginalny dostawca LDAP już nie istnieje. Przywróć dostawcę przed zmianą zespołów lub ról.',
    closedAssign: 'Ćwiczenie jest zamknięte; nie można zmieniać przypisań.',
    disabledAssign: 'Najpierw ponownie aktywuj konto użytkownika.',
    assignmentSource: 'Źródło przypisania',
    modeDirectory: 'Automatycznie na podstawie grup LDAP',
    modeManual: 'Ręcznie wybrany zespół i rola',
    modeUnassigned: 'Bez automatycznego przypisania',
    modeDirectoryDesc: 'Stosowane są znane grupy LDAP; kolejne udane logowanie odświeży ich stan.',
    modeUnassignedDesc: 'Usuwane jest tylko automatyczne przypisanie LDAP dla tego ćwiczenia; ręczne uprawnienia pozostają.',
    saveAssignment: 'Zapisz przypisanie',
    noExerciseTitle: 'Przypisanie do ćwiczenia',
    noExerciseDesc: 'Wybierz ćwiczenie powyżej, aby zarządzać zespołami i rolami. Status konta LDAP jest dostępny globalnie.',
    loadErr: 'Nie można wczytać kont.',
    workspaceAria: 'Zarządzanie kontami LDAP',
    heading: 'Konta i dostępy LDAP',
    subtitle: 'Konta, które zalogowały się co najmniej raz przez LDAP. Status logowania jest oddzielny od członkostwa w ćwiczeniu.',
    refresh: 'Odśwież',
    searchAria: 'Szukaj użytkowników LDAP',
    searchPlaceholder: 'Imię lub e-mail…',
    statusFilter: 'Status konta',
    allAccounts: 'Wszystkie konta',
    active: 'Aktywne',
    disabled: 'Wyłączone',
    withoutTeam: 'Bez aktywnego zespołu w ćwiczeniu',
    retry: 'Spróbuj ponownie',
    pageLabel: 'Strona',
    accountsCountLabel: 'Konta',
    loadingList: 'Ładowanie kont LDAP…',
    listAria: 'Konta LDAP',
    adminBadge: 'Admin',
    inExerciseBadge: 'W ćwiczeniu',
    noMatches: 'Żadne konto nie pasuje do filtrów.',
    prev: 'Poprzednia',
    next: 'Następna',
    selectTitle: 'Wybierz konto po lewej',
    selectDesc: 'Wybierz użytkownika, aby sprawdzić dostęp, ostatnie logowanie i stan konta. Zespoły i role wymagają wybranego ćwiczenia.',
  },
};

function AccountEditor({ account, event, actorId, busy, setBusy, onChanged }: {
  account: LdapTeamAccount;
  event?: EventResponse;
  actorId: string;
  busy: boolean;
  setBusy: (value: boolean) => void;
  onChanged: (message: string) => void;
}) {
  const {locale,formatTime} = usePreferences();
  const cs = locale === 'cs';
  const copy = COPY[resolveAdminLocale(locale)];
  const [mode,setMode] = useState<LdapTeamAssignment['mode']>(account.assignment.mode);
  const [unitId,setUnitId] = useState(account.assignment.mode === 'MANUAL' ? account.assignment.unitId : '');
  const [roleId,setRoleId] = useState(account.assignment.mode === 'MANUAL' ? account.assignment.roleId : '');
  const [error,setError] = useState('');
  const [action,setAction] = useState<'ENABLE'|'DISABLE'|null>(null);
  const [reason,setReason] = useState('');
  const [emailConfirmation,setEmailConfirmation] = useState('');
  const {catalogs,retry} = useTeamCatalogs(mode === 'MANUAL' && event ? [event.id] : []);
  const catalog = event ? catalogs[event.id] : undefined;
  const lifecycle = ldapAccountAction(account, actorId);
  const closed = !event || event.status === 'ARCHIVED' || event.status === 'CLOSED';
  const canAssign = Boolean(event) && account.userStatus === 'ACTIVE' && !closed && !account.providerMissing;
  const validManual = mode !== 'MANUAL' || Boolean(catalog?.units.some(unit=>unit.id===unitId) &&
    catalog.roles.some(role=>role.id===roleId));
  const changed = account.assignment.mode !== mode ||
    (mode === 'MANUAL' && account.assignment.mode === 'MANUAL' &&
      (account.assignment.unitId !== unitId || account.assignment.roleId !== roleId));

  async function saveAssignment(e:FormEvent) {
    e.preventDefault();
    if (busy || !event || !canAssign || !validManual || !changed) return;
    setError('');setBusy(true);
    try {
      const choice:LdapTeamAssignment = mode === 'MANUAL' ? {mode,unitId,roleId} : {mode};
      const result = await apiClient.setLdapTeamAssignment(account.identityId,event.id,choice);
      if(!result.ok)throw new Error(result.error || copy.saveAssignErr);
      onChanged(copy.assignSaved);
    } catch(e) {setError(e instanceof Error?e.message:copy.saveFailed);}
    finally {setBusy(false);}
  }

  async function applyStatus(e:FormEvent) {
    e.preventDefault();
    if(busy || !action || !isLdapStatusConfirmationValid(account.email,emailConfirmation,reason))return;
    const enabled = action === 'ENABLE';
    if((enabled && lifecycle !== 'ENABLE') || (!enabled && lifecycle !== 'DISABLE'))return;
    setError('');setBusy(true);
    try {
      const result=await apiClient.setLdapAccountEnabled(account.identityId,enabled,reason.trim());
      if(!result.ok || !result.data)throw new Error(result.error || copy.statusChangeErr);
      setAction(null);setReason('');setEmailConfirmation('');
      onChanged(enabled ? copy.reactivatedMsg : copy.disabledMsg);
    }catch(e){setError(e instanceof Error?e.message:copy.statusFailed);}
    finally{setBusy(false);}
  }

  const statusLabel=account.userStatus==='ACTIVE'?copy.activeAccount:copy.disabledAccount;

  return <article className={styles.detail} aria-label={copy.detailAria}>
    <div className={styles.detailHeading}>
      <div>
        <span className={styles.kicker}>{copy.kicker}</span>
        <h3>{account.displayName}</h3>
        <p>{account.email}</p>
        <p className={styles.meta}>{copy.providerPrefix}{account.providerName}
          {' · '}{account.providerEnabled===false
            ?copy.providerDisabled
            :copy.providerEnabled}</p>
        <p className={styles.meta}>{copy.lastSignInPrefix}
          {account.lastLoginAt ? formatTime(account.lastLoginAt) : copy.noneRecorded}</p>
      </div>
      <span className={account.userStatus==='ACTIVE'?styles.stateActive:styles.stateDisabled}>
        {statusLabel}
      </span>
    </div>
    {error&&<p className={styles.error} role="alert">{error}</p>}

    <section className={styles.detailSection}>
      <h4>{copy.accessHeading}</h4>
      <p>{copy.accessScope}</p>
      <Link className={styles.secondaryButton} href={'/admin/audit?resourceId='+encodeURIComponent(account.userId)}>
        {copy.viewAudit}
      </Link>
      {account.providerMissing&&<p className={styles.warning}><AlertTriangle size={16}/>
        {copy.providerMissingWarn}</p>}
      {!account.providerMissing&&account.providerEnabled===false&&<p className={styles.warning}><AlertTriangle size={16}/>
        {copy.providerDisabledWarn}</p>}
      {account.platformAdmin&&<p className={styles.warning}><ShieldCheck size={16}/>
        {copy.platformAdminWarn}</p>}
      {account.otherLoginMethods&&<p className={styles.warning}><AlertTriangle size={16}/>
        {copy.multiIdentityWarn}</p>}
      {lifecycle==='SELF'&&<p className={styles.warning}>
        {copy.selfWarn}</p>}
      {(lifecycle==='ENABLE'||lifecycle==='DISABLE')&&<button type="button"
        className={lifecycle==='DISABLE'?styles.dangerButton:styles.primaryButton}
        disabled={busy} onClick={()=>{setAction(lifecycle);setReason('');setEmailConfirmation('');setError('');}}>
        {lifecycle==='DISABLE'?<UserRoundX size={16}/>:<UserRoundCheck size={16}/>}
        {lifecycle==='DISABLE'?copy.disableBtn:copy.reactivateBtn}
      </button>}
      {action&&<form className={styles.confirmation} onSubmit={e=>void applyStatus(e)}>
        <strong>{action==='DISABLE'?copy.confirmDisable:copy.confirmEnable}</strong>
        <p>{action==='DISABLE'?copy.confirmDisableDesc:copy.confirmEnableDesc}</p>
        <label>{copy.reasonLabel}
          <textarea rows={3} required minLength={8} maxLength={500} value={reason} disabled={busy}
            onChange={e=>setReason(e.target.value)} placeholder={copy.reasonPlaceholder}/>
        </label>
        <label>{copy.emailConfirmLabel}
          <input type="text" autoComplete="off" spellCheck={false} required value={emailConfirmation} disabled={busy}
            onChange={e=>setEmailConfirmation(e.target.value)} placeholder={account.email}/>
        </label>
        <div className={styles.actions}>
          <button className={action==='DISABLE'?styles.dangerButton:styles.primaryButton} type="submit"
            disabled={busy||!isLdapStatusConfirmationValid(account.email,emailConfirmation,reason)}>
            {busy?copy.saving:copy.confirmStatus}
          </button>
          <button className={styles.secondaryButton} type="button" disabled={busy} onClick={()=>setAction(null)}>
            {copy.cancel}</button>
        </div>
      </form>}
    </section>

    {event?<section className={styles.detailSection}>
      <h4>{copy.exerciseSectionTitle}</h4>
      <p><strong>{event.name}</strong> · {account.membershipStatus==='ACTIVE'?copy.activeMembership
        :account.membershipStatus==='INACTIVE'?copy.inactiveMembership
          :copy.noMembership}</p>
      <p>{copy.currentTeamsPrefix}{account.units.map(u=>u.name).join(', ')||copy.none}</p>
      {!canAssign&&<p className={styles.warning}><LockKeyhole size={16}/>
        {account.providerMissing
          ?copy.providerMissingAssign
          :closed?copy.closedAssign
          :copy.disabledAssign}</p>}
      <form onSubmit={e=>void saveAssignment(e)}>
        <fieldset className={styles.fields} disabled={busy||!canAssign}>
          <label className={styles.full}>{copy.assignmentSource}
            <select value={mode} onChange={e=>{setMode(e.target.value as LdapTeamAssignment['mode']);setError('');}}>
              <option value="DIRECTORY">{copy.modeDirectory}</option>
              <option value="MANUAL">{copy.modeManual}</option>
              <option value="UNASSIGNED">{copy.modeUnassigned}</option>
            </select>
          </label>
          {mode==='MANUAL'?<ExerciseTeamRoles cs={cs} catalog={catalog} hasEvent valueKey="id"
            unit={unitId} role={roleId} onUnit={setUnitId} onRole={setRoleId} retry={retry} disabled={busy||!canAssign}/>:
            <p className={styles.full}>{mode==='DIRECTORY'?copy.modeDirectoryDesc:copy.modeUnassignedDesc}</p>}
        </fieldset>
        <div className={styles.actions}>
          <button className={styles.primaryButton} type="submit" disabled={busy||!canAssign||!validManual||!changed}>
            <Check size={15}/>{busy?copy.saving:copy.saveAssignment}</button>
        </div>
      </form>
    </section>:<section className={styles.detailSection}>
      <h4>{copy.noExerciseTitle}</h4>
      <p>{copy.noExerciseDesc}</p>
    </section>}
  </article>;
}

export function LdapTeamAssignments({event,onChanged}: {event?:EventResponse;onChanged:()=>void}) {
  const {locale}=usePreferences();
  const {currentUser}=useAuth();
  const copy = COPY[resolveAdminLocale(locale)];
  const [query,setQuery]=useState('');
  const [status,setStatus]=useState<StatusFilter>('ALL');
  const [page,setPage]=useState(1);
  const [unassigned,setUnassigned]=useState(false);
  const [revision,setRevision]=useState(0);
  const [loading,setLoading]=useState(true);
  const [error,setError]=useState('');
  const [notice,setNotice]=useState('');
  const [accounts,setAccounts]=useState<LdapTeamAccount[]>([]);
  const [hasMore,setHasMore]=useState(false);
  const [selected,setSelected]=useState('');
  const [saving,setSaving]=useState(false);
  const account=accounts.find(row=>row.identityId===selected);

  useEffect(()=>{setPage(1);},[event?.id,query,status,unassigned]);

  useEffect(()=>{
    let active=true;
    setLoading(true);setError('');
    const timeout=window.setTimeout(()=>{
      void apiClient.listLdapTeamAccounts(event?.id,query.trim(),unassigned&&Boolean(event),status,page)
        .then(res=>{
          if(!active)return;
          if(!res.ok||!res.data)throw new Error(res.error||copy.loadErr);
          setAccounts(res.data.accounts);setHasMore(res.data.hasMore);
          setSelected(previous=>res.data!.accounts.some(row=>row.identityId===previous)?previous:'');
        }).catch(e=>{if(active){
          setError(e instanceof Error?e.message:'HTTP');
          setAccounts([]);setHasMore(false);setSelected('');
        }})
        .finally(()=>{if(active)setLoading(false);});
    },query.trim()?250:0);
    return ()=>{active=false;window.clearTimeout(timeout);};
  },[event?.id,query,unassigned,status,page,revision,copy.loadErr]);

  function changed(message:string){
    setNotice(message);setRevision(n=>n+1);onChanged();
  }

  return <section className={styles.workspace} aria-label={copy.workspaceAria}>
    <div className={styles.workspaceHeader}>
      <div><h2>{copy.heading}</h2>
        <p>{copy.subtitle}</p></div>
      <button className={styles.secondaryButton} type="button" disabled={saving||loading}
        onClick={()=>setRevision(n=>n+1)}><RefreshCw size={15}/>{copy.refresh}</button>
    </div>
    <div className={styles.toolbar}>
      <label className={styles.searchField}><Search size={16} aria-hidden="true"/>
        <span className={styles.visuallyHidden}>{copy.searchAria}</span>
        <input type="search" placeholder={copy.searchPlaceholder} value={query}
          disabled={saving} maxLength={160} onChange={e=>setQuery(e.target.value)}/>
      </label>
      <label>{copy.statusFilter}
        <select value={status} disabled={saving} onChange={e=>setStatus(e.target.value as StatusFilter)}>
          <option value="ALL">{copy.allAccounts}</option>
          <option value="ACTIVE">{copy.active}</option>
          <option value="DISABLED">{copy.disabled}</option>
        </select>
      </label>
      <label className={styles.check}><input type="checkbox" disabled={saving||!event} checked={Boolean(event)&&unassigned}
        onChange={e=>setUnassigned(e.target.checked)}/>
        {copy.withoutTeam}</label>
    </div>
    {notice&&<p className={styles.notice} role="status">{notice}</p>}
    {error&&<p className={styles.error} role="alert">{error} <button type="button" onClick={()=>setRevision(n=>n+1)}>
      {copy.retry}</button></p>}
    <div className={styles.manageGrid}>
      <div className={styles.accountColumn}>
        <p className={styles.columnHeading}>{copy.pageLabel} {page} · {copy.accountsCountLabel} {loading?'…':accounts.length}
          {hasMore?' +':''}</p>
        {loading?<p className={styles.hint} role="status">{copy.loadingList}</p>
          :accounts.length?<ul className={styles.accounts} aria-label={copy.listAria}>
            {accounts.map(row=><li key={row.identityId}>
              <button type="button" disabled={saving} aria-pressed={selected===row.identityId}
                onClick={()=>{setSelected(row.identityId);setNotice('');}}>
                <strong>{row.displayName}</strong>
                <small>{row.email}</small>
                <span className={styles.accountFlags}>
                  <span data-state={row.userStatus}>{row.userStatus==='ACTIVE'?copy.active:copy.disabled}</span>
                  {row.platformAdmin&&<span>{copy.adminBadge}</span>}
                  {row.membershipStatus==='ACTIVE'&&<span>{copy.inExerciseBadge}</span>}
                </span>
              </button>
            </li>)}
          </ul>:!error&&<p className={styles.hint}>{copy.noMatches}</p>}
        {(page>1||hasMore)&&<div className={styles.pagination}>
          <button type="button" className={styles.secondaryButton} disabled={loading||saving||page<=1}
            onClick={()=>setPage(p=>Math.max(1,p-1))}>{copy.prev}</button>
          <span role="status">{copy.pageLabel} {page}</span>
          <button type="button" className={styles.secondaryButton} disabled={loading||saving||!hasMore}
            onClick={()=>setPage(p=>Math.min(1000,p+1))}>{copy.next}</button>
        </div>}
      </div>
      <div className={styles.detailColumn}>
        {account?<AccountEditor key={account.identityId+':'+account.userStatus+':'+JSON.stringify(account.assignment)}
          account={account} actorId={currentUser?.user.id??''} event={event}
          busy={saving} setBusy={setSaving} onChanged={changed}/>:
          <div className={styles.noSelection}><ShieldCheck size={30} aria-hidden="true"/>
            <h3>{copy.selectTitle}</h3>
            <p>{copy.selectDesc}</p>
          </div>}
      </div>
    </div>
  </section>;
}
