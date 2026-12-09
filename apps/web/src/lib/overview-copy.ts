type Labels = readonly [en: string, cs: string, de: string, pl: string];

const strings = {
  overview: ["Overview", "Přehled", "Übersicht", "Przegląd"],
  operation: ["Operation", "Operace", "Einsatz", "Operacja"],
  administration: ["Platform administration", "Správa platformy", "Plattformverwaltung", "Administracja platformą"],
  operator: ["Operation participant", "Účastník operace", "Einsatzteilnehmer", "Uczestnik operacji"],
  loading: ["Loading operation overview…", "Načítám přehled operace…", "Einsatzübersicht wird geladen…", "Wczytywanie przeglądu operacji…"],
  loadingCases: ["Loading cases…", "Načítám případy…", "Fälle werden geladen…", "Wczytywanie spraw…"],
  casesUnavailable: ["Cases are not available in this view.", "Případy nejsou v tomto zobrazení dostupné.", "Fälle sind in dieser Ansicht nicht verfügbar.", "Sprawy są niedostępne w tym widoku."],
  casesError: ["Could not load cases.", "Případy se nepodařilo načíst.", "Fälle konnten nicht geladen werden.", "Nie udało się wczytać spraw."],
  retryCases: ["Reload cases", "Načíst případy znovu", "Fälle neu laden", "Wczytaj sprawy ponownie"],
  incidents: ["Active incidents", "Aktivní incidenty", "Aktive Vorfälle", "Aktywne incydenty"],
  loadingIncidents: ["Loading incidents…", "Načítám incidenty…", "Vorfälle werden geladen…", "Wczytywanie incydentów…"],
  incidentsUnavailable: ["Incidents are not available in this view.", "Incidenty nejsou v tomto zobrazení dostupné.", "Vorfälle sind in dieser Ansicht nicht verfügbar.", "Incydenty są niedostępne w tym widoku."],
  incidentsError: ["Could not load incidents.", "Incidenty se nepodařilo načíst.", "Vorfälle konnten nicht geladen werden.", "Nie udało się wczytać incydentów."],
  retryIncidents: ["Reload incidents", "Načíst incidenty znovu", "Vorfälle neu laden", "Wczytaj incydenty ponownie"],
  allIncidents: ["All incidents", "Všechny incidenty", "Alle Vorfälle", "Wszystkie incydenty"],
  analysis: ["Analysis requests", "Žádosti o analýzu", "Analyseanfragen", "Wnioski o analizę"],
  loadingLab: ["Loading analysis requests…", "Načítám žádosti o rozbor…", "Analyseanfragen werden geladen…", "Wczytywanie wniosków o analizę…"],
  labUnavailable: ["Laboratory requests are not available in this view.", "Žádosti o rozbor nejsou v tomto zobrazení dostupné.", "Laboranfragen sind in dieser Ansicht nicht verfügbar.", "Wnioski laboratoryjne są niedostępne w tym widoku."],
  labError: ["Could not load laboratory requests.", "Žádosti o rozbor se nepodařilo načíst.", "Laboranfragen konnten nicht geladen werden.", "Nie udało się wczytać wniosków laboratoryjnych."],
  retryLab: ["Reload laboratory requests", "Načíst žádosti o rozbor znovu", "Laboranfragen neu laden", "Wczytaj wnioski laboratoryjne ponownie"],
  allRequests: ["All requests", "Všechny žádosti", "Alle Anfragen", "Wszystkie wnioski"],
  determinations: ["Recent findings", "Nedávné závěry", "Aktuelle Ergebnisse", "Ostatnie ustalenia"],
  noDeterminations: ["No completed findings yet.", "Zatím žádné dokončené závěry.", "Noch keine abgeschlossenen Ergebnisse.", "Brak zakończonych ustaleń."],
  evidence: ["Evidence in custody", "Zajištěné důkazy", "Sichergestellte Beweismittel", "Zabezpieczone dowody"],
  loadingEvidence: ["Loading evidence…", "Načítám důkazy…", "Beweismittel werden geladen…", "Wczytywanie dowodów…"],
  evidenceUnavailable: ["Evidence is not available in this view.", "Důkazy nejsou v tomto zobrazení dostupné.", "Beweismittel sind in dieser Ansicht nicht verfügbar.", "Dowody są niedostępne w tym widoku."],
  evidenceError: ["Could not load evidence.", "Důkazy se nepodařilo načíst.", "Beweismittel konnten nicht geladen werden.", "Nie udało się wczytać dowodów."],
  retryEvidence: ["Reload evidence", "Načíst důkazy znovu", "Beweismittel neu laden", "Wczytaj dowody ponownie"],
  allEvidence: ["All evidence", "Všechny důkazy", "Alle Beweismittel", "Wszystkie dowody"],
  stored: ["Stored at", "Uložení", "Aufbewahrung", "Miejsce przechowywania"],
  timeline: ["Full timeline", "Celá časová osa", "Vollständiger Zeitverlauf", "Pełna oś czasu"],
  loadingActivity: ["Loading recent activity…", "Načítám nedávnou aktivitu…", "Letzte Aktivitäten werden geladen…", "Wczytywanie ostatnich aktywności…"],
  activityUnavailable: ["Recent activity is not available in this view.", "Nedávná aktivita není v tomto zobrazení dostupná.", "Letzte Aktivitäten sind in dieser Ansicht nicht verfügbar.", "Ostatnia aktywność jest niedostępna w tym widoku."],
  activityError: ["Could not load recent activity.", "Nedávnou aktivitu se nepodařilo načíst.", "Letzte Aktivitäten konnten nicht geladen werden.", "Nie udało się wczytać ostatniej aktywności."],
  retryActivity: ["Retry activity", "Načíst aktivitu znovu", "Aktivitäten erneut laden", "Wczytaj aktywność ponownie"],
  noActivity: ["No operational activity recorded yet.", "Zatím nebyla zaznamenána žádná operační aktivita.", "Noch keine Einsatzaktivität erfasst.", "Nie zarejestrowano jeszcze aktywności operacyjnej."],
  lastBriefing: ["Last briefing", "Poslední brífink", "Letztes Briefing", "Ostatnia odprawa"],
  briefing: ["Operational briefing", "Operační brífink", "Einsatzbriefing", "Odprawa operacyjna"],
  hide: ["Hide summary", "Skrýt shrnutí", "Zusammenfassung ausblenden", "Ukryj podsumowanie"],
  show: ["Show summary", "Zobrazit shrnutí", "Zusammenfassung anzeigen", "Pokaż podsumowanie"],
  period: ["Briefing period", "Období brífinku", "Zeitraum des Briefings", "Okres odprawy"],
  lastTwoHours: ["Last 2 hours", "Poslední 2 hodiny", "Letzte 2 Stunden", "Ostatnie 2 godziny"],
  today: ["Today", "Dnes", "Heute", "Dzisiaj"],
  sinceLogin: ["Since last login", "Od posledního přihlášení", "Seit der letzten Anmeldung", "Od ostatniego logowania"],
  generate: ["Catch me up", "Co se změnilo", "Auf den neuesten Stand bringen", "Co się zmieniło"],
  generating: ["Preparing briefing…", "Připravuji brífink…", "Briefing wird vorbereitet…", "Przygotowywanie odprawy…"],
  briefingError: ["Unable to prepare the briefing.", "Brífink se nepodařilo připravit.", "Das Briefing konnte nicht erstellt werden.", "Nie udało się przygotować odprawy."],
  connectionError: ["Connection error.", "Chyba připojení.", "Verbindungsfehler.", "Błąd połączenia."],
  highlights: ["Operational highlights", "Hlavní události", "Wichtige Einsatzereignisse", "Najważniejsze zdarzenia"],
} satisfies Record<string, Labels>;

const activityLabels = {
  "task.created": ["Task created", "Úkol vytvořen", "Aufgabe erstellt", "Utworzono zadanie"],
  "document.created": ["Document created", "Dokument vytvořen", "Dokument erstellt", "Utworzono dokument"],
  "lab.requested": ["Analysis requested", "Analýza vyžádána", "Analyse angefordert", "Zlecono analizę"],
  "lab.reassigned": ["Analysis reassigned", "Analýza přeřazena", "Analyse neu zugewiesen", "Przydzielono analizę ponownie"],
  "briefing.delivered": ["Briefing delivered", "Brífink doručen", "Briefing zugestellt", "Dostarczono odprawę"],
  "briefing.acknowledged": ["Briefing acknowledged", "Brífink potvrzen", "Briefing bestätigt", "Potwierdzono odprawę"],
  "resource.assigned": ["Record assigned", "Záznam přiřazen", "Datensatz zugewiesen", "Przydzielono rekord"],
  "court.case.created": ["Judicial case opened", "Soudní spis založen", "Gerichtsakte eröffnet", "Otwarto sprawę sądową"],
} satisfies Record<string, Labels>;

const languageIndex = (locale: string) => locale === 'cs' ? 1 : locale === 'de' ? 2 : locale === 'pl' ? 3 : 0;

export function overviewCopy(locale: string) {
  const index = languageIndex(locale);
  return (key: keyof typeof strings) => strings[key][index];
}

/** Translate known system codes without modifying stored values or guessing unknown labels. */
export function overviewActivityLabel(locale: string, value: string) {
  return Object.hasOwn(activityLabels, value)
    ? activityLabels[value as keyof typeof activityLabels][languageIndex(locale)]
    : value;
}
