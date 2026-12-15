type Locale = 'cs' | 'en' | 'de' | 'pl';

export interface LegalLibraryCopy {
  title: string;
  subtitle: string;
  accessDenied: string;
  courtWorkspace: string;
  corpusControls: string;
  esbirkaExternal: string;
  coverageAvailable: string;
  coverageEmpty: string;
  coverageActs: string;
  coverageProvisions: string;
  coverageVersions: string;
  coverageScopeDate: string;
  coverageCurated: string;
  coverageEngineTypesense: string;
  coverageEnginePostgres: string;
  coverageScopeNotice: (date: string) => string;
  tabCatalog: string;
  tabSearch: string;
  relevantDate: string;
  useScopeDate: string;
  originAll: string;
  originOfficial: string;
  originCurated: string;
  catalogFilterPlaceholder: string;
  searchPlaceholder: string;
  searchButton: string;
  searching: string;
  noCatalogActs: string;
  catalogLoading: string;
  catalogLoadFailed: string;
  catalogAccessUnavailable: string;
  catalogRetry: string;
  coverageUnknown: string;
  originBadgeOfficial: string;
  originBadgeCurated: string;
  provisionsCount: (n: number) => string;
  versionsCount: (n: number) => string;
  readerSelectActPrompt: string;
  readerTabProvisions: string;
  readerTabCompare: string;
  versionSelectorLabel: string;
  filterInActPlaceholder: string;
  effectiveRange: (from: string, to: string | null) => string;
  noEndDate: string;
  repealedBadge: string;
  effectiveBadge: string;
  futureBadge: string;
  readerUnavailable: string;
  readerDenied: string;
  readerRetry: string;
  readerChooseDate: string;
  historicalBadge: string;
  tocHeading: string;
  tocGeneralSection: string;
  jumpToSectionPlaceholder: string;
  relatedProvisionsLabel: string;
  boundedCoverageNotice: (acts: number, scopeDate: string | null) => string;
  syncPausedNotice: string;
  syncErrorNotice: string;
  copyCitation: string;
  copiedCitation: string;
  pinSource: string;
  unpinSource: string;
  pinLimitReached: string;
  provenanceDetails: string;
  verifyOfficial: string;
  insufficientCorpusEmpty: string;
  insufficientDateOutsideScope: (date: string) => string;
  insufficientNoMatch: string;
  compareProvisionLabel: string;
  compareFromDate: string;
  compareToDate: string;
  compareRun: string;
  compareError: string;
  compareUnchanged: string;
  compareChanged: string;
  compareMissingVersion: string;
  compareVersionHeader: (date: string) => string;
  inspectorTabResearch: string;
  inspectorTabNotes: string;
  aiNotice: string;
  autoRetrieveToggle: string;
  pinnedSourcesLabel: (n: number) => string;
  noPinnedSourcesHint: string;
  questionLabel: string;
  questionPlaceholder: string;
  runAutoResearch: string;
  runPinnedResearch: string;
  sparkAnalyzing: string;
  draftHeading: string;
  citationVerifiedBadge: string;
  missingFactsHeading: string;
  limitationsHeading: string;
  saveDraftAsNote: string;
  notesEmpty: string;
  newNoteToggle: string;
  noteTitleLabel: string;
  noteTitlePlaceholder: string;
  noteBodyLabel: string;
  noteBodyPlaceholder: string;
  noteSave: string;
  noteCancel: string;
  noteDelete: string;
  noteAttachedTo: string;
  noteNotAttached: string;
  noteAttachSelectPlaceholder: string;
  noteAttachButton: string;
  noteDetachButton: string;
  noteCitationsCount: (n: number) => string;
  noteSavedStatus: string;
  noteAttachedStatus: string;
  courtCasesGroup: string;
  investigationCasesGroup: string;
  adminSectionTitle: string;
  bulkImportTitle: string;
  bulkImportHint: string;
  bulkDatasetLabel: string;
  bulkConfirm: string;
  bulkRun: string;
  bulkInserted: string;
  bulkUnchanged: string;
  sourceEditorTitle: string;
  sourceEditorHint: string;
  actNumber: string;
  provisionLabel: string;
  effectiveFrom: string;
  effectiveTo: string;
  headingLabel: string;
  exactWording: string;
  officialUrl: string;
  confirmChecked: string;
  saveSource: string;
  sourceSaved: string;
  genericError: string;
}

const CS: LegalLibraryCopy = {
  title: 'Právní informační systém',
  subtitle: 'Prohlížení české legislativy, historická znění, ověřené citace a právní rešerše',
  accessDenied: 'Přístup do právního informačního systému není povolen.',
  courtWorkspace: 'Soudní agenda',
  corpusControls: 'Správa korpusu',
  esbirkaExternal: 'e-Sbírka ↗',
  coverageAvailable: 'Oficiální korpus aktivní',
  coverageEmpty: 'Oficiální korpus není načten',
  coverageActs: 'Předpisy',
  coverageProvisions: 'Ustanovení',
  coverageVersions: 'Verze',
  coverageScopeDate: 'Rozhodné datum',
  coverageCurated: 'Podklady operace',
  coverageEngineTypesense: 'Index + DB ověření',
  coverageEnginePostgres: 'Databázové ověření',
  coverageScopeNotice: (d) => `Ověřené pokrytí oficiálního korpusu je vázáno na datum ${d}.`,
  tabCatalog: 'Katalog předpisů',
  tabSearch: 'Vyhledávání',
  relevantDate: 'Rozhodné datum znění',
  useScopeDate: 'Použít datum korpusu',
  originAll: 'Vše',
  originOfficial: 'Oficiální',
  originCurated: 'Operace',
  catalogFilterPlaceholder: 'Filtrovat předpis (např. 40/2009, trestní)…',
  searchPlaceholder: 'Číslo předpisu, § nebo výraz (např. § 205 40/2009)…',
  searchButton: 'Hledat',
  searching: 'Vyhledávám…',
  noCatalogActs: 'Žádné předpisy neodpovídají filtru.',
  catalogLoading: 'Načítám předpisy…',
  catalogLoadFailed: 'Katalog předpisů se nepodařilo načíst.',
  catalogAccessUnavailable: 'Katalog předpisů není dostupný.',
  catalogRetry: 'Zkusit načíst předpisy znovu',
  coverageUnknown: 'Stav korpusu neověřen',
  originBadgeOfficial: 'Oficiální korpus',
  originBadgeCurated: 'Podklad operace',
  provisionsCount: (n) => `${n} ust.`,
  versionsCount: (n) => `${n} verzí`,
  readerSelectActPrompt: 'Vyberte předpis z katalogu vlevo nebo spusťte vyhledávání pro zobrazení ustanovení a historických verzí.',
  readerTabProvisions: 'Ustanovení',
  readerTabCompare: 'Porovnání verzí',
  versionSelectorLabel: 'Historické verze',
  filterInActPlaceholder: 'Filtrovat v předpisu (§, nadpis, text)…',
  effectiveRange: (f, t) => `Účinnost: ${f} – ${t ?? 'bez uvedeného konce'}`,
  noEndDate: 'bez uvedeného konce',
  repealedBadge: 'Zrušeno',
  effectiveBadge: 'Účinné k vybranému datu',
  futureBadge: 'K vybranému datu ještě neúčinné',
  readerUnavailable: 'Znění předpisu se nepodařilo načíst.',
  readerDenied: 'Znění předpisu není dostupné.',
  readerRetry: 'Zkusit načíst znění znovu',
  readerChooseDate: 'Vyberte rozhodné datum znění.',
  historicalBadge: 'Historické znění',
  tocHeading: 'Osnova předpisu (rychlý přechod)',
  tocGeneralSection: 'Ustanovení předpisu',
  jumpToSectionPlaceholder: 'Přejít na § (např. § 230)…',
  relatedProvisionsLabel: 'Související ustanovení a odkazy',
  boundedCoverageNotice: (acts, scopeDate) =>
    `Omezený ověřený korpus (${acts} předpisů${scopeDate ? `, rozhodné datum ${scopeDate}` : ''}). Nenahrazuje úplnou Sbírku zákonů — mimo pokrytí vždy ověřte v e-Sbírce.`,
  syncPausedNotice: 'Automatická synchronizace s e-Sbírkou je pozastavena; čtečka pracuje z posledního ověřeného snímku.',
  syncErrorNotice: 'Poslední synchronizace korpusu skončila chybou — aktivní zůstává poslední ověřený snímek. Podrobnosti a obnovu zkontrolujte ve Správě korpusu.',
  copyCitation: 'Kopírovat citaci',
  copiedCitation: 'Citace zkopírována',
  pinSource: 'Připnout k rešerši',
  unpinSource: 'Odepnout',
  pinLimitReached: 'Maximum je 5 připnutých podkladů',
  provenanceDetails: 'Původ a SHA-256',
  verifyOfficial: 'Ověřit v e-Sbírce ↗',
  insufficientCorpusEmpty: 'Oficiální právní korpus ani knihovna operace zatím neobsahují žádná ustanovení. Nedostatek dat — právní text se negeneruje.',
  insufficientDateOutsideScope: (d) => `Požadované datum je mimo ověřené pokrytí oficiálního korpusu (${d}) a nebyly nalezeny odpovídající podklady operace.`,
  insufficientNoMatch: 'Nebyla nalezena žádná odpovídající účinná ustanovení. Neznamená to, že předpis neexistuje; ověřte znění v e-Sbírce.',
  compareProvisionLabel: 'Ustanovení k porovnání',
  compareFromDate: 'Datum A (dřívější)',
  compareToDate: 'Datum B (novější)',
  compareRun: 'Porovnat znění',
  compareError: 'Porovnání se nepodařilo načíst. Zkuste to znovu.',
  compareUnchanged: 'Znění k oběma datům je totožné (shodný SHA-256).',
  compareChanged: 'Zjištěny rozdíly mezi vybranými časovými verzemi.',
  compareMissingVersion: 'Pro toto datum není v uloženém korpusu účinná verze.',
  compareVersionHeader: (d) => `Znění k ${d}`,
  inspectorTabResearch: 'AI rešerše',
  inspectorTabNotes: 'Uložené poznámky',
  aiNotice: 'Spark analyzuje výhradně ověřený oficiální korpus nebo připnutá ustanovení. Nevidí utajený blueprint. Návrh vždy ověřte v e-Sbírce.',
  autoRetrieveToggle: 'Automaticky vyhledat relevantní ustanovení',
  pinnedSourcesLabel: (n) => `Připnuté podklady (${n}/5)`,
  noPinnedSourcesHint: 'Připněte 1–5 ustanovení ze čtečky nebo vyhledávání, případně zapněte automatické vyhledávání.',
  questionLabel: 'Právní otázka a skutkový základ',
  questionPlaceholder: 'Jaké znaky skutkové podstaty musí být prokázány a jaké skutečnosti chybí?',
  runAutoResearch: 'Vyhledat a analyzovat',
  runPinnedResearch: 'Analyzovat připnuté',
  sparkAnalyzing: 'Spark analyzuje…',
  draftHeading: 'Návrh právní analýzy (k ověření)',
  citationVerifiedBadge: 'Citace ověřeny',
  missingFactsHeading: 'Chybějící skutečnosti',
  limitationsHeading: 'Omezení rešerše',
  saveDraftAsNote: 'Uložit návrh jako poznámku',
  notesEmpty: 'Zatím nemáte uložené žádné právní poznámky pro tuto operaci.',
  newNoteToggle: 'Nová poznámka',
  noteTitleLabel: 'Název poznámky',
  noteTitlePlaceholder: 'Např. Právní kvalifikace neoprávněného přístupu',
  noteBodyLabel: 'Text poznámky a závěry',
  noteBodyPlaceholder: 'Shrnutí právního rozboru, argumentace a důkazních návrhů…',
  noteSave: 'Uložit poznámku',
  noteCancel: 'Zrušit',
  noteDelete: 'Smazat',
  noteAttachedTo: 'Připojeno ke spisu',
  noteNotAttached: 'Nepřipojeno ke spisu',
  noteAttachSelectPlaceholder: 'Vybrat oprávněný spis…',
  noteAttachButton: 'Připojit',
  noteDetachButton: 'Odpojit',
  noteCitationsCount: (n) => `${n} ověřených citací`,
  noteSavedStatus: 'Právní poznámka uložena.',
  noteAttachedStatus: 'Vazba poznámky ke spisu byla aktualizována.',
  courtCasesGroup: 'Soudní spisy',
  investigationCasesGroup: 'Vyšetřovací spisy',
  adminSectionTitle: 'Správa podkladů operace (kurátorované výňatky)',
  bulkImportTitle: 'Hromadný import JSON podkladů',
  bulkImportHint: 'Nahrajte normalizované JSON pole ustanovení. Shodné verze se neduplikují.',
  bulkDatasetLabel: 'JSON soubor',
  bulkConfirm: 'Potvrzuji kontrolu zdroje a časového znění celé dávky.',
  bulkRun: 'Importovat dávku',
  bulkInserted: 'Vloženo',
  bulkUnchanged: 'Beze změny',
  sourceEditorTitle: 'Vložit jednotlivý ověřený podklad',
  sourceEditorHint: 'Konec účinnosti je výlučný (první den neúčinnosti). Překrývající se verze jsou odmítnuty.',
  actNumber: 'Číslo předpisu',
  provisionLabel: 'Ustanovení',
  effectiveFrom: 'Účinnost od',
  effectiveTo: 'Konec účinnosti (výlučně)',
  headingLabel: 'Nadpis',
  exactWording: 'Přesné znění',
  officialUrl: 'Oficiální URL (e-Sbírka)',
  confirmChecked: 'Ověřil jsem znění, účinnost a zdroj v e-Sbírce.',
  saveSource: 'Uložit podklad',
  sourceSaved: 'Podklad operace uložen.',
  genericError: 'Operace se nezdařila.',
};

const EN: LegalLibraryCopy = {
  title: 'Legal Information System',
  subtitle: 'Browsable Czech legislation, historical versions, verified citations and grounded legal research',
  accessDenied: 'Access to the legal information system is denied.',
  courtWorkspace: 'Court workspace',
  corpusControls: 'Corpus controls',
  esbirkaExternal: 'e-Sbírka ↗',
  coverageAvailable: 'Official corpus active',
  coverageEmpty: 'Official corpus not loaded',
  coverageActs: 'Acts',
  coverageProvisions: 'Provisions',
  coverageVersions: 'Versions',
  coverageScopeDate: 'Scope date',
  coverageCurated: 'Operation excerpts',
  coverageEngineTypesense: 'Index + DB verified',
  coverageEnginePostgres: 'Database verified',
  coverageScopeNotice: (d) => `Verified official corpus coverage is scoped to ${d}.`,
  tabCatalog: 'Acts catalog',
  tabSearch: 'Search',
  relevantDate: 'Effective date',
  useScopeDate: 'Use corpus date',
  originAll: 'All',
  originOfficial: 'Official',
  originCurated: 'Operation',
  catalogFilterPlaceholder: 'Filter act (e.g. 40/2009, criminal)…',
  searchPlaceholder: 'Act number, § or keyword (e.g. § 205 40/2009)…',
  searchButton: 'Search',
  searching: 'Searching…',
  noCatalogActs: 'No acts match the current filter.',
  catalogLoading: 'Loading legislation…',
  catalogLoadFailed: 'The legislation catalog could not be loaded.',
  catalogAccessUnavailable: 'The legislation catalog is unavailable.',
  catalogRetry: 'Retry loading legislation',
  coverageUnknown: 'Corpus status not verified',
  originBadgeOfficial: 'Official corpus',
  originBadgeCurated: 'Operation excerpt',
  provisionsCount: (n) => `${n} prov.`,
  versionsCount: (n) => `${n} ver.`,
  readerSelectActPrompt: 'Select an act from the catalog on the left or run a search to inspect provisions and historical versions.',
  readerTabProvisions: 'Provisions',
  readerTabCompare: 'Compare versions',
  versionSelectorLabel: 'Historical versions',
  filterInActPlaceholder: 'Filter inside act (§, heading, text)…',
  effectiveRange: (f, t) => `Effective: ${f} – ${t ?? 'open-ended'}`,
  noEndDate: 'open-ended',
  repealedBadge: 'Repealed',
  effectiveBadge: 'Effective on the selected date',
  futureBadge: 'Not yet effective on the selected date',
  readerUnavailable: 'Could not load the wording of this act.',
  readerDenied: 'The wording of this act is not accessible.',
  readerRetry: 'Retry loading wording',
  readerChooseDate: 'Select the date of the wording.',
  historicalBadge: 'Historical wording',
  tocHeading: 'Act outline (quick jump)',
  tocGeneralSection: 'Provisions',
  jumpToSectionPlaceholder: 'Jump to section (e.g. § 230)…',
  relatedProvisionsLabel: 'Related provisions & cross-references',
  boundedCoverageNotice: (acts, scopeDate) =>
    `Bounded verified legal corpus (${acts} acts${scopeDate ? `, scoped to ${scopeDate}` : ''}). Does not represent full national Czech legislation — always verify outside scope in e-Sbírka.`,
  syncPausedNotice: 'Official e-Sbírka synchronization is paused; the reader serves the latest verified snapshot.',
  syncErrorNotice: 'The last corpus sync reported an error — the last verified snapshot remains active. Review status and recovery in Corpus controls.',
  copyCitation: 'Copy citation',
  copiedCitation: 'Citation copied',
  pinSource: 'Pin to research',
  unpinSource: 'Unpin',
  pinLimitReached: 'Maximum 5 pinned sources',
  provenanceDetails: 'Provenance & SHA-256',
  verifyOfficial: 'Verify in e-Sbírka ↗',
  insufficientCorpusEmpty: 'Neither the official legal corpus nor the operation library contains any provisions yet. Insufficient data — no law is fabricated.',
  insufficientDateOutsideScope: (d) => `The requested date falls outside verified official corpus coverage (${d}) and no matching operation excerpts were found.`,
  insufficientNoMatch: 'No matching effective provisions were found. This does not mean no statute applies; verify wording in e-Sbírka.',
  compareProvisionLabel: 'Provision to compare',
  compareFromDate: 'Date A (earlier)',
  compareToDate: 'Date B (later)',
  compareRun: 'Compare wording',
  compareError: 'The comparison could not be loaded. Try again.',
  compareUnchanged: 'Wording on both dates is identical (matching SHA-256).',
  compareChanged: 'Differences detected between the selected historical versions.',
  compareMissingVersion: 'No effective version stored for this date.',
  compareVersionHeader: (d) => `Wording on ${d}`,
  inspectorTabResearch: 'AI research',
  inspectorTabNotes: 'Saved notes',
  aiNotice: 'Spark works strictly from verified official corpus text or pinned excerpts. It cannot see hidden blueprints. Always verify in e-Sbírka.',
  autoRetrieveToggle: 'Automatically retrieve relevant provisions',
  pinnedSourcesLabel: (n) => `Pinned sources (${n}/5)`,
  noPinnedSourcesHint: 'Pin 1–5 provisions from the reader or search, or enable automatic retrieval.',
  questionLabel: 'Legal question and factual context',
  questionPlaceholder: 'Which statutory elements must be established and what facts remain missing?',
  runAutoResearch: 'Retrieve and analyze',
  runPinnedResearch: 'Analyze pinned',
  sparkAnalyzing: 'Spark analyzing…',
  draftHeading: 'Draft legal analysis (verify)',
  citationVerifiedBadge: 'Citations verified',
  missingFactsHeading: 'Missing facts',
  limitationsHeading: 'Research limitations',
  saveDraftAsNote: 'Save draft as note',
  notesEmpty: 'No saved legal research notes in this operation yet.',
  newNoteToggle: 'New note',
  noteTitleLabel: 'Note title',
  noteTitlePlaceholder: 'e.g. Statutory elements of unauthorized access',
  noteBodyLabel: 'Analysis and conclusions',
  noteBodyPlaceholder: 'Summary of legal reasoning, competing interpretations and evidentiary gaps…',
  noteSave: 'Save note',
  noteCancel: 'Cancel',
  noteDelete: 'Delete',
  noteAttachedTo: 'Attached to case',
  noteNotAttached: 'Not attached to a case',
  noteAttachSelectPlaceholder: 'Select authorized case…',
  noteAttachButton: 'Attach',
  noteDetachButton: 'Detach',
  noteCitationsCount: (n) => `${n} verified citations`,
  noteSavedStatus: 'Legal research note saved.',
  noteAttachedStatus: 'Case attachment updated.',
  courtCasesGroup: 'Court cases',
  investigationCasesGroup: 'Investigation cases',
  adminSectionTitle: 'Operation library administration (curated excerpts)',
  bulkImportTitle: 'Bulk JSON import',
  bulkImportHint: 'Upload a normalized JSON array of provisions. Identical versions are not duplicated.',
  bulkDatasetLabel: 'JSON file',
  bulkConfirm: 'I confirm source and effective-date verification for the entire batch.',
  bulkRun: 'Import batch',
  bulkInserted: 'Inserted',
  bulkUnchanged: 'Unchanged',
  sourceEditorTitle: 'Add single checked excerpt',
  sourceEditorHint: 'Effective end date is exclusive. Overlapping versions are rejected.',
  actNumber: 'Act number',
  provisionLabel: 'Provision',
  effectiveFrom: 'Effective from',
  effectiveTo: 'Effective to (exclusive)',
  headingLabel: 'Heading',
  exactWording: 'Exact wording',
  officialUrl: 'Official URL (e-Sbírka)',
  confirmChecked: 'I verified the wording, effective date and source in e-Sbírka.',
  saveSource: 'Save source',
  sourceSaved: 'Operation source saved.',
  genericError: 'Operation failed.',
};

const DE: LegalLibraryCopy = {
  ...EN,
  title: 'Rechtsinformationssystem',
  subtitle: 'Tschechische Rechtsvorschriften, historische Fassungen, geprüfte Zitate und Rechtsrecherche',
  accessDenied: 'Zugriff auf das Rechtsinformationssystem nicht zulässig.',
  courtWorkspace: 'Gerichtsakte',
  corpusControls: 'Korpusverwaltung',
  coverageAvailable: 'Amtlicher Korpus aktiv',
  coverageEmpty: 'Amtlicher Korpus nicht geladen',
  coverageActs: 'Gesetze',
  coverageProvisions: 'Vorschriften',
  coverageVersions: 'Fassungen',
  coverageScopeDate: 'Stichtag',
  coverageCurated: 'Einsatzunterlagen',
  coverageEngineTypesense: 'Index + DB geprüft',
  coverageEnginePostgres: 'Datenbank geprüft',
  coverageScopeNotice: (d) => `Der geprüfte Bestand des amtlichen Korpus ist auf den ${d} begrenzt.`,
  tabCatalog: 'Gesetzeskatalog',
  tabSearch: 'Suche',
  relevantDate: 'Maßgeblicher Stichtag',
  useScopeDate: 'Korpus-Datum verwenden',
  originAll: 'Alle',
  originOfficial: 'Amtlich',
  originCurated: 'Einsatz',
  catalogFilterPlaceholder: 'Gesetz filtern (z. B. 40/2009)…',
  searchPlaceholder: 'Gesetzesnummer, § oder Stichwort…',
  searchButton: 'Suchen',
  searching: 'Suche läuft…',
  noCatalogActs: 'Keine Gesetze entsprechen dem Filter.',
  catalogLoading: 'Rechtsvorschriften werden geladen…',
  catalogLoadFailed: 'Der Rechtskatalog konnte nicht geladen werden.',
  catalogAccessUnavailable: 'Der Rechtskatalog ist nicht verfügbar.',
  catalogRetry: 'Rechtsvorschriften erneut laden',
  coverageUnknown: 'Korpusstatus nicht überprüft',
  originBadgeOfficial: 'Amtlicher Korpus',
  originBadgeCurated: 'Einsatzunterlage',
  provisionsCount: (n) => `${n} Vorschr.`,
  versionsCount: (n) => `${n} Fass.`,
  readerSelectActPrompt: 'Wählen Sie links ein Gesetz oder starten Sie eine Suche, um Vorschriften und historische Fassungen anzuzeigen.',
  readerTabProvisions: 'Vorschriften',
  readerTabCompare: 'Fassungsvergleich',
  versionSelectorLabel: 'Historische Fassungen',
  filterInActPlaceholder: 'Im Gesetz filtern (§, Überschrift, Text)…',
  effectiveRange: (f, t) => `Gültigkeit: ${f} – ${t ?? 'unbefristet'}`,
  noEndDate: 'unbefristet',
  repealedBadge: 'Aufgehoben',
  effectiveBadge: 'Zum ausgewählten Datum gültig',
  futureBadge: 'Zum ausgewählten Datum noch nicht gültig',
  readerUnavailable: 'Die Fassung konnte nicht geladen werden.',
  readerDenied: 'Die Fassung ist nicht zugänglich.',
  readerRetry: 'Fassung erneut laden',
  readerChooseDate: 'Wählen Sie das Stichtagsdatum.',
  historicalBadge: 'Historische Fassung',
  tocHeading: 'Gesetzesgliederung (Schnellsprung)',
  tocGeneralSection: 'Vorschriften',
  jumpToSectionPlaceholder: 'Springe zu § (z. B. § 230)…',
  relatedProvisionsLabel: 'Verwandte Vorschriften & Verweise',
  boundedCoverageNotice: (acts, scopeDate) =>
    `Begrenzter geprüfter Rechtskorpus (${acts} Gesetze${scopeDate ? `, Stichtag ${scopeDate}` : ''}). Ersetzt nicht die vollständige Gesetzessammlung — stets in e-Sbírka prüfen.`,
  syncPausedNotice: 'Automatische e-Sbírka-Synchronisation ist pausiert; aktiv bleibt der letzte geprüfte Stand.',
  syncErrorNotice: 'Die letzte Korpus-Synchronisation meldete einen Fehler — der letzte geprüfte Stand bleibt aktiv. Details in der Korpusverwaltung.',
  copyCitation: 'Zitat kopieren',
  copiedCitation: 'Zitat kopiert',
  pinSource: 'Für Recherche anheften',
  unpinSource: 'Lösen',
  pinLimitReached: 'Maximal 5 angeheftete Quellen',
  provenanceDetails: 'Herkunft & SHA-256',
  verifyOfficial: 'In e-Sbírka prüfen ↗',
  insufficientCorpusEmpty: 'Weder der amtliche Korpus noch die Einsatzbibliothek enthält Vorschriften. Unzureichende Datenlage — keine Rechtsnorm wird erfunden.',
  insufficientDateOutsideScope: (d) => `Der angefragte Stichtag liegt außerhalb des geprüften amtlichen Korpus (${d}) und es wurden keine passenden Einsatzunterlagen gefunden.`,
  insufficientNoMatch: 'Keine passenden gültigen Vorschriften gefunden. Prüfen Sie den Wortlaut in e-Sbírka.',
  compareProvisionLabel: 'Zu vergleichende Vorschrift',
  compareFromDate: 'Datum A (früher)',
  compareToDate: 'Datum B (später)',
  compareRun: 'Fassungen vergleichen',
  compareError: 'Der Vergleich konnte nicht geladen werden. Versuchen Sie es erneut.',
  compareUnchanged: 'Der Wortlaut ist zu beiden Stichtagen identisch (gleicher SHA-256).',
  compareChanged: 'Unterschiede zwischen den gewählten Fassungen erkannt.',
  compareMissingVersion: 'Keine gültige Fassung für diesen Stichtag gespeichert.',
  compareVersionHeader: (d) => `Fassung vom ${d}`,
  inspectorTabResearch: 'KI-Recherche',
  inspectorTabNotes: 'Gespeicherte Notizen',
  aiNotice: 'Spark nutzt ausschließlich geprüften amtlichen Korpus oder angeheftete Auszüge. Verborgene Szenariodaten sind unzugänglich.',
  autoRetrieveToggle: 'Relevante Vorschriften automatisch abrufen',
  pinnedSourcesLabel: (n) => `Angeheftete Quellen (${n}/5)`,
  noPinnedSourcesHint: 'Heften Sie 1–5 Vorschriften an oder aktivieren Sie den automatischen Abruf.',
  questionLabel: 'Rechtsfrage und Sachverhalt',
  questionPlaceholder: 'Welche Tatbestandsmerkmale sind zu prüfen und welche Tatsachen fehlen?',
  runAutoResearch: 'Abrufen und analysieren',
  runPinnedResearch: 'Angeheftete analysieren',
  sparkAnalyzing: 'Spark analysiert…',
  draftHeading: 'Entwurf der Rechtsanalyse (prüfen)',
  citationVerifiedBadge: 'Zitate geprüft',
  missingFactsHeading: 'Fehlende Tatsachen',
  limitationsHeading: 'Grenzen der Recherche',
  saveDraftAsNote: 'Entwurf als Notiz speichern',
  notesEmpty: 'Noch keine gespeicherten Rechtsnotizen in diesem Einsatz.',
  newNoteToggle: 'Neue Notiz',
  noteTitleLabel: 'Titel der Notiz',
  noteTitlePlaceholder: 'z. B. Tatbestandsprüfung unbefugter Zugriff',
  noteBodyLabel: 'Analyse und Schlussfolgerungen',
  noteBodyPlaceholder: 'Zusammenfassung der rechtlichen Bewertung und Beweislücken…',
  noteSave: 'Notiz speichern',
  noteCancel: 'Abbrechen',
  noteDelete: 'Löschen',
  noteAttachedTo: 'Verknüpft mit Akte',
  noteNotAttached: 'Nicht mit einer Akte verknüpft',
  noteAttachSelectPlaceholder: 'Berechtigte Akte wählen…',
  noteAttachButton: 'Verknüpfen',
  noteDetachButton: 'Trennen',
  noteCitationsCount: (n) => `${n} geprüfte Zitate`,
  noteSavedStatus: 'Rechtsnotiz gespeichert.',
  noteAttachedStatus: 'Aktenverknüpfung aktualisiert.',
  courtCasesGroup: 'Gerichtsakten',
  investigationCasesGroup: 'Ermittlungsakten',
  adminSectionTitle: 'Verwaltung der Einsatzbibliothek (kuratierte Auszüge)',
  bulkImportTitle: 'JSON-Massenimport',
  bulkImportHint: 'Normalisiertes JSON-Array hochladen. Identische Fassungen werden nicht doppelt angelegt.',
  bulkDatasetLabel: 'JSON-Datei',
  bulkConfirm: 'Ich bestätige die Prüfung von Quelle und Gültigkeit für den gesamten Stapel.',
  bulkRun: 'Stapel importieren',
  bulkInserted: 'Eingefügt',
  bulkUnchanged: 'Unverändert',
  sourceEditorTitle: 'Einzelnen geprüften Auszug hinzufügen',
  sourceEditorHint: 'Das Enddatum ist exklusiv. Überschneidende Fassungen werden abgelehnt.',
  actNumber: 'Gesetzesnummer',
  provisionLabel: 'Vorschrift',
  effectiveFrom: 'Gültig ab',
  effectiveTo: 'Gültig bis (exklusiv)',
  headingLabel: 'Überschrift',
  exactWording: 'Exakter Wortlaut',
  officialUrl: 'Amtliche URL (e-Sbírka)',
  confirmChecked: 'Ich habe Wortlaut, Gültigkeit und Quelle in e-Sbírka geprüft.',
  saveSource: 'Quelle speichern',
  sourceSaved: 'Einsatzquelle gespeichert.',
  genericError: 'Vorgang fehlgeschlagen.',
};

const PL: LegalLibraryCopy = {
  ...EN,
  title: 'System informacji prawnej',
  subtitle: 'Przeglądanie czeskiego ustawodawstwa, wersje historyczne, zweryfikowane cytaty i kwerendy prawne',
  accessDenied: 'Brak dostępu do systemu informacji prawnej.',
  courtWorkspace: 'Akta sądowe',
  corpusControls: 'Zarządzanie korpusem',
  coverageAvailable: 'Oficjalny korpus aktywny',
  coverageEmpty: 'Oficjalny korpus niezaładowany',
  coverageActs: 'Akty prawne',
  coverageProvisions: 'Przepisy',
  coverageVersions: 'Wersje',
  coverageScopeDate: 'Data zakresu',
  coverageCurated: 'Materiały operacji',
  coverageEngineTypesense: 'Indeks + weryfikacja DB',
  coverageEnginePostgres: 'Weryfikacja DB',
  coverageScopeNotice: (d) => `Zweryfikowany zakres oficjalnego korpusu obejmuje wyłącznie dzień ${d}.`,
  tabCatalog: 'Katalog aktów',
  tabSearch: 'Wyszukiwanie',
  relevantDate: 'Data obowiązywania',
  useScopeDate: 'Użyj daty korpusu',
  originAll: 'Wszystkie',
  originOfficial: 'Oficjalne',
  originCurated: 'Operacja',
  catalogFilterPlaceholder: 'Filtruj akt (np. 40/2009)…',
  searchPlaceholder: 'Numer aktu, § lub słowo kluczowe…',
  searchButton: 'Szukaj',
  searching: 'Wyszukiwanie…',
  noCatalogActs: 'Brak aktów spełniających kryteria.',
  catalogLoading: 'Wczytywanie aktów prawnych…',
  catalogLoadFailed: 'Nie udało się wczytać katalogu aktów prawnych.',
  catalogAccessUnavailable: 'Katalog aktów prawnych jest niedostępny.',
  catalogRetry: 'Ponów wczytywanie aktów prawnych',
  coverageUnknown: 'Nie zweryfikowano stanu korpusu',
  originBadgeOfficial: 'Oficjalny korpus',
  originBadgeCurated: 'Materiał operacji',
  provisionsCount: (n) => `${n} przep.`,
  versionsCount: (n) => `${n} wer.`,
  readerSelectActPrompt: 'Wybierz akt z katalogu po lewej lub uruchom wyszukiwanie, aby przeglądać przepisy i wersje historyczne.',
  readerTabProvisions: 'Przepisy',
  readerTabCompare: 'Porównanie wersji',
  versionSelectorLabel: 'Wersje historyczne',
  filterInActPlaceholder: 'Filtruj w akcie (§, nagłówek, treść)…',
  effectiveRange: (f, t) => `Obowiązywanie: ${f} – ${t ?? 'bez daty końcowej'}`,
  noEndDate: 'bez daty końcowej',
  repealedBadge: 'Uchylony',
  effectiveBadge: 'Obowiązuje w wybranym dniu',
  futureBadge: 'Jeszcze nie obowiązuje w wybranym dniu',
  readerUnavailable: 'Nie udało się wczytać brzmienia aktu.',
  readerDenied: 'Brzmienie aktu nie jest dostępne.',
  readerRetry: 'Wczytaj brzmienie ponownie',
  readerChooseDate: 'Wybierz datę obowiązywania.',
  historicalBadge: 'Brzmienie historyczne',
  tocHeading: 'Spis treści aktu (szybki skok)',
  tocGeneralSection: 'Przepisy aktu',
  jumpToSectionPlaceholder: 'Przejdź do § (np. § 230)…',
  relatedProvisionsLabel: 'Powiązane przepisy i odsyłacze',
  boundedCoverageNotice: (acts, scopeDate) =>
    `Ograniczony zweryfikowany korpus (${acts} aktów${scopeDate ? `, data zakresu ${scopeDate}` : ''}). Nie obejmuje całego ustawodawstwa — poza zakresem sprawdź w e-Sbírce.`,
  syncPausedNotice: 'Synchronizacja z e-Sbírką jest wstrzymana; czytnik korzysta z ostatniego zweryfikowanego obrazu.',
  syncErrorNotice: 'Ostatnia synchronizacja korpusu zgłosiła błąd — aktywny pozostaje ostatni zweryfikowany obraz. Sprawdź status w Zarządzaniu korpusem.',
  copyCitation: 'Kopiuj cytat',
  copiedCitation: 'Cytat skopiowany',
  pinSource: 'Przypnij do kwerendy',
  unpinSource: 'Odepnij',
  pinLimitReached: 'Maksymalnie 5 przypiętych źródeł',
  provenanceDetails: 'Pochodzenie i SHA-256',
  verifyOfficial: 'Sprawdź w e-Sbírce ↗',
  insufficientCorpusEmpty: 'Ani oficjalny korpus, ani biblioteka operacji nie zawiera jeszcze przepisów. Brak danych — przepisy nie są generowane.',
  insufficientDateOutsideScope: (d) => `Żądana data wykracza poza zweryfikowany zakres oficjalnego korpusu (${d}) i nie znaleziono pasujących materiałów operacji.`,
  insufficientNoMatch: 'Nie znaleziono pasujących obowiązujących przepisów. Zweryfikuj brzmienie w e-Sbírce.',
  compareProvisionLabel: 'Przepis do porównania',
  compareFromDate: 'Data A (wcześniejsza)',
  compareToDate: 'Data B (późniejsza)',
  compareRun: 'Porównaj brzmienie',
  compareError: 'Nie udało się wczytać porównania. Spróbuj ponownie.',
  compareUnchanged: 'Brzmienie w obu datach jest identyczne (ten sam SHA-256).',
  compareChanged: 'Wykryto różnice między wybranymi wersjami czasowymi.',
  compareMissingVersion: 'Brak zapisanej obowiązującej wersji dla tej daty.',
  compareVersionHeader: (d) => `Brzmienie na dzień ${d}`,
  inspectorTabResearch: 'Kwerenda AI',
  inspectorTabNotes: 'Zapisane notatki',
  aiNotice: 'Spark korzysta wyłącznie ze zweryfikowanego oficjalnego korpusu lub przypiętych wyciągów. Nie ma dostępu do ukrytego scenariusza.',
  autoRetrieveToggle: 'Automatycznie wyszukaj odpowiednie przepisy',
  pinnedSourcesLabel: (n) => `Przypięte źródła (${n}/5)`,
  noPinnedSourcesHint: 'Przypnij 1–5 przepisów z czytnika lub wyszukiwarki albo włącz automatyczne wyszukiwanie.',
  questionLabel: 'Pytanie prawne i stan faktyczny',
  questionPlaceholder: 'Jakie znamiona czynu należy wykazać i jakich faktów brakuje?',
  runAutoResearch: 'Wyszukaj i analizuj',
  runPinnedResearch: 'Analizuj przypięte',
  sparkAnalyzing: 'Spark analizuje…',
  draftHeading: 'Projekt analizy prawnej (do weryfikacji)',
  citationVerifiedBadge: 'Cytaty zweryfikowane',
  missingFactsHeading: 'Brakujące fakty',
  limitationsHeading: 'Ograniczenia kwerendy',
  saveDraftAsNote: 'Zapisz projekt jako notatkę',
  notesEmpty: 'Brak zapisanych notatek prawnych w tej operacji.',
  newNoteToggle: 'Nowa notatka',
  noteTitleLabel: 'Tytuł notatki',
  noteTitlePlaceholder: 'np. Kwalifikacja prawna nieuprawnionego dostępu',
  noteBodyLabel: 'Treść analizy i wnioski',
  noteBodyPlaceholder: 'Podsumowanie argumentacji prawnej i braków dowodowych…',
  noteSave: 'Zapisz notatkę',
  noteCancel: 'Anuluj',
  noteDelete: 'Usuń',
  noteAttachedTo: 'Powiązano ze sprawą',
  noteNotAttached: 'Niepowiązano ze sprawą',
  noteAttachSelectPlaceholder: 'Wybierz uprawnioną sprawę…',
  noteAttachButton: 'Powiąż',
  noteDetachButton: 'Odłącz',
  noteCitationsCount: (n) => `${n} zweryfikowanych cytatów`,
  noteSavedStatus: 'Notatka prawna zapisana.',
  noteAttachedStatus: 'Powiązanie ze sprawą zaktualizowane.',
  courtCasesGroup: 'Sprawy sądowe',
  investigationCasesGroup: 'Sprawy dochodzeniowe',
  adminSectionTitle: 'Administracja biblioteki operacji (wyciągi)',
  bulkImportTitle: 'Masowy import JSON',
  bulkImportHint: 'Wgraj znormalizowaną tablicę JSON przepisów. Identyczne wersje nie są duplikowane.',
  bulkDatasetLabel: 'Plik JSON',
  bulkConfirm: 'Potwierdzam weryfikację źródła i daty obowiązywania całej partii.',
  bulkRun: 'Importuj partię',
  bulkInserted: 'Dodano',
  bulkUnchanged: 'Bez zmian',
  sourceEditorTitle: 'Dodaj pojedynczy zweryfikowany wyciąg',
  sourceEditorHint: 'Data końcowa jest wyłączna. Nakładające się wersje są odrzucane.',
  actNumber: 'Numer aktu',
  provisionLabel: 'Przepis',
  effectiveFrom: 'Obowiązuje od',
  effectiveTo: 'Obowiązuje do (wyłącznie)',
  headingLabel: 'Nagłówek',
  exactWording: 'Dokładne brzmienie',
  officialUrl: 'Oficjalny URL (e-Sbírka)',
  confirmChecked: 'Zweryfikowałem brzmienie, datę obowiązywania i źródło w e-Sbírce.',
  saveSource: 'Zapisz źródło',
  sourceSaved: 'Źródło operacji zapisane.',
  genericError: 'Operacja nie powiodła się.',
};

const DICTIONARIES: Record<Locale, LegalLibraryCopy> = { cs: CS, en: EN, de: DE, pl: PL };

export function getLegalLibraryCopy(locale: Locale): LegalLibraryCopy {
  return DICTIONARIES[locale] ?? EN;
}
