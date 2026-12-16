export type LicenceLocale = 'cs' | 'en' | 'de' | 'pl';

export function normalizeLicenceLocale(locale: string | null | undefined): LicenceLocale {
  if (locale === 'cs' || locale === 'de' || locale === 'pl' || locale === 'en') {
    return locale;
  }
  return 'en';
}

export interface LicenceDictionary {
  tabLabel: string;
  sectionValidityTitle: string;
  sectionPrincipalsTitle: string;
  sectionOwnershipVsAuthorityTitle: string;
  sectionLinkedObjectsTitle: string;
  sectionHistoryTitle: string;
  scenarioClockLabel: string;
  clockModeScenario: string;
  clockModeReal: string;
  clockPaused: string;
  exerciseDateLabel: string;
  timezoneLabel: string;
  checkAnotherDateLabel: string;
  statusOnSelectedDate: string;
  legalAuthorityActive: string;
  legalAuthorityInactive: string;
  ownershipDistinctTitle: string;
  ownershipDistinctBody: string;
  simulationNotice: string;
  holderLabel: string;
  issuerLabel: string;
  notVisibleOrUnassigned: string;
  categoryLabel: string;
  licenceNumberLabel: string;
  validFromLabel: string;
  validUntilLabel: string;
  openEndedValidity: string;
  storedStatusLabel: string;
  effectiveStatusLabel: string;
  visibilityLabel: string;
  descriptionLabel: string;
  reassignButton: string;
  reassignDialogTitle: string;
  newHolderLabel: string;
  newIssuerLabel: string;
  reassignSelectPrincipalError: string;
  reasonLabel: string;
  reasonPlaceholder: string;
  reasonRequiredHint: string;
  submitReassign: string;
  linkObjectButton: string;
  linkDialogTitle: string;
  linkTargetLabel: string;
  linkTypeLabel: string;
  linkNoteLabel: string;
  linkOwnershipReminder: string;
  submitLink: string;
  lifecycleTitle: string;
  actionSuspend: string;
  actionRevoke: string;
  actionReinstate: string;
  actionArchive: string;
  confirmTransition: string;
  cancel: string;
  working: string;
  printButton: string;
  printNowButton: string;
  closePrintPreview: string;
  printSimulationBanner: string;
  printDocumentTitle: string;
  printGeneratedAt: string;
  printFooter: string;
  noLinkedObjects: string;
  noOwnedWeapons: string;
  noHistory: string;
  weaponColAsset: string;
  weaponColSerial: string;
  weaponColOwnership: string;
  weaponColAuthority: string;
  ownershipBadge: string;
  authorityAuthorized: string;
  authorityInactive: string;
  authorityNotCovered: string;
  confersAuthorityYes: string;
  confersAuthorityNo: string;
  historyColTime: string;
  historyColAction: string;
  historyColActor: string;
  historyColDetails: string;
  historySystemActor: string;
  loadError: string;
  retry: string;
  tableColIdentifier: string;
  tableColTitle: string;
  tableColCategory: string;
  tableColNumber: string;
  tableColValidFrom: string;
  tableColValidUntil: string;
  tableColEffective: string;
  tableColStatus: string;
  expiringSoonBadge: string;
  renewButton: string;
  renewDialogTitle: string;
  renewValidUntilLabel: string;
  submitRenew: string;
  unlinkObjectButton: string;
  confirmUnlink: string;
  allCategories: string;
  allStatuses: string;
  categories: Record<string, string>;
  statuses: Record<string, string>;
  effectiveStatuses: Record<string, string>;
  linkTypes: Record<string, string>;
  historyActions: Record<string, string>;
  resourceTypes: Record<string, string>;
}

const DICTIONARIES: Record<LicenceLocale, LicenceDictionary> = {
  en: {
    tabLabel: 'Licences & permits',
    sectionValidityTitle: 'Scenario-Time Validity & Legal Authority',
    sectionPrincipalsTitle: 'Holder & Issuing Authority',
    sectionOwnershipVsAuthorityTitle: 'Asset Ownership vs. Active Legal Authority',
    sectionLinkedObjectsTitle: 'Linked Regulated Objects & Supporting Records',
    sectionHistoryTitle: 'Immutable Status & Assignment History',
    scenarioClockLabel: 'Exercise clock',
    clockModeScenario: 'Scenario clock',
    clockModeReal: 'Real-time clock',
    clockPaused: 'Paused',
    exerciseDateLabel: 'Evaluated exercise date',
    timezoneLabel: 'Exercise time zone',
    checkAnotherDateLabel: 'Verify validity on another date',
    statusOnSelectedDate: 'Evaluated status on selected date',
    legalAuthorityActive: 'Active legal authority on exercise date',
    legalAuthorityInactive: 'No active legal authority on exercise date',
    ownershipDistinctTitle: 'Ownership is not legal authority',
    ownershipDistinctBody:
      'Weapon or asset ownership (OWNS) never establishes legal authority to possess, hold, or carry. Authority exists only while an applicable licence has effective status VALID on the exercise date.',
    simulationNotice:
      'Fictional exercise record only. Validity is evaluated strictly against the exercise clock and time zone, never as real legal verification.',
    holderLabel: 'Licence holder',
    issuerLabel: 'Issuing authority',
    notVisibleOrUnassigned: 'Not assigned or restricted from current view',
    categoryLabel: 'Category',
    licenceNumberLabel: 'Licence number',
    validFromLabel: 'Valid from',
    validUntilLabel: 'Valid until',
    openEndedValidity: 'Open-ended (no expiry date)',
    storedStatusLabel: 'Recorded status',
    effectiveStatusLabel: 'Effective exercise status',
    visibilityLabel: 'Visibility',
    descriptionLabel: 'Conditions & notes',
    reassignButton: 'Reassign holder / issuer',
    reassignDialogTitle: 'Reassign Licence Holder or Issuing Authority',
    newHolderLabel: 'New holder (person or organisation)',
    newIssuerLabel: 'New issuing authority (organisation)',
    reassignSelectPrincipalError: 'Select a new holder, a new issuing authority, or both.',
    reasonLabel: 'Justification / reason',
    reasonPlaceholder: 'Document the operational or legal basis for this change…',
    reasonRequiredHint: 'Minimum 3 characters; recorded permanently in audit history.',
    submitReassign: 'Confirm reassignment',
    linkObjectButton: 'Link object / document',
    linkDialogTitle: 'Link Regulated Object or Supporting Document',
    linkTargetLabel: 'Target record in this exercise',
    linkTypeLabel: 'Link semantics',
    linkNoteLabel: 'Scope note (optional)',
    linkOwnershipReminder:
      'Licences authorize or reference objects — they never establish ownership (OWNS).',
    submitLink: 'Create link',
    lifecycleTitle: 'Lifecycle transition',
    actionSuspend: 'Suspend',
    actionRevoke: 'Revoke',
    actionReinstate: 'Reinstate',
    actionArchive: 'Archive',
    confirmTransition: 'Apply transition',
    cancel: 'Cancel',
    working: 'Processing…',
    printButton: 'Print / PDF record',
    printNowButton: 'Print / Save as PDF',
    closePrintPreview: 'Close preview',
    printSimulationBanner: 'CYRIS · EXERCISE RECORD ONLY · NOT A REAL LEGAL DOCUMENT',
    printDocumentTitle: 'Official Exercise Licence & Authority Record',
    printGeneratedAt: 'Printed',
    printFooter:
      'CYRIS fictional exercise registry extract · Access restricted by role & visibility · Ownership and legal authority remain strictly separate.',
    noLinkedObjects: 'No authorized regulated objects or documents linked to this licence.',
    noOwnedWeapons:
      'No authorized weapons with an OWNS relationship found for the current licence holder.',
    noHistory: 'No lifecycle or assignment events recorded yet.',
    weaponColAsset: 'Weapon / Asset',
    weaponColSerial: 'Serial',
    weaponColOwnership: 'Ownership',
    weaponColAuthority: 'Authority under this licence',
    ownershipBadge: 'OWNS (Ownership only)',
    authorityAuthorized: 'Covered & active (VALID)',
    authorityInactive: 'Covered, but licence NOT active',
    authorityNotCovered: 'Owned only — NOT covered by this licence',
    confersAuthorityYes: 'Confers active authority',
    confersAuthorityNo: 'Reference / No active authority',
    historyColTime: 'Timestamp',
    historyColAction: 'Event',
    historyColActor: 'Recorded by',
    historyColDetails: 'Details & justification',
    historySystemActor: 'System',
    loadError: 'Unable to load licence dossier.',
    retry: 'Retry',
    tableColIdentifier: 'Identifier',
    tableColTitle: 'Licence / permit',
    tableColCategory: 'Category',
    tableColNumber: 'Number',
    tableColValidFrom: 'Valid from',
    tableColValidUntil: 'Valid until',
    tableColEffective: 'Exercise validity',
    tableColStatus: 'Status',
    expiringSoonBadge: 'Expiring soon (≤30d)',
    renewButton: 'Renew / extend validity',
    renewDialogTitle: 'Extend Licence Validity',
    renewValidUntilLabel: 'New expiry date *',
    submitRenew: 'Extend validity',
    unlinkObjectButton: 'Unlink',
    confirmUnlink: 'Confirm unlink',
    allCategories: 'All categories',
    allStatuses: 'All statuses',
    categories: {
      DRIVING: 'Driving',
      FIREARMS: 'Firearms',
      PROFESSIONAL: 'Professional',
      BUSINESS: 'Business',
      SECURITY: 'Security',
      OTHER: 'Other',
    },
    statuses: {
      ISSUED: 'Issued',
      SUSPENDED: 'Suspended',
      REVOKED: 'Revoked',
      ARCHIVED: 'Archived',
    },
    effectiveStatuses: {
      VALID: 'Valid',
      NOT_YET_VALID: 'Not yet effective',
      EXPIRED: 'Expired',
      SUSPENDED: 'Suspended',
      REVOKED: 'Revoked',
      ARCHIVED: 'Archived',
    },
    linkTypes: {
      AUTHORIZES: 'Authorizes regulated object',
      LICENSED_FOR: 'Licensed for object',
      SUPPORTED_BY: 'Supported by document/record',
      RELATED_TO: 'Related reference',
    },
    historyActions: {
      'registry.licence.created': 'Licence issued / registered',
      'registry.licence.updated': 'Record updated',
      'registry.licence.suspended': 'Licence suspended',
      'registry.licence.revoked': 'Licence revoked',
      'registry.licence.reinstated': 'Licence reinstated',
      'registry.licence.archived': 'Licence archived',
      'registry.licence.reassigned': 'Holder / issuer reassigned',
      'registry.licence.linked': 'Object linked',
      'registry.licence.object_unlinked': 'Object unlinked',
      'registry.licence.renewed': 'Validity renewed / extended',
    },
    resourceTypes: {
      person: 'Person',
      organisation: 'Organisation',
      weapon: 'Weapon',
      document: 'Document',
      vehicle: 'Vehicle',
      device: 'Device',
      location: 'Location',
    },
  },
  cs: {
    tabLabel: 'Oprávnění a licence',
    sectionValidityTitle: 'Platnost dle času scénáře a právní oprávnění',
    sectionPrincipalsTitle: 'Držitel a vydávající orgán',
    sectionOwnershipVsAuthorityTitle: 'Vlastnictví zbraně vs. platné právní oprávnění',
    sectionLinkedObjectsTitle: 'Propojené regulované objekty a podklady',
    sectionHistoryTitle: 'Neměnná historie stavů a změn',
    scenarioClockLabel: 'Hodiny cvičení',
    clockModeScenario: 'Čas scénáře',
    clockModeReal: 'Reálný čas',
    clockPaused: 'Pozastaveno',
    exerciseDateLabel: 'Vyhodnocované datum cvičení',
    timezoneLabel: 'Časová zóna cvičení',
    checkAnotherDateLabel: 'Ověřit platnost k jinému datu',
    statusOnSelectedDate: 'Stav k vybranému datu',
    legalAuthorityActive: 'Aktivní právní oprávnění k datu cvičení',
    legalAuthorityInactive: 'Bez aktivního právního oprávnění k datu cvičení',
    ownershipDistinctTitle: 'Vlastnictví není právní oprávnění',
    ownershipDistinctBody:
      'Vlastnictví zbraně nebo věci (OWNS) nikdy nezakládá právní oprávnění k držení ani nošení. Oprávnění existuje pouze tehdy, je-li příslušná licence k datu cvičení ve stavu PLATNÁ (VALID).',
    simulationNotice:
      'Pouze fiktivní záznam cvičení. Platnost se vyhodnocuje výhradně podle hodin a časové zóny cvičení; nejde o právní ověření.',
    holderLabel: 'Držitel oprávnění',
    issuerLabel: 'Vydávající orgán',
    notVisibleOrUnassigned: 'Nepřiřazeno nebo mimo rozsah oprávnění',
    categoryLabel: 'Kategorie',
    licenceNumberLabel: 'Číslo oprávnění',
    validFromLabel: 'Platnost od',
    validUntilLabel: 'Platnost do',
    openEndedValidity: 'Bez omezení (neurčito)',
    storedStatusLabel: 'Evidovaný stav',
    effectiveStatusLabel: 'Účinný stav ve scénáři',
    visibilityLabel: 'Viditelnost',
    descriptionLabel: 'Podmínky a poznámky',
    reassignButton: 'Změnit držitele / vydavatele',
    reassignDialogTitle: 'Změna držitele nebo vydávajícího orgánu',
    newHolderLabel: 'Nový držitel (osoba nebo organizace)',
    newIssuerLabel: 'Nový vydávající orgán (organizace)',
    reassignSelectPrincipalError: 'Vyberte nového držitele, nový vydávající orgán, nebo obojí.',
    reasonLabel: 'Odůvodnění změny',
    reasonPlaceholder: 'Uveďte operační nebo právní důvod změny…',
    reasonRequiredHint: 'Minimálně 3 znaky; trvale zapsáno do auditní historie.',
    submitReassign: 'Potvrdit změnu',
    linkObjectButton: 'Propojit objekt / dokument',
    linkDialogTitle: 'Propojit regulovaný objekt nebo dokument',
    linkTargetLabel: 'Cílový záznam v tomto cvičení',
    linkTypeLabel: 'Typ vazby',
    linkNoteLabel: 'Poznámka k rozsahu (volitelná)',
    linkOwnershipReminder:
      'Licence vymezuje oprávnění či vazbu — nikdy nezakládá vlastnictví (OWNS).',
    submitLink: 'Vytvořit vazbu',
    lifecycleTitle: 'Změna životního cyklu',
    actionSuspend: 'Pozastavit',
    actionRevoke: 'Odejmout / zrušit',
    actionReinstate: 'Obnovit platnost',
    actionArchive: 'Archivovat',
    confirmTransition: 'Provést změnu',
    cancel: 'Zrušit',
    working: 'Zpracovávám…',
    printButton: 'Tisk / PDF záznam',
    printNowButton: 'Tisknout / Uložit jako PDF',
    closePrintPreview: 'Zavřít náhled',
    printSimulationBanner: 'CYRIS · POUZE ZÁZNAM CVIČENÍ · NENÍ SKUTEČNÁ LISTINA',
    printDocumentTitle: 'Výpis z registru oprávnění a licencí (cvičení)',
    printGeneratedAt: 'Vytištěno',
    printFooter:
      'CYRIS fiktivní výpis registru cvičení · Přístup řízen oprávněními · Vlastnictví a právní oprávnění jsou striktně odděleny.',
    noLinkedObjects: 'K této licenci nejsou připojeny žádné dostupné regulované objekty ani dokumenty.',
    noOwnedWeapons: 'U současného držitele nebyly nalezeny dostupné zbraně s vazbou OWNS.',
    noHistory: 'Zatím nebyly zaznamenány žádné změny stavu ani přiřazení.',
    weaponColAsset: 'Zbraň / objekt',
    weaponColSerial: 'Výrobní číslo',
    weaponColOwnership: 'Vlastnictví',
    weaponColAuthority: 'Oprávnění dle této licence',
    ownershipBadge: 'OWNS (pouze vlastnictví)',
    authorityAuthorized: 'Kryto a platné (VALID)',
    authorityInactive: 'Kryto, ale licence NENÍ platná',
    authorityNotCovered: 'Pouze vlastnictví — NENÍ kryto touto licencí',
    confersAuthorityYes: 'Zakládá aktivní oprávnění',
    confersAuthorityNo: 'Reference / bez aktivního oprávnění',
    historyColTime: 'Čas',
    historyColAction: 'Událost',
    historyColActor: 'Zaznamenal',
    historyColDetails: 'Podrobnosti a odůvodnění',
    historySystemActor: 'Systém',
    loadError: 'Nepodařilo se načíst detail oprávnění.',
    retry: 'Zkusit znovu',
    tableColIdentifier: 'Identifikátor',
    tableColTitle: 'Oprávnění / licence',
    tableColCategory: 'Kategorie',
    tableColNumber: 'Číslo',
    tableColValidFrom: 'Platnost od',
    tableColValidUntil: 'Platnost do',
    tableColEffective: 'Platnost ve scénáři',
    tableColStatus: 'Stav',
    expiringSoonBadge: 'Brzy vyprší (≤30 d)',
    renewButton: 'Prodloužit platnost',
    renewDialogTitle: 'Prodloužení platnosti oprávnění',
    renewValidUntilLabel: 'Nové datum platnosti do *',
    submitRenew: 'Prodloužit platnost',
    unlinkObjectButton: 'Odpojit',
    confirmUnlink: 'Potvrdit odpojení',
    allCategories: 'Všechny kategorie',
    allStatuses: 'Všechny stavy',
    categories: {
      DRIVING: 'Řidičské',
      FIREARMS: 'Zbrojní',
      PROFESSIONAL: 'Odborné',
      BUSINESS: 'Podnikatelské',
      SECURITY: 'Bezpečnostní',
      OTHER: 'Ostatní',
    },
    statuses: {
      ISSUED: 'Vydáno',
      SUSPENDED: 'Pozastaveno',
      REVOKED: 'Odňato',
      ARCHIVED: 'Archivováno',
    },
    effectiveStatuses: {
      VALID: 'Platné',
      NOT_YET_VALID: 'Dosud neúčinné',
      EXPIRED: 'Expirované',
      SUSPENDED: 'Pozastavené',
      REVOKED: 'Odňaté',
      ARCHIVED: 'Archivované',
    },
    linkTypes: {
      AUTHORIZES: 'Opravňuje k regulovanému objektu',
      LICENSED_FOR: 'Licence pro objekt',
      SUPPORTED_BY: 'Podloženo dokumentem / záznamem',
      RELATED_TO: 'Související odkaz',
    },
    historyActions: {
      'registry.licence.created': 'Oprávnění vydáno / zapsáno',
      'registry.licence.updated': 'Záznam upraven',
      'registry.licence.suspended': 'Oprávnění pozastaveno',
      'registry.licence.revoked': 'Oprávnění odňato',
      'registry.licence.reinstated': 'Oprávnění obnoveno',
      'registry.licence.archived': 'Oprávnění archivováno',
      'registry.licence.reassigned': 'Změna držitele / vydavatele',
      'registry.licence.linked': 'Propojen objekt',
      'registry.licence.object_unlinked': 'Objekt odpojen',
      'registry.licence.renewed': 'Platnost prodloužena',
    },
    resourceTypes: {
      person: 'Osoba',
      organisation: 'Organizace',
      weapon: 'Zbraň',
      document: 'Dokument',
      vehicle: 'Vozidlo',
      device: 'Zařízení',
      location: 'Místo',
    },
  },
  de: {
    tabLabel: 'Lizenzen & Genehmigungen',
    sectionValidityTitle: 'Szenariozeit-Gültigkeit & Rechtsbefugnis',
    sectionPrincipalsTitle: 'Inhaber & Ausstellende Behörde',
    sectionOwnershipVsAuthorityTitle: 'Eigentum vs. aktive rechtliche Befugnis',
    sectionLinkedObjectsTitle: 'Verknüpfte regulierte Objekte & Nachweise',
    sectionHistoryTitle: 'Unveränderlicher Status- & Zuweisungsverlauf',
    scenarioClockLabel: 'Übungsuhr',
    clockModeScenario: 'Szenariozeit',
    clockModeReal: 'Echtzeit',
    clockPaused: 'Pausiert',
    exerciseDateLabel: 'Bewertetes Übungsdatum',
    timezoneLabel: 'Zeitzone der Übung',
    checkAnotherDateLabel: 'Gültigkeit an einem anderen Datum prüfen',
    statusOnSelectedDate: 'Status am gewählten Datum',
    legalAuthorityActive: 'Aktive rechtliche Befugnis am Übungsdatum',
    legalAuthorityInactive: 'Keine aktive rechtliche Befugnis am Übungsdatum',
    ownershipDistinctTitle: 'Eigentum ist keine rechtliche Befugnis',
    ownershipDistinctBody:
      'Das Eigentum an einer Waffe oder einem Gegenstand (OWNS) begründet niemals die rechtliche Befugnis zum Besitz oder Führen. Eine Befugnis besteht nur bei einer am Übungsdatum GÜLTIGEN Lizenz (VALID).',
    simulationNotice:
      'Nur fiktiver Übungsdatensatz. Die Gültigkeit richtet sich ausschließlich nach der Übungsuhr und Zeitzone; keine echte Rechtsprüfung.',
    holderLabel: 'Lizenzinhaber',
    issuerLabel: 'Ausstellende Stelle',
    notVisibleOrUnassigned: 'Nicht zugewiesen oder nicht sichtbar',
    categoryLabel: 'Kategorie',
    licenceNumberLabel: 'Lizenznummer',
    validFromLabel: 'Gültig ab',
    validUntilLabel: 'Gültig bis',
    openEndedValidity: 'Unbefristet',
    storedStatusLabel: 'Gespeicherter Status',
    effectiveStatusLabel: 'Wirksamer Übungsstatus',
    visibilityLabel: 'Sichtbarkeit',
    descriptionLabel: 'Auflagen & Hinweise',
    reassignButton: 'Inhaber / Aussteller ändern',
    reassignDialogTitle: 'Lizenzinhaber oder Aussteller neu zuweisen',
    newHolderLabel: 'Neuer Inhaber (Person oder Organisation)',
    newIssuerLabel: 'Neue ausstellende Stelle (Organisation)',
    reassignSelectPrincipalError: 'Wählen Sie einen neuen Inhaber, eine neue ausstellende Stelle oder beides aus.',
    reasonLabel: 'Begründung',
    reasonPlaceholder: 'Operative oder rechtliche Begründung dokumentieren…',
    reasonRequiredHint: 'Mindestens 3 Zeichen; dauerhaft im Audit-Verlauf gespeichert.',
    submitReassign: 'Neuzuweisung bestätigen',
    linkObjectButton: 'Objekt / Dokument verknüpfen',
    linkDialogTitle: 'Reguliertes Objekt oder Dokument verknüpfen',
    linkTargetLabel: 'Zieldatensatz in dieser Übung',
    linkTypeLabel: 'Verknüpfungstyp',
    linkNoteLabel: 'Hinweis zum Geltungsbereich (optional)',
    linkOwnershipReminder:
      'Lizenzen autorisieren oder referenzieren Objekte — sie begründen kein Eigentum (OWNS).',
    submitLink: 'Verknüpfung erstellen',
    lifecycleTitle: 'Statusübergang',
    actionSuspend: 'Aussetzen',
    actionRevoke: 'Widerrufen',
    actionReinstate: 'Wiederherstellen',
    actionArchive: 'Archivieren',
    confirmTransition: 'Übergang anwenden',
    cancel: 'Abbrechen',
    working: 'Wird verarbeitet…',
    printButton: 'Drucken / PDF-Auszug',
    printNowButton: 'Drucken / Als PDF speichern',
    closePrintPreview: 'Vorschau schließen',
    printSimulationBanner: 'CYRIS · NUR ÜBUNGSDATENSATZ · KEIN ECHTES RECHTSDOKUMENT',
    printDocumentTitle: 'Amtlicher Übungs-Lizenz- und Befugnisauszug',
    printGeneratedAt: 'Gedruckt',
    printFooter:
      'CYRIS fiktiver Übungsregisterauszug · Zugriff rollenbasiert beschränkt · Eigentum und rechtliche Befugnis bleiben strikt getrennt.',
    noLinkedObjects: 'Keine sichtbaren regulierten Objekte oder Dokumente mit dieser Lizenz verknüpft.',
    noOwnedWeapons:
      'Für den aktuellen Lizenzinhaber wurden keine sichtbaren Waffen mit OWNS-Verknüpfung gefunden.',
    noHistory: 'Noch keine Status- oder Zuweisungsereignisse protokolliert.',
    weaponColAsset: 'Waffe / Objekt',
    weaponColSerial: 'Seriennummer',
    weaponColOwnership: 'Eigentum',
    weaponColAuthority: 'Befugnis laut dieser Lizenz',
    ownershipBadge: 'OWNS (Nur Eigentum)',
    authorityAuthorized: 'Abgedeckt & aktiv (VALID)',
    authorityInactive: 'Abgedeckt, aber Lizenz NICHT aktiv',
    authorityNotCovered: 'Nur Eigentum — NICHT durch diese Lizenz gedeckt',
    confersAuthorityYes: 'Verleiht aktive Befugnis',
    confersAuthorityNo: 'Referenz / Keine aktive Befugnis',
    historyColTime: 'Zeitpunkt',
    historyColAction: 'Ereignis',
    historyColActor: 'Erfasst von',
    historyColDetails: 'Details & Begründung',
    historySystemActor: 'System',
    loadError: 'Lizenzakte konnte nicht geladen werden.',
    retry: 'Erneut versuchen',
    tableColIdentifier: 'Kennung',
    tableColTitle: 'Lizenz / Genehmigung',
    tableColCategory: 'Kategorie',
    tableColNumber: 'Nummer',
    tableColValidFrom: 'Gültig ab',
    tableColValidUntil: 'Gültig bis',
    tableColEffective: 'Übungsgültigkeit',
    tableColStatus: 'Status',
    expiringSoonBadge: 'Läuft bald ab (≤30 T)',
    renewButton: 'Gültigkeit verlängern',
    renewDialogTitle: 'Lizenzgültigkeit verlängern',
    renewValidUntilLabel: 'Neues Ablaufdatum *',
    submitRenew: 'Verlängern',
    unlinkObjectButton: 'Trennen',
    confirmUnlink: 'Trennen bestätigen',
    allCategories: 'Alle Kategorien',
    allStatuses: 'Alle Status',
    categories: {
      DRIVING: 'Fahrerlaubnis',
      FIREARMS: 'Waffenrecht',
      PROFESSIONAL: 'Beruflich',
      BUSINESS: 'Gewerblich',
      SECURITY: 'Sicherheit',
      OTHER: 'Sonstige',
    },
    statuses: {
      ISSUED: 'Erteilt',
      SUSPENDED: 'Ausgesetzt',
      REVOKED: 'Widerrufen',
      ARCHIVED: 'Archiviert',
    },
    effectiveStatuses: {
      VALID: 'Gültig',
      NOT_YET_VALID: 'Noch nicht wirksam',
      EXPIRED: 'Abgelaufen',
      SUSPENDED: 'Ausgesetzt',
      REVOKED: 'Widerrufen',
      ARCHIVED: 'Archiviert',
    },
    linkTypes: {
      AUTHORIZES: 'Autorisiert reguliertes Objekt',
      LICENSED_FOR: 'Lizenziert für Objekt',
      SUPPORTED_BY: 'Gestützt durch Dokument/Datensatz',
      RELATED_TO: 'Verwandter Verweis',
    },
    historyActions: {
      'registry.licence.created': 'Lizenz erteilt / registriert',
      'registry.licence.updated': 'Datensatz aktualisiert',
      'registry.licence.suspended': 'Lizenz ausgesetzt',
      'registry.licence.revoked': 'Lizenz widerrufen',
      'registry.licence.reinstated': 'Lizenz wiederhergestellt',
      'registry.licence.archived': 'Lizenz archiviert',
      'registry.licence.reassigned': 'Inhaber / Aussteller geändert',
      'registry.licence.linked': 'Objekt verknüpft',
      'registry.licence.object_unlinked': 'Objekt getrennt',
      'registry.licence.renewed': 'Gültigkeit verlängert',
    },
    resourceTypes: {
      person: 'Person',
      organisation: 'Organisation',
      weapon: 'Waffe',
      document: 'Dokument',
      vehicle: 'Fahrzeug',
      device: 'Gerät',
      location: 'Ort',
    },
  },
  pl: {
    tabLabel: 'Licencje i zezwolenia',
    sectionValidityTitle: 'Ważność wg czasu scenariusza i uprawnienie prawne',
    sectionPrincipalsTitle: 'Posiadacz i organ wydający',
    sectionOwnershipVsAuthorityTitle: 'Własność broni a aktywne uprawnienie prawne',
    sectionLinkedObjectsTitle: 'Powiązane obiekty regulowane i dokumenty',
    sectionHistoryTitle: 'Niezmienna historia statusów i przypisań',
    scenarioClockLabel: 'Zegar ćwiczenia',
    clockModeScenario: 'Czas scenariusza',
    clockModeReal: 'Czas rzeczywisty',
    clockPaused: 'Wstrzymany',
    exerciseDateLabel: 'Oceniana data ćwiczenia',
    timezoneLabel: 'Strefa czasowa ćwiczenia',
    checkAnotherDateLabel: 'Sprawdź ważność w innym dniu',
    statusOnSelectedDate: 'Status w wybranym dniu',
    legalAuthorityActive: 'Aktywne uprawnienie prawne w dniu ćwiczenia',
    legalAuthorityInactive: 'Brak aktywnego uprawnienia prawnego w dniu ćwiczenia',
    ownershipDistinctTitle: 'Własność nie oznacza uprawnienia prawnego',
    ownershipDistinctBody:
      'Własność broni lub mienia (OWNS) nigdy nie stanowi uprawnienia prawnego do posiadania ani noszenia. Uprawnienie istnieje wyłącznie wtedy, gdy właściwa licencja ma w dniu ćwiczenia status WAŻNA (VALID).',
    simulationNotice:
      'Wyłącznie fikcyjny zapis ćwiczeniowy. Ważność oceniana jest wyłącznie względem zegara i strefy czasowej ćwiczenia; nie jest to rzeczywista weryfikacja prawna.',
    holderLabel: 'Posiadacz licencji',
    issuerLabel: 'Organ wydający',
    notVisibleOrUnassigned: 'Nieprzypisane lub poza zakresem uprawnień',
    categoryLabel: 'Kategoria',
    licenceNumberLabel: 'Numer licencji',
    validFromLabel: 'Ważna od',
    validUntilLabel: 'Ważna do',
    openEndedValidity: 'Bezterminowo',
    storedStatusLabel: 'Zapisany status',
    effectiveStatusLabel: 'Efektywny status w scenariuszu',
    visibilityLabel: 'Widoczność',
    descriptionLabel: 'Warunki i uwagi',
    reassignButton: 'Zmień posiadacza / organ',
    reassignDialogTitle: 'Zmień posiadacza lub organ wydający licencję',
    newHolderLabel: 'Nowy posiadacz (osoba lub organizacja)',
    newIssuerLabel: 'Nowy organ wydający (organizacja)',
    reassignSelectPrincipalError: 'Wybierz nowego posiadacza, nowy organ wydający lub oba.',
    reasonLabel: 'Uzasadnienie',
    reasonPlaceholder: 'Opisz podstawę operacyjną lub prawną zmiany…',
    reasonRequiredHint: 'Minimum 3 znaki; trwale zapisane w historii audytu.',
    submitReassign: 'Potwierdź zmianę',
    linkObjectButton: 'Powiąż obiekt / dokument',
    linkDialogTitle: 'Powiąż obiekt regulowany lub dokument',
    linkTargetLabel: 'Docelowy rekord w tym ćwiczeniu',
    linkTypeLabel: 'Typ powiązania',
    linkNoteLabel: 'Uwaga o zakresie (opcjonalnie)',
    linkOwnershipReminder:
      'Licencje nadają uprawnienia lub wskazują odniesienia — nigdy nie ustanawiają własności (OWNS).',
    submitLink: 'Utwórz powiązanie',
    lifecycleTitle: 'Zmiana statusu',
    actionSuspend: 'Zawieś',
    actionRevoke: 'Cofnij',
    actionReinstate: 'Przywróć',
    actionArchive: 'Archiwizuj',
    confirmTransition: 'Zastosuj zmianę',
    cancel: 'Anuluj',
    working: 'Przetwarzanie…',
    printButton: 'Drukuj / PDF',
    printNowButton: 'Drukuj / Zapisz jako PDF',
    closePrintPreview: 'Zamknij podgląd',
    printSimulationBanner: 'CYRIS · WYŁĄCZNIE ZAPIS ĆWICZENIOWY · NIE JEST DOKUMENTEM PRAWNYM',
    printDocumentTitle: 'Wypis z rejestru licencji i uprawnień (ćwiczenie)',
    printGeneratedAt: 'Wydrukowano',
    printFooter:
      'CYRIS fikcyjny wypis z rejestru ćwiczeniowego · Dostęp ograniczony uprawnieniami · Własność i uprawnienie prawne pozostają rozdzielone.',
    noLinkedObjects: 'Brak dostępnych obiektów regulowanych ani dokumentów powiązanych z tą licencją.',
    noOwnedWeapons: 'Nie znaleziono dostępnej broni z relacją OWNS dla bieżącego posiadacza.',
    noHistory: 'Nie zarejestrowano jeszcze żadnych zmian statusu ani przypisania.',
    weaponColAsset: 'Broń / obiekt',
    weaponColSerial: 'Numer seryjny',
    weaponColOwnership: 'Własność',
    weaponColAuthority: 'Uprawnienie z tej licencji',
    ownershipBadge: 'OWNS (Tylko własność)',
    authorityAuthorized: 'Objęte i aktywne (VALID)',
    authorityInactive: 'Objęte, lecz licencja NIE jest aktywna',
    authorityNotCovered: 'Tylko własność — NIE objęte tą licencją',
    confersAuthorityYes: 'Nadaje aktywne uprawnienie',
    confersAuthorityNo: 'Odniesienie / brak aktywnego uprawnienia',
    historyColTime: 'Znacznik czasu',
    historyColAction: 'Zdarzenie',
    historyColActor: 'Zarejestrował',
    historyColDetails: 'Szczegóły i uzasadnienie',
    historySystemActor: 'System',
    loadError: 'Nie udało się wczytać akt licencji.',
    retry: 'Ponów',
    tableColIdentifier: 'Identyfikator',
    tableColTitle: 'Licencja / zezwolenie',
    tableColCategory: 'Kategoria',
    tableColNumber: 'Numer',
    tableColValidFrom: 'Ważna od',
    tableColValidUntil: 'Ważna do',
    tableColEffective: 'Ważność w scenariuszu',
    tableColStatus: 'Status',
    expiringSoonBadge: 'Wkrótce wygasa (≤30 d)',
    renewButton: 'Przedłuż ważność',
    renewDialogTitle: 'Przedłużenie ważności licencji',
    renewValidUntilLabel: 'Nowa data ważności *',
    submitRenew: 'Przedłuż ważność',
    unlinkObjectButton: 'Odłącz',
    confirmUnlink: 'Potwierdź odłączenie',
    allCategories: 'Wszystkie kategorie',
    allStatuses: 'Wszystkie statusy',
    categories: {
      DRIVING: 'Prawo jazdy',
      FIREARMS: 'Pozwolenie na broń',
      PROFESSIONAL: 'Zawodowe',
      BUSINESS: 'Gospodarcze',
      SECURITY: 'Bezpieczeństwo',
      OTHER: 'Inne',
    },
    statuses: {
      ISSUED: 'Wydana',
      SUSPENDED: 'Zawieszona',
      REVOKED: 'Cofnięta',
      ARCHIVED: 'Zarchiwizowana',
    },
    effectiveStatuses: {
      VALID: 'Ważna',
      NOT_YET_VALID: 'Jeszcze nieobowiązująca',
      EXPIRED: 'Wygasła',
      SUSPENDED: 'Zawieszona',
      REVOKED: 'Cofnięta',
      ARCHIVED: 'Zarchiwizowana',
    },
    linkTypes: {
      AUTHORIZES: 'Uprawnia do obiektu regulowanego',
      LICENSED_FOR: 'Licencja dla obiektu',
      SUPPORTED_BY: 'Poparte dokumentem / wpisem',
      RELATED_TO: 'Powiązane odniesienie',
    },
    historyActions: {
      'registry.licence.created': 'Licencja wydana / zarejestrowana',
      'registry.licence.updated': 'Wpis zaktualizowany',
      'registry.licence.suspended': 'Licencja zawieszona',
      'registry.licence.revoked': 'Licencja cofnięta',
      'registry.licence.reinstated': 'Licencja przywrócona',
      'registry.licence.archived': 'Licencja zarchiwizowana',
      'registry.licence.reassigned': 'Zmiana posiadacza / organu',
      'registry.licence.linked': 'Powiązano obiekt',
      'registry.licence.object_unlinked': 'Obiekt odłączony',
      'registry.licence.renewed': 'Przedłużono ważność',
    },
    resourceTypes: {
      person: 'Osoba',
      organisation: 'Organizacja',
      weapon: 'Broń',
      document: 'Dokument',
      vehicle: 'Pojazd',
      device: 'Urządzenie',
      location: 'Lokalizacja',
    },
  },
};

export function getLicenceDictionary(locale: string | null | undefined): LicenceDictionary {
  return DICTIONARIES[normalizeLicenceLocale(locale)];
}
