type Locale = 'cs' | 'en' | 'de' | 'pl';

export interface CommunicationsCopy {
  title: string;
  folderInbox: string;
  folderSent: string;
  folderDrafts: string;
  folderArchived: string;
  tabOutboundEmail: string;
  composeButton: string;
  searchPlaceholder: string;
  emptyFolder: string;
  folderLoading: string;
  folderLoadFailed: string;
  folderUnavailable: string;
  folderRetry: string;
  selectThreadPrompt: string;
  threadLoading: string;
  threadRetryMessage: string;
  threadUnavailable: string;
  threadRetry: string;
  composeTitle: string;
  recipientsLabel: string;
  usersGroup: string;
  unitsGroup: string;
  addRecipientPlaceholder: string;
  subjectLabel: string;
  subjectPlaceholder: string;
  bodyLabel: string;
  bodyPlaceholder: string;
  linkedRecordsLabel: string;
  searchRecentLinks: string;
  noRecentLinks: string;
  addLinkPlaceholder: string;
  removeLinkLabel: string;
  sendButton: string;
  saveDraftButton: string;
  sendDraftButton: string;
  deleteDraftButton: string;
  cancelButton: string;
  replyLabel: string;
  replyPlaceholder: string;
  replySendButton: string;
  archiveButton: string;
  unarchiveButton: string;
  restrictedRecordLabel: string;
  draftBadge: string;
  unreadBadge: string;
  toPrefix: string;
  fromPrefix: string;
  outboundTitle: string;
  outboundPolicyNotice: string;
  outboundSmtpDisabled: string;
  outboundRecipientLabel: string;
  outboundSubjectLabel: string;
  outboundNoticeLabel: string;
  outboundConfirmNoConfidential: string;
  outboundSendButton: string;
  outboundHistoryTitle: string;
  outboundEmpty: string;
  outboundRetryButton: string;
  outboundUnknownNotice: string;
  statusAccepted: string;
  statusFailed: string;
  statusUnknown: string;
  statusQueued: string;
  statusSending: string;
  statusInterrupted: string;
  statusQuarantined: string;
  outboundQuarantinedNotice: string;
  outboundQueuedNotice: string;
  outboundSendingNotice: string;
  reconcileButton: string;
  reconcileResolutionLabel: string;
  reconcileNoteLabel: string;
  reconcileNotePlaceholder: string;
  reconcileConfirmButton: string;
  reconcileSuccessStatus: string;
  resolutionDelivered: string;
  resolutionNotDelivered: string;
  resolutionDismissed: string;
  reconciledBadge: string;
  recoverDeadOwnerButton: string;
  recoverDeadOwnerOwnerLabel: string;
  recoverDeadOwnerConfirmLabel: string;
  recoverDeadOwnerNoteLabel: string;
  recoverDeadOwnerSubmitButton: string;
  recoverDeadOwnerSuccessStatus: string;
  paginationPrev: string;
  paginationNext: string;
  paginationSummary: (page: number, totalPages: number, total: number) => string;
  draftEditButton: string;
  draftSaveChangesButton: string;
  teamSnapshotNotice: string;
  attemptsLabel: (n: number) => string;
  messageSentStatus: string;
  draftSavedStatus: string;
  outboundDispatchedStatus: string;
  genericError: string;
  backToList: string;
  unreadOnlyFilter: string;
  clearSearch: string;
  readOnlyPreviewNotice: string;
  unsentDraftTag: string;
  directoryLoadFailed: string;
  directoryRetry: string;
  outboundLoadFailed: string;
  outboundUnavailable: string;
  outboundRetryLoad: string;
  messagesCount: (n: number) => string;
  threadListAria: string;
  detailPaneAria: string;
  noUnreadInPage: string;
  folderTabsAria: string;
  readStatusLabel: string;
}

const CS: CommunicationsCopy = {
  title: 'Interní komunikace',
  folderInbox: 'Doručené',
  folderSent: 'Odeslané',
  folderDrafts: 'Koncepty',
  folderArchived: 'Archiv',
  tabOutboundEmail: 'Autorizovaný e-mail',
  composeButton: 'Nová zpráva',
  searchPlaceholder: 'Hledat ve zprávách…',
  emptyFolder: 'V této složce nejsou žádné zprávy.',
  folderLoading: 'Načítám složku…',
  folderLoadFailed: 'Složku se nepodařilo načíst.',
  folderUnavailable: 'Tato složka není dostupná.',
  folderRetry: 'Zkusit načíst složku znovu',
  selectThreadPrompt: 'Vyberte vlákno vlevo nebo vytvořte novou interní zprávu.',
  threadLoading: 'Načítám konverzaci…',
  threadRetryMessage: 'Konverzaci se nepodařilo načíst.',
  threadUnavailable: 'Konverzace není dostupná.',
  threadRetry: 'Zkusit znovu',
  composeTitle: 'Nová interní zpráva',
  recipientsLabel: 'Příjemci (účastníci nebo týmy)',
  usersGroup: 'Účastníci operace',
  unitsGroup: 'Týmy a útvary',
  addRecipientPlaceholder: 'Přidat příjemce nebo tým…',
  subjectLabel: 'Předmět',
  subjectPlaceholder: 'Krátký věcný předmět zprávy',
  bodyLabel: 'Text zprávy',
  bodyPlaceholder: 'Napište interní zprávu…',
  linkedRecordsLabel: 'Oprávněné odkazy na záznamy (bez kopírování obsahu)',
  searchRecentLinks: 'Hledat mezi nedávnými dostupnými záznamy',
  noRecentLinks: 'Žádný další nedávný záznam neodpovídá hledání.',
  addLinkPlaceholder: 'Připojit odkaz na spis, incident nebo dokument…',
  removeLinkLabel: 'Odebrat odkaz: {record}',
  sendButton: 'Odeslat zprávu',
  saveDraftButton: 'Uložit koncept',
  sendDraftButton: 'Odeslat koncept',
  deleteDraftButton: 'Smazat koncept',
  cancelButton: 'Zrušit',
  replyLabel: 'Odpovědět do vlákna',
  replyPlaceholder: 'Napište odpověď…',
  replySendButton: 'Odeslat odpověď',
  archiveButton: 'Archivovat',
  unarchiveButton: 'Vrátit do doručených',
  restrictedRecordLabel: 'Omezený záznam (bez oprávnění ke čtení)',
  draftBadge: 'Koncept',
  unreadBadge: 'Nepřečteno',
  toPrefix: 'Komu',
  fromPrefix: 'Od',
  outboundTitle: 'Autorizované odchozí e-mailové oznámení',
  outboundPolicyNotice: 'Odchozí e-mail smí odesílat pouze oprávněná role. Do externího e-mailu nikdy nevkládejte utajované, zdravotnické ani neveřejné údaje — příjemce obdrží odkaz do CYRIS.',
  outboundSmtpDisabled: 'SMTP přenos není v prostředí povolen. Odeslání skončí stavem selhání, dokud administrátor nenakonfiguruje SMTP.',
  outboundRecipientLabel: 'Cílový účastník nebo tým operace',
  outboundSubjectLabel: 'Stručný neutajovaný předmět',
  outboundNoticeLabel: 'Text oznámení (bez důvěrných údajů)',
  outboundConfirmNoConfidential: 'Potvrzuji, že e-mail neobsahuje důvěrné, zdravotnické ani neveřejné provozní údaje.',
  outboundSendButton: 'Odeslat e-mailové oznámení',
  outboundHistoryTitle: 'Historie doručení odchozích e-mailů',
  outboundEmpty: 'Zatím nebyly odeslány žádné autorizované e-maily.',
  outboundRetryButton: 'Opakovat odeslání',
  outboundUnknownNotice: 'Nejisté převzetí serverem — opakování je blokováno proti duplicitě.',
  statusAccepted: 'Přijato k doručení',
  statusFailed: 'Selhalo',
  statusUnknown: 'Nejistý stav',
  statusQueued: 'Ve frontě',
  statusSending: 'Odesílá se',
  statusInterrupted: 'Přerušeno',
  statusQuarantined: 'Karanténa (obnova)',
  outboundQuarantinedNotice: 'Zpráva byla po obnově ze zálohy umístěna do karantény proti opětovnému odeslání. Ověřte doručení a proveďte vypořádání.',
  outboundQueuedNotice: 'Zámek pokusu vypršel, ale vypršení zámku samo o sobě neprokazuje ukončení vzdáleného SMTP přenosu. Počkejte na uzavření vlastnícím procesem nebo požádejte správce platformy o potvrzení ukončení procesu.',
  outboundSendingNotice: 'Odesílání právě probíhá s aktivním zámkem pokusu. Vypořádání je blokováno do dokončení nebo přerušení.',
  reconcileButton: 'Vypořádat stav',
  reconcileResolutionLabel: 'Výsledek ověření',
  reconcileNoteLabel: 'Poznámka operátora (auditováno)',
  reconcileNotePlaceholder: 'Např. ověřeno u příjemce nebo v logu SMTP brány…',
  reconcileConfirmButton: 'Uložit vypořádání',
  reconcileSuccessStatus: 'Stav odchozího e-mailu byl vypořádán.',
  resolutionDelivered: 'Potvrzeno doručení',
  resolutionNotDelivered: 'Potvrzeno nedoručení',
  resolutionDismissed: 'Uzavřeno bez opakování',
  reconciledBadge: 'Vypořádáno',
  recoverDeadOwnerButton: 'Potvrdit pád procesu (správce)',
  recoverDeadOwnerOwnerLabel: 'ID ukončeného procesu',
  recoverDeadOwnerConfirmLabel: 'Potvrzuji, že vlastnící API proces byl prokazatelně ukončen a nemá aktivní SMTP spojení.',
  recoverDeadOwnerNoteLabel: 'Důkaz ověření ukončení procesu (min. 8 znaků, auditováno)',
  recoverDeadOwnerSubmitButton: 'Převést na nejistý stav',
  recoverDeadOwnerSuccessStatus: 'Přerušený pokus převeden do nejistého stavu (UNKNOWN); nyní lze provést vypořádání.',
  paginationPrev: 'Předchozí',
  paginationNext: 'Další',
  paginationSummary: (page, totalPages, total) => `Strana ${page} z ${totalPages} (${total})`,
  draftEditButton: 'Upravit koncept',
  draftSaveChangesButton: 'Uložit změny',
  teamSnapshotNotice: 'Týmové zprávy se doručují aktuálním členům týmu v okamžiku odeslání; přečtení a archivace jsou individuální pro každého uživatele.',
  attemptsLabel: (n) => `Pokusy: ${n}/3`,
  messageSentStatus: 'Zpráva byla odeslána.',
  draftSavedStatus: 'Koncept byl uložen.',
  outboundDispatchedStatus: 'Odchozí e-mail zpracován.',
  genericError: 'Operace se nezdařila.',
  backToList: 'Zpět na seznam',
  unreadOnlyFilter: 'Jen nepřečtené',
  clearSearch: 'Vymazat',
  readOnlyPreviewNotice: 'Režim náhledu (pouze pro čtení). Odesílání, úpravy konceptů i archivace jsou vypnuté.',
  unsentDraftTag: 'Koncept',
  directoryLoadFailed: 'Adresář příjemců a příloh se nepodařilo načíst.',
  directoryRetry: 'Obnovit adresář',
  outboundLoadFailed: 'Historii odchozích e-mailů se nepodařilo načíst.',
  outboundUnavailable: 'Přehled odchozích e-mailů není dostupný.',
  outboundRetryLoad: 'Načíst znovu',
  messagesCount: (n) => `${n} zpr.`,
  threadListAria: 'Seznam vláken',
  detailPaneAria: 'Detail konverzace',
  noUnreadInPage: 'Na této stránce nejsou žádné nepřečtené zprávy.',
  folderTabsAria: 'Složky komunikace',
  readStatusLabel: 'Přečteno',
};

const EN: CommunicationsCopy = {
  title: 'Internal Communications',
  folderInbox: 'Inbox',
  folderSent: 'Sent',
  folderDrafts: 'Drafts',
  folderArchived: 'Archived',
  tabOutboundEmail: 'Authorized Email',
  composeButton: 'New message',
  searchPlaceholder: 'Search messages…',
  emptyFolder: 'No messages in this folder.',
  folderLoading: 'Loading folder…',
  folderLoadFailed: 'The folder could not be loaded.',
  folderUnavailable: 'This folder is unavailable.',
  folderRetry: 'Retry folder',
  selectThreadPrompt: 'Select a conversation on the left or compose a new internal message.',
  threadLoading: 'Loading conversation…',
  threadRetryMessage: 'The conversation could not be loaded.',
  threadUnavailable: 'This conversation is unavailable.',
  threadRetry: 'Try again',
  composeTitle: 'Compose internal message',
  recipientsLabel: 'Recipients (participants or teams)',
  usersGroup: 'Operation participants',
  unitsGroup: 'Teams & units',
  addRecipientPlaceholder: 'Add recipient or team…',
  subjectLabel: 'Subject',
  subjectPlaceholder: 'Concise operational subject',
  bodyLabel: 'Message body',
  bodyPlaceholder: 'Write your internal message…',
  linkedRecordsLabel: 'Scoped record links (never copies confidential text)',
  searchRecentLinks: 'Search recent available records',
  noRecentLinks: 'No other recent record matches the search.',
  addLinkPlaceholder: 'Attach link to case, incident or document…',
  removeLinkLabel: 'Remove link: {record}',
  sendButton: 'Send message',
  saveDraftButton: 'Save draft',
  sendDraftButton: 'Send draft',
  deleteDraftButton: 'Delete draft',
  cancelButton: 'Cancel',
  replyLabel: 'Reply to thread',
  replyPlaceholder: 'Write a reply…',
  replySendButton: 'Send reply',
  archiveButton: 'Archive',
  unarchiveButton: 'Move to inbox',
  restrictedRecordLabel: 'Restricted record (read permission required)',
  draftBadge: 'Draft',
  unreadBadge: 'Unread',
  toPrefix: 'To',
  fromPrefix: 'From',
  outboundTitle: 'Authorized Outbound Email Notice',
  outboundPolicyNotice: 'Only explicitly authorized roles may dispatch external email. Never place confidential, medical, or restricted operational records in outbound email—recipients receive a CYRIS link.',
  outboundSmtpDisabled: 'SMTP relay is currently disabled. Dispatches will fail until an administrator enables SMTP.',
  outboundRecipientLabel: 'Target operation participant or team',
  outboundSubjectLabel: 'Non-confidential subject summary',
  outboundNoticeLabel: 'Notice text (no confidential payload)',
  outboundConfirmNoConfidential: 'I confirm this email contains no confidential, medical, or restricted operational data.',
  outboundSendButton: 'Dispatch email notice',
  outboundHistoryTitle: 'Outbound email delivery ledger',
  outboundEmpty: 'No authorized outbound emails dispatched yet.',
  outboundRetryButton: 'Retry delivery',
  outboundUnknownNotice: 'Ambiguous relay outcome — retry blocked to prevent duplicates.',
  statusAccepted: 'Accepted',
  statusFailed: 'Failed',
  statusUnknown: 'Unknown',
  statusQueued: 'Queued',
  statusSending: 'Sending',
  statusInterrupted: 'Interrupted',
  statusQuarantined: 'Quarantined (restore)',
  outboundQuarantinedNotice: 'Quarantined during backup restore to prevent replaying historical email. Verify delivery and reconcile before sending a new notice.',
  outboundQueuedNotice: 'Attempt lease expired, which does not prove remote SMTP quiescence. Wait for the owning process to settle it or ask a platform administrator to confirm process termination.',
  outboundSendingNotice: 'Delivery attempt is actively in progress under an active lease. Reconciliation is blocked until it finishes or is settled.',
  reconcileButton: 'Reconcile',
  reconcileResolutionLabel: 'Verification outcome',
  reconcileNoteLabel: 'Operator note (audited)',
  reconcileNotePlaceholder: 'E.g. verified with recipient or SMTP relay logs…',
  reconcileConfirmButton: 'Record reconciliation',
  reconcileSuccessStatus: 'Outbound email dispatch reconciled.',
  resolutionDelivered: 'Confirmed delivered',
  resolutionNotDelivered: 'Confirmed not delivered',
  resolutionDismissed: 'Dismissed without resend',
  reconciledBadge: 'Reconciled',
  recoverDeadOwnerButton: 'Confirm dead owner (admin)',
  recoverDeadOwnerOwnerLabel: 'Terminated owner process ID',
  recoverDeadOwnerConfirmLabel: 'I confirm the owning API process has terminated and holds no live SMTP transport.',
  recoverDeadOwnerNoteLabel: 'Process-termination verification note (min. 8 chars, audited)',
  recoverDeadOwnerSubmitButton: 'Transition to unknown',
  recoverDeadOwnerSuccessStatus: 'Interrupted attempt transitioned conservatively to UNKNOWN; reconciliation is now available.',
  paginationPrev: 'Previous',
  paginationNext: 'Next',
  paginationSummary: (page, totalPages, total) => `Page ${page} of ${totalPages} (${total})`,
  draftEditButton: 'Edit draft',
  draftSaveChangesButton: 'Save changes',
  teamSnapshotNotice: 'Team messages are delivered to active team members at send time; read and archive state is tracked individually per user.',
  attemptsLabel: (n) => `Attempts: ${n}/3`,
  messageSentStatus: 'Message sent.',
  draftSavedStatus: 'Draft saved.',
  outboundDispatchedStatus: 'Outbound email processed.',
  genericError: 'Operation failed.',
  backToList: 'Back to list',
  unreadOnlyFilter: 'Unread only',
  clearSearch: 'Clear',
  readOnlyPreviewNotice: 'Read-only preview mode. Sending, draft edits, and archiving are disabled.',
  unsentDraftTag: 'Draft',
  directoryLoadFailed: 'Unable to load recipients and attachable records.',
  directoryRetry: 'Retry directory',
  outboundLoadFailed: 'Unable to load outbound email history.',
  outboundUnavailable: 'Outbound email ledger is unavailable.',
  outboundRetryLoad: 'Retry',
  messagesCount: (n) => `${n} msg`,
  threadListAria: 'Conversation list',
  detailPaneAria: 'Conversation detail',
  noUnreadInPage: 'No unread messages on this page.',
  folderTabsAria: 'Communication folders',
  readStatusLabel: 'Read',
};

const DE: CommunicationsCopy = {
  title: 'Interne Kommunikation',
  folderInbox: 'Posteingang',
  folderSent: 'Gesendet',
  folderDrafts: 'Entwürfe',
  folderArchived: 'Archiv',
  tabOutboundEmail: 'Autorisierte E-Mail',
  composeButton: 'Neue Nachricht',
  searchPlaceholder: 'Nachrichten durchsuchen…',
  emptyFolder: 'Keine Nachrichten in diesem Ordner.',
  folderLoading: 'Ordner wird geladen…',
  folderLoadFailed: 'Der Ordner konnte nicht geladen werden.',
  folderUnavailable: 'Dieser Ordner ist nicht verfügbar.',
  folderRetry: 'Ordner erneut laden',
  selectThreadPrompt: 'Wählen Sie links eine Unterhaltung oder verfassen Sie eine neue Nachricht.',
  threadLoading: 'Unterhaltung wird geladen…',
  threadRetryMessage: 'Die Unterhaltung konnte nicht geladen werden.',
  threadUnavailable: 'Diese Unterhaltung ist nicht verfügbar.',
  threadRetry: 'Erneut versuchen',
  composeTitle: 'Interne Nachricht verfassen',
  recipientsLabel: 'Empfänger (Teilnehmer oder Teams)',
  usersGroup: 'Einsatzteilnehmer',
  unitsGroup: 'Teams & Einheiten',
  addRecipientPlaceholder: 'Empfänger oder Team hinzufügen…',
  subjectLabel: 'Betreff',
  subjectPlaceholder: 'Kurzer sachlicher Betreff',
  bodyLabel: 'Nachrichtentext',
  bodyPlaceholder: 'Interne Nachricht eingeben…',
  linkedRecordsLabel: 'Berechtigte Datensatz-Links (ohne Kopie vertraulicher Inhalte)',
  searchRecentLinks: 'Letzte verfügbare Einträge durchsuchen',
  noRecentLinks: 'Kein weiterer aktueller Eintrag passt zur Suche.',
  addLinkPlaceholder: 'Link zu Akte, Vorfall oder Dokument anhängen…',
  removeLinkLabel: 'Link entfernen: {record}',
  sendButton: 'Nachricht senden',
  saveDraftButton: 'Entwurf speichern',
  sendDraftButton: 'Entwurf senden',
  deleteDraftButton: 'Entwurf löschen',
  cancelButton: 'Abbrechen',
  replyLabel: 'Antworten',
  replyPlaceholder: 'Antwort eingeben…',
  replySendButton: 'Antwort senden',
  archiveButton: 'Archivieren',
  unarchiveButton: 'In Posteingang verschieben',
  restrictedRecordLabel: 'Eingeschränkter Datensatz (keine Leseberechtigung)',
  draftBadge: 'Entwurf',
  unreadBadge: 'Ungelesen',
  toPrefix: 'An',
  fromPrefix: 'Von',
  outboundTitle: 'Autorisierte ausgehende E-Mail-Benachrichtigung',
  outboundPolicyNotice: 'Nur ausdrücklich berechtigte Rollen dürfen externe E-Mails versenden. Keine vertraulichen oder medizinischen Daten einfügen.',
  outboundSmtpDisabled: 'SMTP ist derzeit deaktiviert.',
  outboundRecipientLabel: 'Ziel-Teilnehmer oder Team im Einsatz',
  outboundSubjectLabel: 'Nicht-vertraulicher Betreff',
  outboundNoticeLabel: 'Hinweistext (ohne vertrauliche Inhalte)',
  outboundConfirmNoConfidential: 'Ich bestätige, dass diese E-Mail keine vertraulichen oder medizinischen Daten enthält.',
  outboundSendButton: 'E-Mail-Hinweis versenden',
  outboundHistoryTitle: 'Zustellprotokoll ausgehender E-Mails',
  outboundEmpty: 'Noch keine autorisierten E-Mails versendet.',
  outboundRetryButton: 'Erneut versuchen',
  outboundUnknownNotice: 'Unklarer Relay-Status — Wiederholung zum Duplikatschutz gesperrt.',
  statusAccepted: 'Angenommen',
  statusFailed: 'Fehlgeschlagen',
  statusUnknown: 'Unklar',
  statusQueued: 'Warteschlange',
  statusSending: 'Wird gesendet',
  statusInterrupted: 'Unterbrochen',
  statusQuarantined: 'Quarantäne (Wiederherstellung)',
  outboundQuarantinedNotice: 'Nach Sicherungswiederherstellung unter Quarantäne gestellt, um doppelten Versand zu verhindern. Vor Neuversand abklären.',
  outboundQueuedNotice: 'Die Sperre ist abgelaufen, was keinen beendeten SMTP-Transport beweist. Warten Sie auf den Abschluss durch den Besitzerprozess oder lassen Sie den Prozessabbruch durch einen Plattformadministrator bestätigen.',
  outboundSendingNotice: 'Zustellversuch läuft aktiv mit gültiger Sperre. Abklärung ist bis zum Abschluss gesperrt.',
  reconcileButton: 'Abklären',
  reconcileResolutionLabel: 'Prüfergebnis',
  reconcileNoteLabel: 'Notiz des Operators (protokolliert)',
  reconcileNotePlaceholder: 'Z. B. beim Empfänger oder im SMTP-Protokoll geprüft…',
  reconcileConfirmButton: 'Abklärung speichern',
  reconcileSuccessStatus: 'Ausgehender E-Mail-Eintrag abgeklärt.',
  resolutionDelivered: 'Zustellung bestätigt',
  resolutionNotDelivered: 'Nicht zugestellt bestätigt',
  resolutionDismissed: 'Ohne Neuversand geschlossen',
  reconciledBadge: 'Abgeklärt',
  recoverDeadOwnerButton: 'Prozessabbruch bestätigen (Admin)',
  recoverDeadOwnerOwnerLabel: 'Beendete Besitzerprozess-ID',
  recoverDeadOwnerConfirmLabel: 'Ich bestätige, dass der zuständige API-Prozess beendet ist und keinen aktiven SMTP-Transport hält.',
  recoverDeadOwnerNoteLabel: 'Nachweis der Prozessbeendigung (mind. 8 Zeichen, protokolliert)',
  recoverDeadOwnerSubmitButton: 'Auf Unklar setzen',
  recoverDeadOwnerSuccessStatus: 'Unterbrochener Versuch konservativ auf UNKLAR gesetzt; Abklärung ist nun möglich.',
  paginationPrev: 'Zurück',
  paginationNext: 'Weiter',
  paginationSummary: (page, totalPages, total) => `Seite ${page} von ${totalPages} (${total})`,
  draftEditButton: 'Entwurf bearbeiten',
  draftSaveChangesButton: 'Änderungen speichern',
  teamSnapshotNotice: 'Teamnachrichten werden an die zum Sendezeitpunkt aktiven Teammitglieder zugestellt; Lese- und Archivstatus gelten individuell pro Nutzer.',
  attemptsLabel: (n) => `Versuche: ${n}/3`,
  messageSentStatus: 'Nachricht gesendet.',
  draftSavedStatus: 'Entwurf gespeichert.',
  outboundDispatchedStatus: 'Ausgehende E-Mail verarbeitet.',
  genericError: 'Vorgang fehlgeschlagen.',
  backToList: 'Zurück zur Liste',
  unreadOnlyFilter: 'Nur ungelesene',
  clearSearch: 'Leeren',
  readOnlyPreviewNotice: 'Schreibgeschützte Vorschau. Senden, Entwurfsbearbeitung und Archivierung sind deaktiviert.',
  unsentDraftTag: 'Entwurf',
  directoryLoadFailed: 'Empfänger- und Anhangsverzeichnis konnte nicht geladen werden.',
  directoryRetry: 'Verzeichnis neu laden',
  outboundLoadFailed: 'Verlauf ausgehender E-Mails konnte nicht geladen werden.',
  outboundUnavailable: 'Übersicht ausgehender E-Mails ist nicht verfügbar.',
  outboundRetryLoad: 'Erneut laden',
  messagesCount: (n) => `${n} Nachr.`,
  threadListAria: 'Konversationsliste',
  detailPaneAria: 'Konversationsdetail',
  noUnreadInPage: 'Auf dieser Seite gibt es keine ungelesenen Nachrichten.',
  folderTabsAria: 'Kommunikationsordner',
  readStatusLabel: 'Gelesen',
};

const PL: CommunicationsCopy = {
  title: 'Komunikacja wewnętrzna',
  folderInbox: 'Odebrane',
  folderSent: 'Wysłane',
  folderDrafts: 'Robocze',
  folderArchived: 'Archiwum',
  tabOutboundEmail: 'Autoryzowany e-mail',
  composeButton: 'Nowa wiadomość',
  searchPlaceholder: 'Szukaj w wiadomościach…',
  emptyFolder: 'Brak wiadomości w tym folderze.',
  folderLoading: 'Wczytywanie folderu…',
  folderLoadFailed: 'Nie udało się wczytać folderu.',
  folderUnavailable: 'Ten folder jest niedostępny.',
  folderRetry: 'Wczytaj folder ponownie',
  selectThreadPrompt: 'Wybierz wątek po lewej lub utwórz nową wiadomość wewnętrzną.',
  threadLoading: 'Wczytywanie rozmowy…',
  threadRetryMessage: 'Nie udało się wczytać rozmowy.',
  threadUnavailable: 'Ta rozmowa jest niedostępna.',
  threadRetry: 'Spróbuj ponownie',
  composeTitle: 'Nowa wiadomość wewnętrzna',
  recipientsLabel: 'Odbiorcy (uczestnicy lub zespoły)',
  usersGroup: 'Uczestnicy operacji',
  unitsGroup: 'Zespoły i jednostki',
  addRecipientPlaceholder: 'Dodaj odbiorcę lub zespół…',
  subjectLabel: 'Temat',
  subjectPlaceholder: 'Krótki temat operacyjny',
  bodyLabel: 'Treść wiadomości',
  bodyPlaceholder: 'Wpisz wiadomość wewnętrzną…',
  linkedRecordsLabel: 'Uprawnione linki do rekordów (bez kopiowania treści)',
  searchRecentLinks: 'Szukaj w ostatnich dostępnych rekordach',
  noRecentLinks: 'Żaden inny ostatni rekord nie pasuje do wyszukiwania.',
  addLinkPlaceholder: 'Dołącz link do sprawy, incydentu lub dokumentu…',
  removeLinkLabel: 'Usuń link: {record}',
  sendButton: 'Wyślij wiadomość',
  saveDraftButton: 'Zapisz szkic',
  sendDraftButton: 'Wyślij szkic',
  deleteDraftButton: 'Usuń szkic',
  cancelButton: 'Anuluj',
  replyLabel: 'Odpowiedz w wątku',
  replyPlaceholder: 'Wpisz odpowiedź…',
  replySendButton: 'Wyślij odpowiedź',
  archiveButton: 'Archiwizuj',
  unarchiveButton: 'Przywróć do odebranych',
  restrictedRecordLabel: 'Rekord zastrzeżony (brak uprawnień do odczytu)',
  draftBadge: 'Szkic',
  unreadBadge: 'Nieprzeczytane',
  toPrefix: 'Do',
  fromPrefix: 'Od',
  outboundTitle: 'Autoryzowane powiadomienie e-mail',
  outboundPolicyNotice: 'Zewnętrzny e-mail mogą wysyłać wyłącznie uprawnione role. Nigdy nie umieszczaj danych poufnych ani medycznych w treści e-maila.',
  outboundSmtpDisabled: 'Przekazywanie SMTP jest obecnie wyłączone.',
  outboundRecipientLabel: 'Docelowy uczestnik lub zespół operacji',
  outboundSubjectLabel: 'Jawny temat wiadomości',
  outboundNoticeLabel: 'Treść powiadomienia (bez danych poufnych)',
  outboundConfirmNoConfidential: 'Potwierdzam, że wiadomość e-mail nie zawiera danych poufnych ani medycznych.',
  outboundSendButton: 'Wyślij powiadomienie e-mail',
  outboundHistoryTitle: 'Rejestr doręczeń e-mail',
  outboundEmpty: 'Nie wysłano jeszcze żadnych autoryzowanych wiadomości e-mail.',
  outboundRetryButton: 'Ponów wysyłkę',
  outboundUnknownNotice: 'Niepewny status serwera — ponowienie zablokowane przeciw duplikatom.',
  statusAccepted: 'Przyjęto',
  statusFailed: 'Błąd',
  statusUnknown: 'Niepewny',
  statusQueued: 'W kolejce',
  statusSending: 'Wysyłanie',
  statusInterrupted: 'Przerwano',
  statusQuarantined: 'Kwarantanna (odtworzenie)',
  outboundQuarantinedNotice: 'Wiadomość poddana kwarantannie po odtworzeniu kopii zapasowej, aby zapobiec powieleniu. Zweryfikuj i rozlicz przed kolejną wysyłką.',
  outboundQueuedNotice: 'Dzierżawa próby wygasła, co nie dowodzi zakończenia zdalnego transportu SMTP. Poczekaj na rozstrzygnięcie przez proces właściciela lub poproś administratora platformy o potwierdzenie zakończenia procesu.',
  outboundSendingNotice: 'Wysyłka jest aktywnie w toku z ważną dzierżawą. Rozliczenie jest zablokowane do zakończenia.',
  reconcileButton: 'Rozlicz status',
  reconcileResolutionLabel: 'Wynik weryfikacji',
  reconcileNoteLabel: 'Notatka operatora (audytowana)',
  reconcileNotePlaceholder: 'Np. potwierdzono u odbiorcy lub w logach SMTP…',
  reconcileConfirmButton: 'Zapisz rozliczenie',
  reconcileSuccessStatus: 'Status wiadomości e-mail został rozliczony.',
  resolutionDelivered: 'Potwierdzono doręczenie',
  resolutionNotDelivered: 'Potwierdzono brak doręczenia',
  resolutionDismissed: 'Zamknięto bez ponowienia',
  reconciledBadge: 'Rozliczono',
  recoverDeadOwnerButton: 'Potwierdź zatrzymanie procesu (admin)',
  recoverDeadOwnerOwnerLabel: 'ID zakończonego procesu właściciela',
  recoverDeadOwnerConfirmLabel: 'Potwierdzam, że proces API właściciela został zatrzymany i nie utrzymuje połączenia SMTP.',
  recoverDeadOwnerNoteLabel: 'Notatka weryfikacji zatrzymania procesu (min. 8 znaków, audytowana)',
  recoverDeadOwnerSubmitButton: 'Przejdź do stanu Niepewny',
  recoverDeadOwnerSuccessStatus: 'Przerwana próba przeszła zachowawczo do stanu NIEPEWNY; możliwe jest rozliczenie.',
  paginationPrev: 'Poprzednia',
  paginationNext: 'Następna',
  paginationSummary: (page, totalPages, total) => `Strona ${page} z ${totalPages} (${total})`,
  draftEditButton: 'Edytuj szkic',
  draftSaveChangesButton: 'Zapisz zmiany',
  teamSnapshotNotice: 'Wiadomości zespołowe są doręczane aktywnym członkom zespołu w chwili wysłania; stan odczytu i archiwizacji jest indywidualny dla każdego użytkownika.',
  attemptsLabel: (n) => `Próby: ${n}/3`,
  messageSentStatus: 'Wiadomość wysłana.',
  draftSavedStatus: 'Szkic zapisany.',
  outboundDispatchedStatus: 'E-mail wychodzący przetworzony.',
  genericError: 'Operacja nie powiodła się.',
  backToList: 'Powrót do listy',
  unreadOnlyFilter: 'Tylko nieprzeczytane',
  clearSearch: 'Wyczyść',
  readOnlyPreviewNotice: 'Tryb podglądu tylko do odczytu. Wysyłanie, edycja szkiców i archiwizacja są wyłączone.',
  unsentDraftTag: 'Szkic',
  directoryLoadFailed: 'Nie udało się wczytać katalogu odbiorców i załączników.',
  directoryRetry: 'Odśwież katalog',
  outboundLoadFailed: 'Nie udało się wczytać historii wychodzących e-maili.',
  outboundUnavailable: 'Rejestr wychodzących e-maili jest niedostępny.',
  outboundRetryLoad: 'Spróbuj ponownie',
  messagesCount: (n) => `${n} wiad.`,
  threadListAria: 'Lista wątków',
  detailPaneAria: 'Szczegóły rozmowy',
  noUnreadInPage: 'Na tej stronie nie ma nieprzeczytanych wiadomości.',
  folderTabsAria: 'Foldery komunikacji',
  readStatusLabel: 'Przeczytane',
};

const DICTIONARIES: Record<Locale, CommunicationsCopy> = { cs: CS, en: EN, de: DE, pl: PL };

export function getCommunicationsCopy(locale: Locale): CommunicationsCopy {
  return DICTIONARIES[locale] ?? EN;
}
