'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import {
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  CheckCircle2,
  ClipboardCheck,
  Copy,
  Plus,
  PowerOff,
  Trash2,
} from 'lucide-react';
import {
  evidenceChecklistItems,
  forensicIntakeChecklistV1,
  labIntakeChecklistV1,
  type ChecklistEvidenceScope,
  type ChecklistItemDefinition,
  type ChecklistKind,
  type TeamChecklistExecutionRecord,
  type TeamChecklistTemplateResponse,
} from '@cyris/contracts';
import { AppShell } from '@/components/layout/AppShell';
import { LoadingState } from '@/components/common/StateViews';
import { useAuth } from '@/contexts/AuthContext';
import { usePreferences } from '@/contexts/PreferencesContext';
import { apiClient } from '@/lib/api-client';

type CopyLocale = 'cs' | 'en' | 'de' | 'pl';

interface ChecklistsCopy {
  exconLabel: string;
  title: string;
  subtitle: string;
  backToExcon: string;
  deniedTitle: string;
  deniedBody: string;
  editorHeading: string;
  kindLabel: string;
  kindEvidence: string;
  kindLab: string;
  kindForensic: string;
  unitLabel: string;
  allTeamsOption: string;
  scopeLabel: string;
  scopeAll: string;
  scopePhysical: string;
  scopeDigital: string;
  templateTitleLabel: string;
  templateTitlePlaceholder: string;
  itemsHeading: string;
  loadStarter: string;
  addStep: string;
  itemIdLabel: string;
  itemCsLabel: string;
  itemEnLabel: string;
  itemDeLabel: string;
  itemPlLabel: string;
  moveUp: string;
  moveDown: string;
  removeStep: string;
  publishBtn: string;
  publishingBtn: string;
  historyHeading: string;
  filterAll: string;
  noTemplates: string;
  activeBadge: string;
  inactiveBadge: string;
  cloneToEditor: string;
  deactivateBtn: string;
  colTemplate: string;
  colTarget: string;
  colScope: string;
  colSteps: string;
  colStatus: string;
  colActions: string;
  publishSuccess: string;
  deactivateSuccess: string;
  validationTitle: string;
  validationItem: string;
  executionsHeading: string;
  noExecutions: string;
  colExecRecord: string;
  colExecOperator: string;
  colExecProgress: string;
  colExecExceptions: string;
  viewExecutions: string;
  clearTemplateFilter: string;
  noExceptions: string;
  exceptionCountSuffix: string;
}

const COPY: Record<CopyLocale, ChecklistsCopy> = {
  cs: {
    exconLabel: 'EXCON',
    title: 'Týmové kontrolní seznamy',
    subtitle: 'Verzované postupy sběru důkazů a příjmu vzorků pro jednotlivé týmy i celé cvičení.',
    backToExcon: 'Zpět na EXCON',
    deniedTitle: 'Nedostatečná oprávnění',
    deniedBody: 'Správa týmových kontrolních seznamů vyžaduje oprávnění pro řízení scénáře.',
    editorHeading: 'Publikovat novou verzi kontrolního seznamu',
    kindLabel: 'Typ kontrolního seznamu',
    kindEvidence: 'Sběr a registrace důkazů',
    kindLab: 'Příjem vzorků v laboratoři',
    kindForensic: 'Příjem digitální forenzní analýzy',
    unitLabel: 'Cílový tým / jednotka',
    allTeamsOption: 'Výchozí pro celé cvičení (všechny týmy)',
    scopeLabel: 'Rozsah typu důkazu',
    scopeAll: 'Všechny typy důkazů',
    scopePhysical: 'Fyzické / biologické vzorky',
    scopeDigital: 'Digitální důkazy a zařízení',
    templateTitleLabel: 'Název šablony',
    templateTitlePlaceholder: 'např. BPS postup zajištění místa činu',
    itemsHeading: 'Položky kontrolního seznamu',
    loadStarter: 'Načíst výchozí kroky v1',
    addStep: 'Přidat krok',
    itemIdLabel: 'Kód kroku',
    itemCsLabel: 'Česky (povinné)',
    itemEnLabel: 'Anglicky (povinné)',
    itemDeLabel: 'Německy (volitelné)',
    itemPlLabel: 'Polsky (volitelné)',
    moveUp: 'Posunout nahoru',
    moveDown: 'Posunout dolů',
    removeStep: 'Odebrat krok',
    publishBtn: 'Publikovat aktivní verzi',
    publishingBtn: 'Publikuji...',
    historyHeading: 'Publikované verze a historie',
    filterAll: 'Všechny',
    noTemplates: 'Zatím nebyly publikovány žádné vlastní kontrolní seznamy. Systém používá vestavěnou verzi v1.',
    activeBadge: 'Aktivní',
    inactiveBadge: 'Neaktivní',
    cloneToEditor: 'Načíst do editoru',
    deactivateBtn: 'Deaktivovat',
    colTemplate: 'Šablona / Verze',
    colTarget: 'Tým',
    colScope: 'Rozsah',
    colSteps: 'Kroky',
    colStatus: 'Stav',
    colActions: 'Akce',
    publishSuccess: 'Publikována nová verze:',
    deactivateSuccess: 'Šablona byla deaktivována.',
    validationTitle: 'Zadejte název šablony (minimálně 2 znaky).',
    validationItem: 'Každý krok musí mít platný kód, český název a anglický název.',
    executionsHeading: 'Historie provedených kontrolních seznamů',
    noExecutions: 'Zatím nebyly zaznamenány žádné záznamy provedených kontrolních seznamů.',
    colExecRecord: 'Záznam / Důkaz',
    colExecOperator: 'Provedl / Čas',
    colExecProgress: 'Splnění',
    colExecExceptions: 'Výjimky a poznámky',
    viewExecutions: 'Zobrazit záznamy',
    clearTemplateFilter: 'Zrušit filtr šablony',
    noExceptions: 'Bez výjimek',
    exceptionCountSuffix: 'výjimek',
  },
  en: {
    exconLabel: 'EXCON',
    title: 'Team Checklists',
    subtitle: 'Versioned evidence collection and laboratory sample intake procedures per team or exercise.',
    backToExcon: 'Back to EXCON',
    deniedTitle: 'Insufficient permissions',
    deniedBody: 'Managing team checklists requires exercise scenario management permission.',
    editorHeading: 'Publish New Checklist Version',
    kindLabel: 'Checklist Kind',
    kindEvidence: 'Evidence collection & registration',
    kindLab: 'Laboratory sample intake',
    kindForensic: 'Digital forensics intake',
    unitLabel: 'Target Team / Unit',
    allTeamsOption: 'Exercise default (all teams)',
    scopeLabel: 'Evidence Scope',
    scopeAll: 'All evidence types',
    scopePhysical: 'Physical / biological samples',
    scopeDigital: 'Digital evidence & devices',
    templateTitleLabel: 'Template Title',
    templateTitlePlaceholder: 'e.g. BPS Scene Sealing Protocol',
    itemsHeading: 'Checklist Steps',
    loadStarter: 'Load v1 starter items',
    addStep: 'Add step',
    itemIdLabel: 'Step ID',
    itemCsLabel: 'Czech label (required)',
    itemEnLabel: 'English label (required)',
    itemDeLabel: 'German label (optional)',
    itemPlLabel: 'Polish label (optional)',
    moveUp: 'Move up',
    moveDown: 'Move down',
    removeStep: 'Remove step',
    publishBtn: 'Publish active version',
    publishingBtn: 'Publishing...',
    historyHeading: 'Published Versions & History',
    filterAll: 'All',
    noTemplates: 'No custom checklist templates have been published yet. Built-in v1 procedures are active.',
    activeBadge: 'Active',
    inactiveBadge: 'Inactive',
    cloneToEditor: 'Load into editor',
    deactivateBtn: 'Deactivate',
    colTemplate: 'Template / Version',
    colTarget: 'Team',
    colScope: 'Scope',
    colSteps: 'Steps',
    colStatus: 'Status',
    colActions: 'Actions',
    publishSuccess: 'Published new checklist version:',
    deactivateSuccess: 'Checklist template deactivated.',
    validationTitle: 'Enter a template title (at least 2 characters).',
    validationItem: 'Each step must have a valid ID, Czech label, and English label.',
    executionsHeading: 'Checklist Execution History',
    noExecutions: 'No checklist executions recorded yet for the active filter.',
    colExecRecord: 'Record / Evidence',
    colExecOperator: 'Recorded by / Time',
    colExecProgress: 'Completion',
    colExecExceptions: 'Exceptions & Notes',
    viewExecutions: 'View executions',
    clearTemplateFilter: 'Clear template filter',
    noExceptions: 'No exceptions',
    exceptionCountSuffix: 'exceptions',
  },
  de: {
    exconLabel: 'EXCON',
    title: 'Team-Checklisten',
    subtitle: 'Versionierte Abläufe für Beweissicherung und Probenannahme pro Team oder Übung.',
    backToExcon: 'Zurück zu EXCON',
    deniedTitle: 'Unzureichende Berechtigungen',
    deniedBody: 'Für die Verwaltung von Team-Checklisten ist die Berechtigung zur Szenariosteuerung erforderlich.',
    editorHeading: 'Neue Checklistenversion veröffentlichen',
    kindLabel: 'Checklistentyp',
    kindEvidence: 'Beweisaufnahme & Registrierung',
    kindLab: 'Laborprobenannahme',
    kindForensic: 'Aufnahme digitale Forensik',
    unitLabel: 'Zielteam / Einheit',
    allTeamsOption: 'Übungsstandard (alle Teams)',
    scopeLabel: 'Beweistyp-Bereich',
    scopeAll: 'Alle Beweistypen',
    scopePhysical: 'Physische / biologische Proben',
    scopeDigital: 'Digitale Beweismittel & Geräte',
    templateTitleLabel: 'Vorlagentitel',
    templateTitlePlaceholder: 'z. B. BPS Tatortsicherung',
    itemsHeading: 'Checklistenschritte',
    loadStarter: 'Standardpunkte v1 laden',
    addStep: 'Schritt hinzufügen',
    itemIdLabel: 'Schritt-ID',
    itemCsLabel: 'Tschechisch (Pflichtfeld)',
    itemEnLabel: 'Englisch (Pflichtfeld)',
    itemDeLabel: 'Deutsch (optional)',
    itemPlLabel: 'Polnisch (optional)',
    moveUp: 'Nach oben',
    moveDown: 'Nach unten',
    removeStep: 'Schritt entfernen',
    publishBtn: 'Aktive Version veröffentlichen',
    publishingBtn: 'Veröffentliche...',
    historyHeading: 'Veröffentlichte Versionen & Verlauf',
    filterAll: 'Alle',
    noTemplates: 'Noch keine eigenen Checklisten veröffentlicht. Integrierte v1-Checklisten sind aktiv.',
    activeBadge: 'Aktiv',
    inactiveBadge: 'Inaktiv',
    cloneToEditor: 'In Editor laden',
    deactivateBtn: 'Deaktivieren',
    colTemplate: 'Vorlage / Version',
    colTarget: 'Team',
    colScope: 'Bereich',
    colSteps: 'Schritte',
    colStatus: 'Status',
    colActions: 'Aktionen',
    publishSuccess: 'Neue Version veröffentlicht:',
    deactivateSuccess: 'Checkliste deaktiviert.',
    validationTitle: 'Geben Sie einen Vorlagentitel an (mindestens 2 Zeichen).',
    validationItem: 'Jeder Schritt benötigt eine gültige ID sowie tschechische und englische Beschriftung.',
    executionsHeading: 'Ausführungsverlauf der Checklisten',
    noExecutions: 'Noch keine Checklisten-Ausführungen für diesen Filter erfasst.',
    colExecRecord: 'Eintrag / Beweis',
    colExecOperator: 'Erfasst von / Zeit',
    colExecProgress: 'Abschluss',
    colExecExceptions: 'Ausnahmen & Hinweise',
    viewExecutions: 'Ausführungen anzeigen',
    clearTemplateFilter: 'Vorlagenfilter zurücksetzen',
    noExceptions: 'Keine Ausnahmen',
    exceptionCountSuffix: 'Ausnahmen',
  },
  pl: {
    exconLabel: 'EXCON',
    title: 'Listy kontrolne zespołów',
    subtitle: 'Wersjonowane procedury zabezpieczania dowodów i przyjęcia próbek dla zespołów lub całego ćwiczenia.',
    backToExcon: 'Powrót do EXCON',
    deniedTitle: 'Niewystarczające uprawnienia',
    deniedBody: 'Zarządzanie listami kontrolnymi wymaga uprawnień do zarządzania scenariuszem.',
    editorHeading: 'Opublikuj nową wersję listy kontrolnej',
    kindLabel: 'Typ listy kontrolnej',
    kindEvidence: 'Zabezpieczenie i rejestracja dowodów',
    kindLab: 'Przyjęcie próbek w laboratorium',
    kindForensic: 'Przyjęcie analizy kryminalistycznej',
    unitLabel: 'Zespół docelowy / jednostka',
    allTeamsOption: 'Domyślna dla ćwiczenia (wszystkie zespoły)',
    scopeLabel: 'Zakres typu dowodu',
    scopeAll: 'Wszystkie typy dowodów',
    scopePhysical: 'Próbki fizyczne / biologiczne',
    scopeDigital: 'Dowody cyfrowe i urządzenia',
    templateTitleLabel: 'Nazwa szablonu',
    templateTitlePlaceholder: 'np. Procedura BPS na miejscu zdarzenia',
    itemsHeading: 'Pozycje listy kontrolnej',
    loadStarter: 'Wczytaj domyślne kroki v1',
    addStep: 'Dodaj krok',
    itemIdLabel: 'ID kroku',
    itemCsLabel: 'Czeski (wymagane)',
    itemEnLabel: 'Angielski (wymagane)',
    itemDeLabel: 'Niemiecki (opcjonalnie)',
    itemPlLabel: 'Polski (opcjonalnie)',
    moveUp: 'Przesuń w górę',
    moveDown: 'Przesuń w dół',
    removeStep: 'Usuń krok',
    publishBtn: 'Opublikuj aktywną wersję',
    publishingBtn: 'Publikowanie...',
    historyHeading: 'Opublikowane wersje i historia',
    filterAll: 'Wszystkie',
    noTemplates: 'Nie opublikowano jeszcze własnych list kontrolnych. Obowiązują domyślne procedury v1.',
    activeBadge: 'Aktywna',
    inactiveBadge: 'Nieaktywna',
    cloneToEditor: 'Wczytaj do edytora',
    deactivateBtn: 'Dezaktywuj',
    colTemplate: 'Szablon / Wersja',
    colTarget: 'Zespół',
    colScope: 'Zakres',
    colSteps: 'Kroki',
    colStatus: 'Stan',
    colActions: 'Akcje',
    publishSuccess: 'Opublikowano nową wersję:',
    deactivateSuccess: 'Lista kontrolna została dezaktywowana.',
    validationTitle: 'Podaj nazwę szablonu (minimum 2 znaki).',
    validationItem: 'Każdy krok musi zawierać poprawne ID oraz etykietę czeską i angielską.',
    executionsHeading: 'Historia wykonań list kontrolnych',
    noExecutions: 'Brak zarejestrowanych wykonań list kontrolnych dla wybranego filtra.',
    colExecRecord: 'Rekord / Dowód',
    colExecOperator: 'Wykonał / Czas',
    colExecProgress: 'Realizacja',
    colExecExceptions: 'Wyjątki i uwagi',
    viewExecutions: 'Pokaż wykonania',
    clearTemplateFilter: 'Wyczyść filtr szablonu',
    noExceptions: 'Brak wyjątków',
    exceptionCountSuffix: 'wyjątków',
  },
};

function starterItems(kind: ChecklistKind, scope: ChecklistEvidenceScope): ChecklistItemDefinition[] {
  if (kind === 'LAB_INTAKE') {
    return labIntakeChecklistV1.map((item) => ({ ...item }));
  }
  if (kind === 'FORENSIC_INTAKE') {
    return forensicIntakeChecklistV1.map((item) => ({ ...item }));
  }
  return evidenceChecklistItems(scope === 'DIGITAL' ? 'DIGITAL' : 'PHYSICAL').map((item) => ({
    ...item,
  }));
}

export default function ExconChecklistsPage() {
  const params = useParams();
  const eventId = params.eventId as string;
  const { hasPermission, loading: authLoading, viewAs } = useAuth();
  const { locale, formatDate } = usePreferences();

  const resolvedLocale: CopyLocale =
    locale === 'cs' || locale === 'de' || locale === 'pl' ? locale : 'en';
  const copy = COPY[resolvedLocale];
  const canManage = !viewAs && hasPermission('scenario.manage', eventId);

  const [loading, setLoading] = useState(true);
  const [templates, setTemplates] = useState<TeamChecklistTemplateResponse[]>([]);
  const [executions, setExecutions] = useState<TeamChecklistExecutionRecord[]>([]);
  const [selectedTemplateFilter, setSelectedTemplateFilter] = useState<string>('');
  const [units, setUnits] = useState<Array<{ id: string; name: string }>>([]);
  const [kindFilter, setKindFilter] = useState<'ALL' | ChecklistKind>('ALL');
  const [statusMessage, setStatusMessage] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null);

  // Editor state
  const [checklistKind, setChecklistKind] = useState<ChecklistKind>('EVIDENCE_COLLECTION');
  const [unitId, setUnitId] = useState<string>('');
  const [evidenceScope, setEvidenceScope] = useState<ChecklistEvidenceScope>('ALL');
  const [title, setTitle] = useState('');
  const [items, setItems] = useState<ChecklistItemDefinition[]>(() =>
    starterItems('EVIDENCE_COLLECTION', 'ALL')
  );
  const [submitting, setSubmitting] = useState(false);

  const loadData = useCallback(async () => {
    if (!eventId || !canManage) {
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const [tplRes, unitsRes, execRes] = await Promise.all([
        apiClient.listTeamChecklists(eventId),
        apiClient.getEventUnits(eventId),
        apiClient.listTeamChecklistExecutions(eventId, { limit: 100 }),
      ]);
      if (tplRes.ok && Array.isArray(tplRes.data)) {
        setTemplates(tplRes.data);
      } else {
        setStatusMessage({ kind: 'error', text: tplRes.error || 'Failed to load checklists' });
      }
      if (unitsRes.ok && Array.isArray(unitsRes.data)) {
        setUnits(unitsRes.data.map((u) => ({ id: u.id, name: u.name })));
      }
      if (execRes.ok && Array.isArray(execRes.data)) {
        setExecutions(execRes.data);
      }
    } finally {
      setLoading(false);
    }
  }, [eventId, canManage]);

  useEffect(() => {
    if (!authLoading) {
      void loadData();
    }
  }, [authLoading, loadData]);

  const filteredTemplates = useMemo(
    () =>
      kindFilter === 'ALL'
        ? templates
        : templates.filter((item) => item.checklistKind === kindFilter),
    [templates, kindFilter]
  );

  const filteredExecutions = useMemo(
    () =>
      executions.filter(
        (exec) =>
          (kindFilter === 'ALL' || exec.checklistKind === kindFilter) &&
          (!selectedTemplateFilter || exec.templateId === selectedTemplateFilter)
      ),
    [executions, kindFilter, selectedTemplateFilter]
  );

  const updateItem = (index: number, patch: Partial<ChecklistItemDefinition>) => {
    setItems((prev) =>
      prev.map((item, idx) => (idx === index ? { ...item, ...patch } : item))
    );
  };

  const moveItem = (index: number, delta: -1 | 1) => {
    const nextIdx = index + delta;
    if (nextIdx < 0 || nextIdx >= items.length) return;
    setItems((prev) => {
      const copyArr = [...prev];
      const [removed] = copyArr.splice(index, 1);
      if (removed) copyArr.splice(nextIdx, 0, removed);
      return copyArr;
    });
  };

  const handleLoadStarter = (nextKind = checklistKind, nextScope = evidenceScope) => {
    setItems(starterItems(nextKind, nextScope));
  };

  const handlePublish = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canManage || submitting) return;
    setStatusMessage(null);

    if (title.trim().length < 2) {
      setStatusMessage({ kind: 'error', text: copy.validationTitle });
      return;
    }

    const sanitizedItems = items.map((item) => ({
      id: item.id.trim(),
      cs: item.cs.trim(),
      en: item.en.trim(),
      ...(item.de?.trim() ? { de: item.de.trim() } : {}),
      ...(item.pl?.trim() ? { pl: item.pl.trim() } : {}),
    }));

    const seenIds = new Set<string>();
    for (const item of sanitizedItems) {
      if (!/^[a-z0-9][a-z0-9_-]*$/i.test(item.id) || !item.cs || !item.en || seenIds.has(item.id)) {
        setStatusMessage({ kind: 'error', text: copy.validationItem });
        return;
      }
      seenIds.add(item.id);
    }

    setSubmitting(true);
    try {
      const res = await apiClient.publishTeamChecklist(eventId, {
        unitId: unitId || null,
        checklistKind,
        evidenceScope: checklistKind === 'LAB_INTAKE' ? 'ALL' : evidenceScope,
        title: title.trim(),
        items: sanitizedItems,
      });

      if (res.ok && res.data) {
        setStatusMessage({
          kind: 'ok',
          text: `${copy.publishSuccess} ${res.data.title} (${res.data.versionCode})`,
        });
        await loadData();
      } else {
        setStatusMessage({ kind: 'error', text: res.error || 'Publish failed' });
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleDeactivate = async (templateId: string) => {
    setStatusMessage(null);
    const res = await apiClient.deactivateTeamChecklist(eventId, templateId);
    if (res.ok) {
      setStatusMessage({ kind: 'ok', text: copy.deactivateSuccess });
      await loadData();
    } else {
      setStatusMessage({ kind: 'error', text: res.error || 'Deactivation failed' });
    }
  };

  const handleClone = (tpl: TeamChecklistTemplateResponse) => {
    setChecklistKind(tpl.checklistKind);
    setUnitId(tpl.unitId ?? '');
    setEvidenceScope(tpl.evidenceScope);
    setTitle(tpl.title);
    setItems(tpl.items.map((item) => ({ ...item })));
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  if (authLoading) {
    return (
      <AppShell>
        <LoadingState />
      </AppShell>
    );
  }

  return (
    <AppShell
      breadcrumbs={[
        { label: copy.exconLabel, href: `/events/${eventId}/excon` },
        { label: copy.title },
      ]}
      title={copy.title}
      actions={
        <Link href={`/events/${eventId}/excon`} className="btn btn-secondary">
          <ArrowLeft size={14} aria-hidden="true" />
          {copy.backToExcon}
        </Link>
      }
    >
      {!canManage ? (
        <section
          role="alert"
          style={{
            padding: 16,
            border: '1px solid var(--border-subtle)',
            borderRadius: 6,
            background: 'var(--bg-surface)',
          }}
        >
          <h2 style={{ fontSize: 15, margin: '0 0 6px' }}>{copy.deniedTitle}</h2>
          <p style={{ margin: 0, fontSize: 13, color: 'var(--text-muted)' }}>{copy.deniedBody}</p>
        </section>
      ) : (
        <div style={{ display: 'grid', gap: 16 }}>
          <p style={{ margin: 0, fontSize: 13, color: 'var(--text-muted)' }}>{copy.subtitle}</p>

          {statusMessage && (
            <div
              role={statusMessage.kind === 'error' ? 'alert' : 'status'}
              style={{
                padding: '10px 12px',
                borderRadius: 6,
                border:
                  statusMessage.kind === 'error'
                    ? '1px solid var(--status-danger)'
                    : '1px solid var(--status-success)',
                background: 'var(--bg-surface)',
                color:
                  statusMessage.kind === 'error'
                    ? 'var(--status-danger)'
                    : 'var(--status-success)',
                fontSize: 13,
                display: 'flex',
                alignItems: 'center',
                gap: 8,
              }}
            >
              <CheckCircle2 size={15} aria-hidden="true" />
              <span>{statusMessage.text}</span>
            </div>
          )}

          {/* Editor Panel */}
          <form
            onSubmit={handlePublish}
            style={{
              background: 'var(--bg-surface)',
              border: '1px solid var(--border-subtle)',
              borderRadius: 6,
              padding: 16,
              display: 'grid',
              gap: 14,
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
              <h2 style={{ margin: 0, fontSize: 15, fontWeight: 600, display: 'flex', alignItems: 'center', gap: 8 }}>
                <ClipboardCheck size={16} aria-hidden="true" />
                {copy.editorHeading}
              </h2>
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => handleLoadStarter()}
                disabled={submitting}
              >
                {copy.loadStarter}
              </button>
            </div>

            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))',
                gap: 12,
              }}
            >
              <div>
                <label
                  htmlFor="checklist-kind"
                  style={{ display: 'block', fontSize: 11, fontWeight: 600, color: 'var(--text-muted)', marginBottom: 4 }}
                >
                  {copy.kindLabel}
                </label>
                <select
                  id="checklist-kind"
                  className="select-field"
                  value={checklistKind}
                  disabled={submitting}
                  onChange={(e) => {
                    const nextKind = e.target.value as ChecklistKind;
                    setChecklistKind(nextKind);
                    if (nextKind !== 'EVIDENCE_COLLECTION') setEvidenceScope('ALL');
                  }}
                >
                  <option value="EVIDENCE_COLLECTION">{copy.kindEvidence}</option>
                  <option value="LAB_INTAKE">{copy.kindLab}</option>
                  <option value="FORENSIC_INTAKE">{copy.kindForensic}</option>
                </select>
              </div>

              <div>
                <label
                  htmlFor="checklist-unit"
                  style={{ display: 'block', fontSize: 11, fontWeight: 600, color: 'var(--text-muted)', marginBottom: 4 }}
                >
                  {copy.unitLabel}
                </label>
                <select
                  id="checklist-unit"
                  className="select-field"
                  value={unitId}
                  disabled={submitting}
                  onChange={(e) => setUnitId(e.target.value)}
                >
                  <option value="">{copy.allTeamsOption}</option>
                  {units.map((unit) => (
                    <option key={unit.id} value={unit.id}>
                      {unit.name}
                    </option>
                  ))}
                </select>
              </div>

              {checklistKind === 'EVIDENCE_COLLECTION' && (
                <div>
                  <label
                    htmlFor="checklist-scope"
                    style={{ display: 'block', fontSize: 11, fontWeight: 600, color: 'var(--text-muted)', marginBottom: 4 }}
                  >
                    {copy.scopeLabel}
                  </label>
                  <select
                    id="checklist-scope"
                    className="select-field"
                    value={evidenceScope}
                    disabled={submitting}
                    onChange={(e) => setEvidenceScope(e.target.value as ChecklistEvidenceScope)}
                  >
                    <option value="ALL">{copy.scopeAll}</option>
                    <option value="PHYSICAL">{copy.scopePhysical}</option>
                    <option value="DIGITAL">{copy.scopeDigital}</option>
                  </select>
                </div>
              )}

              <div>
                <label
                  htmlFor="checklist-title"
                  style={{ display: 'block', fontSize: 11, fontWeight: 600, color: 'var(--text-muted)', marginBottom: 4 }}
                >
                  {copy.templateTitleLabel}
                </label>
                <input
                  id="checklist-title"
                  className="input-field"
                  style={{ width: '100%' }}
                  required
                  maxLength={160}
                  disabled={submitting}
                  placeholder={copy.templateTitlePlaceholder}
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                />
              </div>
            </div>

            <div style={{ display: 'grid', gap: 10 }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
                <span style={{ fontSize: 12, fontWeight: 600, color: 'var(--text-primary)' }}>
                  {copy.itemsHeading} ({items.length})
                </span>
                <button
                  type="button"
                  className="btn btn-secondary"
                  disabled={submitting || items.length >= 25}
                  onClick={() =>
                    setItems((prev) => [
                      ...prev,
                      { id: `step-${prev.length + 1}`, cs: '', en: '', de: '', pl: '' },
                    ])
                  }
                >
                  <Plus size={14} aria-hidden="true" />
                  {copy.addStep}
                </button>
              </div>

              {items.map((item, idx) => (
                <div
                  key={`${idx}-${item.id}`}
                  style={{
                    border: '1px solid var(--border-subtle)',
                    borderRadius: 6,
                    padding: 10,
                    display: 'grid',
                    gap: 8,
                    background: 'var(--bg-canvas)',
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                    <span style={{ fontSize: 11, fontWeight: 700, color: 'var(--text-muted)', minWidth: 24 }}>
                      #{idx + 1}
                    </span>
                    <input
                      aria-label={`${copy.itemIdLabel} #${idx + 1}`}
                      className="input-field"
                      style={{ width: 170, fontFamily: 'var(--font-mono)', fontSize: 12 }}
                      placeholder={copy.itemIdLabel}
                      maxLength={64}
                      required
                      disabled={submitting}
                      value={item.id}
                      onChange={(e) => updateItem(idx, { id: e.target.value })}
                    />
                    <div style={{ marginLeft: 'auto', display: 'flex', gap: 4 }}>
                      <button
                        type="button"
                        className="btn btn-secondary"
                        aria-label={copy.moveUp}
                        disabled={submitting || idx === 0}
                        onClick={() => moveItem(idx, -1)}
                      >
                        <ArrowUp size={13} aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        className="btn btn-secondary"
                        aria-label={copy.moveDown}
                        disabled={submitting || idx === items.length - 1}
                        onClick={() => moveItem(idx, 1)}
                      >
                        <ArrowDown size={13} aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        className="btn btn-secondary"
                        aria-label={copy.removeStep}
                        disabled={submitting || items.length <= 1}
                        onClick={() => setItems((prev) => prev.filter((_, i) => i !== idx))}
                      >
                        <Trash2 size={13} aria-hidden="true" />
                      </button>
                    </div>
                  </div>

                  <div
                    style={{
                      display: 'grid',
                      gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))',
                      gap: 8,
                    }}
                  >
                    <input
                      aria-label={`${copy.itemCsLabel} #${idx + 1}`}
                      className="input-field"
                      placeholder={copy.itemCsLabel}
                      maxLength={240}
                      required
                      disabled={submitting}
                      value={item.cs}
                      onChange={(e) => updateItem(idx, { cs: e.target.value })}
                    />
                    <input
                      aria-label={`${copy.itemEnLabel} #${idx + 1}`}
                      className="input-field"
                      placeholder={copy.itemEnLabel}
                      maxLength={240}
                      required
                      disabled={submitting}
                      value={item.en}
                      onChange={(e) => updateItem(idx, { en: e.target.value })}
                    />
                    <input
                      aria-label={`${copy.itemDeLabel} #${idx + 1}`}
                      className="input-field"
                      placeholder={copy.itemDeLabel}
                      maxLength={240}
                      disabled={submitting}
                      value={item.de ?? ''}
                      onChange={(e) => updateItem(idx, { de: e.target.value })}
                    />
                    <input
                      aria-label={`${copy.itemPlLabel} #${idx + 1}`}
                      className="input-field"
                      placeholder={copy.itemPlLabel}
                      maxLength={240}
                      disabled={submitting}
                      value={item.pl ?? ''}
                      onChange={(e) => updateItem(idx, { pl: e.target.value })}
                    />
                  </div>
                </div>
              ))}
            </div>

            <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
              <button type="submit" className="btn btn-primary" disabled={submitting}>
                {submitting ? copy.publishingBtn : copy.publishBtn}
              </button>
            </div>
          </form>

          {/* Version History */}
          <section
            style={{
              background: 'var(--bg-surface)',
              border: '1px solid var(--border-subtle)',
              borderRadius: 6,
              padding: 16,
              display: 'grid',
              gap: 12,
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
              <h2 style={{ margin: 0, fontSize: 15, fontWeight: 600 }}>{copy.historyHeading}</h2>
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                {(['ALL', 'EVIDENCE_COLLECTION', 'LAB_INTAKE', 'FORENSIC_INTAKE'] as const).map((val) => (
                  <button
                    key={val}
                    type="button"
                    className={kindFilter === val ? 'btn btn-primary' : 'btn btn-secondary'}
                    onClick={() => setKindFilter(val)}
                  >
                    {val === 'ALL'
                      ? copy.filterAll
                      : val === 'EVIDENCE_COLLECTION'
                        ? copy.kindEvidence
                        : val === 'LAB_INTAKE'
                          ? copy.kindLab
                          : copy.kindForensic}
                  </button>
                ))}
              </div>
            </div>

            {loading ? (
              <LoadingState />
            ) : filteredTemplates.length === 0 ? (
              <p style={{ margin: 0, fontSize: 13, color: 'var(--text-muted)' }}>{copy.noTemplates}</p>
            ) : (
              <div style={{ overflowX: 'auto' }}>
                <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
                  <thead>
                    <tr style={{ textAlign: 'left', borderBottom: '1px solid var(--border-subtle)', color: 'var(--text-muted)', fontSize: 11 }}>
                      <th style={{ padding: '8px 6px' }}>{copy.colTemplate}</th>
                      <th style={{ padding: '8px 6px' }}>{copy.colTarget}</th>
                      <th style={{ padding: '8px 6px' }}>{copy.colScope}</th>
                      <th style={{ padding: '8px 6px' }}>{copy.colSteps}</th>
                      <th style={{ padding: '8px 6px' }}>{copy.colStatus}</th>
                      <th style={{ padding: '8px 6px', textAlign: 'right' }}>{copy.colActions}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredTemplates.map((tpl) => (
                      <tr key={tpl.id} style={{ borderBottom: '1px solid var(--border-subtle)' }}>
                        <td style={{ padding: '10px 6px' }}>
                          <div style={{ fontWeight: 600 }}>{tpl.title}</div>
                          <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                            {tpl.versionCode} · {tpl.checklistKind === 'LAB_INTAKE' ? copy.kindLab : tpl.checklistKind === 'FORENSIC_INTAKE' ? copy.kindForensic : copy.kindEvidence}
                          </div>
                        </td>
                        <td style={{ padding: '10px 6px' }}>
                          {tpl.unitName || copy.allTeamsOption}
                        </td>
                        <td style={{ padding: '10px 6px' }}>
                          {tpl.evidenceScope === 'PHYSICAL'
                            ? copy.scopePhysical
                            : tpl.evidenceScope === 'DIGITAL'
                              ? copy.scopeDigital
                              : copy.scopeAll}
                        </td>
                        <td style={{ padding: '10px 6px' }}>
                          <span>{tpl.items.length}</span>
                          <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                            {tpl.createdByName ? `${tpl.createdByName} · ` : ''}
                            {formatDate(tpl.createdAt)} · {tpl.executionCount ?? 0}×
                          </div>
                        </td>
                        <td style={{ padding: '10px 6px' }}>
                          <span
                            style={{
                              display: 'inline-block',
                              padding: '2px 8px',
                              borderRadius: 4,
                              fontSize: 11,
                              fontWeight: 600,
                              background: tpl.isActive ? 'var(--accent-subtle)' : 'var(--bg-canvas)',
                              color: tpl.isActive ? 'var(--accent-primary)' : 'var(--text-muted)',
                              border: '1px solid var(--border-subtle)',
                            }}
                          >
                            {tpl.isActive ? copy.activeBadge : copy.inactiveBadge}
                          </span>
                        </td>
                        <td style={{ padding: '10px 6px', textAlign: 'right' }}>
                          <div style={{ display: 'inline-flex', gap: 6 }}>
                            {(tpl.executionCount ?? 0) > 0 && (
                              <button
                                type="button"
                                className="btn btn-secondary"
                                onClick={() => setSelectedTemplateFilter(tpl.id)}
                              >
                                {copy.viewExecutions} ({tpl.executionCount})
                              </button>
                            )}
                            <button
                              type="button"
                              className="btn btn-secondary"
                              onClick={() => handleClone(tpl)}
                            >
                              <Copy size={13} aria-hidden="true" />
                              {copy.cloneToEditor}
                            </button>
                            {tpl.isActive && (
                              <button
                                type="button"
                                className="btn btn-secondary"
                                onClick={() => void handleDeactivate(tpl.id)}
                              >
                                <PowerOff size={13} aria-hidden="true" />
                                {copy.deactivateBtn}
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          {/* Execution History */}
          <section
            style={{
              background: 'var(--bg-surface)',
              border: '1px solid var(--border-subtle)',
              borderRadius: 6,
              padding: 16,
              display: 'grid',
              gap: 12,
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
              <h2 style={{ margin: 0, fontSize: 15, fontWeight: 600 }}>{copy.executionsHeading}</h2>
              {selectedTemplateFilter && (
                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={() => setSelectedTemplateFilter('')}
                >
                  {copy.clearTemplateFilter}
                </button>
              )}
            </div>

            {loading ? (
              <LoadingState />
            ) : filteredExecutions.length === 0 ? (
              <p style={{ margin: 0, fontSize: 13, color: 'var(--text-muted)' }}>{copy.noExecutions}</p>
            ) : (
              <div style={{ overflowX: 'auto' }}>
                <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
                  <thead>
                    <tr style={{ textAlign: 'left', borderBottom: '1px solid var(--border-subtle)', color: 'var(--text-muted)', fontSize: 11 }}>
                      <th style={{ padding: '8px 6px' }}>{copy.colExecRecord}</th>
                      <th style={{ padding: '8px 6px' }}>{copy.colTemplate}</th>
                      <th style={{ padding: '8px 6px' }}>{copy.colExecOperator}</th>
                      <th style={{ padding: '8px 6px' }}>{copy.colExecProgress}</th>
                      <th style={{ padding: '8px 6px' }}>{copy.colExecExceptions}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredExecutions.map((exec) => {
                      const targetHref =
                        exec.checklistKind === 'LAB_INTAKE' && exec.analysisId
                          ? `/events/${eventId}/lab/${exec.analysisId}`
                          : exec.checklistKind === 'FORENSIC_INTAKE' && exec.analysisId
                            ? `/events/${eventId}/forensics/${exec.analysisId}`
                            : exec.resourceId
                              ? `/events/${eventId}/evidence/${exec.resourceId}`
                              : null;
                      const kindText =
                        exec.checklistKind === 'LAB_INTAKE'
                          ? copy.kindLab
                          : exec.checklistKind === 'FORENSIC_INTAKE'
                            ? copy.kindForensic
                            : copy.kindEvidence;
                      const linkText =
                        exec.checklistKind === 'LAB_INTAKE' && exec.analysisNumber
                          ? `${exec.analysisNumber} (${exec.resourceNumber || 'Sample'})`
                          : exec.checklistKind === 'FORENSIC_INTAKE' && exec.analysisNumber
                            ? `${exec.analysisNumber}${exec.resourceTitle ? ` · ${exec.resourceTitle}` : ''}`
                            : `${exec.resourceNumber || 'Evidence'} · ${exec.resourceTitle || ''}`;
                      return (
                        <tr key={exec.auditEventId} style={{ borderBottom: '1px solid var(--border-subtle)' }}>
                          <td style={{ padding: '10px 6px' }}>
                            {targetHref ? (
                              <Link href={targetHref} style={{ fontWeight: 600, color: 'var(--accent-primary)' }}>
                                {linkText}
                              </Link>
                            ) : (
                              <span style={{ fontWeight: 600 }}>{exec.resourceNumber || '—'}</span>
                            )}
                            <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                              {kindText}
                            </div>
                          </td>
                          <td style={{ padding: '10px 6px' }}>
                            <div style={{ fontWeight: 600 }}>{exec.templateTitle || exec.versionCode}</div>
                            <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>{exec.versionCode}</div>
                          </td>
                          <td style={{ padding: '10px 6px' }}>
                            <div>{exec.actorName || '—'}</div>
                            <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>{formatDate(exec.recordedAt)}</div>
                          </td>
                          <td style={{ padding: '10px 6px' }}>
                            <span style={{ fontWeight: 600 }}>
                              {exec.doneCount}/{exec.totalCount}
                            </span>
                          </td>
                          <td style={{ padding: '10px 6px' }}>
                            {exec.exceptions.length === 0 ? (
                              <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>{copy.noExceptions}</span>
                            ) : (
                              <details>
                                <summary style={{ cursor: 'pointer', fontSize: 12, fontWeight: 600 }}>
                                  {exec.exceptions.length} {copy.exceptionCountSuffix}
                                </summary>
                                <ul style={{ margin: '6px 0 0', paddingLeft: 18, fontSize: 12 }}>
                                  {exec.exceptions.map((ex) => (
                                    <li key={ex.id}>
                                      <strong>{ex[resolvedLocale] ?? ex.en}</strong> ({ex.state})
                                      {ex.note ? ` — ${ex.note}` : ''}
                                    </li>
                                  ))}
                                </ul>
                              </details>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </div>
      )}
    </AppShell>
  );
}
