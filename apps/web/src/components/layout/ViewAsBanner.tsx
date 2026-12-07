'use client';

import { useState } from 'react';
import { Eye, ArrowLeft } from 'lucide-react';
import { useAuth } from '@/contexts/AuthContext';
import { usePreferences } from '@/contexts/PreferencesContext';

const VIEW_AS_COPY = {
  cs: {
    invalid: 'Náhled už není dostupný',
    viewingAs: 'Zobrazeno jako',
    readOnly: 'Pouze pro čtení · změny a potvrzení jsou zablokované.',
    exitError: 'Návrat se nepodařil. Zkuste to znovu.',
    returnAdmin: 'Zpět do správy',
  },
  en: {
    invalid: 'Preview is no longer available',
    viewingAs: 'Viewing as',
    readOnly: 'Read only · changes and acknowledgements are blocked.',
    exitError: 'Unable to exit. Please try again.',
    returnAdmin: 'Return to administration',
  },
  de: {
    invalid: 'Vorschau ist nicht mehr verfügbar',
    viewingAs: 'Ansicht als',
    readOnly: 'Schreibgeschützt · Änderungen und Bestätigungen sind gesperrt.',
    exitError: 'Beenden fehlgeschlagen. Bitte erneut versuchen.',
    returnAdmin: 'Zurück zur Verwaltung',
  },
  pl: {
    invalid: 'Podgląd nie jest już dostępny',
    viewingAs: 'Podgląd jako',
    readOnly: 'Tylko do odczytu · zmiany i potwierdzenia są zablokowane.',
    exitError: 'Nie udało się wrócić. Spróbuj ponownie.',
    returnAdmin: 'Powrót do administracji',
  },
} as const;

export function ViewAsBanner() {
  const { viewAs, previewInvalid, exitViewAs } = useAuth();
  const { locale } = usePreferences();
  const [leaving, setLeaving] = useState(false);
  const [error, setError] = useState(false);
  const copy = VIEW_AS_COPY[locale] ?? VIEW_AS_COPY.en;

  if (!viewAs && !previewInvalid) return null;
  return (
    <div className="view-as-banner" role="status">
      <Eye size={18} aria-hidden="true" />
      <div>
        <strong>{previewInvalid ? copy.invalid : `${copy.viewingAs} ${viewAs?.targetDisplayName}`}</strong>
        <span>{copy.readOnly}</span>
        {error && <span role="alert">{copy.exitError}</span>}
      </div>
      <button
        type="button"
        className="btn btn-secondary"
        disabled={leaving}
        onClick={() => {
          setLeaving(true);
          setError(false);
          void exitViewAs().catch(() => {
            setLeaving(false);
            setError(true);
          });
        }}
      >
        <ArrowLeft size={14} /> {copy.returnAdmin}
      </button>
    </div>
  );
}
