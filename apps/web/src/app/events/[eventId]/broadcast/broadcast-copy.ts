import type { ExerciseBroadcastRequest } from '@cyris/contracts';

export type CommLocale = 'cs' | 'en' | 'de' | 'pl';
export type BroadcastKind = ExerciseBroadcastRequest['kind'];
export type PlanStatus = 'DRAFT' | 'SCHEDULED' | 'SENT' | 'FAILED' | 'CANCELLED';

export function resolveCommLocale(locale?: string | null): CommLocale {
  if (locale === 'cs' || locale === 'en' || locale === 'de' || locale === 'pl') return locale;
  return 'en';
}

export interface BroadcastCopy {
  breadcrumbControl: string;
  breadcrumbPage: string;
  title: string;
  subtitle: string;
  backToCommand: string;
  refresh: string;
  readOnlyBanner: string;
  statDrafts: string;
  statScheduled: string;
  statSent: string;
  statReadRate: string;
  composerTitle: string;
  templatesLabel: string;
  templates: Array<{ label: string; title: string; message: string }>;
  editingBanner: string;
  editingHint: string;
  editingSendGuard: string;
  newMessageBtn: string;
  kindLabel: string;
  kinds: Record<BroadcastKind, { label: string; hint: string }>;
  audienceLabel: string;
  audienceAll: string;
  audienceUnit: string;
  teamLabel: string;
  selectTeam: string;
  audienceLoading: string;
  audienceCount: (n: number) => string;
  audienceUnavailable: string;
  retry: string;
  titleLabel: string;
  titlePlaceholder: string;
  messageLabel: string;
  messagePlaceholder: string;
  placeholdersWarning: string;
  aiToggle: string;
  aiImprove: string;
  aiDrafting: string;
  aiHint: string;
  aiDraftTitle: string;
  aiApply: string;
  aiTooLong: string;
  deliveryChannelNote: string;
  saveDraft: string;
  saveDraftChanges: string;
  saving: string;
  scheduleFor: string;
  scheduleBtn: string;
  sendNow: string;
  sending: string;
  confirmSend: (kindLabel: string, eligible: number) => string;
  confirmReplace: string;
  confirmSchedule: string;
  confirmCancel: string;
  audienceChangedError: string;
  deliveredResult: (n: number, repeated: boolean) => string;
  copiedSuccess: string;
  scheduledSuccess: string;
  draftSavedSuccess: string;
  cancelledSuccess: string;
  invalidDateError: string;
  linkedDraftMissing: string;
  linkedPlanMissing: string;
  showAllPlans: string;
  scheduleFailedAfterSave: string;
  tabHistory: string;
  tabPlans: string;
  searchPlaceholder: string;
  allTypes: string;
  allStatuses: string;
  statuses: Record<PlanStatus, string>;
  clearFilters: string;
  plansTimezoneHint: string;
  noPlansMatch: string;
  noPlansYet: string;
  noHistoryMatch: string;
  noHistoryYet: string;
  loading: string;
  allRecipientsShort: string;
  teamFallback: string;
  deliveredLabel: string;
  readLabel: string;
  issueLabel: string;
  reuseAsNew: string;
  editDraft: string;
  cancelPlan: string;
  teamsUnavailable: string;
  historyUnavailable: string;
  plansUnavailable: string;
}

const COPY: Record<CommLocale, BroadcastCopy> = {
  cs: {
    breadcrumbControl: 'Řízení operace',
    breadcrumbPage: 'Komunikační centrum',
    title: 'Komunikační centrum',
    subtitle: 'Rozesílejte zprávy všem účastníkům nebo konkrétnímu týmu, plánujte oznámení a sledujte doručení i přečtení.',
    backToCommand: 'Zpět na velení',
    refresh: 'Obnovit',
    readOnlyBanner: 'Režim náhledu účastníka je pouze pro čtení — zprávy nelze upravovat ani odesílat.',
    statDrafts: 'Koncepty',
    statScheduled: 'Naplánováno',
    statSent: 'Odesláno',
    statReadRate: 'Přečteno',
    composerTitle: 'Nová zpráva',
    templatesLabel: 'Šablony:',
    templates: [
      { label: 'Zahájení etapy', title: 'Zahájení nové etapy', message: 'Právě začíná další etapa. Sledujte aktuální zadání a pokyny svého týmu.' },
      { label: 'Žádost o SITREP', title: 'Aktualizujte SITREP', message: 'Vyzýváme týmy k zaslání stručného situačního hlášení s potvrzenými skutečnostmi a otevřenými body.' },
      { label: 'Organizační pokyn', title: 'Důležité provozní oznámení', message: 'Zkontrolujte aktuální organizační informace zveřejněné v pracovním prostoru.' },
    ],
    editingBanner: 'Upravujete uložený koncept:',
    editingHint: 'Pro okamžité odeslání použijte kopii nebo uložte změny.',
    editingSendGuard: 'Uložený koncept nelze omylem rozeslat přímo z režimu úprav. Uložte jej nebo vytvořte kopii.',
    newMessageBtn: 'Nová zpráva',
    kindLabel: 'Typ zprávy',
    kinds: {
      INFO: { label: 'Oznámení', hint: 'Běžná provozní informace pro týmy.' },
      UPDATE: { label: 'Změna situace', hint: 'Aktualizace vývoje v průběhu operace.' },
      INSTRUCTION: { label: 'Pokyn k akci', hint: 'Vyžaduje aktivní pozornost a reakci týmu.' },
      URGENT: { label: 'Urgentní upozornění', hint: 'Povinné oznámení doručené i při vypnutých běžných notifikacích.' },
    },
    audienceLabel: 'Okruh příjemců',
    audienceAll: 'Všichni aktivní účastníci',
    audienceUnit: 'Vybraný tým',
    teamLabel: 'Cílový tým',
    selectTeam: 'Vyberte tým…',
    audienceLoading: 'Ověřuji počet příjemců…',
    audienceCount: (n) => `Ověřených příjemců: ${n}`,
    audienceUnavailable: 'Příjemce nelze ověřit.',
    retry: 'Zkusit znovu',
    titleLabel: 'Nadpis zprávy',
    titlePlaceholder: 'Např. Změna času porady velení',
    messageLabel: 'Text zprávy',
    messagePlaceholder: 'Konkrétní pokyn nebo informace pro příjemce…',
    placeholdersWarning: 'Doplňte všechny zástupné údaje v textu. Koncept lze uložit, ale nelze jej odeslat ani naplánovat.',
    aiToggle: 'AI úprava textu',
    aiImprove: 'Zpřehlednit pomocí AI',
    aiDrafting: 'AI připravuje návrh…',
    aiHint: 'AI pouze navrhne formulaci. Původní text se nezmění, dokud návrh výslovně nepoužijete.',
    aiDraftTitle: 'Návrh AI ke kontrole',
    aiApply: 'Použít tento návrh',
    aiTooLong: 'Návrh překračuje 900 znaků; nejprve jej zkraťte.',
    deliveryChannelNote: 'Doručuje se přímo do centra oznámení v CYRISu (neposílá se e-mailem).',
    saveDraft: 'Uložit koncept',
    saveDraftChanges: 'Uložit změny konceptu',
    saving: 'Ukládám…',
    scheduleFor: 'Naplánovat na (místní čas)',
    scheduleBtn: 'Naplánovat',
    sendNow: 'Odeslat nyní',
    sending: 'Odesílám…',
    confirmSend: (kindLabel, n) => `Odeslat „${kindLabel}“ (${n} příjemců)? Tato akce se zaznamená do auditu.`,
    confirmReplace: 'Nahradit aktuálně rozepsanou zprávu?',
    confirmSchedule: 'Naplánovat automatické rozeslání této zprávy?',
    confirmCancel: 'Zrušit tuto neodeslanou zprávu?',
    audienceChangedError: 'Počet příjemců se změnil. Zkontrolujte aktuální náhled a potvrďte odeslání znovu.',
    deliveredResult: (n, rep) => `Doručeno ${n} příjemcům.${rep ? ' (Bez duplicit.)' : ''}`,
    copiedSuccess: 'Zpráva byla zkopírována do nového návrhu. Před odesláním ji zkontrolujte.',
    scheduledSuccess: 'Zpráva je naplánována k odeslání.',
    draftSavedSuccess: 'Koncept byl uložen.',
    cancelledSuccess: 'Naplánovaná zpráva byla zrušena.',
    invalidDateError: 'Zadejte platné datum a čas.',
    linkedDraftMissing: 'Odkazovaný koncept již není v dostupném přehledu.',
    linkedPlanMissing: 'Odkazovaná zpráva není v dostupném plánu této operace.',
    showAllPlans: 'Zobrazit všechny plány',
    scheduleFailedAfterSave: 'Koncept byl uložen, ale plánování selhalo. Zkuste jej naplánovat znovu.',
    tabHistory: 'Historie doručení',
    tabPlans: 'Koncepty a plány',
    searchPlaceholder: 'Hledat nadpis nebo text…',
    allTypes: 'Všechny typy',
    allStatuses: 'Všechny stavy',
    statuses: { DRAFT: 'Koncept', SCHEDULED: 'Naplánováno', SENT: 'Odesláno', FAILED: 'Selhalo', CANCELLED: 'Zrušeno' },
    clearFilters: 'Vymazat filtry',
    plansTimezoneHint: 'Čas je v místním pásmu prohlížeče. Automatické odeslání proběhne jen při aktivním stavu bez provozní pauzy.',
    noPlansMatch: 'Žádný koncept ani plán neodpovídá filtrům.',
    noPlansYet: 'Zatím nebyly vytvořeny žádné koncepty ani naplánované zprávy.',
    noHistoryMatch: 'Žádná odeslaná zpráva neodpovídá filtrům.',
    noHistoryYet: 'Zatím nebyla odeslána žádná zpráva.',
    loading: 'Načítám komunikační přehled…',
    allRecipientsShort: 'Všichni',
    teamFallback: 'Tým',
    deliveredLabel: 'Doručeno',
    readLabel: 'Přečteno',
    issueLabel: 'Problém',
    reuseAsNew: 'Kopírovat jako novou',
    editDraft: 'Upravit koncept',
    cancelPlan: 'Zrušit',
    teamsUnavailable: 'Týmy nejsou dostupné.',
    historyUnavailable: 'Historie není dostupná.',
    plansUnavailable: 'Plánované zprávy nejsou dostupné.',
  },
  en: {
    breadcrumbControl: 'Operation control',
    breadcrumbPage: 'Communications center',
    title: 'Communications center',
    subtitle: 'Send targeted or broadcast messages, schedule planned notices, and track verified delivery and read receipts.',
    backToCommand: 'Back to command',
    refresh: 'Refresh',
    readOnlyBanner: 'Participant preview is read-only — messages cannot be edited or sent.',
    statDrafts: 'Drafts',
    statScheduled: 'Scheduled',
    statSent: 'Sent',
    statReadRate: 'Read rate',
    composerTitle: 'Compose message',
    templatesLabel: 'Templates:',
    templates: [
      { label: 'Phase start', title: 'New phase starting', message: 'A new operational phase is now starting. Review your assigned briefs and team instructions.' },
      { label: 'Request SITREP', title: 'Update your SITREP', message: 'Teams: please submit a brief situation update listing confirmed facts and open issues.' },
      { label: 'Operations notice', title: 'Important operational notice', message: 'Please review the latest coordination information published in your workspace.' },
    ],
    editingBanner: 'Editing saved draft:',
    editingHint: 'Save your changes or reuse as a new copy to send immediately.',
    editingSendGuard: 'A saved draft cannot be sent accidentally while editing. Save it, or create a new copy below.',
    newMessageBtn: 'New message',
    kindLabel: 'Message type',
    kinds: {
      INFO: { label: 'Announcement', hint: 'General operational information for teams.' },
      UPDATE: { label: 'Situation update', hint: 'Ongoing developments and status changes.' },
      INSTRUCTION: { label: 'Action instruction', hint: 'Requires team attention and follow-up.' },
      URGENT: { label: 'Urgent notice', hint: 'Mandatory in-app alert bypassing regular notification opt-outs.' },
    },
    audienceLabel: 'Recipients',
    audienceAll: 'All active participants',
    audienceUnit: 'One selected team',
    teamLabel: 'Target team',
    selectTeam: 'Select a team…',
    audienceLoading: 'Checking recipient count…',
    audienceCount: (n) => `Verified recipients: ${n}`,
    audienceUnavailable: 'Audience unavailable.',
    retry: 'Retry',
    titleLabel: 'Subject',
    titlePlaceholder: 'E.g. Briefing time updated',
    messageLabel: 'Message',
    messagePlaceholder: 'Clear instruction or update for recipients…',
    placeholdersWarning: 'Complete all template placeholders before sending or scheduling. You can still save a draft.',
    aiToggle: 'AI clarity assist',
    aiImprove: 'Improve clarity with AI',
    aiDrafting: 'AI is drafting…',
    aiHint: 'AI only suggests an edit. Your original text stays until you explicitly apply it.',
    aiDraftTitle: 'AI draft — review before applying',
    aiApply: 'Apply this draft',
    aiTooLong: 'Draft exceeds 900 characters; shorten it manually first.',
    deliveryChannelNote: 'Delivered directly to the in-app CYRIS notification center (no email sent).',
    saveDraft: 'Save draft',
    saveDraftChanges: 'Save draft changes',
    saving: 'Saving…',
    scheduleFor: 'Schedule for (local time)',
    scheduleBtn: 'Schedule',
    sendNow: 'Send now',
    sending: 'Sending…',
    confirmSend: (kindLabel, n) => `Send "${kindLabel}" to ${n} recipients? This action will be audited.`,
    confirmReplace: 'Replace the unsaved message?',
    confirmSchedule: 'Schedule automatic delivery?',
    confirmCancel: 'Cancel this unsent announcement?',
    audienceChangedError: 'Recipient count changed. Review the updated preview and confirm delivery again.',
    deliveredResult: (n, rep) => `Delivered to ${n} recipients.${rep ? ' (No duplicates.)' : ''}`,
    copiedSuccess: 'Copied into a new message. Review before sending.',
    scheduledSuccess: 'Broadcast scheduled.',
    draftSavedSuccess: 'Draft saved.',
    cancelledSuccess: 'Broadcast cancelled.',
    invalidDateError: 'Enter a valid date and time.',
    linkedDraftMissing: 'Linked draft is no longer in the available overview.',
    linkedPlanMissing: 'The linked message is not in the available plans for this operation.',
    showAllPlans: 'Show all plans',
    scheduleFailedAfterSave: 'Draft saved, but scheduling failed. Retry from this draft.',
    tabHistory: 'Delivery history',
    tabPlans: 'Drafts & scheduled',
    searchPlaceholder: 'Search subject or text…',
    allTypes: 'All types',
    allStatuses: 'All statuses',
    statuses: { DRAFT: 'Draft', SCHEDULED: 'Scheduled', SENT: 'Sent', FAILED: 'Failed', CANCELLED: 'Cancelled' },
    clearFilters: 'Clear filters',
    plansTimezoneHint: 'Uses your local browser time. Automatic delivery runs only while active without an operational hold.',
    noPlansMatch: 'No drafts or schedules match the filters.',
    noPlansYet: 'No drafts or scheduled broadcasts yet.',
    noHistoryMatch: 'No sent notices match the filters.',
    noHistoryYet: 'No broadcasts delivered yet.',
    loading: 'Loading communications overview…',
    allRecipientsShort: 'All',
    teamFallback: 'Team',
    deliveredLabel: 'Delivered',
    readLabel: 'Read',
    issueLabel: 'Issue',
    reuseAsNew: 'Reuse as new',
    editDraft: 'Edit draft',
    cancelPlan: 'Cancel',
    teamsUnavailable: 'Teams unavailable.',
    historyUnavailable: 'History unavailable.',
    plansUnavailable: 'Planned notices unavailable.',
  },
  de: {
    breadcrumbControl: 'Einsatzleitung',
    breadcrumbPage: 'Kommunikationszentrale',
    title: 'Kommunikationszentrale',
    subtitle: 'Nachrichten an alle Teilnehmenden oder einzelne Teams senden, planen und Zustellung sowie Lesebestätigungen prüfen.',
    backToCommand: 'Zurück zur Leitung',
    refresh: 'Aktualisieren',
    readOnlyBanner: 'Die Teilnehmervorschau ist schreibgeschützt — Nachrichten können nicht gesendet werden.',
    statDrafts: 'Entwürfe',
    statScheduled: 'Geplant',
    statSent: 'Gesendet',
    statReadRate: 'Gelesen',
    composerTitle: 'Nachricht verfassen',
    templatesLabel: 'Vorlagen:',
    templates: [
      { label: 'Phasenstart', title: 'Beginn einer neuen Phase', message: 'Eine neue Phase beginnt jetzt. Prüfen Sie Ihre aktuellen Aufträge und Teamhinweise.' },
      { label: 'SITREP anfordern', title: 'SITREP aktualisieren', message: 'Bitte übermitteln Sie ein kurzes Lagebild mit bestätigten Fakten und offenen Punkten.' },
      { label: 'Betriebshinweis', title: 'Wichtiger Koordinationshinweis', message: 'Bitte prüfen Sie die aktuellen organisatorischen Hinweise im Arbeitsbereich.' },
    ],
    editingBanner: 'Gespeicherter Entwurf wird bearbeitet:',
    editingHint: 'Änderungen speichern oder als neue Kopie sofort senden.',
    editingSendGuard: 'Ein gespeicherter Entwurf kann im Bearbeitungsmodus nicht versehentlich gesendet werden.',
    newMessageBtn: 'Neue Nachricht',
    kindLabel: 'Nachrichtentyp',
    kinds: {
      INFO: { label: 'Mitteilung', hint: 'Allgemeine Betriebsinformationen für Teams.' },
      UPDATE: { label: 'Lageänderung', hint: 'Laufende Aktualisierungen und Statusänderungen.' },
      INSTRUCTION: { label: 'Handlungsanweisung', hint: 'Erfordert aktive Aufmerksamkeit des Teams.' },
      URGENT: { label: 'Dringende Meldung', hint: 'Pflichtmeldung auch bei deaktivierten Standardbenachrichtigungen.' },
    },
    audienceLabel: 'Empfänger',
    audienceAll: 'Alle aktiven Teilnehmenden',
    audienceUnit: 'Ausgewähltes Team',
    teamLabel: 'Zielteam',
    selectTeam: 'Team wählen…',
    audienceLoading: 'Empfängerzahl wird geprüft…',
    audienceCount: (n) => `Verifizierte Empfänger: ${n}`,
    audienceUnavailable: 'Empfänger nicht verfügbar.',
    retry: 'Erneut versuchen',
    titleLabel: 'Betreff',
    titlePlaceholder: 'Z. B. Geänderte Briefingzeit',
    messageLabel: 'Nachricht',
    messagePlaceholder: 'Konkrete Anweisung oder Information…',
    placeholdersWarning: 'Alle Platzhalter ausfüllen, bevor gesendet oder geplant wird. Speichern als Entwurf bleibt möglich.',
    aiToggle: 'KI-Textprüfung',
    aiImprove: 'Mit KI klarer formulieren',
    aiDrafting: 'KI erstellt Vorschlag…',
    aiHint: 'Die KI schlägt nur eine Formulierung vor. Nichts wird automatisch übernommen oder gesendet.',
    aiDraftTitle: 'KI-Vorschlag zur Prüfung',
    aiApply: 'Vorschlag übernehmen',
    aiTooLong: 'Vorschlag überschreitet 900 Zeichen; bitte zuerst kürzen.',
    deliveryChannelNote: 'Zustellung direkt im CYRIS-Benachrichtigungscenter (kein E-Mail-Versand).',
    saveDraft: 'Entwurf speichern',
    saveDraftChanges: 'Entwurf aktualisieren',
    saving: 'Wird gespeichert…',
    scheduleFor: 'Planen für (Ortszeit)',
    scheduleBtn: 'Planen',
    sendNow: 'Jetzt senden',
    sending: 'Wird gesendet…',
    confirmSend: (kindLabel, n) => `„${kindLabel}“ an ${n} Empfänger senden? Diese Aktion wird protokolliert.`,
    confirmReplace: 'Ungespeicherte Nachricht ersetzen?',
    confirmSchedule: 'Automatischen Versand planen?',
    confirmCancel: 'Diese nicht gesendete Nachricht abbrechen?',
    audienceChangedError: 'Die Empfängerzahl hat sich geändert. Bitte Vorschau prüfen und erneut bestätigen.',
    deliveredResult: (n, rep) => `An ${n} Empfänger zugestellt.${rep ? ' (Keine Duplikate.)' : ''}`,
    copiedSuccess: 'In eine neue Nachricht kopiert. Vor dem Senden prüfen.',
    scheduledSuccess: 'Nachricht wurde geplant.',
    draftSavedSuccess: 'Entwurf wurde gespeichert.',
    cancelledSuccess: 'Nachricht wurde storniert.',
    invalidDateError: 'Gültiges Datum und Uhrzeit eingeben.',
    linkedDraftMissing: 'Der verlinkte Entwurf ist nicht mehr verfügbar.',
    linkedPlanMissing: 'Die verlinkte Nachricht ist in den verfügbaren Plänen dieses Einsatzes nicht enthalten.',
    showAllPlans: 'Alle Pläne anzeigen',
    scheduleFailedAfterSave: 'Entwurf gespeichert, aber Planung fehlgeschlagen. Bitte erneut planen.',
    tabHistory: 'Zustellverlauf',
    tabPlans: 'Entwürfe & Geplant',
    searchPlaceholder: 'Betreff oder Text suchen…',
    allTypes: 'Alle Typen',
    allStatuses: 'Alle Status',
    statuses: { DRAFT: 'Entwurf', SCHEDULED: 'Geplant', SENT: 'Gesendet', FAILED: 'Fehlgeschlagen', CANCELLED: 'Storniert' },
    clearFilters: 'Filter zurücksetzen',
    plansTimezoneHint: 'Lokale Browserzeit. Automatische Zustellung erfolgt nur im aktiven Betrieb ohne Halt.',
    noPlansMatch: 'Keine Entwürfe oder Pläne entsprechen den Filtern.',
    noPlansYet: 'Noch keine Entwürfe oder geplanten Nachrichten.',
    noHistoryMatch: 'Keine gesendeten Nachrichten entsprechen den Filtern.',
    noHistoryYet: 'Noch keine Nachrichten gesendet.',
    loading: 'Kommunikationsübersicht wird geladen…',
    allRecipientsShort: 'Alle',
    teamFallback: 'Team',
    deliveredLabel: 'Zugestellt',
    readLabel: 'Gelesen',
    issueLabel: 'Problem',
    reuseAsNew: 'Als neu verwenden',
    editDraft: 'Entwurf bearbeiten',
    cancelPlan: 'Abbrechen',
    teamsUnavailable: 'Teams nicht verfügbar.',
    historyUnavailable: 'Verlauf nicht verfügbar.',
    plansUnavailable: 'Geplante Nachrichten nicht verfügbar.',
  },
  pl: {
    breadcrumbControl: 'Kierowanie operacją',
    breadcrumbPage: 'Centrum komunikacji',
    title: 'Centrum komunikacji',
    subtitle: 'Wysyłaj komunikaty do wszystkich uczestników lub wybranego zespołu, planuj publikacje i sprawdzaj potwierdzenia odczytu.',
    backToCommand: 'Powrót do dowodzenia',
    refresh: 'Odśwież',
    readOnlyBanner: 'Podgląd uczestnika jest tylko do odczytu — nie można edytować ani wysyłać komunikatów.',
    statDrafts: 'Szkice',
    statScheduled: 'Zaplanowane',
    statSent: 'Wysłane',
    statReadRate: 'Odczytane',
    composerTitle: 'Nowy komunikat',
    templatesLabel: 'Szablony:',
    templates: [
      { label: 'Start etapu', title: 'Rozpoczęcie nowego etapu', message: 'Rozpoczyna się kolejny etap operacji. Sprawdź aktualne wytyczne i zadania zespołu.' },
      { label: 'Prośba o SITREP', title: 'Zaktualizuj SITREP', message: 'Prosimy zespoły o przesłanie zwięzłego raportu sytuacyjnego z potwierdzonymi faktami i otwartymi kwestiami.' },
      { label: 'Komunikat operacyjny', title: 'Ważny komunikat koordynacyjny', message: 'Zapoznaj się z najnowszymi informacjami organizacyjnymi w obszarze roboczym.' },
    ],
    editingBanner: 'Edytujesz zapisany szkic:',
    editingHint: 'Zapisz zmiany lub skopiuj jako nowy komunikat do natychmiastowej wysyłki.',
    editingSendGuard: 'Zapisanego szkicu nie można przypadkowo wysłać podczas edycji. Zapisz go lub utwórz kopię.',
    newMessageBtn: 'Nowy komunikat',
    kindLabel: 'Typ komunikatu',
    kinds: {
      INFO: { label: 'Ogłoszenie', hint: 'Ogólne informacje operacyjne dla zespołów.' },
      UPDATE: { label: 'Aktualizacja sytuacji', hint: 'Bieżące zmiany i rozwój sytuacji.' },
      INSTRUCTION: { label: 'Polecenie działania', hint: 'Wymaga uwagi i reakcji zespołu.' },
      URGENT: { label: 'Pilny komunikat', hint: 'Obowiązkowe powiadomienie dostarczane niezależnie od preferencji.' },
    },
    audienceLabel: 'Odbiorcy',
    audienceAll: 'Wszyscy aktywni uczestnicy',
    audienceUnit: 'Wybrany zespół',
    teamLabel: 'Zespół docelowy',
    selectTeam: 'Wybierz zespół…',
    audienceLoading: 'Sprawdzanie liczby odbiorców…',
    audienceCount: (n) => `Zweryfikowani odbiorcy: ${n}`,
    audienceUnavailable: 'Nie można zweryfikować odbiorców.',
    retry: 'Ponów',
    titleLabel: 'Temat',
    titlePlaceholder: 'Np. Zmiana godziny odprawy',
    messageLabel: 'Treść komunikatu',
    messagePlaceholder: 'Konkretne polecenie lub informacja dla odbiorców…',
    placeholdersWarning: 'Uzupełnij wszystkie pola szablonu przed wysłaniem lub zaplanowaniem. Nadal możesz zapisać szkic.',
    aiToggle: 'Wsparcie redakcyjne AI',
    aiImprove: 'Popraw czytelność przez AI',
    aiDrafting: 'AI przygotowuje propozycję…',
    aiHint: 'AI jedynie proponuje redakcję. Oryginalny tekst pozostaje bez zmian do czasu zatwierdzenia.',
    aiDraftTitle: 'Propozycja AI do sprawdzenia',
    aiApply: 'Zastosuj tę propozycję',
    aiTooLong: 'Propozycja przekracza 900 znaków; skróć ją ręcznie.',
    deliveryChannelNote: 'Dostarczane bezpośrednio do centrum powiadomień CYRIS (bez e-maila).',
    saveDraft: 'Zapisz szkic',
    saveDraftChanges: 'Zapisz zmiany szkicu',
    saving: 'Zapisywanie…',
    scheduleFor: 'Zaplanuj na (czas lokalny)',
    scheduleBtn: 'Zaplanuj',
    sendNow: 'Wyślij teraz',
    sending: 'Wysyłanie…',
    confirmSend: (kindLabel, n) => `Wysłać „${kindLabel}” do ${n} odbiorców? Działanie zostanie zapisane w audycie.`,
    confirmReplace: 'Zastąpić niezapisany komunikat?',
    confirmSchedule: 'Zaplanować automatyczną wysyłkę?',
    confirmCancel: 'Anulować ten niewysłany komunikat?',
    audienceChangedError: 'Liczba odbiorców uległa zmianie. Sprawdź podgląd i potwierdź wysyłkę ponownie.',
    deliveredResult: (n, rep) => `Dostarczono do ${n} odbiorców.${rep ? ' (Bez duplikatów.)' : ''}`,
    copiedSuccess: 'Skopiowano do nowego komunikatu. Sprawdź przed wysłaniem.',
    scheduledSuccess: 'Komunikat został zaplanowany.',
    draftSavedSuccess: 'Szkic został zapisany.',
    cancelledSuccess: 'Komunikat został anulowany.',
    invalidDateError: 'Podaj prawidłową datę i godzinę.',
    linkedDraftMissing: 'Wskazany szkic nie jest już dostępny.',
    linkedPlanMissing: 'Wskazana wiadomość nie znajduje się w dostępnych planach tej operacji.',
    showAllPlans: 'Pokaż wszystkie plany',
    scheduleFailedAfterSave: 'Szkic zapisano, ale planowanie nie powiodło się. Spróbuj ponownie.',
    tabHistory: 'Historia doręczeń',
    tabPlans: 'Szkice i zaplanowane',
    searchPlaceholder: 'Szukaj tematu lub treści…',
    allTypes: 'Wszystkie typy',
    allStatuses: 'Wszystkie statusy',
    statuses: { DRAFT: 'Szkic', SCHEDULED: 'Zaplanowany', SENT: 'Wysłany', FAILED: 'Błąd', CANCELLED: 'Anulowany' },
    clearFilters: 'Wyczyść filtry',
    plansTimezoneHint: 'Czas lokalny przeglądarki. Automatyczna wysyłka działa tylko przy aktywnej operacji bez wstrzymania.',
    noPlansMatch: 'Żaden szkic ani plan nie pasuje do filtrów.',
    noPlansYet: 'Brak szkiców i zaplanowanych komunikatów.',
    noHistoryMatch: 'Żaden wysłany komunikat nie pasuje do filtrów.',
    noHistoryYet: 'Nie wysłano jeszcze żadnych komunikatów.',
    loading: 'Ładowanie centrum komunikacji…',
    allRecipientsShort: 'Wszyscy',
    teamFallback: 'Zespół',
    deliveredLabel: 'Dostarczono',
    readLabel: 'Odczytano',
    issueLabel: 'Problem',
    reuseAsNew: 'Użyj jako nowy',
    editDraft: 'Edytuj szkic',
    cancelPlan: 'Anuluj',
    teamsUnavailable: 'Zespoły niedostępne.',
    historyUnavailable: 'Historia niedostępna.',
    plansUnavailable: 'Zaplanowane komunikaty niedostępne.',
  },
};

export function getBroadcastCopy(locale?: string | null): BroadcastCopy {
  return COPY[resolveCommLocale(locale)];
}
