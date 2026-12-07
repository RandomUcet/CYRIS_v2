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
  selectThreadPrompt: string;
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
  addLinkPlaceholder: string;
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
  attemptsLabel: (n: number) => string;
  messageSentStatus: string;
  draftSavedStatus: string;
  outboundDispatchedStatus: string;
  genericError: string;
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
  selectThreadPrompt: 'Vyberte vlákno vlevo nebo vytvořte novou interní zprávu.',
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
  addLinkPlaceholder: 'Připojit odkaz na spis, incident nebo dokument…',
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
  attemptsLabel: (n) => `Pokusy: ${n}/3`,
  messageSentStatus: 'Zpráva byla odeslána.',
  draftSavedStatus: 'Koncept byl uložen.',
  outboundDispatchedStatus: 'Odchozí e-mail zpracován.',
  genericError: 'Operace se nezdařila.',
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
  selectThreadPrompt: 'Select a conversation on the left or compose a new internal message.',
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
  addLinkPlaceholder: 'Attach link to case, incident or document…',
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
  attemptsLabel: (n) => `Attempts: ${n}/3`,
  messageSentStatus: 'Message sent.',
  draftSavedStatus: 'Draft saved.',
  outboundDispatchedStatus: 'Outbound email processed.',
  genericError: 'Operation failed.',
};

const DE: CommunicationsCopy = {
  ...EN,
  title: 'Interne Kommunikation',
  folderInbox: 'Posteingang',
  folderSent: 'Gesendet',
  folderDrafts: 'Entwürfe',
  folderArchived: 'Archiv',
  tabOutboundEmail: 'Autorisierte E-Mail',
  composeButton: 'Neue Nachricht',
  searchPlaceholder: 'Nachrichten durchsuchen…',
  emptyFolder: 'Keine Nachrichten in diesem Ordner.',
  selectThreadPrompt: 'Wählen Sie links eine Unterhaltung oder verfassen Sie eine neue Nachricht.',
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
  addLinkPlaceholder: 'Link zu Akte, Vorfall oder Dokument anhängen…',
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
  attemptsLabel: (n) => `Versuche: ${n}/3`,
  messageSentStatus: 'Nachricht gesendet.',
  draftSavedStatus: 'Entwurf gespeichert.',
  outboundDispatchedStatus: 'Ausgehende E-Mail verarbeitet.',
  genericError: 'Vorgang fehlgeschlagen.',
};

const PL: CommunicationsCopy = {
  ...EN,
  title: 'Komunikacja wewnętrzna',
  folderInbox: 'Odebrane',
  folderSent: 'Wysłane',
  folderDrafts: 'Robocze',
  folderArchived: 'Archiwum',
  tabOutboundEmail: 'Autoryzowany e-mail',
  composeButton: 'Nowa wiadomość',
  searchPlaceholder: 'Szukaj w wiadomościach…',
  emptyFolder: 'Brak wiadomości w tym folderze.',
  selectThreadPrompt: 'Wybierz wątek po lewej lub utwórz nową wiadomość wewnętrzną.',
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
  addLinkPlaceholder: 'Dołącz link do sprawy, incydentu lub dokumentu…',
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
  attemptsLabel: (n) => `Próby: ${n}/3`,
  messageSentStatus: 'Wiadomość wysłana.',
  draftSavedStatus: 'Szkic zapisany.',
  outboundDispatchedStatus: 'E-mail wychodzący przetworzony.',
  genericError: 'Operacja nie powiodła się.',
};

const DICTIONARIES: Record<Locale, CommunicationsCopy> = { cs: CS, en: EN, de: DE, pl: PL };

export function getCommunicationsCopy(locale: Locale): CommunicationsCopy {
  return DICTIONARIES[locale] ?? EN;
}
