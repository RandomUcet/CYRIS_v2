import type { EvaluationObservationTypeValue } from '@cyris/contracts';
import type { SupportedLocale } from '@/lib/i18n';

const en = {
  heading: 'Record an observation',
  objective: 'Objective',
  general: 'General observation',
  recordType: 'Record type',
  optionalRecord: 'Related record (optional)',
  relatedRecord: 'Related record',
  note: 'Observation note',
  result: 'Assessment',
  score: 'Score (optional)',
  save: 'Save observation',
  saving: 'Saving…',
  saved: 'Observation saved.',
  missingNote: 'Enter an observation note.',
  saveError: 'The observation could not be saved.',
  recordUnavailable: 'The selected record is unavailable. Select another record or clear the selection.',
  types: {
    NOTE: 'Note',
    CRITERION_EVALUATION: 'Criterion assessment',
    SIGNIFICANT_MOMENT: 'Significant moment',
    DEFICIENCY: 'Deficiency',
    COMMENDATION: 'Commendation',
  } satisfies Record<EvaluationObservationTypeValue, string>,
  results: {
    EXCEEDED: 'Exceeded', MET: 'Met', PARTIALLY_MET: 'Partially met', NOT_MET: 'Not met', UNOBSERVED: 'Unobserved',
  },
};

export const observationCopy: Record<SupportedLocale, typeof en> = {
  en,
  cs: {
    heading: 'Zaznamenat pozorování',
    objective: 'Cíl',
    general: 'Obecné pozorování',
    recordType: 'Typ záznamu',
    optionalRecord: 'Související záznam (nepovinné)',
    relatedRecord: 'Související záznam',
    note: 'Poznámka k pozorování',
    result: 'Hodnocení',
    score: 'Body (nepovinné)',
    save: 'Uložit pozorování',
    saving: 'Ukládám…',
    saved: 'Pozorování bylo uloženo.',
    missingNote: 'Zadejte poznámku k pozorování.',
    saveError: 'Pozorování se nepodařilo uložit.',
    recordUnavailable: 'Vybraný záznam není dostupný. Vyberte jiný záznam nebo zrušte výběr.',
    types: {
      NOTE: 'Poznámka',
      CRITERION_EVALUATION: 'Hodnocení kritéria',
      SIGNIFICANT_MOMENT: 'Významný okamžik',
      DEFICIENCY: 'Nedostatek',
      COMMENDATION: 'Pochvala',
    },
    results: {
      EXCEEDED: 'Překročeno', MET: 'Splněno', PARTIALLY_MET: 'Částečně splněno', NOT_MET: 'Nesplněno', UNOBSERVED: 'Nepozorováno',
    },
  },
  de: {
    heading: 'Beobachtung erfassen',
    objective: 'Ziel',
    general: 'Allgemeine Beobachtung',
    recordType: 'Datensatztyp',
    optionalRecord: 'Zugehöriger Datensatz (optional)',
    relatedRecord: 'Zugehöriger Datensatz',
    note: 'Beobachtungsnotiz',
    result: 'Bewertung',
    score: 'Punkte (optional)',
    save: 'Beobachtung speichern',
    saving: 'Wird gespeichert…',
    saved: 'Beobachtung gespeichert.',
    missingNote: 'Geben Sie eine Beobachtungsnotiz ein.',
    saveError: 'Die Beobachtung konnte nicht gespeichert werden.',
    recordUnavailable: 'Der gewählte Datensatz ist nicht verfügbar. Wählen Sie einen anderen oder löschen Sie die Auswahl.',
    types: {
      NOTE: 'Notiz',
      CRITERION_EVALUATION: 'Kriterienbewertung',
      SIGNIFICANT_MOMENT: 'Wichtiger Moment',
      DEFICIENCY: 'Mangel',
      COMMENDATION: 'Anerkennung',
    },
    results: {
      EXCEEDED: 'Übertroffen', MET: 'Erfüllt', PARTIALLY_MET: 'Teilweise erfüllt', NOT_MET: 'Nicht erfüllt', UNOBSERVED: 'Nicht beobachtet',
    },
  },
  pl: {
    heading: 'Zarejestruj obserwację',
    objective: 'Cel',
    general: 'Obserwacja ogólna',
    recordType: 'Typ rekordu',
    optionalRecord: 'Powiązany rekord (opcjonalnie)',
    relatedRecord: 'Powiązany rekord',
    note: 'Notatka z obserwacji',
    result: 'Ocena',
    score: 'Punkty (opcjonalnie)',
    save: 'Zapisz obserwację',
    saving: 'Zapisywanie…',
    saved: 'Obserwacja została zapisana.',
    missingNote: 'Wpisz notatkę z obserwacji.',
    saveError: 'Nie udało się zapisać obserwacji.',
    recordUnavailable: 'Wybrany rekord jest niedostępny. Wybierz inny rekord lub wyczyść wybór.',
    types: {
      NOTE: 'Notatka',
      CRITERION_EVALUATION: 'Ocena kryterium',
      SIGNIFICANT_MOMENT: 'Ważny moment',
      DEFICIENCY: 'Uchybienie',
      COMMENDATION: 'Wyróżnienie',
    },
    results: {
      EXCEEDED: 'Przekroczono', MET: 'Spełniono', PARTIALLY_MET: 'Częściowo spełniono', NOT_MET: 'Nie spełniono', UNOBSERVED: 'Nie zaobserwowano',
    },
  },
};

export function evaluationObservationTypeLabel(locale: SupportedLocale, type: EvaluationObservationTypeValue): string {
  const { types, general } = observationCopy[locale];
  return Object.hasOwn(types, type) ? types[type] : general;
}
