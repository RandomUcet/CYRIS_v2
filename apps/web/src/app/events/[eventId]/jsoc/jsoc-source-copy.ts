import type { SupportedLocale } from '@cyris/contracts';

export const jsocSourceCopy = {
  cs: {
    pivot: 'Zobrazit události ze stejného zdroje',
    filter: 'Vybraný zdroj',
    clear: 'Zrušit filtr zdroje',
    denied: 'K událostem této datové sady nemáte přístup.',
    unavailable: 'Události se nepodařilo načíst.',
  },
  en: {
    pivot: 'Show events from this source',
    filter: 'Selected source',
    clear: 'Clear source filter',
    denied: 'You do not have access to events in this dataset.',
    unavailable: 'Events could not be loaded.',
  },
  de: {
    pivot: 'Ereignisse dieser Quelle anzeigen',
    filter: 'Ausgewählte Quelle',
    clear: 'Quellenfilter löschen',
    denied: 'Sie haben keinen Zugriff auf die Ereignisse dieses Datensatzes.',
    unavailable: 'Die Ereignisse konnten nicht geladen werden.',
  },
  pl: {
    pivot: 'Pokaż zdarzenia z tego źródła',
    filter: 'Wybrane źródło',
    clear: 'Wyczyść filtr źródła',
    denied: 'Nie masz dostępu do zdarzeń w tym zestawie danych.',
    unavailable: 'Nie udało się wczytać zdarzeń.',
  },
} satisfies Record<SupportedLocale, { pivot: string; filter: string; clear: string; denied: string; unavailable: string }>;
