import type { CreateSupportRequest, SupportThread } from '@cyris/contracts';

export type SupportLocale = 'cs' | 'en' | 'de' | 'pl';

export function resolveSupportLocale(locale: string | undefined): SupportLocale {
  if (locale === 'cs' || locale === 'en' || locale === 'de' || locale === 'pl') return locale;
  return 'en';
}

export interface SupportCopy {
  titleManage: string;
  titleParticipant: string;
  breadcrumb: string;
  refresh: string;
  updated: string;
  contactSupport: string;
  waitingReply: string;
  faqBtn: string;
  serviceStatus: string;
  readOnlyPreview: string;
  accessDenied: string;
  refreshFailed: string;
  queueHeading: string;
  myRequestsHeading: string;
  statusFilterAria: string;
  allStatuses: string;
  activeRequests: string;
  assignedToMe: string;
  unassignedQueue: string;
  categoryLabel: string;
  categoryFilterAria: string;
  allCategories: string;
  searchLabel: string;
  searchPlaceholder: string;
  noRequests: string;
  noFilteredRequests: string;
  clearQueueRefinements: string;
  noActiveWithResolved: string;
  pagesAria: string;
  prev: string;
  next: string;
  supportAria: string;
  newRequestTitle: string;
  privacyNote: string;
  subjectLabel: string;
  howCanWeHelp: string;
  bodyPlaceholder: string;
  sendRequest: string;
  back: string;
  createError: string;
  replyError: string;
  resolveError: string;
  assignError: string;
  assignmentChanged: string;
  conversationChanged: string;
  claimRequest: string;
  assignedResponder: string;
  assignAria: string;
  unassigned: string;
  currentAssignment: string;
  activeLoadWord: string;
  respondersUnavailable: string;
  autoRoutedNote: string;
  supportTeam: string;
  replyParticipant: string;
  followUp: string;
  shortenReply: string;
  sendReply: string;
  sendFollowUp: string;
  markResolved: string;
  loadingConversation: string;
  conversationReadFailed: string;
  conversationUnavailable: string;
  selectRequest: string;
  openConversation: string;
  faqTitle: string;
  faqSearchLabel: string;
  faqNoResults: string;
  categories: Record<CreateSupportRequest['category'], string>;
  statuses: Record<SupportThread['status'], string>;
}

const COPY: Record<SupportLocale, SupportCopy> = {
  cs: {
    titleManage: 'Podpora EXCON',
    titleParticipant: 'Pomoc a podpora',
    breadcrumb: 'Pomoc a podpora',
    refresh: 'Obnovit',
    updated: 'Aktualizováno',
    contactSupport: 'Napsat podpoře',
    waitingReply: 'Čeká na odpověď',
    faqBtn: 'Časté dotazy',
    serviceStatus: 'Stav služeb',
    readOnlyPreview: 'Náhled pouze pro čtení.',
    accessDenied: 'Seznam žádostí není dostupný.',
    refreshFailed: 'Seznam žádostí se nepodařilo aktualizovat. Zobrazené údaje mohou být zastaralé; odesílání a změny jsou do obnovení pozastaveny.',
    queueHeading: 'Fronta žádostí',
    myRequestsHeading: 'Moje žádosti',
    statusFilterAria: 'Stav žádosti',
    allStatuses: 'Vše',
    activeRequests: 'Aktivní',
    assignedToMe: 'Přiřazené mně',
    unassignedQueue: 'Nepřiřazené',
    categoryLabel: 'Kategorie',
    categoryFilterAria: 'Filtrovat podle kategorie',
    allCategories: 'Všechny kategorie',
    searchLabel: 'Hledat v žádostech',
    searchPlaceholder: 'Předmět žádosti (alespoň 2 znaky)',
    noRequests: 'Žádné žádosti v tomto pohledu.',
    noFilteredRequests: 'Žádná žádost neodpovídá hledání nebo kategorii.',
    clearQueueRefinements: 'Zrušit hledání a kategorii',
    noActiveWithResolved: 'Žádné aktivní žádosti. Uzavřené najdete pod filtrem „Vyřešeno“.',
    pagesAria: 'Strany žádostí',
    prev: 'Předchozí',
    next: 'Další',
    supportAria: 'Podpora',
    newRequestTitle: 'Nová žádost o pomoc',
    privacyNote: 'Konverzaci vidíte vy a tým podpory. Hesla a přístupové údaje si ponechte pro sebe.',
    subjectLabel: 'Předmět',
    howCanWeHelp: 'S čím potřebujete pomoci?',
    bodyPlaceholder: 'Kterého úkolu nebo obrazovky se to týká? Co jste zkusili?',
    sendRequest: 'Odeslat žádost',
    back: 'Zpět',
    createError: 'Žádost se nepodařilo odeslat. Zkuste to znovu.',
    replyError: 'Odpověď se nepodařilo odeslat. Zkontrolujte poslední zprávy a zkuste to znovu.',
    resolveError: 'Žádost se nepodařilo uzavřít. Zkontrolujte poslední zprávy a zkuste to znovu.',
    assignError: 'Přiřazení se nezdařilo.',
    assignmentChanged: 'Žádost se mezitím změnila. Ověřte aktuální přiřazení, než to zkusíte znovu.',
    conversationChanged: 'Žádost se mezitím změnila. Před dalším pokusem zkontrolujte aktuální konverzaci.',
    claimRequest: 'Převzít žádost',
    assignedResponder: 'Přiřazeno podpoře',
    assignAria: 'Přiřadit žádost členovi podpory',
    unassigned: 'Nepřiřazeno',
    currentAssignment: 'Aktuálně přiřazeno',
    activeLoadWord: 'aktivních',
    respondersUnavailable: 'Seznam pracovníků není dostupný. Obnovte frontu.',
    autoRoutedNote: 'Nové žádosti se přiřazují automaticky dostupným pracovníkům.',
    supportTeam: 'Tým podpory',
    replyParticipant: 'Odpověď účastníkovi',
    followUp: 'Doplnění žádosti',
    shortenReply: 'Zkraťte odpověď na 4 000 znaků.',
    sendReply: 'Odeslat odpověď',
    sendFollowUp: 'Odeslat doplnění',
    markResolved: 'Označit jako vyřešené',
    loadingConversation: 'Načítá se konverzace…',
    conversationReadFailed: 'Vybranou konverzaci se nepodařilo načíst.',
    conversationUnavailable: 'Vybraná konverzace není dostupná.',
    selectRequest: 'Vyberte žádost',
    openConversation: 'Otevřete konverzaci ze seznamu žádostí.',
    faqTitle: 'Časté dotazy',
    faqSearchLabel: 'Hledat v otázkách a odpovědích',
    faqNoResults: 'K tomuto hledání jsme nenašli žádnou odpověď.',
    categories: {
      NAVIGATION: 'Orientace v systému',
      TASK: 'Úkol nebo zadání',
      TECHNICAL: 'Technický problém',
      OTHER: 'Ostatní',
    },
    statuses: {
      OPEN: 'Čeká na odpověď',
      ANSWERED: 'Zodpovězeno',
      RESOLVED: 'Vyřešeno',
    },
  },
  en: {
    titleManage: 'EXCON helpdesk',
    titleParticipant: 'Help & support',
    breadcrumb: 'Help & support',
    refresh: 'Refresh',
    updated: 'Updated',
    contactSupport: 'Contact support',
    waitingReply: 'Waiting for a reply',
    faqBtn: 'Frequently asked questions',
    serviceStatus: 'Service status',
    readOnlyPreview: 'Read-only preview.',
    accessDenied: 'The request list is unavailable.',
    refreshFailed: 'The request list could not be refreshed. Displayed data may be stale; sending and changes are paused until refresh succeeds.',
    queueHeading: 'Request queue',
    myRequestsHeading: 'My requests',
    statusFilterAria: 'Request status',
    allStatuses: 'All',
    activeRequests: 'Active',
    assignedToMe: 'Assigned to me',
    unassignedQueue: 'Unassigned requests',
    categoryLabel: 'Category',
    categoryFilterAria: 'Filter by category',
    allCategories: 'All categories',
    searchLabel: 'Search requests',
    searchPlaceholder: 'Subject (at least 2 characters)',
    noRequests: 'No requests in this view.',
    noFilteredRequests: 'No requests match the search or category.',
    clearQueueRefinements: 'Clear search and category',
    noActiveWithResolved: 'No active requests. Switch to “Resolved” to see closed requests.',
    pagesAria: 'Request pages',
    prev: 'Previous',
    next: 'Next',
    supportAria: 'Support',
    newRequestTitle: 'New help request',
    privacyNote: 'You and the support team can read this conversation. Keep passwords and credentials private.',
    subjectLabel: 'Subject',
    howCanWeHelp: 'How can we help?',
    bodyPlaceholder: 'Which task or screen is involved? What have you tried?',
    sendRequest: 'Send request',
    back: 'Back',
    createError: 'The request could not be sent. Please try again.',
    replyError: 'The reply could not be sent. Check the latest messages and try again.',
    resolveError: 'The request could not be resolved. Check the latest messages and try again.',
    assignError: 'Assignment failed.',
    assignmentChanged: 'The request changed. Check its current assignment before trying again.',
    conversationChanged: 'The request changed. Review the current conversation before trying again.',
    claimRequest: 'Take this request',
    assignedResponder: 'Assigned responder',
    assignAria: 'Assign support request',
    unassigned: 'Unassigned',
    currentAssignment: 'Current assignment',
    activeLoadWord: 'active',
    respondersUnavailable: 'Responder list unavailable. Refresh the queue.',
    autoRoutedNote: 'New requests are automatically routed to eligible responders.',
    supportTeam: 'Support team',
    replyParticipant: 'Reply to participant',
    followUp: 'Follow-up',
    shortenReply: 'Shorten the reply to 4,000 characters.',
    sendReply: 'Send reply',
    sendFollowUp: 'Send follow-up',
    markResolved: 'Mark as resolved',
    loadingConversation: 'Loading the conversation…',
    conversationReadFailed: 'The selected conversation could not be loaded.',
    conversationUnavailable: 'The selected conversation is unavailable.',
    selectRequest: 'Select a request',
    openConversation: 'Open a conversation from the request list.',
    faqTitle: 'Frequently asked questions',
    faqSearchLabel: 'Search questions and answers',
    faqNoResults: 'No answers match your search.',
    categories: {
      NAVIGATION: 'Navigation',
      TASK: 'Task instructions',
      TECHNICAL: 'Technical problem',
      OTHER: 'Other',
    },
    statuses: {
      OPEN: 'Waiting for a reply',
      ANSWERED: 'Answered',
      RESOLVED: 'Resolved',
    },
  },
  de: {
    titleManage: 'EXCON-Helpdesk',
    titleParticipant: 'Hilfe & Support',
    breadcrumb: 'Hilfe & Support',
    refresh: 'Aktualisieren',
    updated: 'Aktualisiert',
    contactSupport: 'Support kontaktieren',
    waitingReply: 'Wartet auf Antwort',
    faqBtn: 'Häufige Fragen',
    serviceStatus: 'Dienststatus',
    readOnlyPreview: 'Schreibgeschützte Vorschau.',
    accessDenied: 'Die Anfrageliste ist nicht verfügbar.',
    refreshFailed: 'Die Anfrageliste konnte nicht aktualisiert werden. Angezeigte Daten können veraltet sein; Senden und Änderungen sind pausiert.',
    queueHeading: 'Anfrage-Warteschlange',
    myRequestsHeading: 'Meine Anfragen',
    statusFilterAria: 'Status der Anfrage',
    allStatuses: 'Alle',
    activeRequests: 'Aktiv',
    assignedToMe: 'Mir zugewiesen',
    unassignedQueue: 'Nicht zugewiesene Anfragen',
    categoryLabel: 'Kategorie',
    categoryFilterAria: 'Nach Kategorie filtern',
    allCategories: 'Alle Kategorien',
    searchLabel: 'Anfragen durchsuchen',
    searchPlaceholder: 'Betreff (mindestens 2 Zeichen)',
    noRequests: 'Keine Anfragen in dieser Ansicht.',
    noFilteredRequests: 'Keine Anfragen passen zur Suche oder Kategorie.',
    clearQueueRefinements: 'Suche und Kategorie zurücksetzen',
    noActiveWithResolved: 'Keine aktiven Anfragen. Abgeschlossene Anfragen finden Sie unter „Gelöst“.',
    pagesAria: 'Seiten der Anfragen',
    prev: 'Zurück',
    next: 'Weiter',
    supportAria: 'Support',
    newRequestTitle: 'Neue Support-Anfrage',
    privacyNote: 'Nur Sie und das Support-Team können diese Unterhaltung lesen. Geben Sie keine Passwörter oder Zugangsdaten weiter.',
    subjectLabel: 'Betreff',
    howCanWeHelp: 'Wie können wir helfen?',
    bodyPlaceholder: 'Welche Aufgabe oder Ansicht ist betroffen? Was haben Sie bereits versucht?',
    sendRequest: 'Anfrage senden',
    back: 'Zurück',
    createError: 'Die Anfrage konnte nicht gesendet werden. Bitte versuchen Sie es erneut.',
    replyError: 'Die Antwort konnte nicht gesendet werden. Prüfen Sie die letzten Nachrichten und versuchen Sie es erneut.',
    resolveError: 'Die Anfrage konnte nicht abgeschlossen werden. Bitte versuchen Sie es erneut.',
    assignError: 'Zuweisung fehlgeschlagen.',
    assignmentChanged: 'Die Anfrage wurde geändert. Prüfen Sie die aktuelle Zuweisung vor einem neuen Versuch.',
    conversationChanged: 'Die Anfrage wurde geändert. Prüfen Sie vor einem neuen Versuch den aktuellen Gesprächsverlauf.',
    claimRequest: 'Anfrage übernehmen',
    assignedResponder: 'Zugewiesener Bearbeiter',
    assignAria: 'Support-Anfrage zuweisen',
    unassigned: 'Nicht zugewiesen',
    currentAssignment: 'Aktuelle Zuweisung',
    activeLoadWord: 'aktiv',
    respondersUnavailable: 'Bearbeiterliste nicht verfügbar. Warteschlange aktualisieren.',
    autoRoutedNote: 'Neue Anfragen werden automatisch verfügbaren Bearbeitern zugewiesen.',
    supportTeam: 'Support-Team',
    replyParticipant: 'Antwort an Teilnehmer',
    followUp: 'Rückfrage',
    shortenReply: 'Kürzen Sie die Antwort auf höchstens 4.000 Zeichen.',
    sendReply: 'Antwort senden',
    sendFollowUp: 'Ergänzung senden',
    markResolved: 'Als gelöst markieren',
    loadingConversation: 'Unterhaltung wird geladen…',
    conversationReadFailed: 'Die ausgewählte Unterhaltung konnte nicht geladen werden.',
    conversationUnavailable: 'Die ausgewählte Unterhaltung ist nicht verfügbar.',
    selectRequest: 'Anfrage auswählen',
    openConversation: 'Öffnen Sie eine Unterhaltung aus der Liste.',
    faqTitle: 'Häufige Fragen',
    faqSearchLabel: 'In Fragen und Antworten suchen',
    faqNoResults: 'Keine passenden Antworten gefunden.',
    categories: {
      NAVIGATION: 'Orientierung im System',
      TASK: 'Aufgabe oder Anweisung',
      TECHNICAL: 'Technisches Problem',
      OTHER: 'Sonstiges',
    },
    statuses: {
      OPEN: 'Wartet auf Antwort',
      ANSWERED: 'Beantwortet',
      RESOLVED: 'Gelöst',
    },
  },
  pl: {
    titleManage: 'Wsparcie EXCON',
    titleParticipant: 'Pomoc i wsparcie',
    breadcrumb: 'Pomoc i wsparcie',
    refresh: 'Odśwież',
    updated: 'Zaktualizowano',
    contactSupport: 'Napisz do wsparcia',
    waitingReply: 'Oczekuje na odpowiedź',
    faqBtn: 'Częste pytania',
    serviceStatus: 'Stan usług',
    readOnlyPreview: 'Podgląd tylko do odczytu.',
    accessDenied: 'Lista zgłoszeń jest niedostępna.',
    refreshFailed: 'Nie udało się odświeżyć listy zgłoszeń. Wyświetlane dane mogą być nieaktualne; wysyłanie i zmiany są wstrzymane.',
    queueHeading: 'Kolejka zgłoszeń',
    myRequestsHeading: 'Moje zgłoszenia',
    statusFilterAria: 'Status zgłoszenia',
    allStatuses: 'Wszystkie',
    activeRequests: 'Aktywne',
    assignedToMe: 'Przypisane do mnie',
    unassignedQueue: 'Nieprzypisane zgłoszenia',
    categoryLabel: 'Kategoria',
    categoryFilterAria: 'Filtruj według kategorii',
    allCategories: 'Wszystkie kategorie',
    searchLabel: 'Szukaj w zgłoszeniach',
    searchPlaceholder: 'Temat zgłoszenia (min. 2 znaki)',
    noRequests: 'Brak zgłoszeń w tym widoku.',
    noFilteredRequests: 'Żadne zgłoszenie nie pasuje do wyszukiwania lub kategorii.',
    clearQueueRefinements: 'Wyczyść wyszukiwanie i kategorię',
    noActiveWithResolved: 'Brak aktywnych zgłoszeń. Zamknięte znajdziesz pod filtrem „Rozwiązane“.',
    pagesAria: 'Strony zgłoszeń',
    prev: 'Poprzednia',
    next: 'Następna',
    supportAria: 'Wsparcie',
    newRequestTitle: 'Nowe zgłoszenie pomocy',
    privacyNote: 'Rozmowę widzisz Ty i zespół wsparcia. Nie udostępniaj haseł ani danych logowania.',
    subjectLabel: 'Temat',
    howCanWeHelp: 'W czym możemy pomóc?',
    bodyPlaceholder: 'Którego zadania lub ekranu dotyczy sprawa? Co zostało już sprawdzone?',
    sendRequest: 'Wyślij zgłoszenie',
    back: 'Wstecz',
    createError: 'Nie udało się wysłać zgłoszenia. Spróbuj ponownie.',
    replyError: 'Nie udało się wysłać odpowiedzi. Sprawdź ostatnie wiadomości i spróbuj ponownie.',
    resolveError: 'Nie udało się zamknąć zgłoszenia. Spróbuj ponownie.',
    assignError: 'Przypisanie nie powiodło się.',
    assignmentChanged: 'Zgłoszenie się zmieniło. Sprawdź bieżące przypisanie przed kolejną próbą.',
    conversationChanged: 'Zgłoszenie się zmieniło. Przed kolejną próbą sprawdź aktualną rozmowę.',
    claimRequest: 'Przejmij zgłoszenie',
    assignedResponder: 'Przypisany operator',
    assignAria: 'Przypisz zgłoszenie wsparcia',
    unassigned: 'Nieprzypisane',
    currentAssignment: 'Bieżące przypisanie',
    activeLoadWord: 'aktywnych',
    respondersUnavailable: 'Lista operatorów jest niedostępna. Odśwież kolejkę.',
    autoRoutedNote: 'Nowe zgłoszenia są automatycznie kierowane do dostępnych operatorów.',
    supportTeam: 'Zespół wsparcia',
    replyParticipant: 'Odpowiedź dla uczestnika',
    followUp: 'Uzupełnienie zgłoszenia',
    shortenReply: 'Skróć odpowiedź do maksymalnie 4 000 znaków.',
    sendReply: 'Wyślij odpowiedź',
    sendFollowUp: 'Wyślij uzupełnienie',
    markResolved: 'Oznacz jako rozwiązane',
    loadingConversation: 'Wczytywanie rozmowy…',
    conversationReadFailed: 'Nie udało się wczytać wybranej rozmowy.',
    conversationUnavailable: 'Wybrana rozmowa jest niedostępna.',
    selectRequest: 'Wybierz zgłoszenie',
    openConversation: 'Otwórz rozmowę z listy zgłoszeń.',
    faqTitle: 'Częste pytania',
    faqSearchLabel: 'Szukaj w pytaniach i odpowiedziach',
    faqNoResults: 'Nie znaleziono pasujących odpowiedzi.',
    categories: {
      NAVIGATION: 'Nawigacja w systemie',
      TASK: 'Zadanie lub instrukcja',
      TECHNICAL: 'Problem techniczny',
      OTHER: 'Inne',
    },
    statuses: {
      OPEN: 'Oczekuje na odpowiedź',
      ANSWERED: 'Udzielono odpowiedzi',
      RESOLVED: 'Rozwiązane',
    },
  },
};

export function getSupportCopy(locale: string | undefined): SupportCopy {
  return COPY[resolveSupportLocale(locale)];
}
