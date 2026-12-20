'use client';

import React, { useEffect, useRef, useState } from 'react';
import { Eye, KeyRound, Plus, RefreshCw, Search, ShieldAlert, ShieldCheck, UserPlus, X } from 'lucide-react';
import type {
  AdminAccountCredentialResponse,
  AdminAccountDetail,
  AdminAccountSourceFilter,
  AdminAccountStatusFilter,
  AdminAccountSummary,
  AdminAccountValidityFilter,
  AdminAccountValidityMode,
  EventResponse,
  RoleResponse,
} from '@cyris/contracts';
import { apiClient } from '@/lib/api-client';
import { usePreferences } from '@/contexts/PreferencesContext';
import { useDialogAccessibility } from '@/hooks/useDialogAccessibility';
import { DataTable, type Column } from '@/components/common/DataTable';
import { RecordInspector } from '@/components/common/RecordInspector';
import { EmptyState, ErrorState, LoadingState } from '@/components/common/StateViews';
import wsStyles from '@/components/common/OperationalWorkspace.module.css';
import { resolveAdminLocale, type AdminLocale } from '@/app/admin/units/admin-units-copy';

interface AccountsCopy {
  heading: string;
  subtitle: string;
  createBtn: string;
  searchAria: string;
  searchPlaceholder: string;
  statusFilter: string;
  sourceFilter: string;
  validityFilter: string;
  all: string;
  active: string;
  disabled: string;
  expired: string;
  permanent: string;
  temporary: string;
  refresh: string;
  totalLabel: (shown: number, total: number) => string;
  colUser: string;
  colSource: string;
  colValidity: string;
  colStatus: string;
  colLastLogin: string;
  colActions: string;
  platformAdminTag: string;
  yourAccount: string;
  noLoginYet: string;
  exercisesCount: (n: number) => string;
  expiresPrefix: string;
  noExpiry: string;
  emptyTitle: string;
  emptyDesc: string;
  loadError: string;
  actionActivate: string;
  actionDisable: string;
  actionValidity: string;
  actionResetPassword: string;
  actionRevokeSessions: string;
  actionEnroll: string;
  credentialsTitle: string;
  credentialsHint: string;
  copyPassword: string;
  copied: string;
  dismiss: string;
  createTitle: string;
  emailLabel: string;
  displayNameLabel: string;
  validityLabel: string;
  hoursLabel: string;
  optionalEnrollment: string;
  exerciseLabel: string;
  noInitialExercise: string;
  unitLabel: string;
  roleLabel: string;
  selectUnit: string;
  selectRole: string;
  cancel: string;
  save: string;
  createSubmit: string;
  validityModalTitle: string;
  confirmDisableTitle: string;
  confirmDisableDesc: (name: string) => string;
  confirmResetTitle: string;
  confirmResetDesc: (name: string) => string;
  confirmRevokeTitle: string;
  confirmRevokeDesc: (name: string) => string;
  enrollTitle: string;
  prevPage: string;
  nextPage: string;
  pageOf: (page: number, pages: number) => string;
  statusUpdated: string;
  sessionsRevoked: string;
  enrolledSuccess: string;
  clearFilters: string;
  actionInspect: string;
  actionCloseInspect: string;
  createdAtLabel: string;
  membershipsHeading: string;
  noMemberships: string;
  loadingDetail: string;
  detailError: string;
  retry: string;
  unitsLabel: string;
  rolesLabel: string;
  eventWideRole: string;
  membershipActive: string;
  membershipInactive: string;
  compactListLabel: string;
  emailField: string;
}

const COPY: Record<AdminLocale, AccountsCopy> = {
  cs: {
    heading: 'Uživatelské účty platformy',
    subtitle: 'Trvalé i dočasné lokální účty nezávislé na LDAP, správa životního cyklu a odvolání relací.',
    createBtn: 'Nový lokální účet',
    searchAria: 'Vyhledat účet',
    searchPlaceholder: 'Jméno nebo e-mail…',
    statusFilter: 'Stav účtu',
    sourceFilter: 'Zdroj účtu',
    validityFilter: 'Platnost účtu',
    all: 'Vše',
    active: 'Aktivní',
    disabled: 'Deaktivovaný',
    expired: 'Vypršelý',
    permanent: 'Trvalý',
    temporary: 'Dočasný',
    refresh: 'Obnovit',
    totalLabel: (shown, total) => `Zobrazeno ${shown} z ${total} účtů`,
    colUser: 'Uživatel',
    colSource: 'Zdroj',
    colValidity: 'Platnost',
    colStatus: 'Stav',
    colLastLogin: 'Poslední přihlášení',
    colActions: 'Akce',
    platformAdminTag: 'Správce platformy',
    yourAccount: 'Váš účet',
    noLoginYet: 'Dosud nepřihlášen',
    exercisesCount: (n) => `Cvičení: ${n}`,
    expiresPrefix: 'Do:',
    noExpiry: 'Bez časového omezení',
    emptyTitle: 'Žádné odpovídající účty',
    emptyDesc: 'Upravte vyhledávání nebo založte nový lokální účet.',
    loadError: 'Seznam uživatelských účtů se nepodařilo načíst.',
    actionActivate: 'Aktivovat',
    actionDisable: 'Deaktivovat',
    actionValidity: 'Platnost',
    actionResetPassword: 'Obnovit heslo',
    actionRevokeSessions: 'Odhlásit relace',
    actionEnroll: 'Přiřadit do cvičení',
    credentialsTitle: 'Jednorázové přihlašovací údaje',
    credentialsHint: 'Heslo se zobrazuje pouze jednou a nikam se neukládá v čitelné podobě.',
    copyPassword: 'Kopírovat heslo',
    copied: 'Zkopírováno',
    dismiss: 'Rozumím, skrýt',
    createTitle: 'Vytvořit lokální uživatelský účet',
    emailLabel: 'E-mail (přihlašovací identifikátor)',
    displayNameLabel: 'Zobrazované jméno',
    validityLabel: 'Režim platnosti',
    hoursLabel: 'Doba platnosti (hodiny, 1–8760)',
    optionalEnrollment: 'Volitelné počáteční zařazení do cvičení',
    exerciseLabel: 'Cvičení',
    noInitialExercise: 'Zatím nezařazovat do cvičení',
    unitLabel: 'Jednotka / tým',
    roleLabel: 'Role ve cvičení',
    selectUnit: 'Vyberte jednotku…',
    selectRole: 'Vyberte roli…',
    cancel: 'Zrušit',
    save: 'Uložit změnu',
    createSubmit: 'Vytvořit účet',
    validityModalTitle: 'Upravit platnost lokálního účtu',
    confirmDisableTitle: 'Deaktivovat uživatelský účet',
    confirmDisableDesc: (name) => `Opravdu deaktivovat účet „${name}“ a okamžitě ukončit všechny jeho aktivní relace?`,
    confirmResetTitle: 'Vygenerovat nové heslo',
    confirmResetDesc: (name) => `Účtu „${name}“ bude nastaveno nové heslo a stávající relace budou ukončeny.`,
    confirmRevokeTitle: 'Ukončit aktivní relace',
    confirmRevokeDesc: (name) => `Odhlásit uživatele „${name}“ ze všech aktivních prohlížečů?`,
    enrollTitle: 'Zařadit účet do cvičení',
    prevPage: 'Předchozí',
    nextPage: 'Další',
    pageOf: (page, pages) => `Strana ${page} z ${pages}`,
    statusUpdated: 'Účet byl aktualizován.',
    sessionsRevoked: 'Aktivní relace byly ukončeny.',
    enrolledSuccess: 'Účet byl zařazen do cvičení.',
    clearFilters: 'Vymazat filtry',
    actionInspect: 'Detail',
    actionCloseInspect: 'Zavřít detail',
    createdAtLabel: 'Vytvořen',
    membershipsHeading: 'Členství a role ve cvičeních',
    noMemberships: 'Účet zatím není zařazen do žádného cvičení.',
    loadingDetail: 'Načítám detail účtu…',
    detailError: 'Detail účtu se nepodařilo načíst.',
    retry: 'Zkusit znovu',
    unitsLabel: 'Týmy',
    rolesLabel: 'Role',
    eventWideRole: 'celé cvičení',
    membershipActive: 'Aktivní',
    membershipInactive: 'Neaktivní',
    compactListLabel: 'Uživatelské účty platformy',
    emailField: 'E-mail',
  },
  en: {
    heading: 'Platform user accounts',
    subtitle: 'Permanent and temporary local accounts independent of LDAP, lifecycle controls, and session revocation.',
    createBtn: 'New local account',
    searchAria: 'Search accounts',
    searchPlaceholder: 'Name or email…',
    statusFilter: 'Account status',
    sourceFilter: 'Account source',
    validityFilter: 'Account validity',
    all: 'All',
    active: 'Active',
    disabled: 'Disabled',
    expired: 'Expired',
    permanent: 'Permanent',
    temporary: 'Temporary',
    refresh: 'Refresh',
    totalLabel: (shown, total) => `Showing ${shown} of ${total} accounts`,
    colUser: 'User',
    colSource: 'Source',
    colValidity: 'Validity',
    colStatus: 'Status',
    colLastLogin: 'Last sign-in',
    colActions: 'Actions',
    platformAdminTag: 'Platform admin',
    yourAccount: 'Your account',
    noLoginYet: 'Never signed in',
    exercisesCount: (n) => `Exercises: ${n}`,
    expiresPrefix: 'Expires:',
    noExpiry: 'No expiration',
    emptyTitle: 'No matching accounts',
    emptyDesc: 'Adjust filters or create a new local account.',
    loadError: 'Unable to load user accounts.',
    actionActivate: 'Activate',
    actionDisable: 'Disable',
    actionValidity: 'Validity',
    actionResetPassword: 'Reset password',
    actionRevokeSessions: 'Revoke sessions',
    actionEnroll: 'Assign to exercise',
    credentialsTitle: 'One-time sign-in credentials',
    credentialsHint: 'This password is shown only once and is not stored in plaintext.',
    copyPassword: 'Copy password',
    copied: 'Copied',
    dismiss: 'Credentials saved, hide',
    createTitle: 'Create local user account',
    emailLabel: 'Email (sign-in identifier)',
    displayNameLabel: 'Display name',
    validityLabel: 'Validity mode',
    hoursLabel: 'Lifetime (hours, 1–8760)',
    optionalEnrollment: 'Optional initial exercise assignment',
    exerciseLabel: 'Exercise',
    noInitialExercise: 'Do not assign to an exercise yet',
    unitLabel: 'Unit / team',
    roleLabel: 'Exercise role',
    selectUnit: 'Select unit…',
    selectRole: 'Select role…',
    cancel: 'Cancel',
    save: 'Save changes',
    createSubmit: 'Create account',
    validityModalTitle: 'Update local account validity',
    confirmDisableTitle: 'Disable user account',
    confirmDisableDesc: (name) => `Disable account "${name}" and revoke all of its active sessions immediately?`,
    confirmResetTitle: 'Reset local password',
    confirmResetDesc: (name) => `Generate a new one-time password for "${name}" and revoke all active sessions?`,
    confirmRevokeTitle: 'Revoke active sessions',
    confirmRevokeDesc: (name) => `Sign "${name}" out from all active sessions?`,
    enrollTitle: 'Assign account to exercise',
    prevPage: 'Previous',
    nextPage: 'Next',
    pageOf: (page, pages) => `Page ${page} of ${pages}`,
    statusUpdated: 'Account updated.',
    sessionsRevoked: 'Active sessions revoked.',
    enrolledSuccess: 'Account assigned to exercise.',
    clearFilters: 'Clear filters',
    actionInspect: 'Detail',
    actionCloseInspect: 'Close detail',
    createdAtLabel: 'Created',
    membershipsHeading: 'Exercise memberships & roles',
    noMemberships: 'This account is not assigned to any exercise yet.',
    loadingDetail: 'Loading account detail…',
    detailError: 'Unable to load account detail.',
    retry: 'Retry',
    unitsLabel: 'Teams',
    rolesLabel: 'Roles',
    eventWideRole: 'entire exercise',
    membershipActive: 'Active',
    membershipInactive: 'Inactive',
    compactListLabel: 'Platform user accounts',
    emailField: 'Email',
  },
  de: {
    heading: 'Plattform-Benutzerkonten',
    subtitle: 'Dauerhafte und temporäre lokale Konten unabhängig von LDAP, Lebenszyklusverwaltung und Sitzungswiderruf.',
    createBtn: 'Neues lokales Konto',
    searchAria: 'Konten durchsuchen',
    searchPlaceholder: 'Name oder E-Mail…',
    statusFilter: 'Kontostatus',
    sourceFilter: 'Kontoquelle',
    validityFilter: 'Gültigkeit',
    all: 'Alle',
    active: 'Aktiv',
    disabled: 'Deaktiviert',
    expired: 'Abgelaufen',
    permanent: 'Dauerhaft',
    temporary: 'Temporär',
    refresh: 'Aktualisieren',
    totalLabel: (shown, total) => `${shown} von ${total} Konten angezeigt`,
    colUser: 'Benutzer',
    colSource: 'Quelle',
    colValidity: 'Gültigkeit',
    colStatus: 'Status',
    colLastLogin: 'Letzte Anmeldung',
    colActions: 'Aktionen',
    platformAdminTag: 'Plattform-Admin',
    yourAccount: 'Ihr Konto',
    noLoginYet: 'Noch nie angemeldet',
    exercisesCount: (n) => `Übungen: ${n}`,
    expiresPrefix: 'Bis:',
    noExpiry: 'Unbefristet',
    emptyTitle: 'Keine passenden Konten',
    emptyDesc: 'Filter anpassen oder ein neues lokales Konto anlegen.',
    loadError: 'Benutzerkonten konnten nicht geladen werden.',
    actionActivate: 'Aktivieren',
    actionDisable: 'Deaktivieren',
    actionValidity: 'Gültigkeit',
    actionResetPassword: 'Passwort zurücksetzen',
    actionRevokeSessions: 'Sitzungen widerrufen',
    actionEnroll: 'Übung zuweisen',
    credentialsTitle: 'Einmalige Anmeldedaten',
    credentialsHint: 'Dieses Passwort wird nur einmal angezeigt und nicht im Klartext gespeichert.',
    copyPassword: 'Passwort kopieren',
    copied: 'Kopiert',
    dismiss: 'Gespeichert, ausblenden',
    createTitle: 'Lokales Benutzerkonto erstellen',
    emailLabel: 'E-Mail (Anmeldekennung)',
    displayNameLabel: 'Anzeigename',
    validityLabel: 'Gültigkeitsmodus',
    hoursLabel: 'Laufzeit (Stunden, 1–8760)',
    optionalEnrollment: 'Optionale erste Übungszuweisung',
    exerciseLabel: 'Übung',
    noInitialExercise: 'Noch keiner Übung zuweisen',
    unitLabel: 'Einheit / Team',
    roleLabel: 'Übungsrolle',
    selectUnit: 'Einheit wählen…',
    selectRole: 'Rolle wählen…',
    cancel: 'Abbrechen',
    save: 'Änderungen speichern',
    createSubmit: 'Konto erstellen',
    validityModalTitle: 'Gültigkeit des lokalen Kontos ändern',
    confirmDisableTitle: 'Benutzerkonto deaktivieren',
    confirmDisableDesc: (name) => `Konto „${name}“ deaktivieren und alle aktiven Sitzungen sofort widerrufen?`,
    confirmResetTitle: 'Lokales Passwort zurücksetzen',
    confirmResetDesc: (name) => `Neues Einmalpasswort für „${name}“ erzeugen und alle Sitzungen widerrufen?`,
    confirmRevokeTitle: 'Aktive Sitzungen widerrufen',
    confirmRevokeDesc: (name) => `„${name}“ von allen aktiven Sitzungen abmelden?`,
    enrollTitle: 'Konto einer Übung zuweisen',
    prevPage: 'Zurück',
    nextPage: 'Weiter',
    pageOf: (page, pages) => `Seite ${page} von ${pages}`,
    statusUpdated: 'Konto aktualisiert.',
    sessionsRevoked: 'Aktive Sitzungen widerrufen.',
    enrolledSuccess: 'Konto der Übung zugewiesen.',
    clearFilters: 'Filter zurücksetzen',
    actionInspect: 'Detail',
    actionCloseInspect: 'Detail schließen',
    createdAtLabel: 'Erstellt',
    membershipsHeading: 'Übungsmitgliedschaften & Rollen',
    noMemberships: 'Dieses Konto ist noch keiner Übung zugewiesen.',
    loadingDetail: 'Kontodetails werden geladen…',
    detailError: 'Kontodetails konnten nicht geladen werden.',
    retry: 'Erneut versuchen',
    unitsLabel: 'Teams',
    rolesLabel: 'Rollen',
    eventWideRole: 'gesamte Übung',
    membershipActive: 'Aktiv',
    membershipInactive: 'Inaktiv',
    compactListLabel: 'Plattform-Benutzerkonten',
    emailField: 'E-Mail',
  },
  pl: {
    heading: 'Konta użytkowników platformy',
    subtitle: 'Stałe i tymczasowe konta lokalne niezależne od LDAP, zarządzanie cyklem życia oraz unieważnianie sesji.',
    createBtn: 'Nowe konto lokalne',
    searchAria: 'Szukaj kont',
    searchPlaceholder: 'Imię lub e-mail…',
    statusFilter: 'Status konta',
    sourceFilter: 'Źródło konta',
    validityFilter: 'Ważność konta',
    all: 'Wszystkie',
    active: 'Aktywne',
    disabled: 'Wyłączone',
    expired: 'Wygasłe',
    permanent: 'Stałe',
    temporary: 'Tymczasowe',
    refresh: 'Odśwież',
    totalLabel: (shown, total) => `Wyświetlono ${shown} z ${total} kont`,
    colUser: 'Użytkownik',
    colSource: 'Źródło',
    colValidity: 'Ważność',
    colStatus: 'Status',
    colLastLogin: 'Ostatnie logowanie',
    colActions: 'Akcje',
    platformAdminTag: 'Admin platformy',
    yourAccount: 'Twoje konto',
    noLoginYet: 'Brak logowań',
    exercisesCount: (n) => `Ćwiczenia: ${n}`,
    expiresPrefix: 'Do:',
    noExpiry: 'Bezterminowo',
    emptyTitle: 'Brak pasujących kont',
    emptyDesc: 'Zmień filtry lub utwórz nowe konto lokalne.',
    loadError: 'Nie udało się pobrać listy kont.',
    actionActivate: 'Aktywuj',
    actionDisable: 'Wyłącz',
    actionValidity: 'Ważność',
    actionResetPassword: 'Resetuj hasło',
    actionRevokeSessions: 'Wyloguj sesje',
    actionEnroll: 'Przypisz do ćwiczenia',
    credentialsTitle: 'Jednorazowe dane logowania',
    credentialsHint: 'Hasło jest widoczne tylko raz i nie jest przechowywane w postaci jawnej.',
    copyPassword: 'Kopiuj hasło',
    copied: 'Skopiowano',
    dismiss: 'Zapisano, ukryj',
    createTitle: 'Utwórz lokalne konto użytkownika',
    emailLabel: 'E-mail (identyfikator logowania)',
    displayNameLabel: 'Nazwa wyświetlana',
    validityLabel: 'Tryb ważności',
    hoursLabel: 'Okres ważności (godziny, 1–8760)',
    optionalEnrollment: 'Opcjonalne wstępne przypisanie do ćwiczenia',
    exerciseLabel: 'Ćwiczenie',
    noInitialExercise: 'Nie przypisuj jeszcze do ćwiczenia',
    unitLabel: 'Jednostka / zespół',
    roleLabel: 'Rola w ćwiczeniu',
    selectUnit: 'Wybierz jednostkę…',
    selectRole: 'Wybierz rolę…',
    cancel: 'Anuluj',
    save: 'Zapisz zmiany',
    createSubmit: 'Utwórz konto',
    validityModalTitle: 'Zmień ważność konta lokalnego',
    confirmDisableTitle: 'Wyłącz konto użytkownika',
    confirmDisableDesc: (name) => `Czy na pewno wyłączyć konto „${name}” i natychmiast zakończyć wszystkie jego sesje?`,
    confirmResetTitle: 'Wygeneruj nowe hasło',
    confirmResetDesc: (name) => `Wygenerować nowe hasło jednorazowe dla „${name}” i wylogować aktywne sesje?`,
    confirmRevokeTitle: 'Unieważnij aktywne sesje',
    confirmRevokeDesc: (name) => `Wylogować użytkownika „${name}” ze wszystkich aktywnych sesji?`,
    enrollTitle: 'Przypisz konto do ćwiczenia',
    prevPage: 'Poprzednia',
    nextPage: 'Następna',
    pageOf: (page, pages) => `Strona ${page} z ${pages}`,
    statusUpdated: 'Konto zostało zaktualizowane.',
    sessionsRevoked: 'Aktywne sesje zostały unieważnione.',
    enrolledSuccess: 'Konto przypisano do ćwiczenia.',
    clearFilters: 'Wyczyść filtry',
    actionInspect: 'Szczegóły',
    actionCloseInspect: 'Zamknij szczegóły',
    createdAtLabel: 'Utworzono',
    membershipsHeading: 'Członkostwa i role w ćwiczeniach',
    noMemberships: 'To konto nie jest jeszcze przypisane do żadnego ćwiczenia.',
    loadingDetail: 'Ładowanie szczegółów konta…',
    detailError: 'Nie udało się pobrać szczegółów konta.',
    retry: 'Spróbuj ponownie',
    unitsLabel: 'Zespoły',
    rolesLabel: 'Role',
    eventWideRole: 'całe ćwiczenie',
    membershipActive: 'Aktywne',
    membershipInactive: 'Nieaktywne',
    compactListLabel: 'Konta użytkowników platformy',
    emailField: 'E-mail',
  },
};

const DEFAULT_CREATE_MODE: AdminAccountValidityMode = 'TEMPORARY';
const DEFAULT_CREATE_HOURS = 72;

export function AdminAccountsManager({
  actorId,
  events,
  onChanged,
}: {
  actorId: string;
  events: EventResponse[];
  onChanged: () => void;
}) {
  const { locale, formatTime } = usePreferences();
  const formatStamp = (value: string) => formatTime(value);
  const copy = COPY[resolveAdminLocale(locale)];

  const [query, setQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<AdminAccountStatusFilter>('ALL');
  const [sourceFilter, setSourceFilter] = useState<AdminAccountSourceFilter>('ALL');
  const [validityFilter, setValidityFilter] = useState<AdminAccountValidityFilter>('ALL');
  const [page, setPage] = useState(1);
  const pageSize = 25;

  const [items, setItems] = useState<AdminAccountSummary[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [revision, setRevision] = useState(0);

  const [busy, setBusy] = useState(false);
  const [banner, setBanner] = useState('');
  const [actionError, setActionError] = useState('');
  const [credentials, setCredentials] = useState<AdminAccountCredentialResponse | null>(null);
  const [copiedPwd, setCopiedPwd] = useState(false);

  // Create modal state
  const [createOpen, setCreateOpen] = useState(false);
  const [createEmail, setCreateEmail] = useState('');
  const [createName, setCreateName] = useState('');
  const [createMode, setCreateMode] = useState<AdminAccountValidityMode>(DEFAULT_CREATE_MODE);
  const [createHours, setCreateHours] = useState(DEFAULT_CREATE_HOURS);
  const [createEventId, setCreateEventId] = useState('');
  const [createUnitId, setCreateUnitId] = useState('');
  const [createRoleId, setCreateRoleId] = useState('');
  const [eventUnits, setEventUnits] = useState<Array<{ id: string; name: string }>>([]);
  const [eventRoles, setEventRoles] = useState<Array<{ id: string; name: string }>>([]);

  // Confirm / Edit modals
  const [confirmState, setConfirmState] = useState<
    | { kind: 'disable'; account: AdminAccountSummary }
    | { kind: 'reset'; account: AdminAccountSummary }
    | { kind: 'revoke'; account: AdminAccountSummary }
    | null
  >(null);
  const [validityTarget, setValidityTarget] = useState<AdminAccountSummary | null>(null);
  const [editMode, setEditMode] = useState<AdminAccountValidityMode>(DEFAULT_CREATE_MODE);
  const [editHours, setEditHours] = useState(DEFAULT_CREATE_HOURS);

  const [enrollTarget, setEnrollTarget] = useState<AdminAccountSummary | null>(null);
  const [enrollEventId, setEnrollEventId] = useState('');
  const [enrollUnitId, setEnrollUnitId] = useState('');
  const [enrollRoleId, setEnrollRoleId] = useState('');

  // Inspector detail state
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [detail, setDetail] = useState<AdminAccountDetail | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState('');
  const [detailRevision, setDetailRevision] = useState(0);

  const lockRef = useRef(false);

  function resetCreateForm() {
    setCreateEmail('');
    setCreateName('');
    setCreateMode(DEFAULT_CREATE_MODE);
    setCreateHours(DEFAULT_CREATE_HOURS);
    setCreateEventId('');
    setCreateUnitId('');
    setCreateRoleId('');
    setActionError('');
  }

  function openCreateModal() {
    resetCreateForm();
    setCreateOpen(true);
  }

  function closeCreateModal() {
    setCreateOpen(false);
    resetCreateForm();
  }

  useDialogAccessibility(createOpen, () => {
    if (!busy) closeCreateModal();
  });
  useDialogAccessibility(Boolean(confirmState), () => {
    if (!busy) {
      setConfirmState(null);
      setActionError('');
    }
  });
  useDialogAccessibility(Boolean(validityTarget), () => {
    if (!busy) {
      setValidityTarget(null);
      setActionError('');
    }
  });
  useDialogAccessibility(Boolean(enrollTarget), () => {
    if (!busy) {
      setEnrollTarget(null);
      setActionError('');
    }
  });

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setLoadError('');
    const timer = window.setTimeout(() => {
      void apiClient
        .listAdminAccounts(
          {
            q: query.trim() || undefined,
            status: statusFilter,
            source: sourceFilter,
            validity: validityFilter,
            page,
            pageSize,
          },
          controller.signal
        )
        .then((res) => {
          if (controller.signal.aborted) return;
          if (!res.ok || !res.data) {
            setLoadError(res.error || copy.loadError);
            setItems([]);
            setTotal(0);
            return;
          }
          setItems(res.data.items);
          setTotal(res.data.total);
          if (res.data.page !== page) {
            setPage(res.data.page);
          } else if (res.data.total > 0 && res.data.items.length === 0 && page > 1) {
            setPage(Math.max(1, Math.ceil(res.data.total / pageSize)));
          }
        })
        .catch(() => {
          if (!controller.signal.aborted) {
            setLoadError(copy.loadError);
            setItems([]);
            setTotal(0);
          }
        })
        .finally(() => {
          if (!controller.signal.aborted) setLoading(false);
        });
    }, query.trim() ? 180 : 0);

    return () => {
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [query, statusFilter, sourceFilter, validityFilter, page, revision, copy.loadError]);

  const activeEvents = events.filter((ev) => !['CLOSED', 'ARCHIVED'].includes(ev.status));
  const selectedExerciseId = createOpen ? createEventId : enrollTarget ? enrollEventId : '';
  const filtersActive = Boolean(
    query.trim() || statusFilter !== 'ALL' || sourceFilter !== 'ALL' || validityFilter !== 'ALL'
  );
  const selectedSummary = selectedId
    ? items.find((row) => row.id === selectedId) ?? (detail?.id === selectedId ? detail : null)
    : null;

  useEffect(() => {
    if (!selectedId) {
      setDetail(null);
      setDetailError('');
      setDetailLoading(false);
      return;
    }
    const controller = new AbortController();
    setDetailLoading(true);
    setDetailError('');
    void apiClient
      .getAdminAccount(selectedId, controller.signal)
      .then((res) => {
        if (controller.signal.aborted) return;
        if (!res.ok || !res.data) {
          if (res.status === 404) {
            setSelectedId(null);
            setDetail(null);
            return;
          }
          setDetailError(res.error || copy.detailError);
          setDetail(null);
          return;
        }
        setDetail(res.data);
      })
      .catch(() => {
        if (!controller.signal.aborted) {
          setDetailError(copy.detailError);
          setDetail(null);
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setDetailLoading(false);
      });
    return () => controller.abort();
  }, [selectedId, revision, detailRevision, copy.detailError]);

  function clearFilters() {
    setQuery('');
    setStatusFilter('ALL');
    setSourceFilter('ALL');
    setValidityFilter('ALL');
    setPage(1);
  }

  useEffect(() => {
    setEventUnits([]);
    setEventRoles([]);
    if (!selectedExerciseId) return;
    const controller = new AbortController();
    void Promise.all([
      apiClient.getUnits(selectedExerciseId),
      apiClient.getRoles(selectedExerciseId, controller.signal),
    ]).then(([unitsRes, rolesRes]) => {
      if (controller.signal.aborted) return;
      if (unitsRes.ok && Array.isArray(unitsRes.data)) {
        setEventUnits(unitsRes.data.filter((u) => !u.archivedAt).map((u) => ({ id: u.id, name: u.name })));
      }
      if (rolesRes.ok && Array.isArray(rolesRes.data)) {
        setEventRoles(
          (rolesRes.data as RoleResponse[])
            .filter((r) => r.eventId === selectedExerciseId && (r.permissions?.length ?? 1) > 0)
            .map((r) => ({ id: r.id, name: r.name }))
        );
      }
    });
    return () => controller.abort();
  }, [selectedExerciseId]);

  const totalPages = Math.max(1, Math.ceil(total / pageSize));

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    if (lockRef.current) return;
    lockRef.current = true;
    setBusy(true);
    setActionError('');
    setBanner('');
    try {
      const payload = {
        email: createEmail.trim(),
        displayName: createName.trim(),
        validityMode: createMode,
        ...(createMode === 'TEMPORARY' ? { validHours: createHours } : {}),
        ...(createEventId && createUnitId && createRoleId
          ? { eventId: createEventId, unitId: createUnitId, roleId: createRoleId }
          : {}),
      };
      const res = await apiClient.createAdminLocalAccount(payload);
      if (!res.ok || !res.data) {
        setActionError(res.error || copy.loadError);
        return;
      }
      setCredentials(res.data);
      setCopiedPwd(false);
      setCreateOpen(false);
      resetCreateForm();
      setPage(1);
      setRevision((v) => v + 1);
      onChanged();
    } catch {
      setActionError(copy.loadError);
    } finally {
      lockRef.current = false;
      setBusy(false);
    }
  }

  async function handleToggleActivate(account: AdminAccountSummary) {
    if (lockRef.current) return;
    lockRef.current = true;
    setBusy(true);
    setActionError('');
    setBanner('');
    try {
      const res = await apiClient.updateAdminAccount(account.id, { status: 'ACTIVE' });
      if (!res.ok) {
        setActionError(res.error || copy.loadError);
        return;
      }
      setBanner(copy.statusUpdated);
      setRevision((v) => v + 1);
      onChanged();
    } catch {
      setActionError(copy.loadError);
    } finally {
      lockRef.current = false;
      setBusy(false);
    }
  }

  async function handleConfirmedAction() {
    if (!confirmState || lockRef.current) return;
    lockRef.current = true;
    setBusy(true);
    setActionError('');
    setBanner('');
    try {
      if (confirmState.kind === 'disable') {
        const res = await apiClient.updateAdminAccount(confirmState.account.id, { status: 'DISABLED' });
        if (!res.ok) {
          setActionError(res.error || copy.loadError);
          return;
        }
        setBanner(copy.statusUpdated);
      } else if (confirmState.kind === 'reset') {
        const res = await apiClient.resetAdminAccountPassword(confirmState.account.id);
        if (!res.ok || !res.data) {
          setActionError(res.error || copy.loadError);
          return;
        }
        setCredentials(res.data);
        setCopiedPwd(false);
      } else {
        const res = await apiClient.revokeAdminAccountSessions(confirmState.account.id);
        if (!res.ok) {
          setActionError(res.error || copy.loadError);
          return;
        }
        setBanner(copy.sessionsRevoked);
      }
      setConfirmState(null);
      setRevision((v) => v + 1);
      onChanged();
    } catch {
      setActionError(copy.loadError);
    } finally {
      lockRef.current = false;
      setBusy(false);
    }
  }

  async function handleSaveValidity(e: React.FormEvent) {
    e.preventDefault();
    if (!validityTarget || lockRef.current) return;
    lockRef.current = true;
    setBusy(true);
    setActionError('');
    setBanner('');
    try {
      const res = await apiClient.updateAdminAccount(validityTarget.id, {
        validityMode: editMode,
        ...(editMode === 'TEMPORARY' ? { validHours: editHours } : {}),
      });
      if (!res.ok) {
        setActionError(res.error || copy.loadError);
        return;
      }
      setValidityTarget(null);
      setBanner(copy.statusUpdated);
      setRevision((v) => v + 1);
      onChanged();
    } catch {
      setActionError(copy.loadError);
    } finally {
      lockRef.current = false;
      setBusy(false);
    }
  }

  async function handleEnrollSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!enrollTarget || !enrollEventId || !enrollUnitId || !enrollRoleId || lockRef.current) return;
    lockRef.current = true;
    setBusy(true);
    setActionError('');
    setBanner('');
    try {
      const res = await apiClient.assignAdminAccountMembership(enrollTarget.id, {
        eventId: enrollEventId,
        unitId: enrollUnitId,
        roleId: enrollRoleId,
      });
      if (!res.ok) {
        setActionError(res.error || copy.loadError);
        return;
      }
      setEnrollTarget(null);
      setEnrollEventId('');
      setEnrollUnitId('');
      setEnrollRoleId('');
      setBanner(copy.enrolledSuccess);
      setRevision((v) => v + 1);
      onChanged();
    } catch {
      setActionError(copy.loadError);
    } finally {
      lockRef.current = false;
      setBusy(false);
    }
  }

  function renderStatusBadge(row: AdminAccountSummary) {
    return (
      <span
        className={`badge ${
          row.effectiveStatus === 'ACTIVE'
            ? 'badge-success'
            : row.effectiveStatus === 'EXPIRED'
              ? 'badge-warning'
              : 'badge-danger'
        }`}
      >
        {row.effectiveStatus === 'ACTIVE'
          ? copy.active
          : row.effectiveStatus === 'EXPIRED'
            ? copy.expired
            : copy.disabled}
      </span>
    );
  }

  function renderActionButtons(row: AdminAccountSummary, compactMode = false) {
    const isLocal = row.sources.includes('LOCAL');
    const isSelected = selectedId === row.id;
    return (
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, alignItems: 'center' }}>
        {!compactMode && (
          <button
            type="button"
            className={`${wsStyles.rowInspectBtn} ${isSelected ? wsStyles.rowInspectBtnActive : ''}`}
            aria-pressed={isSelected}
            onClick={() => setSelectedId((prev) => (prev === row.id ? null : row.id))}
          >
            <Eye size={12} aria-hidden="true" />
            {isSelected ? copy.actionCloseInspect : copy.actionInspect}
          </button>
        )}
        {row.status === 'ACTIVE' ? (
          <button
            type="button"
            className="btn btn-secondary"
            disabled={busy || row.id === actorId}
            onClick={() => {
              setActionError('');
              setConfirmState({ kind: 'disable', account: row });
            }}
          >
            {copy.actionDisable}
          </button>
        ) : (
          <button
            type="button"
            className="btn btn-secondary"
            disabled={busy}
            onClick={() => void handleToggleActivate(row)}
          >
            {copy.actionActivate}
          </button>
        )}
        {isLocal && (
          <>
            <button
              type="button"
              className="btn btn-secondary"
              disabled={busy}
              onClick={() => {
                setActionError('');
                setValidityTarget(row);
                setEditMode(row.validity);
                setEditHours(DEFAULT_CREATE_HOURS);
              }}
            >
              {copy.actionValidity}
            </button>
            <button
              type="button"
              className="btn btn-secondary"
              disabled={busy}
              onClick={() => {
                setActionError('');
                setConfirmState({ kind: 'reset', account: row });
              }}
            >
              <KeyRound size={13} aria-hidden="true" />
              {copy.actionResetPassword}
            </button>
          </>
        )}
        <button
          type="button"
          className="btn btn-ghost"
          disabled={busy}
          onClick={() => {
            setActionError('');
            setConfirmState({ kind: 'revoke', account: row });
          }}
        >
          {copy.actionRevokeSessions}
        </button>
        <button
          type="button"
          className="btn btn-ghost"
          disabled={busy || activeEvents.length === 0}
          onClick={() => {
            setActionError('');
            setEnrollTarget(row);
            setEnrollEventId(activeEvents[0]?.id ?? '');
            setEnrollUnitId('');
            setEnrollRoleId('');
          }}
        >
          <UserPlus size={13} aria-hidden="true" />
          {copy.actionEnroll}
        </button>
      </div>
    );
  }

  const columns: Column<AdminAccountSummary>[] = [
    {
      header: copy.colUser,
      accessor: (row) => (
        <div style={{ display: 'grid', gap: 2 }}>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, alignItems: 'center' }}>
            <strong>{row.displayName}</strong>
            {row.isPlatformAdmin && <span className="badge badge-warning">{copy.platformAdminTag}</span>}
            {row.id === actorId && <span className="badge badge-neutral">{copy.yourAccount}</span>}
          </div>
          <small style={{ color: 'var(--text-secondary)', overflowWrap: 'anywhere' }}>{row.email}</small>
          <small style={{ color: 'var(--text-muted)' }}>{copy.exercisesCount(row.membershipCount)}</small>
        </div>
      ),
    },
    {
      header: copy.colSource,
      accessor: (row) => (
        <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
          {row.sources.length ? row.sources.map((src) => (
            <span key={src} className="badge badge-neutral">{src}</span>
          )) : '—'}
        </div>
      ),
    },
    {
      header: copy.colValidity,
      accessor: (row) => (
        <div style={{ display: 'grid', gap: 2 }}>
          <span className={`badge ${row.validity === 'PERMANENT' ? 'badge-success' : 'badge-neutral'}`}>
            {row.validity === 'PERMANENT' ? copy.permanent : copy.temporary}
          </span>
          <small style={{ color: 'var(--text-secondary)', fontVariantNumeric: 'tabular-nums' }}>
            {row.expiresAt ? `${copy.expiresPrefix} ${formatStamp(row.expiresAt)}` : copy.noExpiry}
          </small>
        </div>
      ),
    },
    {
      header: copy.colStatus,
      accessor: (row) => renderStatusBadge(row),
    },
    {
      header: copy.colLastLogin,
      accessor: (row) => (
        <span style={{ fontSize: 12, color: 'var(--text-secondary)', fontVariantNumeric: 'tabular-nums' }}>
          {row.lastLoginAt ? formatStamp(row.lastLoginAt) : copy.noLoginYet}
        </span>
      ),
    },
    {
      header: copy.colActions,
      accessor: (row) => {
        const isSelected = selectedId === row.id;
        return (
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, alignItems: 'center' }}>
            <button
              type="button"
              className={`${wsStyles.rowInspectBtn} ${isSelected ? wsStyles.rowInspectBtnActive : ''}`}
              aria-pressed={isSelected}
              onClick={() => setSelectedId((prev) => (prev === row.id ? null : row.id))}
            >
              {isSelected ? <X size={12} aria-hidden="true" /> : <Eye size={12} aria-hidden="true" />}
              {isSelected ? copy.actionCloseInspect : copy.actionInspect}
            </button>
            {row.status === 'ACTIVE' ? (
              <button
                type="button"
                className="btn btn-secondary"
                disabled={busy || row.id === actorId}
                onClick={() => {
                  setActionError('');
                  setConfirmState({ kind: 'disable', account: row });
                }}
              >
                {copy.actionDisable}
              </button>
            ) : (
              <button
                type="button"
                className="btn btn-secondary"
                disabled={busy}
                onClick={() => void handleToggleActivate(row)}
              >
                {copy.actionActivate}
              </button>
            )}
          </div>
        );
      },
    },
  ];

  return (
    <section className="preview-access" aria-label={copy.heading}>
      <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', gap: 10, alignItems: 'center', marginBottom: 10 }}>
        <div>
          <h2 style={{ margin: 0, fontSize: 15, fontWeight: 650 }}>{copy.heading}</h2>
          <p style={{ margin: '2px 0 0', color: 'var(--text-secondary)', fontSize: 12.5 }}>{copy.subtitle}</p>
        </div>
        <button
          type="button"
          className="btn btn-primary"
          disabled={busy}
          onClick={openCreateModal}
        >
          <Plus size={15} />
          {copy.createBtn}
        </button>
      </div>

      {credentials && (
        <div
          role="status"
          style={{
            padding: 14,
            marginBottom: 14,
            border: '1px solid var(--accent-primary, #E15C19)',
            background: 'var(--bg-elevated, var(--color-surface-elevated))',
            borderRadius: 6,
            display: 'grid',
            gap: 6,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <ShieldCheck size={16} />
            <strong>{copy.credentialsTitle}</strong>
          </div>
          <p style={{ margin: 0, fontSize: 13 }}>{copy.credentialsHint}</p>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12, alignItems: 'center', fontSize: 13 }}>
            <span><strong>{credentials.account.email}</strong></span>
            <span>
              ({credentials.account.validity === 'PERMANENT' ? copy.permanent : copy.temporary}
              {credentials.account.expiresAt ? ` · ${formatStamp(credentials.account.expiresAt)}` : ''})
            </span>
          </div>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>
            <code style={{ padding: '4px 8px', background: 'var(--bg-surface)', border: '1px solid var(--border-subtle)', overflowWrap: 'anywhere' }}>
              {credentials.password}
            </code>
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => {
                void navigator.clipboard?.writeText(credentials.password).then(() => setCopiedPwd(true)).catch(() => undefined);
              }}
            >
              {copiedPwd ? copy.copied : copy.copyPassword}
            </button>
            <button type="button" className="btn btn-ghost" onClick={() => setCredentials(null)}>
              {copy.dismiss}
            </button>
          </div>
        </div>
      )}

      {banner && <p role="status" className="roster-caption">{banner}</p>}
      {actionError && <p role="alert" className="roster-action-error">{actionError}</p>}

      <div className="roster-toolbar">
        <label className="roster-search">
          <Search size={16} aria-hidden="true" />
          <input
            aria-label={copy.searchAria}
            placeholder={copy.searchPlaceholder}
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setPage(1);
            }}
          />
        </label>
        <select
          aria-label={copy.sourceFilter}
          value={sourceFilter}
          onChange={(e) => {
            setSourceFilter(e.target.value as AdminAccountSourceFilter);
            setPage(1);
          }}
        >
          <option value="ALL">{copy.sourceFilter}: {copy.all}</option>
          <option value="LOCAL">LOCAL</option>
          <option value="LDAP">LDAP</option>
          <option value="OIDC">OIDC</option>
        </select>
        <select
          aria-label={copy.validityFilter}
          value={validityFilter}
          onChange={(e) => {
            setValidityFilter(e.target.value as AdminAccountValidityFilter);
            setPage(1);
          }}
        >
          <option value="ALL">{copy.validityFilter}: {copy.all}</option>
          <option value="PERMANENT">{copy.permanent}</option>
          <option value="TEMPORARY">{copy.temporary}</option>
        </select>
        <select
          aria-label={copy.statusFilter}
          value={statusFilter}
          onChange={(e) => {
            setStatusFilter(e.target.value as AdminAccountStatusFilter);
            setPage(1);
          }}
        >
          <option value="ALL">{copy.statusFilter}: {copy.all}</option>
          <option value="ACTIVE">{copy.active}</option>
          <option value="DISABLED">{copy.disabled}</option>
          <option value="EXPIRED">{copy.expired}</option>
        </select>
        {filtersActive && (
          <button type="button" className="btn btn-ghost" onClick={clearFilters}>
            {copy.clearFilters}
          </button>
        )}
        <button
          type="button"
          className="btn btn-secondary"
          disabled={loading || busy}
          onClick={() => setRevision((v) => v + 1)}
        >
          <RefreshCw size={14} className={loading ? 'animate-spin' : ''} />
          {copy.refresh}
        </button>
      </div>

      {!loadError && <p className="roster-caption">{copy.totalLabel(items.length, total)}</p>}

      {loading && items.length === 0 ? (
        <LoadingState />
      ) : loadError ? (
        <ErrorState message={loadError} onRetry={() => setRevision((v) => v + 1)} />
      ) : items.length === 0 ? (
        <EmptyState icon={<ShieldAlert size={28} />} title={copy.emptyTitle} description={copy.emptyDesc} />
      ) : (
        <div className={selectedSummary ? wsStyles.splitWorkspace : undefined}>
          <div className={wsStyles.splitMain}>
            <DataTable
              columns={columns}
              data={items}
              keyField="id"
              pageSize={pageSize}
              selectedRowId={selectedId}
              onRowSelect={(row) => setSelectedId((prev) => (prev === row.id ? null : row.id))}
              emptyTitle={copy.emptyTitle}
              emptyDescription={copy.emptyDesc}
              compact={{
                label: copy.compactListLabel,
                renderRow: (row) => {
                  const isSelected = selectedId === row.id;
                  return (
                    <div
                      style={{
                        display: 'grid',
                        gap: 8,
                        padding: 12,
                        border: `1px solid ${isSelected ? 'var(--accent-primary, #E15C19)' : 'var(--border-subtle)'}`,
                        borderRadius: 4,
                        background: 'var(--bg-surface)',
                      }}
                    >
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 8 }}>
                        <div style={{ minWidth: 0 }}>
                          <strong style={{ display: 'block', overflowWrap: 'anywhere' }}>{row.displayName}</strong>
                          <small style={{ color: 'var(--text-secondary)', overflowWrap: 'anywhere' }}>{row.email}</small>
                        </div>
                        {renderStatusBadge(row)}
                      </div>
                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4, alignItems: 'center' }}>
                        {row.sources.map((src) => (
                          <span key={src} className="badge badge-neutral">{src}</span>
                        ))}
                        <span className={`badge ${row.validity === 'PERMANENT' ? 'badge-success' : 'badge-neutral'}`}>
                          {row.validity === 'PERMANENT' ? copy.permanent : copy.temporary}
                        </span>
                        {row.isPlatformAdmin && <span className="badge badge-warning">{copy.platformAdminTag}</span>}
                        {row.id === actorId && <span className="badge badge-neutral">{copy.yourAccount}</span>}
                      </div>
                      <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', gap: 6, fontSize: 12, color: 'var(--text-muted)' }}>
                        <span>{copy.exercisesCount(row.membershipCount)}</span>
                        <span style={{ fontVariantNumeric: 'tabular-nums' }}>
                          {row.lastLoginAt ? formatStamp(row.lastLoginAt) : copy.noLoginYet}
                        </span>
                      </div>
                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                        <button
                          type="button"
                          className={`${wsStyles.rowInspectBtn} ${isSelected ? wsStyles.rowInspectBtnActive : ''}`}
                          aria-pressed={isSelected}
                          onClick={() => setSelectedId((prev) => (prev === row.id ? null : row.id))}
                        >
                          {isSelected ? <X size={12} aria-hidden="true" /> : <Eye size={12} aria-hidden="true" />}
                          {isSelected ? copy.actionCloseInspect : copy.actionInspect}
                        </button>
                        {row.status === 'ACTIVE' ? (
                          <button
                            type="button"
                            className="btn btn-secondary"
                            disabled={busy || row.id === actorId}
                            onClick={() => {
                              setActionError('');
                              setConfirmState({ kind: 'disable', account: row });
                            }}
                          >
                            {copy.actionDisable}
                          </button>
                        ) : (
                          <button
                            type="button"
                            className="btn btn-secondary"
                            disabled={busy}
                            onClick={() => void handleToggleActivate(row)}
                          >
                            {copy.actionActivate}
                          </button>
                        )}
                      </div>
                    </div>
                  );
                },
              }}
            />
            {totalPages > 1 && (
              <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: 8, marginTop: 12 }}>
                <button
                  type="button"
                  className="btn btn-secondary"
                  disabled={page <= 1 || loading}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                >
                  {copy.prevPage}
                </button>
                <span style={{ fontSize: 13 }}>{copy.pageOf(page, totalPages)}</span>
                <button
                  type="button"
                  className="btn btn-secondary"
                  disabled={page >= totalPages || loading}
                  onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                >
                  {copy.nextPage}
                </button>
              </div>
            )}
          </div>

          {selectedSummary && (
            <div className={wsStyles.splitInspector}>
              <RecordInspector
                title={selectedSummary.displayName}
                isOpen={Boolean(selectedSummary)}
                onClose={() => setSelectedId(null)}
                rows={[
                  { label: copy.emailField, value: selectedSummary.email, copyable: true },
                  {
                    label: copy.colSource,
                    value: selectedSummary.sources.length ? selectedSummary.sources.join(', ') : '—',
                  },
                  {
                    label: copy.colValidity,
                    value: `${selectedSummary.validity === 'PERMANENT' ? copy.permanent : copy.temporary}${
                      selectedSummary.expiresAt ? ` · ${formatStamp(selectedSummary.expiresAt)}` : ` · ${copy.noExpiry}`
                    }`,
                  },
                  {
                    label: copy.colStatus,
                    value:
                      selectedSummary.effectiveStatus === 'ACTIVE'
                        ? copy.active
                        : selectedSummary.effectiveStatus === 'EXPIRED'
                          ? copy.expired
                          : copy.disabled,
                  },
                  {
                    label: copy.colLastLogin,
                    value: selectedSummary.lastLoginAt ? formatStamp(selectedSummary.lastLoginAt) : copy.noLoginYet,
                  },
                  {
                    label: copy.createdAtLabel,
                    value: formatStamp(selectedSummary.createdAt),
                  },
                ]}
              >
                <div className={wsStyles.inspectorBadges}>
                  {renderStatusBadge(selectedSummary)}
                  <span className={`badge ${selectedSummary.validity === 'PERMANENT' ? 'badge-success' : 'badge-neutral'}`}>
                    {selectedSummary.validity === 'PERMANENT' ? copy.permanent : copy.temporary}
                  </span>
                  {selectedSummary.isPlatformAdmin && <span className="badge badge-warning">{copy.platformAdminTag}</span>}
                  {selectedSummary.id === actorId && <span className="badge badge-neutral">{copy.yourAccount}</span>}
                </div>

                <div className={wsStyles.inspectorSection}>
                  <h3 className={wsStyles.inspectorSectionTitle}>{copy.colActions}</h3>
                  <div className={wsStyles.inspectorActions}>{renderActionButtons(selectedSummary, true)}</div>
                </div>

                <div className={wsStyles.inspectorSection}>
                  <h3 className={wsStyles.inspectorSectionTitle}>
                    {copy.membershipsHeading} ({detail?.id === selectedSummary.id ? detail.memberships.length : selectedSummary.membershipCount})
                  </h3>
                  {detailLoading ? (
                    <p role="status" className={wsStyles.inspectorHint}>{copy.loadingDetail}</p>
                  ) : detailError ? (
                    <div role="alert" style={{ display: 'grid', gap: 6 }}>
                      <span style={{ fontSize: 12, color: 'var(--status-danger)' }}>{detailError}</span>
                      <button type="button" className="btn btn-secondary" onClick={() => setDetailRevision((v) => v + 1)}>
                        {copy.retry}
                      </button>
                    </div>
                  ) : !detail || detail.id !== selectedSummary.id || detail.memberships.length === 0 ? (
                    <p className={wsStyles.inspectorHint}>{copy.noMemberships}</p>
                  ) : (
                    <ul style={{ listStyle: 'none', padding: 0, margin: 0, display: 'grid', gap: 8 }}>
                      {detail.memberships.map((m) => (
                        <li
                          key={m.membershipId}
                          style={{
                            padding: 8,
                            border: '1px solid var(--border-subtle)',
                            borderRadius: 4,
                            background: 'var(--bg-surface)',
                            display: 'grid',
                            gap: 4,
                            fontSize: 12,
                          }}
                        >
                          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 6 }}>
                            <strong style={{ overflowWrap: 'anywhere' }}>{m.eventName}</strong>
                            <span className={`badge ${m.status === 'ACTIVE' ? 'badge-success' : 'badge-neutral'}`}>
                              {m.status === 'ACTIVE' ? copy.membershipActive : copy.membershipInactive}
                            </span>
                          </div>
                          {m.units.length > 0 && (
                            <div style={{ color: 'var(--text-secondary)' }}>
                              {copy.unitsLabel}: {m.units.map((u) => u.name).join(', ')}
                            </div>
                          )}
                          {m.roles.length > 0 && (
                            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4 }}>
                              {m.roles.map((r, idx) => (
                                <span key={`${r.id}:${r.unitId ?? idx}`} className="badge badge-neutral">
                                  {r.name} · {r.unitName ?? copy.eventWideRole}
                                </span>
                              ))}
                            </div>
                          )}
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              </RecordInspector>
            </div>
          )}
        </div>
      )}

      {createOpen && (
        <div className="modal-backdrop">
          <div className="modal-dialog" role="dialog" aria-modal="true" aria-labelledby="create-account-title" style={{ maxWidth: 560 }}>
            <div className="modal-header">
              <h2 id="create-account-title">{copy.createTitle}</h2>
              <button type="button" className="btn btn-ghost" disabled={busy} onClick={closeCreateModal} aria-label={copy.cancel}>
                ×
              </button>
            </div>
            <form onSubmit={(e) => void handleCreate(e)} style={{ display: 'grid', gap: 12 }}>
              <label className="form-label">
                {copy.emailLabel}
                <input
                  type="email"
                  required
                  maxLength={255}
                  className="input-field"
                  style={{ width: '100%' }}
                  value={createEmail}
                  disabled={busy}
                  onChange={(e) => setCreateEmail(e.target.value)}
                />
              </label>
              <label className="form-label">
                {copy.displayNameLabel}
                <input
                  type="text"
                  required
                  minLength={3}
                  maxLength={100}
                  className="input-field"
                  style={{ width: '100%' }}
                  value={createName}
                  disabled={busy}
                  onChange={(e) => setCreateName(e.target.value)}
                />
              </label>
              <fieldset style={{ border: '1px solid var(--border-subtle)', padding: 10, display: 'flex', flexWrap: 'wrap', gap: 16 }}>
                <legend style={{ fontSize: 12, paddingInline: 6 }}>{copy.validityLabel}</legend>
                <label style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                  <input
                    type="radio"
                    name="create-validity"
                    checked={createMode === 'TEMPORARY'}
                    disabled={busy}
                    onChange={() => setCreateMode('TEMPORARY')}
                  />
                  {copy.temporary}
                </label>
                <label style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                  <input
                    type="radio"
                    name="create-validity"
                    checked={createMode === 'PERMANENT'}
                    disabled={busy}
                    onChange={() => setCreateMode('PERMANENT')}
                  />
                  {copy.permanent}
                </label>
              </fieldset>
              {createMode === 'TEMPORARY' && (
                <label className="form-label">
                  {copy.hoursLabel}
                  <input
                    type="number"
                    required
                    min={1}
                    max={8760}
                    className="input-field"
                    style={{ width: '100%' }}
                    value={createHours}
                    disabled={busy}
                    onChange={(e) => setCreateHours(Number(e.target.value))}
                  />
                </label>
              )}
              {activeEvents.length > 0 && (
                <div style={{ display: 'grid', gap: 8, paddingTop: 6, borderTop: '1px solid var(--border-subtle)' }}>
                  <strong style={{ fontSize: 12 }}>{copy.optionalEnrollment}</strong>
                  <label className="form-label">
                    {copy.exerciseLabel}
                    <select
                      className="input-field"
                      style={{ width: '100%' }}
                      value={createEventId}
                      disabled={busy}
                      onChange={(e) => {
                        setCreateEventId(e.target.value);
                        setCreateUnitId('');
                        setCreateRoleId('');
                      }}
                    >
                      <option value="">{copy.noInitialExercise}</option>
                      {activeEvents.map((ev) => (
                        <option key={ev.id} value={ev.id}>{ev.name}</option>
                      ))}
                    </select>
                  </label>
                  {createEventId && (
                    <>
                      <label className="form-label">
                        {copy.unitLabel}
                        <select
                          required
                          className="input-field"
                          style={{ width: '100%' }}
                          value={createUnitId}
                          disabled={busy}
                          onChange={(e) => setCreateUnitId(e.target.value)}
                        >
                          <option value="">{copy.selectUnit}</option>
                          {eventUnits.map((u) => (
                            <option key={u.id} value={u.id}>{u.name}</option>
                          ))}
                        </select>
                      </label>
                      <label className="form-label">
                        {copy.roleLabel}
                        <select
                          required
                          className="input-field"
                          style={{ width: '100%' }}
                          value={createRoleId}
                          disabled={busy}
                          onChange={(e) => setCreateRoleId(e.target.value)}
                        >
                          <option value="">{copy.selectRole}</option>
                          {eventRoles.map((r) => (
                            <option key={r.id} value={r.id}>{r.name}</option>
                          ))}
                        </select>
                      </label>
                    </>
                  )}
                </div>
              )}
              {actionError && <p role="alert" className="roster-action-error">{actionError}</p>}
              <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'flex-end', gap: 8 }}>
                <button type="button" className="btn btn-secondary" disabled={busy} onClick={closeCreateModal}>
                  {copy.cancel}
                </button>
                <button
                  type="submit"
                  className="btn btn-primary"
                  disabled={
                    busy ||
                    !createEmail.trim() ||
                    createName.trim().length < 3 ||
                    (createMode === 'TEMPORARY' &&
                      (!Number.isInteger(createHours) || createHours < 1 || createHours > 8760)) ||
                    (Boolean(createEventId) && (!createUnitId || !createRoleId))
                  }
                >
                  {copy.createSubmit}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {validityTarget && (
        <div className="modal-backdrop">
          <div className="modal-dialog" role="dialog" aria-modal="true" aria-labelledby="edit-validity-title" style={{ maxWidth: 460 }}>
            <div className="modal-header">
              <h2 id="edit-validity-title">{copy.validityModalTitle}</h2>
              <button
                type="button"
                className="btn btn-ghost"
                disabled={busy}
                onClick={() => {
                  setValidityTarget(null);
                  setActionError('');
                }}
                aria-label={copy.cancel}
              >
                ×
              </button>
            </div>
            <p><strong>{validityTarget.displayName}</strong> · {validityTarget.email}</p>
            <form onSubmit={(e) => void handleSaveValidity(e)} style={{ display: 'grid', gap: 12 }}>
              <fieldset style={{ border: '1px solid var(--border-subtle)', padding: 10, display: 'flex', flexWrap: 'wrap', gap: 16 }}>
                <legend style={{ fontSize: 12, paddingInline: 6 }}>{copy.validityLabel}</legend>
                <label style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                  <input
                    type="radio"
                    name="edit-validity"
                    checked={editMode === 'TEMPORARY'}
                    disabled={busy}
                    onChange={() => setEditMode('TEMPORARY')}
                  />
                  {copy.temporary}
                </label>
                <label style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                  <input
                    type="radio"
                    name="edit-validity"
                    checked={editMode === 'PERMANENT'}
                    disabled={busy}
                    onChange={() => setEditMode('PERMANENT')}
                  />
                  {copy.permanent}
                </label>
              </fieldset>
              {editMode === 'TEMPORARY' && (
                <label className="form-label">
                  {copy.hoursLabel}
                  <input
                    type="number"
                    required
                    min={1}
                    max={8760}
                    className="input-field"
                    style={{ width: '100%' }}
                    value={editHours}
                    disabled={busy}
                    onChange={(e) => setEditHours(Number(e.target.value))}
                  />
                </label>
              )}
              {actionError && <p role="alert" className="roster-action-error">{actionError}</p>}
              <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'flex-end', gap: 8 }}>
                <button
                  type="button"
                  className="btn btn-secondary"
                  disabled={busy}
                  onClick={() => {
                    setValidityTarget(null);
                    setActionError('');
                  }}
                >
                  {copy.cancel}
                </button>
                <button
                  type="submit"
                  className="btn btn-primary"
                  disabled={
                    busy ||
                    (editMode === 'TEMPORARY' &&
                      (!Number.isInteger(editHours) || editHours < 1 || editHours > 8760))
                  }
                >
                  {copy.save}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {enrollTarget && (
        <div className="modal-backdrop">
          <div className="modal-dialog" role="dialog" aria-modal="true" aria-labelledby="enroll-account-title" style={{ maxWidth: 480 }}>
            <div className="modal-header">
              <h2 id="enroll-account-title">{copy.enrollTitle}</h2>
              <button
                type="button"
                className="btn btn-ghost"
                disabled={busy}
                onClick={() => {
                  setEnrollTarget(null);
                  setActionError('');
                }}
                aria-label={copy.cancel}
              >
                ×
              </button>
            </div>
            <p><strong>{enrollTarget.displayName}</strong> · {enrollTarget.email}</p>
            <form onSubmit={(e) => void handleEnrollSubmit(e)} style={{ display: 'grid', gap: 12 }}>
              <label className="form-label">
                {copy.exerciseLabel}
                <select
                  required
                  className="input-field"
                  style={{ width: '100%' }}
                  value={enrollEventId}
                  disabled={busy}
                  onChange={(e) => {
                    setEnrollEventId(e.target.value);
                    setEnrollUnitId('');
                    setEnrollRoleId('');
                  }}
                >
                  {activeEvents.map((ev) => (
                    <option key={ev.id} value={ev.id}>{ev.name}</option>
                  ))}
                </select>
              </label>
              <label className="form-label">
                {copy.unitLabel}
                <select
                  required
                  className="input-field"
                  style={{ width: '100%' }}
                  value={enrollUnitId}
                  disabled={busy}
                  onChange={(e) => setEnrollUnitId(e.target.value)}
                >
                  <option value="">{copy.selectUnit}</option>
                  {eventUnits.map((u) => (
                    <option key={u.id} value={u.id}>{u.name}</option>
                  ))}
                </select>
              </label>
              <label className="form-label">
                {copy.roleLabel}
                <select
                  required
                  className="input-field"
                  style={{ width: '100%' }}
                  value={enrollRoleId}
                  disabled={busy}
                  onChange={(e) => setEnrollRoleId(e.target.value)}
                >
                  <option value="">{copy.selectRole}</option>
                  {eventRoles.map((r) => (
                    <option key={r.id} value={r.id}>{r.name}</option>
                  ))}
                </select>
              </label>
              {actionError && <p role="alert" className="roster-action-error">{actionError}</p>}
              <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'flex-end', gap: 8 }}>
                <button
                  type="button"
                  className="btn btn-secondary"
                  disabled={busy}
                  onClick={() => {
                    setEnrollTarget(null);
                    setActionError('');
                  }}
                >
                  {copy.cancel}
                </button>
                <button type="submit" className="btn btn-primary" disabled={busy || !enrollEventId || !enrollUnitId || !enrollRoleId}>
                  {copy.save}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {confirmState && (
        <div className="modal-backdrop">
          <div className="modal-dialog" role="dialog" aria-modal="true" aria-labelledby="confirm-account-action-title" style={{ maxWidth: 440 }}>
            <div className="modal-header">
              <h2 id="confirm-account-action-title">
                {confirmState.kind === 'disable'
                  ? copy.confirmDisableTitle
                  : confirmState.kind === 'reset'
                    ? copy.confirmResetTitle
                    : copy.confirmRevokeTitle}
              </h2>
              <button
                type="button"
                className="btn btn-ghost"
                disabled={busy}
                onClick={() => {
                  setConfirmState(null);
                  setActionError('');
                }}
                aria-label={copy.cancel}
              >
                ×
              </button>
            </div>
            <p>
              {confirmState.kind === 'disable'
                ? copy.confirmDisableDesc(confirmState.account.displayName)
                : confirmState.kind === 'reset'
                  ? copy.confirmResetDesc(confirmState.account.displayName)
                  : copy.confirmRevokeDesc(confirmState.account.displayName)}
            </p>
            {actionError && <p role="alert" className="roster-action-error">{actionError}</p>}
            <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'flex-end', gap: 8 }}>
              <button
                type="button"
                className="btn btn-secondary"
                disabled={busy}
                onClick={() => {
                  setConfirmState(null);
                  setActionError('');
                }}
              >
                {copy.cancel}
              </button>
              <button type="button" className="btn btn-primary" disabled={busy} onClick={() => void handleConfirmedAction()}>
                {confirmState.kind === 'disable'
                  ? copy.actionDisable
                  : confirmState.kind === 'reset'
                    ? copy.actionResetPassword
                    : copy.actionRevokeSessions}
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
