'use client';

import { useEffect, useState } from 'react';
import type { PlatformAdminAccount } from '@cyris/contracts';
import { usePreferences } from '@/contexts/PreferencesContext';
import { apiClient } from '@/lib/api-client';
import { resolveAdminLocale, type AdminLocale } from '@/app/admin/units/admin-units-copy';

interface PlatformAdminsCopy {
  heading: string;
  subtitle: string;
  findLabel: string;
  findPlaceholder: string;
  searchResults: string;
  currentAdmins: string;
  loading: string;
  loadError: string;
  listUnavailable: string;
  retry: string;
  noMatches: string;
  yourAccount: string;
  disabledAccount: string;
  platformAdmin: string;
  ldapParticipant: string;
  revokeRole: string;
  grantAdmin: string;
  changeFailed: string;
  updateError: string;
  revokedMsg: (email: string) => string;
  grantedMsg: (email: string) => string;
  confirmRevoke: (label: string) => string;
  confirmGrant: (label: string) => string;
  confirmTitle: string;
  cancel: string;
  confirm: string;
  first25: string;
}

const COPY: Record<AdminLocale, PlatformAdminsCopy> = {
  cs: {
    heading: 'Správci platformy',
    subtitle: 'Správce řídí celý CYRIS a všechna cvičení. Pro přidání vyhledejte uživatele po jeho prvním přihlášení přes LDAP.',
    findLabel: 'Vyhledat LDAP účet',
    findPlaceholder: 'Jméno nebo e-mail',
    searchResults: 'Výsledky hledání',
    currentAdmins: 'Současní správci',
    loading: 'Načítání…',
    loadError: 'Načtení účtů selhalo.',
    listUnavailable: 'Seznam správců není dostupný.',
    retry: 'Zkusit znovu',
    noMatches: 'Žádný odpovídající účet.',
    yourAccount: 'Váš účet',
    disabledAccount: 'Deaktivovaný účet',
    platformAdmin: 'Správce platformy',
    ldapParticipant: 'Běžný účet LDAP',
    revokeRole: 'Odebrat roli',
    grantAdmin: 'Přidat správce',
    changeFailed: 'Změna selhala.',
    updateError: 'Změnu správce nelze dokončit.',
    revokedMsg: (email) => `Role odebrána účtu ${email}.`,
    grantedMsg: (email) => `Správce platformy přidán: ${email}.`,
    confirmRevoke: (label) => `Odebrat účtu ${label} správu celé platformy?`,
    confirmGrant: (label) => `Svěřit účtu ${label} úplnou správu CYRIS včetně přidělování dalších správců?`,
    confirmTitle: 'Potvrdit změnu oprávnění',
    cancel: 'Zrušit',
    confirm: 'Potvrdit',
    first25: 'Zobrazeno prvních 25 účtů. Upřesněte hledání.',
  },
  en: {
    heading: 'Platform administrators',
    subtitle: 'Administrators control CYRIS and all exercises. To add someone, search after their first LDAP sign-in.',
    findLabel: 'Find an LDAP account',
    findPlaceholder: 'Name or email',
    searchResults: 'Search results',
    currentAdmins: 'Current administrators',
    loading: 'Loading…',
    loadError: 'Could not load accounts.',
    listUnavailable: 'Administrator list unavailable.',
    retry: 'Retry',
    noMatches: 'No matching accounts.',
    yourAccount: 'Your account',
    disabledAccount: 'Disabled account',
    platformAdmin: 'Platform administrator',
    ldapParticipant: 'LDAP participant',
    revokeRole: 'Revoke role',
    grantAdmin: 'Grant administrator',
    changeFailed: 'Change failed.',
    updateError: 'Unable to update administrator access.',
    revokedMsg: (email) => `Revoked access for ${email}.`,
    grantedMsg: (email) => `Granted platform access to ${email}.`,
    confirmRevoke: (label) => `Revoke platform administration for ${label}?`,
    confirmGrant: (label) => `Give ${label} full control of CYRIS, including appointing other administrators?`,
    confirmTitle: 'Confirm permission change',
    cancel: 'Cancel',
    confirm: 'Confirm',
    first25: 'Showing the first 25 accounts. Refine your search.',
  },
  de: {
    heading: 'Plattformadministratoren',
    subtitle: 'Administratoren verwalten CYRIS und alle Übungen. Suchen Sie Benutzer nach ihrer ersten LDAP-Anmeldung.',
    findLabel: 'LDAP-Konto suchen',
    findPlaceholder: 'Name oder E-Mail',
    searchResults: 'Suchergebnisse',
    currentAdmins: 'Aktuelle Administratoren',
    loading: 'Wird geladen…',
    loadError: 'Konten konnten nicht geladen werden.',
    listUnavailable: 'Administratorenliste nicht verfügbar.',
    retry: 'Erneut versuchen',
    noMatches: 'Keine passenden Konten.',
    yourAccount: 'Ihr Konto',
    disabledAccount: 'Deaktiviertes Konto',
    platformAdmin: 'Plattformadministrator',
    ldapParticipant: 'LDAP-Benutzer',
    revokeRole: 'Rolle entziehen',
    grantAdmin: 'Administrator zuweisen',
    changeFailed: 'Änderung fehlgeschlagen.',
    updateError: 'Administratorzugriff konnte nicht geändert werden.',
    revokedMsg: (email) => `Zugriff für ${email} entzogen.`,
    grantedMsg: (email) => `Plattformzugriff für ${email} gewährt.`,
    confirmRevoke: (label) => `Plattformadministration für ${label} entziehen?`,
    confirmGrant: (label) => `${label} vollständige Kontrolle über CYRIS erteilen, einschließlich der Ernennung weiterer Administratoren?`,
    confirmTitle: 'Berechtigungsänderung bestätigen',
    cancel: 'Abbrechen',
    confirm: 'Bestätigen',
    first25: 'Erste 25 Konten angezeigt. Verfeinern Sie die Suche.',
  },
  pl: {
    heading: 'Administratorzy platformy',
    subtitle: 'Administratorzy zarządzają całym CYRIS i wszystkimi ćwiczeniami. Wyszukaj użytkownika po jego pierwszym logowaniu LDAP.',
    findLabel: 'Wyszukaj konto LDAP',
    findPlaceholder: 'Imię lub e-mail',
    searchResults: 'Wyniki wyszukiwania',
    currentAdmins: 'Obecni administratorzy',
    loading: 'Ładowanie…',
    loadError: 'Nie udało się pobrać kont.',
    listUnavailable: 'Lista administratorów jest niedostępna.',
    retry: 'Spróbuj ponownie',
    noMatches: 'Brak pasujących kont.',
    yourAccount: 'Twoje konto',
    disabledAccount: 'Wyłączone konto',
    platformAdmin: 'Administrator platformy',
    ldapParticipant: 'Użytkownik LDAP',
    revokeRole: 'Odbierz rolę',
    grantAdmin: 'Nadaj administratora',
    changeFailed: 'Zmiana nie powiodła się.',
    updateError: 'Nie można zaktualizować dostępu administratora.',
    revokedMsg: (email) => `Odebrano dostęp kontu ${email}.`,
    grantedMsg: (email) => `Przyznano dostęp platformy kontu ${email}.`,
    confirmRevoke: (label) => `Odebrać administrację całą platformą kontu ${label}?`,
    confirmGrant: (label) => `Przyznać ${label} pełną kontrolę nad CYRIS, w tym powoływanie innych administratorów?`,
    confirmTitle: 'Potwierdź zmianę uprawnień',
    cancel: 'Anuluj',
    confirm: 'Potwierdź',
    first25: 'Wyświetlono pierwsze 25 kont. Zawęź wyszukiwanie.',
  },
};

export function PlatformAdministrators({ actorId, onChanged }: { actorId: string; onChanged: () => void }) {
  const { locale } = usePreferences();
  const copy = COPY[resolveAdminLocale(locale)];
  const [query, setQuery] = useState('');
  const [rows, setRows] = useState<PlatformAdminAccount[]>([]);
  const [more, setMore] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [revision, setRevision] = useState(0);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [pendingTarget, setPendingTarget] = useState<PlatformAdminAccount | null>(null);

  useEffect(() => {
    let active = true;
    setRows([]);
    setMore(false);
    setLoading(true);
    setError('');
    const timer = window.setTimeout(() => {
      void (async () => {
        try {
          const result = await apiClient.listPlatformAdmins(query.trim());
          if (!active) return;
          if (!result.ok || !result.data) throw new Error(result.error || copy.loadError);
          setRows(result.data.accounts);
          setMore(result.data.hasMore);
        } catch (err) {
          if (active) setError(err instanceof Error ? err.message : copy.listUnavailable);
        } finally {
          if (active) setLoading(false);
        }
      })();
    }, query.trim() ? 200 : 0);
    return () => { active = false; window.clearTimeout(timer); };
  }, [query, revision, copy.loadError, copy.listUnavailable]);

  async function applyChange(person: PlatformAdminAccount) {
    if (saving) return;
    setSaving(true);
    setError('');
    setMessage('');
    try {
      const result = await apiClient.setPlatformAdmin(person.id, !person.admin);
      if (!result.ok) {
        setError(result.error || copy.changeFailed);
        return;
      }
      setMessage(person.admin ? copy.revokedMsg(person.email) : copy.grantedMsg(person.email));
      setPendingTarget(null);
      setQuery('');
      setRevision(value => value + 1);
      onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : copy.updateError);
    } finally {
      setSaving(false);
    }
  }

  return <section className="preview-access platform-admin-management">
    <h2>{copy.heading}</h2>
    <p>{copy.subtitle}</p>
    <label>{copy.findLabel}{' '}
      <input type="search" value={query} maxLength={160} disabled={saving}
        placeholder={copy.findPlaceholder}
        onChange={event => { setQuery(event.target.value); setMessage(''); setPendingTarget(null); }} />
    </label>
    <h3>{query.trim() ? copy.searchResults : copy.currentAdmins}</h3>
    {loading && <p role="status">{copy.loading}</p>}
    {error && <p role="alert">{error} <button type="button" className="btn btn-secondary"
      disabled={saving} onClick={() => setRevision(value => value + 1)}>
      {copy.retry}</button></p>}
    {message && <p role="status">{message}</p>}
    {pendingTarget && (
      <div
        role="alertdialog"
        aria-modal="false"
        aria-label={copy.confirmTitle}
        style={{
          padding: 12,
          marginBottom: 12,
          border: '1px solid var(--border-strong, var(--border-default))',
          background: 'var(--bg-elevated, var(--bg-surface))',
          borderRadius: 4,
          display: 'grid',
          gap: 8,
        }}
      >
        <strong>{copy.confirmTitle}</strong>
        <p style={{ margin: 0, fontSize: 13 }}>
          {pendingTarget.admin
            ? copy.confirmRevoke(`${pendingTarget.displayName} (${pendingTarget.email})`)
            : copy.confirmGrant(`${pendingTarget.displayName} (${pendingTarget.email})`)}
        </p>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
          <button type="button" className="btn btn-primary" disabled={saving} onClick={() => void applyChange(pendingTarget)}>
            {saving ? '…' : copy.confirm}
          </button>
          <button type="button" className="btn btn-secondary" disabled={saving} onClick={() => setPendingTarget(null)}>
            {copy.cancel}
          </button>
        </div>
      </div>
    )}
    {!loading && !rows.length && !error && <p>{copy.noMatches}</p>}
    <ul className="platform-admin-list">{rows.map(person => <li key={person.id}>
      <div><strong>{person.displayName}</strong><small>{person.email}</small>
        <span>{person.id === actorId ? copy.yourAccount
          : person.status !== 'ACTIVE' ? copy.disabledAccount
          : person.admin ? copy.platformAdmin
          : copy.ldapParticipant}</span>
      </div>
      {person.ldap && person.id !== actorId && <button type="button" className="btn btn-secondary"
        disabled={saving || (!person.admin && person.status !== 'ACTIVE')}
        onClick={() => { setError(''); setMessage(''); setPendingTarget(person); }}>
        {person.admin ? copy.revokeRole : copy.grantAdmin}
      </button>}
    </li>)}</ul>
    {more && <p>{copy.first25}</p>}
  </section>;
}
