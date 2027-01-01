export type CourtLocale = 'cs' | 'en' | 'de' | 'pl';

export const COURT_LOCALES: readonly CourtLocale[] = ['cs', 'en', 'de', 'pl'] as const;

export function normalizeCourtLocale(locale: string | undefined | null): CourtLocale {
  if (locale === 'cs' || locale === 'en' || locale === 'de' || locale === 'pl') return locale;
  return 'en';
}

export const COURT_MESSAGES = {
  'nav.openHearings': { cs: 'Otevřít jednání', en: 'View hearings', de: 'Verhandlungen anzeigen', pl: 'Zobacz rozprawy' },
  'nav.material': { cs: 'Podklady', en: 'Case materials', de: 'Unterlagen', pl: 'Materiały' },
  'nav.process': { cs: 'Řízení', en: 'Proceedings', de: 'Verfahren', pl: 'Postępowanie' },
  'nav.outputs': { cs: 'Tisk a export', en: 'Print and export', de: 'Druck und Export', pl: 'Druk i eksport' },
  'nav.review': { cs: 'Důkazy k posouzení', en: 'Exhibits to review', de: 'Beweismittel zur Prüfung', pl: 'Dowody do oceny' },
  'nav.admitted': { cs: 'Přijaté důkazy', en: 'Admitted exhibits', de: 'Zugelassene Beweise', pl: 'Dopuszczone dowody' },
  // Navigation & docket
  'breadcrumb.event': { cs: 'Operace', en: 'Operation', de: 'Einsatz', pl: 'Operacja' },
  'breadcrumb.court': { cs: 'Soudní řízení', en: 'Court & Legal', de: 'Gericht & Recht', pl: 'Sąd i prawo' },
  'docket.title': { cs: 'Soudní spisy', en: 'Court Docket', de: 'Gerichtsregister', pl: 'Wykaz spraw sądowych' },
  'docket.subtitle': {
    cs: 'Příprava spisů, podání, jednání, řízené zpřístupnění důkazů a rozhodnutí.',
    en: 'Case preparation, filings, hearings, controlled disclosure and judicial decisions.',
    de: 'Aktenvorbereitung, Eingaben, Verhandlungen, kontrollierte Offenlegung und Entscheidungen.',
    pl: 'Przygotowanie akt, pisma, rozprawy, kontrolowane udostępnianie dowodów i orzeczenia.',
  },
  'docket.back': { cs: 'Zpět do rejstříku', en: 'Back to docket', de: 'Zurück zum Register', pl: 'Wróć do wykazu' },
  'docket.refresh': { cs: 'Obnovit spisy', en: 'Refresh docket', de: 'Register aktualisieren', pl: 'Odśwież wykaz' },
  'docket.legalLibrary': { cs: 'Právní knihovna', en: 'Legal library', de: 'Rechtsbibliothek', pl: 'Biblioteka prawna' },
  'docket.requests': { cs: 'Žádosti o podklady', en: 'Evidence requests', de: 'Beweisanfragen', pl: 'Wnioski o materiały' },
  'docket.create': { cs: 'Založit soudní spis', en: 'Create court case', de: 'Gerichtsakte anlegen', pl: 'Załóż sprawę sądową' },
  'docket.searchPlaceholder': {
    cs: 'Hledat na této stránce…',
    en: 'Search this page…',
    de: 'Diese Seite durchsuchen…',
    pl: 'Szukaj na tej stronie…',
  },
  'docket.forbidden': { cs: 'Soudní rejstřík není přístupný.', en: 'The court docket is not accessible.', de: 'Das Gerichtsregister ist nicht zugänglich.', pl: 'Wykaz spraw jest niedostępny.' },
  'docket.unavailable': { cs: 'Soudní rejstřík se nepodařilo načíst.', en: 'The court docket could not be loaded.', de: 'Das Gerichtsregister konnte nicht geladen werden.', pl: 'Nie udało się wczytać wykazu spraw.' },
  'docket.emptyPageSearch': { cs: 'Na této stránce žádný spis neodpovídá hledání.', en: 'No cases on this page match your search.', de: 'Auf dieser Seite entsprechen keine Akten der Suche.', pl: 'Na tej stronie żadna sprawa nie odpowiada wyszukiwaniu.' },
  'docket.pages': { cs: 'Stránky rejstříku', en: 'Docket pages', de: 'Registerseiten', pl: 'Strony wykazu' },
  'docket.page': { cs: 'Stránka', en: 'Page', de: 'Seite', pl: 'Strona' },
  'docket.previous': { cs: 'Předchozí', en: 'Previous', de: 'Zurück', pl: 'Poprzednia' },
  'docket.next': { cs: 'Další', en: 'Next', de: 'Weiter', pl: 'Następna' },
  'docket.statusFilter': { cs: 'Stav řízení', en: 'Proceeding status', de: 'Verfahrensstatus', pl: 'Status postępowania' },
  'docket.allStatuses': { cs: 'Všechny stavy', en: 'All statuses', de: 'Alle Status', pl: 'Wszystkie statusy' },
  'docket.colNumber': { cs: 'Spisová značka', en: 'Docket number', de: 'Aktenzeichen', pl: 'Sygnatura' },
  'docket.colTitle': { cs: 'Věc / předmět řízení', en: 'Legal matter', de: 'Verfahrensgegenstand', pl: 'Sprawa' },
  'docket.colOrigin': { cs: 'Vyšetřovací spis', en: 'Originating case', de: 'Ausgangsverfahren', pl: 'Sprawa źródłowa' },
  'docket.colStatus': { cs: 'Stav', en: 'Status', de: 'Status', pl: 'Status' },
  'docket.colOpened': { cs: 'Založeno', en: 'Opened', de: 'Eröffnet', pl: 'Otwarto' },
  'docket.openProceeding': { cs: 'Otevřít spis', en: 'Open docket', de: 'Akte öffnen', pl: 'Otwórz akta' },
  'docket.loading': { cs: 'Načítám soudní spisy…', en: 'Loading court docket…', de: 'Lade Gerichtsregister…', pl: 'Ładowanie wykazu spraw…' },
  'docket.emptyTitle': { cs: 'Žádné soudní spisy', en: 'Docket is empty', de: 'Keine Gerichtsakten', pl: 'Brak spraw sądowych' },
  'docket.emptyFiltered': {
    cs: 'Zadaným filtrům neodpovídá žádný soudní spis.',
    en: 'No legal matters match the current filters.',
    de: 'Keine Verfahren entsprechen den aktuellen Filtern.',
    pl: 'Żadna sprawa nie pasuje do wybranych filtrów.',
  },
  'docket.emptyDefault': {
    cs: 'V této operaci zatím nebylo zahájeno žádné soudní řízení.',
    en: 'No court cases or prosecutions have been initiated yet.',
    de: 'In diesem Einsatz wurden noch keine Gerichtsverfahren eröffnet.',
    pl: 'W tej operacji nie wszczęto jeszcze żadnych postępowań sądowych.',
  },
  'docket.caseTitleLabel': { cs: 'Název věci', en: 'Case title', de: 'Verfahrenstitel', pl: 'Tytuł sprawy' },
  'docket.summaryLabel': { cs: 'Shrnutí (volitelné)', en: 'Summary (optional)', de: 'Zusammenfassung (optional)', pl: 'Streszczenie (opcjonalnie)' },
  'docket.originLabel': {
    cs: 'Vyšetřovací spis (volitelné)',
    en: 'Originating investigation (optional)',
    de: 'Ausgangsermittlung (optional)',
    pl: 'Postępowanie źródłowe (opcjonalnie)',
  },
  'docket.originPlaceholder': {
    cs: 'Hledat podle čísla nebo názvu…',
    en: 'Search by case number or title…',
    de: 'Nach Aktenzeichen oder Titel suchen…',
    pl: 'Szukaj po numerze lub tytule…',
  },
  'docket.titleRequired': { cs: 'Zadejte název věci.', en: 'Enter a case title.', de: 'Bitte einen Verfahrenstitel eingeben.', pl: 'Wprowadź tytuł sprawy.' },
  'docket.createError': { cs: 'Soudní spis se nepodařilo založit.', en: 'Could not create court case.', de: 'Gerichtsakte konnte nicht angelegt werden.', pl: 'Nie udało się założyć sprawy sądowej.' },

  // Role posture banners
  'role.prosecutor': { cs: 'Režim: Státní zástupce', en: 'Workspace: Prosecution', de: 'Rolle: Staatsanwaltschaft', pl: 'Rola: Prokurator' },
  'role.judge': { cs: 'Režim: Soudce / Senát', en: 'Workspace: Judicial Panel', de: 'Rolle: Gericht / Richter', pl: 'Rola: Sędzia / Skład orzekający' },
  'role.defence': { cs: 'Režim: Obhajoba / Podání', en: 'Workspace: Defence & Submissions', de: 'Rolle: Verteidigung', pl: 'Rola: Obrońca / Strona' },
  'role.specialist': { cs: 'Režim: Znalec / Odborná spojka', en: 'Workspace: Expert / Specialist Liaison', de: 'Rolle: Sachverständiger / Fachstelle', pl: 'Rola: Biegły / Łącznik ekspercki' },
  'role.observer': { cs: 'Režim: Pouze pro čtení', en: 'Workspace: Read-only', de: 'Modus: Schreibgeschützt', pl: 'Tryb: Tylko do odczytu' },
  'role.boundaryNote': {
    cs: 'Dostupné akce a záznamy jsou striktně řízeny oprávněními vaší role a explicitním zpřístupněním na serveru.',
    en: 'Available actions and records are strictly enforced server-side by your assigned role and explicit disclosures.',
    de: 'Verfügbare Aktionen und Akten werden serverseitig streng durch Rolle und ausdrückliche Offenlegungen begrenzt.',
    pl: 'Dostępne czynności i akta są ściśle wymuszane po stronie serwera na podstawie roli i jawnych udostępnień.',
  },

  // Tabs
  'tab.overview': { cs: 'Přehled spisu', en: 'Overview', de: 'Übersicht', pl: 'Przegląd' },
  'tab.parties': { cs: 'Účastníci', en: 'Parties', de: 'Beteiligte', pl: 'Strony' },
  'tab.charges': { cs: 'Obvinění', en: 'Charges', de: 'Anklagepunkte', pl: 'Zarzuty' },
  'tab.exhibits': { cs: 'Důkazy', en: 'Exhibits', de: 'Beweismittel', pl: 'Dowody' },
  'tab.hearings': { cs: 'Jednání', en: 'Hearings', de: 'Verhandlungen', pl: 'Rozprawy' },
  'tab.filings': { cs: 'Podání', en: 'Filings', de: 'Eingaben', pl: 'Pisma procesowe' },
  'tab.decisions': { cs: 'Rozhodnutí', en: 'Decisions', de: 'Entscheidungen', pl: 'Orzeczenia' },
  'tab.requests': { cs: 'Žádosti o podklady', en: 'Requests', de: 'Anfragen', pl: 'Wnioski' },
  'tab.disclosures': { cs: 'Řízené zpřístupnění', en: 'Disclosures', de: 'Offenlegungen', pl: 'Udostępnienia' },
  'tab.timeline': { cs: 'Průběh a audit', en: 'Audit & History', de: 'Verlauf & Audit', pl: 'Przebieg i audyt' },

  // Case statuses
  'status.PREPARATION': { cs: 'Příprava', en: 'Preparation', de: 'Vorbereitung', pl: 'Przygotowanie' },
  'status.FILED': { cs: 'Podáno', en: 'Filed', de: 'Eingereicht', pl: 'Złożono' },
  'status.ACTIVE': { cs: 'Probíhá', en: 'Active', de: 'Laufend', pl: 'W toku' },
  'status.DELIBERATION': { cs: 'Porada senátu', en: 'Deliberation', de: 'Beratung', pl: 'Narada' },
  'status.DECIDED': { cs: 'Rozhodnuto', en: 'Decided', de: 'Entschieden', pl: 'Rozstrzygnięto' },
  'status.CLOSED': { cs: 'Uzavřeno', en: 'Closed', de: 'Abgeschlossen', pl: 'Zamknięto' },

  // Header & Lifecycle actions
  'action.print': { cs: 'Tisk / PDF', en: 'Print / PDF', de: 'Drucken / PDF', pl: 'Drukuj / PDF' },
  'action.exportJson': { cs: 'Export JSON', en: 'Export JSON', de: 'JSON exportieren', pl: 'Eksport JSON' },
  'action.fileCase': { cs: 'Podat obžalobu / spis', en: 'File indictment / case', de: 'Anklage einreichen', pl: 'Wnieś sprawę' },
  'action.openProceeding': { cs: 'Zahájit řízení', en: 'Open proceeding', de: 'Verfahren eröffnen', pl: 'Otwórz postępowanie' },
  'action.beginDeliberation': { cs: 'Zahájit poradu', en: 'Begin deliberation', de: 'Beratung beginnen', pl: 'Rozpocznij naradę' },
  'action.closeCase': { cs: 'Uzavřít spis', en: 'Close case', de: 'Akte schließen', pl: 'Zamknij sprawę' },
  'action.reopenCase': { cs: 'Znovu otevřít', en: 'Reopen case', de: 'Wiedereröffnen', pl: 'Otwórz ponownie' },
  'action.cancel': { cs: 'Zrušit', en: 'Cancel', de: 'Abbrechen', pl: 'Anuluj' },
  'action.close': { cs: 'Zavřít', en: 'Close', de: 'Schließen', pl: 'Zamknij' },
  'action.saving': { cs: 'Ukládám…', en: 'Saving…', de: 'Speichern…', pl: 'Zapisywanie…' },
  'action.openInvestigation': { cs: 'Otevřít vyšetřovací spis', en: 'Open investigation case', de: 'Ermittlungsakte öffnen', pl: 'Otwórz sprawę śledczą' },
  'action.openEvidence': { cs: 'Otevřít důkaz', en: 'Open evidence', de: 'Beweismittel öffnen', pl: 'Otwórz dowód' },
  'action.openDocument': { cs: 'Otevřít dokumenty', en: 'Open documents', de: 'Dokumente öffnen', pl: 'Otwórz dokumenty' },
  'action.openRecord': { cs: 'Otevřít záznam', en: 'Open record', de: 'Datensatz öffnen', pl: 'Otwórz rekord' },

  // Overview
  'overview.summaryTitle': { cs: 'Shrnutí a předmět věci', en: 'Matter summary & scope', de: 'Zusammenfassung & Gegenstand', pl: 'Streszczenie i zakres sprawy' },
  'overview.noSummary': { cs: 'K této věci není zapsáno shrnutí.', en: 'No summary recorded for this matter.', de: 'Keine Zusammenfassung hinterlegt.', pl: 'Brak streszczenia dla tej sprawy.' },
  'overview.statsTitle': { cs: 'Přehled spisu', en: 'Case metrics', de: 'Verfahrensübersicht', pl: 'Podsumowanie akt' },
  'overview.partiesCount': { cs: 'Účastníci', en: 'Parties', de: 'Beteiligte', pl: 'Strony' },
  'overview.chargesCount': { cs: 'Obvinění', en: 'Charges', de: 'Anklagepunkte', pl: 'Zarzuty' },
  'overview.exhibitsCount': { cs: 'Připuštěné důkazy', en: 'Admitted exhibits', de: 'Zugelassene Beweismittel', pl: 'Dopuszczone dowody' },
  'overview.hearingsCount': { cs: 'Jednání', en: 'Hearings', de: 'Verhandlungen', pl: 'Rozprawy' },
  'overview.filingsCount': { cs: 'Podání', en: 'Filings', de: 'Eingaben', pl: 'Pisma' },
  'overview.decisionsCount': { cs: 'Rozhodnutí', en: 'Decisions', de: 'Entscheidungen', pl: 'Orzeczenia' },

  // Parties
  'parties.title': { cs: 'Účastníci řízení', en: 'Parties & legal roles', de: 'Verfahrensbeteiligte', pl: 'Strony postępowania' },
  'parties.subtitle': { cs: 'Obvinění, obhajoba, státní zástupce, svědci a znalci.', en: 'Accused, defence counsel, prosecution, witnesses and experts.', de: 'Beschuldigte, Verteidigung, Staatsanwaltschaft, Zeugen und Gutachter.', pl: 'Oskarżeni, obrona, prokuratura, świadkowie i biegli.' },
  'parties.add': { cs: 'Přidat účastníka', en: 'Add party', de: 'Beteiligten hinzufügen', pl: 'Dodaj stronę' },
  'parties.empty': { cs: 'Zatím nejsou zapsáni žádní účastníci.', en: 'No parties registered yet.', de: 'Noch keine Beteiligten registriert.', pl: 'Brak zarejestrowanych stron.' },
  'parties.unnamed': { cs: 'Účastník bez zobrazeného jména', en: 'Unnamed party', de: 'Unbenannter Beteiligter', pl: 'Strona bez nazwy' },

  // Charges
  'charges.title': { cs: 'Obvinění a skutková zjištění', en: 'Charges & allegations', de: 'Anklagepunkte', pl: 'Zarzuty' },
  'charges.subtitle': { cs: 'Obvinění podává státní zástupce; o výsledku rozhoduje soud.', en: 'Prosecution files charges; the judicial panel renders disposition.', de: 'Die Staatsanwaltschaft erhebt Anklage; das Gericht entscheidet.', pl: 'Prokurator wnosi zarzuty; sąd orzeka o ich rozstrzygnięciu.' },
  'charges.add': { cs: 'Podat obvinění', en: 'File charge', de: 'Anklagepunkt hinzufügen', pl: 'Wnieś zarzut' },
  'charges.empty': { cs: 'Zatím nebyla podána žádná obvinění.', en: 'No charges filed yet.', de: 'Noch keine Anklagepunkte erhoben.', pl: 'Nie wniesiono jeszcze zarzutów.' },
  'charges.fieldTitle': { cs: 'Název obvinění', en: 'Charge title', de: 'Bezeichnung', pl: 'Tytuł zarzutu' },
  'charges.fieldDesc': { cs: 'Popis skutku', en: 'Factual basis', de: 'Sachverhalt', pl: 'Opis czynu' },
  'charges.fieldCode': { cs: 'Právní kvalifikace / kód (volitelné)', en: 'Statute or code (optional)', de: 'Paragraph / Code (optional)', pl: 'Kwalifikacja / kod (opcjonalnie)' },

  // Exhibits
  'exhibits.title': { cs: 'Důkazní přílohy', en: 'Court exhibits', de: 'Beweismittel', pl: 'Dowody w sprawie' },
  'exhibits.subtitle': {
    cs: 'Zobrazují se pouze důkazy, ke kterým má vaše role oprávnění nebo explicitní zpřístupnění.',
    en: 'Only exhibits backed by evidence your role is authorized or explicitly disclosed to view are shown.',
    de: 'Es werden nur Beweismittel angezeigt, für die Ihre Rolle berechtigt oder ausdrücklich freigeschaltet ist.',
    pl: 'Wyświetlane są wyłącznie dowody, do których Twoja rola ma uprawnienia lub jawne udostępnienie.',
  },
  'exhibits.submit': { cs: 'Navrhnout důkaz', en: 'Submit exhibit', de: 'Beweismittel einreichen', pl: 'Zgłoś dowód' },
  'exhibits.empty': { cs: 'Žádné dostupné důkazní přílohy.', en: 'No accessible exhibits.', de: 'Keine zugänglichen Beweismittel.', pl: 'Brak dostępnych dowodów.' },
  'exhibits.admit': { cs: 'Připustit', en: 'Admit', de: 'Zulassen', pl: 'Dopuść' },
  'exhibits.exclude': { cs: 'Vyloučit', en: 'Exclude', de: 'Ausschließen', pl: 'Wyklucz' },
  'exhibits.decideTitle': { cs: 'Rozhodnutí o přípustnosti důkazu', en: 'Exhibit admissibility ruling', de: 'Entscheidung über Beweismittel', pl: 'Postanowienie w sprawie dowodu' },
  'exhibits.reasonLabel': { cs: 'Odůvodnění rozhodnutí', en: 'Judicial reasoning', de: 'Begründung', pl: 'Uzasadnienie' },
  'exhibits.docOptional': { cs: 'Doprovodný dokument (volitelné)', en: 'Associated document (optional)', de: 'Zugehöriges Dokument (optional)', pl: 'Dokument towarzyszący (opcjonalnie)' },
  'exhibits.custodyTransfers': { cs: 'Předání v řetězci důkazů', en: 'Custody transfers', de: 'Sicherstellungskette', pl: 'Przekazania dowodu' },

  // Hearings
  'hearings.title': { cs: 'Jednání a zasedání', en: 'Hearings & sessions', de: 'Verhandlungen', pl: 'Rozprawy i posiedzenia' },
  'hearings.subtitle': { cs: 'Nařizování a vedení soudních jednání.', en: 'Scheduling and conducting tribunal sessions.', de: 'Anberaumung und Leitung von Gerichtsverhandlungen.', pl: 'Wyznaczanie i prowadzenie rozpraw sądowych.' },
  'hearings.schedule': { cs: 'Nařídit jednání', en: 'Schedule hearing', de: 'Verhandlung anberaumen', pl: 'Wyznacz rozprawę' },
  'hearings.start': { cs: 'Zahájit jednání', en: 'Start session', de: 'Beginnen', pl: 'Rozpocznij' },
  'hearings.conclude': { cs: 'Ukončit jednání', en: 'Conclude hearing', de: 'Abschließen', pl: 'Zakończ' },
  'hearings.scheduledAt': { cs: 'Datum a čas jednání', en: 'Scheduled date & time', de: 'Verhandlungstermin', pl: 'Data i godzina rozprawy' },
  'hearings.empty': { cs: 'Žádná nařízená jednání.', en: 'No hearings scheduled.', de: 'Keine Verhandlungen anberaumt.', pl: 'Brak zaplanowanych rozpraw.' },

  // Filings
  'filings.title': { cs: 'Podání do spisu', en: 'Court filings & submissions', de: 'Eingaben & Schriftsätze', pl: 'Pisma procesowe' },
  'filings.subtitle': {
    cs: 'Obžaloby, návrhy, vyjádření obhajoby a znalecké podklady navázané na sdílené dokumenty.',
    en: 'Indictments, motions, defence briefs and expert submissions linked to authorized documents.',
    de: 'Anklagen, Anträge, Verteidigungsschriften und Gutachten verknüpft mit freigegebenen Dokumenten.',
    pl: 'Akty oskarżenia, wnioski, pisma obrony i opinie powiązane z dokumentami.',
  },
  'filings.add': { cs: 'Zapsat podání', en: 'Record filing', de: 'Eingabe erfassen', pl: 'Złóż pismo' },
  'filings.empty': { cs: 'Žádná dostupná podání.', en: 'No accessible filings.', de: 'Keine zugänglichen Eingaben.', pl: 'Brak dostępnych pism.' },
  'filings.typeLabel': { cs: 'Druh podání', en: 'Filing type', de: 'Eingabeart', pl: 'Rodzaj pisma' },

  // Filing types
  'filingType.INDICTMENT': { cs: 'Obžaloba (státní zástupce)', en: 'Indictment (prosecution)', de: 'Anklageschrift (Staatsanwaltschaft)', pl: 'Akt oskarżenia (prokurator)' },
  'filingType.MOTION': { cs: 'Procesní návrh', en: 'Motion', de: 'Antrag', pl: 'Wniosek procesowy' },
  'filingType.EVIDENCE_SUBMISSION': { cs: 'Návrh na provedení důkazu', en: 'Evidence submission', de: 'Beweisantrag', pl: 'Wniosek dowodowy' },
  'filingType.DEFENCE_BRIEF': { cs: 'Vyjádření obhajoby', en: 'Defence brief', de: 'Verteidigungsschrift', pl: 'Pismo obrony' },
  'filingType.EXPERT_OPINION': { cs: 'Znalecké vyjádření', en: 'Expert opinion', de: 'Sachverständigengutachten', pl: 'Opinia biegłego' },
  'filingType.ORDER': { cs: 'Soudní usnesení', en: 'Court order', de: 'Gerichtsbeschluss', pl: 'Postanowienie sądu' },
  'filingType.JUDGMENT': { cs: 'Rozsudek (dokument)', en: 'Judgment document', de: 'Urteilsdokument', pl: 'Wyrok (dokument)' },

  // Decisions
  'decisions.title': { cs: 'Soudní rozhodnutí a rozsudky', en: 'Judicial decisions & verdicts', de: 'Gerichtsentscheidungen & Urteile', pl: 'Orzeczenia i wyroki' },
  'decisions.subtitle': { cs: 'Výhradní pravomoc soudce / senátu.', en: 'Exclusive authority of the judicial panel.', de: 'Ausschließliche Zuständigkeit des Gerichts.', pl: 'Wyłączna kompetencja sądu.' },
  'decisions.issue': { cs: 'Vydat rozhodnutí', en: 'Issue decision', de: 'Entscheidung erlassen', pl: 'Wydaj orzeczenie' },
  'decisions.modalTitle': { cs: 'Soudní rozhodnutí', en: 'Judicial decision', de: 'Gerichtsentscheidung', pl: 'Orzeczenie sądowe' },
  'decisions.empty': { cs: 'Zatím nebylo vydáno žádné rozhodnutí.', en: 'No decisions rendered yet.', de: 'Noch keine Entscheidungen erlassen.', pl: 'Nie wydano jeszcze żadnych orzeczeń.' },
  'decisions.VERDICT_CONVICTION': { cs: 'Odsuzující rozsudek', en: 'Conviction', de: 'Verurteilung', pl: 'Wyrok skazujący' },
  'decisions.VERDICT_ACQUITTAL': { cs: 'Zprošťující rozsudek', en: 'Acquittal', de: 'Freispruch', pl: 'Wyrok uniewinniający' },
  'decisions.DISMISSAL': { cs: 'Zastavení řízení', en: 'Dismissal', de: 'Einstellung', pl: 'Umorzenie postępowania' },
  'decisions.INTERLOCUTORY_ORDER': { cs: 'Procesní usnesení', en: 'Interlocutory order', de: 'Zwischenbeschluss', pl: 'Postanowienie incydentalne' },
  'decisions.SENTENCE': { cs: 'Uložení trestu', en: 'Sentence', de: 'Strafmaß', pl: 'Wymiar kary' },

  // Controlled Disclosure
  'disclosures.title': { cs: 'Řízené zpřístupnění podkladů', en: 'Controlled disclosure ledger', de: 'Kontrollierte Offenlegung', pl: 'Kontrolowane udostępnianie materiałów' },
  'disclosures.subtitle': {
    cs: 'Explicitní zpřístupnění jednoho schváleného záznamu konkrétnímu účastníkovi nebo týmu s trvalým auditním záznamem. Omezené záznamy se nikdy nezpřístupňují automaticky.',
    en: 'Explicitly disclose one authorized record to a specific active participant or team with immutable audit provenance. Restricted records are never auto-disclosed.',
    de: 'Einzelne freigegebene Datensätze gezielt für einen aktiven Teilnehmer oder ein Team mit unveränderlichem Audit-Nachweis offenlegen.',
    pl: 'Jawne udostępnienie pojedynczego zatwierdzonego rekordu wskazanemu uczestnikowi lub zespołowi z niezmiennym śladem audytowym.',
  },
  'disclosures.grant': { cs: 'Zpřístupnit záznam', en: 'Disclose record', de: 'Datensatz offenlegen', pl: 'Udostępnij rekord' },
  'disclosures.loading': { cs: 'Načítám zpřístupnění…', en: 'Loading disclosures…', de: 'Offenlegungen werden geladen…', pl: 'Wczytywanie udostępnień…' },
  'disclosures.unavailable': { cs: 'Záznamy o zpřístupnění se nepodařilo načíst.', en: 'Could not load disclosure records.', de: 'Offenlegungen konnten nicht geladen werden.', pl: 'Nie udało się wczytać udostępnień.' },
  'disclosures.denied': { cs: 'Záznamy o zpřístupnění nejsou přístupné.', en: 'Disclosure records are not accessible.', de: 'Offenlegungen sind nicht zugänglich.', pl: 'Rejestr udostępnień nie jest dostępny.' },
  'disclosures.empty': { cs: 'Zatím nebylo zaznamenáno žádné řízené zpřístupnění.', en: 'No controlled disclosures recorded for accessible items.', de: 'Keine kontrollierten Offenlegungen verzeichnet.', pl: 'Brak zarejestrowanych udostępnień.' },
  'disclosures.resourceType': { cs: 'Druh záznamu', en: 'Record type', de: 'Datensatztyp', pl: 'Typ rekordu' },
  'disclosures.recipientType': { cs: 'Typ příjemce', en: 'Recipient type', de: 'Empfängertyp', pl: 'Typ odbiorcy' },
  'disclosures.recipientTeam': { cs: 'Tým / organizační jednotka', en: 'Team / organizational unit', de: 'Team / Organisationseinheit', pl: 'Zespół / jednostka' },
  'disclosures.recipientUser': { cs: 'Konkrétní pracovník / uživatel', en: 'Specific user / operator', de: 'Einzelner Benutzer / Bearbeiter', pl: 'Konkretny użytkownik / operator' },
  'disclosures.unnamedParticipant': { cs: 'Účastník bez jména', en: 'Unnamed participant', de: 'Unbenannter Teilnehmer', pl: 'Uczestnik bez nazwy' },
  'disclosures.reason': { cs: 'Právní / procesní důvod zpřístupnění', en: 'Disclosure reason', de: 'Grund der Offenlegung', pl: 'Uzasadnienie udostępnienia' },
  'disclosures.granted': { cs: 'Zpřístupnění bylo zapsáno do auditu.', en: 'Controlled disclosure recorded and audited.', de: 'Offenlegung protokolliert.', pl: 'Udostępnienie zostało zapisane w audycie.' },
  'disclosures.statusActive': { cs: 'Aktivní', en: 'Active', de: 'Aktiv', pl: 'Aktywne' },
  'disclosures.statusHistorical': { cs: 'Historický záznam – bez vlastního oprávnění', en: 'Historical record – no independent grant', de: 'Historischer Eintrag – keine eigene Berechtigung', pl: 'Zapis historyczny – bez odrębnego uprawnienia' },
  'disclosures.statusRevoked': { cs: 'Odvoláno', en: 'Revoked', de: 'Widerrufen', pl: 'Cofnięte' },
  'disclosures.revoke': { cs: 'Odvolat zpřístupnění', en: 'Revoke disclosure', de: 'Offenlegung widerrufen', pl: 'Cofnij udostępnienie' },
  'disclosures.revokeConfirmTitle': {
    cs: 'Potvrdit odvolání řízeného zpřístupnění',
    en: 'Confirm controlled disclosure revocation',
    de: 'Widerruf der kontrollierten Offenlegung bestätigen',
    pl: 'Potwierdź cofnięcie kontrolowanego udostępnienia',
  },
  'disclosures.revokeConfirmDescription': {
    cs: 'Odvolání okamžitě ukončí přístup z tohoto konkrétního zpřístupnění. Původní auditní záznam zůstane neměnný a případná nezávislá nebo jiná aktivní oprávnění nebudou dotčena.',
    en: 'Revocation immediately ends access granted by this specific disclosure. Historical audit records remain immutable, and independent or other active grants remain untouched.',
    de: 'Der Widerruf beendet sofort den Zugang aus dieser konkreten Offenlegung. Historische Audit-Einträge bleiben unverändert und unabhängige oder weitere aktive Freigaben bleiben erhalten.',
    pl: 'Cofnięcie natychmiast kończy dostęp wynikający z tego konkretnego udostępnienia. Historyczne wpisy audytowe pozostają niezmienne, a niezależne lub inne aktywne uprawnienia pozostają nienaruszone.',
  },
  'disclosures.revokeTarget': { cs: 'Záznam', en: 'Record', de: 'Datensatz', pl: 'Rekord' },
  'disclosures.revokeRecipient': { cs: 'Příjemce', en: 'Recipient', de: 'Empfänger', pl: 'Odbiorca' },
  'disclosures.revokeReason': { cs: 'Důvod odvolání', en: 'Revocation reason', de: 'Grund des Widerrufs', pl: 'Uzasadnienie cofnięcia' },
  'disclosures.revokeReasonHint': {
    cs: 'Povinné zdůvodnění (5–1000 znaků), zapsané do neměnného auditu.',
    en: 'Mandatory reason (5–1000 characters), recorded in immutable audit.',
    de: 'Pflichtangabe (5–1000 Zeichen), wird im unveränderlichen Audit protokolliert.',
    pl: 'Wymagane uzasadnienie (5–1000 znaków), zapisywane w niezmiennym audycie.',
  },
  'disclosures.revokeReasonValidation': {
    cs: 'Zadejte důvod odvolání v délce 5 až 1000 znaků.',
    en: 'Enter a revocation reason between 5 and 1000 characters.',
    de: 'Bitte geben Sie einen Widerrufsgrund mit 5 bis 1000 Zeichen an.',
    pl: 'Podaj uzasadnienie cofnięcia o długości od 5 do 1000 znaków.',
  },
  'disclosures.revokeConfirmAction': { cs: 'Potvrdit odvolání', en: 'Confirm revocation', de: 'Widerruf bestätigen', pl: 'Potwierdź cofnięcie' },
  'disclosures.revoked': {
    cs: 'Řízené zpřístupnění bylo odvoláno a zapsáno do auditu.',
    en: 'Controlled disclosure revoked and audited.',
    de: 'Kontrollierte Offenlegung widerrufen und protokolliert.',
    pl: 'Kontrolowane udostępnienie zostało cofnięte i zapisane w audycie.',
  },
  'disclosures.revokedBy': { cs: 'Odvolal', en: 'Revoked by', de: 'Widerrufen von', pl: 'Cofnięto przez' },
  'resourceType.evidence': { cs: 'Důkaz', en: 'Evidence', de: 'Beweismittel', pl: 'Dowód' },
  'resourceType.document': { cs: 'Dokument / zpráva', en: 'Document / report', de: 'Dokument / Bericht', pl: 'Dokument / raport' },
  'resourceType.lab_analysis': { cs: 'Schválená laboratorní zpráva', en: 'Approved laboratory report', de: 'Freigegebener Laborbericht', pl: 'Zatwierdzony raport laboratoryjny' },
  'resourceType.forensic_analysis': { cs: 'Schválená forenzní zpráva', en: 'Approved forensic report', de: 'Freigegebener Forensikbericht', pl: 'Zatwierdzony raport kryminalistyczny' },

  // Requests panel
  'requests.openedFromInbox': { cs: 'Žádost otevřená z přehledu', en: 'Request opened from the inbox', de: 'Anfrage aus der Übersicht', pl: 'Wniosek otwarty z listy' },
  'requests.linkUnavailable': { cs: 'Žádost z odkazu není v tomto spise dostupná.', en: 'The linked request is not available in this case.', de: 'Die verlinkte Anfrage ist in dieser Akte nicht verfügbar.', pl: 'Wniosek z odnośnika nie jest dostępny w tej sprawie.' },
  'requests.loadFailed': { cs: 'Žádosti v tomto spise se nepodařilo načíst.', en: 'Unable to load requests in this case.', de: 'Die Anfragen in dieser Akte konnten nicht geladen werden.', pl: 'Nie udało się wczytać wniosków w tej sprawie.' },
  'requests.title': { cs: 'Žádosti o důkazy, zprávy a posudky', en: 'Evidence, reports & expert requests', de: 'Anfragen zu Beweisen & Gutachten', pl: 'Wnioski o dowody, raporty i opinie' },
  'requests.subtitle': {
    cs: 'Formální komunikace mezi státním zástupcem, obhajobou, soudem a odbornými týmy. Schválený výstup se doručuje zpět žadateli.',
    en: 'Formal requests between prosecution, defence, court and specialist teams. Approved outputs are delivered back to the original requester.',
    de: 'Formelle Anfragen zwischen Staatsanwaltschaft, Verteidigung, Gericht und Fachteams mit Rückmeldung an den Antragsteller.',
    pl: 'Formalne wnioski między prokuraturą, obroną, sądem i zespołami eksperckimi z dostarczeniem odpowiedzi do wnioskodawcy.',
  },
  'requests.new': { cs: 'Nová žádost', en: 'New formal request', de: 'Neue Anfrage', pl: 'Nowy wniosek' },
  'requests.kind': { cs: 'Požadovaný podklad', en: 'Requested material', de: 'Angeforderte Unterlage', pl: 'Żądany materiał' },
  'requests.team': { cs: 'Adresovaný tým', en: 'Receiving team', de: 'Adressiertes Team', pl: 'Zespół docelowy' },
  'requests.allTeams': { cs: 'Všechny oprávněné týmy', en: 'All eligible teams', de: 'Alle berechtigten Teams', pl: 'Wszystkie uprawnione zespoły' },
  'requests.subject': { cs: 'Předmět', en: 'Subject', de: 'Betreff', pl: 'Temat' },
  'requests.details': { cs: 'Zadání a požadovaný rozsah', en: 'Instructions and scope', de: 'Auftrag und Umfang', pl: 'Zakres i instrukcje' },
  'requests.deadline': { cs: 'Termín (volitelně)', en: 'Deadline (optional)', de: 'Frist (optional)', pl: 'Termin (opcjonalnie)' },
  'requests.submit': { cs: 'Odeslat žádost', en: 'File request', de: 'Anfrage senden', pl: 'Wyślij wniosek' },
  'requests.respond': { cs: 'Vyřídit žádost', en: 'Respond', de: 'Beantworten', pl: 'Odpowiedz' },
  'requests.response': { cs: 'Odpověď', en: 'Response', de: 'Antwort', pl: 'Odpowiedź' },
  'requests.history': { cs: 'Historie vyjádření', en: 'Response history', de: 'Antwortverlauf', pl: 'Historia odpowiedzi' },
  'requests.linkedRecord': { cs: 'Doručený podklad', en: 'Delivered record', de: 'Übermittelter Nachweis', pl: 'Dostarczony materiał' },
  'requests.pending': { cs: 'Nevyřízené', en: 'Pending', de: 'Offen', pl: 'Oczekujące' },
  'requests.overdue': { cs: 'Po termínu', en: 'Overdue', de: 'Überfällig', pl: 'Po terminie' },
  'requests.filed': { cs: 'Žádost byla odeslána.', en: 'Request filed.', de: 'Anfrage eingereicht.', pl: 'Wniosek został złożony.' },
  'requests.recorded': { cs: 'Odpověď byla doručena do spisu a žadateli.', en: 'Response recorded and delivered to requester.', de: 'Antwort erfasst und an Antragsteller übermittelt.', pl: 'Odpowiedź zapisana i przekazana wnioskodawcy.' },
  'requests.printReport': { cs: 'Vytisknout zprávu', en: 'Print report', de: 'Bericht drucken', pl: 'Drukuj raport' },
  'requests.approvedReportHint': {
    cs: 'Přiložit lze pouze schválenou odbornou zprávu, ke které má žadatel oprávnění.',
    en: 'Only an approved specialist report accessible to the requester can be attached.',
    de: 'Es kann nur ein freigegebener Fachbericht angehängt werden, auf den der Antragsteller Zugriff hat.',
    pl: 'Można załączyć wyłącznie zatwierdzony raport ekspercki dostępny dla wnioskodawcy.',
  },
  'requests.revisionChanged': {
    cs: 'Žádost se změnila. Obnovte přehled a zkontrolujte poslední revizi před odesláním odpovědi.',
    en: 'Request changed. Refresh and review the latest revision before responding.',
    de: 'Anfrage wurde geändert. Bitte aktualisieren und die neueste Version prüfen.',
    pl: 'Wniosek uległ zmianie. Odśwież i sprawdź najnowszą wersję przed udzieleniem odpowiedzi.',
  },
  'requests.revisionConflictInline': {
    cs: 'Revize žádosti se změnila — zrušte odpověď a otevřete ji znovu pro kontrolu aktuální verze.',
    en: 'Request revision changed — cancel and reopen to review the latest version.',
    de: 'Die Version der Anfrage hat sich geändert — abbrechen und erneut öffnen.',
    pl: 'Wersja wniosku zmieniła się — anuluj i otwórz ponownie, aby sprawdzić najnowszą wersję.',
  },

  // Audit & Timeline
  'audit.title': { cs: 'Neměnná auditní historie spisu', en: 'Immutable case audit history', de: 'Unveränderlicher Akten-Auditverlauf', pl: 'Niezmienna historia audytowa sprawy' },
  'audit.empty': { cs: 'Zatím nejsou dostupné žádné auditní záznamy.', en: 'No accessible audit records yet.', de: 'Noch keine zugänglichen Audit-Einträge.', pl: 'Brak dostępnych wpisów audytowych.' },
  'audit.lifecycleTitle': { cs: 'Průběh řízení', en: 'Procedural timeline', de: 'Verfahrenschronik', pl: 'Oś czasu postępowania' },

  // Print & Export
  'print.title': { cs: 'Soudní spis — provozní výpis', en: 'Judicial Case Docket — Operational Summary', de: 'Gerichtsakte — Verfahrensauszug', pl: 'Akta sądowe — wyciąg operacyjny' },
  'print.unavailable': { cs: 'Tiskový náhled tohoto spisu není dostupný.', en: 'Print preview for this case is not available.', de: 'Für diese Akte ist keine Druckvorschau verfügbar.', pl: 'Podgląd wydruku tej sprawy jest niedostępny.' },
  'print.failed': { cs: 'Tiskový náhled se nepodařilo načíst. Neúplný výpis se netiskne ani nestahuje.', en: 'Unable to load the print preview. An incomplete report cannot be printed or downloaded.', de: 'Die Druckvorschau konnte nicht geladen werden. Ein unvollständiger Auszug kann nicht gedruckt oder heruntergeladen werden.', pl: 'Nie udało się wczytać podglądu wydruku. Niepełnego wyciągu nie można wydrukować ani pobrać.' },
  'print.retry': { cs: 'Zkusit znovu', en: 'Try again', de: 'Erneut versuchen', pl: 'Spróbuj ponownie' },
  'print.back': { cs: 'Zpět do spisu', en: 'Back to case', de: 'Zurück zur Akte', pl: 'Wróć do sprawy' },
  'print.downloadJson': { cs: 'Stáhnout strukturovaný JSON', en: 'Download structured JSON', de: 'Strukturiertes JSON herunterladen', pl: 'Pobierz ustrukturyzowany JSON' },
  'print.simulationBanner': {
    cs: 'POUZE SIMULACE / CVIČENÍ — Výpis obsahuje výhradně záznamy oprávněné pro aktuální roli.',
    en: 'SIMULATION / EXERCISE ONLY — Contains strictly authorized records for the current role.',
    de: 'NUR SIMULATION / ÜBUNG — Enthält ausschließlich für die aktuelle Rolle autorisierte Daten.',
    pl: 'WYŁĄCZNIE SYMULACJA / ĆWICZENIE — Zawiera wyłącznie dane autoryzowane dla bieżącej roli.',
  },
} as const;

export type CourtMessageKey = keyof typeof COURT_MESSAGES;

export function ct(locale: string | undefined | null, key: CourtMessageKey): string {
  const normalized = normalizeCourtLocale(locale);
  return COURT_MESSAGES[key][normalized];
}
