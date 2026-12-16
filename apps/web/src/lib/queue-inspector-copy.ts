export type QueueLocale = 'cs' | 'en' | 'de' | 'pl';

export interface QueueInspectorCopy {
  inspect: string;
  closePreview: string;
  openFullRecord: string;
  openRelationships: string;
  openIndicators: string;
  requestLab: string;
  requestForensics: string;
  keyboardHint: string;
  previewTitle: string;
  purpose: string;
  methodology: string;
  findings: string;
  summary: string;
  description: string;
  pendingCustody: string;
  holder: string;
  type: string;
  unit: string;
  analyst: string;
  requestedAt: string;
  updatedAt: string;
  validUntil: string;
  effectiveStatus: string;
  expiringSoon: string;
  category: string;
  provenance: string;
  noDescription: string;
  caseLabel: string;
  priority: string;
  status: string;
  assignee: string;
  requester: string;
  evidenceLabel: string;
  identifier: string;
  createdAt: string;
  checklist: string;
  team: string;
  subType: string;
  severity: string;
}

const COPY: Record<QueueLocale, QueueInspectorCopy> = {
  en: {
    inspect: 'Inspect',
    closePreview: 'Close preview',
    openFullRecord: 'Open full record',
    openRelationships: 'Relationships',
    openIndicators: 'Indicators',
    requestLab: 'Request lab',
    requestForensics: 'Request forensics',
    keyboardHint: 'ArrowUp / ArrowDown moves queue selection',
    previewTitle: 'Record preview',
    purpose: 'Purpose',
    methodology: 'Methodology',
    findings: 'Findings',
    summary: 'Summary',
    description: 'Description',
    pendingCustody: 'Pending custody',
    holder: 'Current holder',
    type: 'Type',
    unit: 'Unit',
    analyst: 'Analyst',
    requestedAt: 'Requested',
    updatedAt: 'Updated',
    validUntil: 'Valid until',
    effectiveStatus: 'Effective status',
    expiringSoon: 'Expiring soon',
    category: 'Category',
    provenance: 'Provenance',
    noDescription: 'No additional summary recorded.',
    caseLabel: 'Case',
    priority: 'Priority',
    status: 'Status',
    assignee: 'Assignee',
    requester: 'Requester',
    evidenceLabel: 'Evidence',
    identifier: 'Identifier',
    createdAt: 'Created',
    checklist: 'Checklist',
    team: 'Team',
    subType: 'Sub-type',
    severity: 'Severity',
  },
  cs: {
    inspect: 'Náhled',
    closePreview: 'Zavřít náhled',
    openFullRecord: 'Otevřít celý záznam',
    openRelationships: 'Vazby',
    openIndicators: 'Indikátory',
    requestLab: 'Požádat laboratoř',
    requestForensics: 'Požádat forenzní',
    keyboardHint: 'Šipky nahoru a dolů přepínají výběr ve frontě',
    previewTitle: 'Náhled záznamu',
    purpose: 'Účel',
    methodology: 'Metodika',
    findings: 'Zjištění',
    summary: 'Shrnutí',
    description: 'Popis',
    pendingCustody: 'Čekající předání',
    holder: 'Aktuální držitel',
    type: 'Typ',
    unit: 'Jednotka',
    analyst: 'Analytik',
    requestedAt: 'Požádáno',
    updatedAt: 'Aktualizováno',
    validUntil: 'Platnost do',
    effectiveStatus: 'Aktivní stav',
    expiringSoon: 'Brzy vyprší',
    category: 'Kategorie',
    provenance: 'Původ',
    noDescription: 'Bez doplňujícího popisu.',
    caseLabel: 'Případ',
    priority: 'Priorita',
    status: 'Stav',
    assignee: 'Řešitel',
    requester: 'Žadatel',
    evidenceLabel: 'Stopa',
    identifier: 'Identifikátor',
    createdAt: 'Vytvořeno',
    checklist: 'Kontrolní seznam',
    team: 'Tým',
    subType: 'Podtyp',
    severity: 'Závažnost',
  },
  de: {
    inspect: 'Vorschau',
    closePreview: 'Vorschau schließen',
    openFullRecord: 'Vollständigen Eintrag öffnen',
    openRelationships: 'Beziehungen',
    openIndicators: 'Indikatoren',
    requestLab: 'Labor anfordern',
    requestForensics: 'Forensik anfordern',
    keyboardHint: 'Pfeil hoch/runter wechselt die Auswahl in der Liste',
    previewTitle: 'Eintragsvorschau',
    purpose: 'Zweck',
    methodology: 'Methodik',
    findings: 'Befunde',
    summary: 'Zusammenfassung',
    description: 'Beschreibung',
    pendingCustody: 'Ausstehende Übergabe',
    holder: 'Aktueller Halter',
    type: 'Typ',
    unit: 'Einheit',
    analyst: 'Analyst',
    requestedAt: 'Angefordert',
    updatedAt: 'Aktualisiert',
    validUntil: 'Gültig bis',
    effectiveStatus: 'Effektiver Status',
    expiringSoon: 'Läuft bald ab',
    category: 'Kategorie',
    provenance: 'Herkunft',
    noDescription: 'Keine zusätzliche Beschreibung vorhanden.',
    caseLabel: 'Fall',
    priority: 'Priorität',
    status: 'Status',
    assignee: 'Zuständig',
    requester: 'Antragsteller',
    evidenceLabel: 'Asservat',
    identifier: 'Kennung',
    createdAt: 'Erstellt',
    checklist: 'Checkliste',
    team: 'Team',
    subType: 'Untertyp',
    severity: 'Schweregrad',
  },
  pl: {
    inspect: 'Podgląd',
    closePreview: 'Zamknij podgląd',
    openFullRecord: 'Otwórz pełny rekord',
    openRelationships: 'Powiązania',
    openIndicators: 'Wskaźniki',
    requestLab: 'Zleć laboratorium',
    requestForensics: 'Zleć informatykę śledczą',
    keyboardHint: 'Strzałka w górę/dół zmienia wybór w kolejce',
    previewTitle: 'Podgląd rekordu',
    purpose: 'Cel',
    methodology: 'Metodyka',
    findings: 'Ustalenia',
    summary: 'Podsumowanie',
    description: 'Opis',
    pendingCustody: 'Oczekujące przekazanie',
    holder: 'Aktualny posiadacz',
    type: 'Typ',
    unit: 'Jednostka',
    analyst: 'Analityk',
    requestedAt: 'Zlecono',
    updatedAt: 'Zaktualizowano',
    validUntil: 'Ważne do',
    effectiveStatus: 'Stan faktyczny',
    expiringSoon: 'Wkrótce wygasa',
    category: 'Kategoria',
    provenance: 'Pochodzenie',
    noDescription: 'Brak dodatkowego opisu.',
    caseLabel: 'Sprawa',
    priority: 'Priorytet',
    status: 'Stan',
    assignee: 'Osoba odpowiedzialna',
    requester: 'Wnioskodawca',
    evidenceLabel: 'Dowód',
    identifier: 'Identyfikator',
    createdAt: 'Utworzono',
    checklist: 'Lista kontrolna',
    team: 'Zespół',
    subType: 'Podtyp',
    severity: 'Krytyczność',
  },
};

export function getQueueInspectorCopy(locale?: string | null): QueueInspectorCopy {
  if (locale === 'cs' || locale === 'de' || locale === 'pl' || locale === 'en') {
    return COPY[locale];
  }
  return COPY.en;
}
