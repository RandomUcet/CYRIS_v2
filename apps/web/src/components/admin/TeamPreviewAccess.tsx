'use client';

import { useEffect, useState } from 'react';
import { BinarySwitch } from '@/components/common/BinarySwitch';
import { usePreferences } from '@/contexts/PreferencesContext';
import { apiClient } from '@/lib/api-client';
import { resolveAdminLocale, type AdminLocale } from '@/app/admin/units/admin-units-copy';

interface PreviewCopy {
  summary: string;
  description: string;
  switchLabel: string;
  on: string;
  off: string;
  copyLink: string;
  copied: string;
  copyFallback: string;
  loadError: string;
  updateError: string;
}

const COPY: Record<AdminLocale, PreviewCopy> = {
  cs: {
    summary: 'Testovací přihlášení týmů',
    description: 'Vypnutí ukončí přístup i přihlášeným zkušebním účtům. Týmovou relaci otevřete v soukromém okně.',
    switchLabel: 'Testovací přihlášení',
    on: 'Zapnuto',
    off: 'Vypnuto',
    copyLink: 'Kopírovat odkaz',
    copied: 'Zkopírováno',
    copyFallback: 'Zkopírujte adresu z odkazu níže.',
    loadError: 'Nastavení náhledu nelze načíst.',
    updateError: 'Nastavení náhledu nelze uložit.',
  },
  en: {
    summary: 'Team test sign-in',
    description: 'Turning this off ends access for signed-in test accounts. Open the team link in a private window.',
    switchLabel: 'Team test sign-in',
    on: 'On',
    off: 'Off',
    copyLink: 'Copy link',
    copied: 'Copied',
    copyFallback: 'Copy the address from the link below.',
    loadError: 'Unable to load preview settings.',
    updateError: 'Unable to update preview settings.',
  },
  de: {
    summary: 'Team-Testanmeldung',
    description: 'Das Deaktivieren beendet den Zugriff auch für angemeldete Testkonten. Öffnen Sie den Team-Link in einem privaten Fenster.',
    switchLabel: 'Team-Testanmeldung',
    on: 'Ein',
    off: 'Aus',
    copyLink: 'Link kopieren',
    copied: 'Kopiert',
    copyFallback: 'Kopieren Sie die Adresse aus dem Link unten.',
    loadError: 'Vorschaueinstellungen konnten nicht geladen werden.',
    updateError: 'Vorschaueinstellungen konnten nicht aktualisiert werden.',
  },
  pl: {
    summary: 'Testowe logowanie zespołów',
    description: 'Wyłączenie kończy dostęp także dla zalogowanych kont testowych. Otwórz link zespołu w oknie prywatnym.',
    switchLabel: 'Testowe logowanie',
    on: 'Włączone',
    off: 'Wyłączone',
    copyLink: 'Kopiuj link',
    copied: 'Skopiowano',
    copyFallback: 'Skopiuj adres z poniższego linku.',
    loadError: 'Nie można wczytać ustawień podglądu.',
    updateError: 'Nie można zapisać ustawień podglądu.',
  },
};

export function TeamPreviewAccess() {
  const { locale } = usePreferences();
  const copy = COPY[resolveAdminLocale(locale)];
  const [enabled, setEnabled] = useState<boolean | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    let active = true;
    apiClient.getPreviewAccess().then(result => {
      if (!active) return;
      if (result.ok && result.data) setEnabled(result.data.enabled);
      else setError(result.error || copy.loadError);
    });
    return () => { active = false; };
  }, [copy.loadError]);
  async function toggle() {
    if (enabled === null || saving) return;
    setSaving(true);
    setError('');
    const result = await apiClient.setPreviewAccess(!enabled);
    if (result.ok && result.data) setEnabled(result.data.enabled);
    else setError(result.error || copy.updateError);
    setSaving(false);
  }
  async function copyLink() {
    try {
      await navigator.clipboard.writeText(new URL('/login/teams', window.location.origin).href);
      setCopied(true);
    } catch { setError(copy.copyFallback); }
  }
  return <details className="preview-access">
    <summary>{copy.summary}</summary>
    <p>{copy.description}</p>
    <BinarySwitch
      checked={enabled === true}
      variant="onOff"
      busy={saving || enabled === null}
      disabled={enabled === null}
      label={copy.switchLabel}
      onLabel={copy.on}
      offLabel={copy.off}
      onToggle={toggle}
    />
    {enabled && <div><a href="/login/teams">/login/teams</a> <button type="button" onClick={copyLink}>
      {copied ? copy.copied : copy.copyLink}</button></div>}
    {error && <p role="alert">{error}</p>}
  </details>;
}
