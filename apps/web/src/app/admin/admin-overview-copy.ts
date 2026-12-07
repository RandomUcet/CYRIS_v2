import type { AIProviderResponse, EventStatus, HealthResponse, LegalCorpusAdminStatus, ReadinessResponse } from '@cyris/contracts';

export type OperationFilter = 'ALL' | EventStatus;
export const OPERATION_FILTERS = ['ALL', 'ACTIVE', 'PREPARATION', 'DRAFT', 'CLOSED', 'ARCHIVED'] as const satisfies readonly OperationFilter[];

export type AdminLocale = 'cs' | 'en' | 'de' | 'pl';
export type DepKey = 'postgres' | 'redis' | 'typesense' | 'storage' | 'mail';

export const DEPENDENCY_KEYS: readonly DepKey[] = ['postgres', 'redis', 'typesense', 'storage', 'mail'] as const;

export function resolveAdminLocale(locale: string | undefined): AdminLocale {
  if (locale === 'cs' || locale === 'en' || locale === 'de' || locale === 'pl') return locale;
  return 'en';
}

export function formatUptime(seconds: number | undefined): string {
  if (typeof seconds !== 'number' || !Number.isFinite(seconds) || seconds < 0) return '—';
  const totalMin = Math.floor(seconds / 60);
  const days = Math.floor(totalMin / 1440);
  const hours = Math.floor((totalMin % 1440) / 60);
  const mins = totalMin % 60;
  if (days > 0) return `${days}d ${hours}h`;
  if (hours > 0) return `${hours}h ${mins}m`;
  return `${mins}m`;
}

export type TelemetryAlert = {
  id: string;
  severity: 'danger' | 'warning';
  message: string;
  href: string;
  actionLabel: string;
};

type AdminCopy = {
  infraSectionAria: string;
  infraSeparationNote: string;
  lastCheckLabel: string;
  notCheckedYet: string;
  infraCardTitle: string;
  infraOpenDiag: string;
  apiLabel: string;
  uptimeLabel: string;
  statusOnline: string;
  statusDegraded: string;
  statusDown: string;
  statusUnverified: string;
  optionalTag: string;
  aiCardTitle: string;
  aiOpenIntegrations: string;
  aiNotConfigured: string;
  aiDisabled: string;
  aiUnavailable: string;
  aiOperational: string;
  aiDegraded: string;
  aiError: string;
  corpusCardTitle: string;
  corpusOpenSettings: string;
  corpusUnavailable: string;
  corpusNoSnapshot: string;
  corpusActsUnit: string;
  corpusProvisionsUnit: string;
  corpusSyncActive: string;
  corpusSyncPaused: string;
  corpusSyncError: string;
  corpusIndexReady: string;
  corpusIndexFallback: string;
  corpusJobRunning: string;
  alertsAria: string;
  alertCriticalDep: string;
  alertHealthUnverified: string;
  alertOptionalMail: string;
  alertAiIssue: string;
  alertCorpusIssue: string;
  filterOperationsPlaceholder: string;
  filterOperationsAria: string;
  searchOperationsAria: string;
  clearOperationsFilters: string;
  filterAll: string;
  filterActive: string;
  filterPreparation: string;
  filterDraft: string;
  filterClosed: string;
  filterArchived: string;
  noMatchingOperations: string;
  operationsUnavailable: string;
  retryOperations: string;
  dataPrepAction: string;
  depNames: Record<DepKey, string>;
};

const COPY: Record<AdminLocale, AdminCopy> = {
  cs: {
    infraSectionAria: 'Technický stav platformy a podpůrných služeb',
    infraSeparationNote: 'Skutečný technický stav infrastruktury — odděleno od stavu cvičení a DEFCON.',
    lastCheckLabel: 'Ověřeno',
    notCheckedYet: 'Neověřeno',
    infraCardTitle: 'Infrastruktura a služby',
    infraOpenDiag: 'Diagnostika',
    apiLabel: 'API',
    uptimeLabel: 'Uptime',
    statusOnline: 'Dostupné',
    statusDegraded: 'Omezeno',
    statusDown: 'Nedostupné',
    statusUnverified: 'Neověřeno',
    optionalTag: 'volit.',
    aiCardTitle: 'AI a integrace',
    aiOpenIntegrations: 'Správa integrací',
    aiNotConfigured: 'Žádný AI poskytovatel není nakonfigurován',
    aiDisabled: 'Vypnuto',
    aiUnavailable: 'Stav integrací se nepodařilo ověřit',
    aiOperational: 'Funkční',
    aiDegraded: 'Omezeno',
    aiError: 'Chyba',
    corpusCardTitle: 'Právní korpus a synchronizace',
    corpusOpenSettings: 'Řízení korpusu',
    corpusUnavailable: 'Stav korpusu se nepodařilo ověřit',
    corpusNoSnapshot: 'Zatím bez aktivního snímku',
    corpusActsUnit: 'předpisů',
    corpusProvisionsUnit: 'ustanovení',
    corpusSyncActive: 'Synchronizace aktivní',
    corpusSyncPaused: 'Pozastaveno',
    corpusSyncError: 'Chyba synchronizace',
    corpusIndexReady: 'Index Typesense připraven',
    corpusIndexFallback: 'Záložní vyhledávání PostgreSQL',
    corpusJobRunning: 'Běží import',
    alertsAria: 'Provozní výstrahy platformy',
    alertCriticalDep: 'Kritická závislost infrastruktury neodpovídá',
    alertHealthUnverified: 'Stav infrastruktury se nepodařilo ověřit.',
    alertOptionalMail: 'Volitelná služba SMTP / e-mail je nedostupná.',
    alertAiIssue: 'AI integrace hlásí omezení nebo chybu',
    alertCorpusIssue: 'Synchronizace nebo index právního korpusu vyžaduje kontrolu.',
    filterOperationsPlaceholder: 'Filtrovat operace…',
    filterOperationsAria: 'Filtrovat operace',
    searchOperationsAria: 'Hledat operace',
    clearOperationsFilters: 'Zrušit filtry',
    filterAll: 'Vše',
    filterActive: 'Aktivní',
    filterPreparation: 'Příprava',
    filterDraft: 'Koncept',
    filterClosed: 'Ukončené',
    filterArchived: 'Archiv',
    noMatchingOperations: 'Žádná operace neodpovídá filtru.',
    operationsUnavailable: 'Operace se nepodařilo načíst.',
    retryOperations: 'Načíst operace znovu',
    dataPrepAction: 'Příprava dat',
    depNames: { postgres: 'PostgreSQL', redis: 'Redis', typesense: 'Typesense', storage: 'S3 úložiště', mail: 'SMTP' },
  },
  en: {
    infraSectionAria: 'Platform infrastructure and background services',
    infraSeparationNote: 'Live technical infrastructure state — separate from exercise status and DEFCON.',
    lastCheckLabel: 'Checked',
    notCheckedYet: 'Unverified',
    infraCardTitle: 'Infrastructure & services',
    infraOpenDiag: 'Diagnostics',
    apiLabel: 'API',
    uptimeLabel: 'Uptime',
    statusOnline: 'Online',
    statusDegraded: 'Degraded',
    statusDown: 'Down',
    statusUnverified: 'Unverified',
    optionalTag: 'opt.',
    aiCardTitle: 'AI & integrations',
    aiOpenIntegrations: 'Manage integrations',
    aiNotConfigured: 'No AI provider configured',
    aiDisabled: 'Disabled',
    aiUnavailable: 'Could not verify integrations',
    aiOperational: 'Operational',
    aiDegraded: 'Degraded',
    aiError: 'Error',
    corpusCardTitle: 'Legal corpus & sync',
    corpusOpenSettings: 'Corpus controls',
    corpusUnavailable: 'Could not verify corpus status',
    corpusNoSnapshot: 'No active snapshot yet',
    corpusActsUnit: 'acts',
    corpusProvisionsUnit: 'provisions',
    corpusSyncActive: 'Sync active',
    corpusSyncPaused: 'Paused',
    corpusSyncError: 'Sync error',
    corpusIndexReady: 'Typesense index ready',
    corpusIndexFallback: 'PostgreSQL fallback active',
    corpusJobRunning: 'Import running',
    alertsAria: 'Platform operational alerts',
    alertCriticalDep: 'Critical infrastructure dependency down',
    alertHealthUnverified: 'Infrastructure readiness could not be verified.',
    alertOptionalMail: 'Optional SMTP / mail service is unavailable.',
    alertAiIssue: 'AI integration reports degraded or error status',
    alertCorpusIssue: 'Legal corpus synchronization or search index needs attention.',
    filterOperationsPlaceholder: 'Filter operations…',
    filterOperationsAria: 'Filter operations',
    searchOperationsAria: 'Search operations',
    clearOperationsFilters: 'Clear filters',
    filterAll: 'All',
    filterActive: 'Active',
    filterPreparation: 'Preparation',
    filterDraft: 'Draft',
    filterClosed: 'Closed',
    filterArchived: 'Archived',
    noMatchingOperations: 'No operations match the filter.',
    operationsUnavailable: 'Operations could not be loaded.',
    retryOperations: 'Retry operations',
    dataPrepAction: 'Data prep',
    depNames: { postgres: 'PostgreSQL', redis: 'Redis', typesense: 'Typesense', storage: 'S3 Storage', mail: 'SMTP' },
  },
  de: {
    infraSectionAria: 'Plattform-Infrastruktur und Hintergrunddienste',
    infraSeparationNote: 'Realer technischer Infrastrukturstatus — getrennt vom Übungsstatus und DEFCON.',
    lastCheckLabel: 'Geprüft',
    notCheckedYet: 'Ungeprüft',
    infraCardTitle: 'Infrastruktur & Dienste',
    infraOpenDiag: 'Diagnose',
    apiLabel: 'API',
    uptimeLabel: 'Laufzeit',
    statusOnline: 'Online',
    statusDegraded: 'Eingeschränkt',
    statusDown: 'Ausgefallen',
    statusUnverified: 'Ungeprüft',
    optionalTag: 'opt.',
    aiCardTitle: 'KI & Integrationen',
    aiOpenIntegrations: 'Integrationen',
    aiNotConfigured: 'Kein KI-Anbieter konfiguriert',
    aiDisabled: 'Deaktiviert',
    aiUnavailable: 'Integrationsstatus nicht prüfbar',
    aiOperational: 'Betriebsbereit',
    aiDegraded: 'Eingeschränkt',
    aiError: 'Fehler',
    corpusCardTitle: 'Rechtskorpus & Sync',
    corpusOpenSettings: 'Korpus verwalten',
    corpusUnavailable: 'Korpusstatus nicht prüfbar',
    corpusNoSnapshot: 'Noch kein aktiver Stand',
    corpusActsUnit: 'Gesetze',
    corpusProvisionsUnit: 'Paragrafen',
    corpusSyncActive: 'Sync aktiv',
    corpusSyncPaused: 'Pausiert',
    corpusSyncError: 'Sync-Fehler',
    corpusIndexReady: 'Typesense-Index bereit',
    corpusIndexFallback: 'PostgreSQL-Fallback aktiv',
    corpusJobRunning: 'Import läuft',
    alertsAria: 'Betriebswarnungen der Plattform',
    alertCriticalDep: 'Kritischer Infrastrukturdienst nicht erreichbar',
    alertHealthUnverified: 'Infrastrukturstatus konnte nicht bestätigt werden.',
    alertOptionalMail: 'Optionaler SMTP-/E-Mail-Dienst ist nicht verfügbar.',
    alertAiIssue: 'KI-Integration meldet Störung oder Fehler',
    alertCorpusIssue: 'Synchronisierung oder Index des Rechtskorpus erfordert Prüfung.',
    filterOperationsPlaceholder: 'Einsätze filtern…',
    filterOperationsAria: 'Einsätze filtern',
    searchOperationsAria: 'Einsätze suchen',
    clearOperationsFilters: 'Filter zurücksetzen',
    filterAll: 'Alle',
    filterActive: 'Aktiv',
    filterPreparation: 'Vorbereitung',
    filterDraft: 'Entwurf',
    filterClosed: 'Abgeschlossen',
    filterArchived: 'Archiv',
    noMatchingOperations: 'Keine Einsätze entsprechen dem Filter.',
    operationsUnavailable: 'Die Einsätze konnten nicht geladen werden.',
    retryOperations: 'Einsätze erneut laden',
    dataPrepAction: 'Datenaufbereitung',
    depNames: { postgres: 'PostgreSQL', redis: 'Redis', typesense: 'Typesense', storage: 'S3-Speicher', mail: 'SMTP' },
  },
  pl: {
    infraSectionAria: 'Infrastruktura platformy i usługi w tle',
    infraSeparationNote: 'Rzeczywisty stan techniczny infrastruktury — oddzielony od stanu ćwiczeń i DEFCON.',
    lastCheckLabel: 'Sprawdzono',
    notCheckedYet: 'Niezweryfikowano',
    infraCardTitle: 'Infrastruktura i usługi',
    infraOpenDiag: 'Diagnostyka',
    apiLabel: 'API',
    uptimeLabel: 'Czas pracy',
    statusOnline: 'Dostępne',
    statusDegraded: 'Ograniczone',
    statusDown: 'Niedostępne',
    statusUnverified: 'Niezweryfikowano',
    optionalTag: 'opc.',
    aiCardTitle: 'AI i integracje',
    aiOpenIntegrations: 'Integracje',
    aiNotConfigured: 'Brak skonfigurowanego dostawcy AI',
    aiDisabled: 'Wyłączone',
    aiUnavailable: 'Nie udało się zweryfikować integracji',
    aiOperational: 'Sprawne',
    aiDegraded: 'Ograniczone',
    aiError: 'Błąd',
    corpusCardTitle: 'Korpus prawny i sync',
    corpusOpenSettings: 'Sterowanie korpusem',
    corpusUnavailable: 'Nie udało się zweryfikować stanu korpusu',
    corpusNoSnapshot: 'Brak aktywnego migawkowego stanu',
    corpusActsUnit: 'aktów',
    corpusProvisionsUnit: 'przepisów',
    corpusSyncActive: 'Sync aktywny',
    corpusSyncPaused: 'Wstrzymano',
    corpusSyncError: 'Błąd synchronizacji',
    corpusIndexReady: 'Indeks Typesense gotowy',
    corpusIndexFallback: 'Aktywny tryb zapasowy PostgreSQL',
    corpusJobRunning: 'Trwa import',
    alertsAria: 'Alerty operacyjne platformy',
    alertCriticalDep: 'Krytyczna usługa infrastruktury nie odpowiada',
    alertHealthUnverified: 'Nie udało się potwierdzić gotowości infrastruktury.',
    alertOptionalMail: 'Opcjonalna usługa SMTP / poczty jest niedostępna.',
    alertAiIssue: 'Integracja AI zgłasza ograniczenie lub błąd',
    alertCorpusIssue: 'Synchronizacja lub indeks korpusu prawnego wymaga kontroli.',
    filterOperationsPlaceholder: 'Filtruj operacje…',
    filterOperationsAria: 'Filtruj operacje',
    searchOperationsAria: 'Szukaj operacji',
    clearOperationsFilters: 'Wyczyść filtry',
    filterAll: 'Wszystkie',
    filterActive: 'Aktywne',
    filterPreparation: 'Przygotowanie',
    filterDraft: 'Szkic',
    filterClosed: 'Zakończone',
    filterArchived: 'Archiwum',
    noMatchingOperations: 'Żadna operacja nie spełnia filtra.',
    operationsUnavailable: 'Nie udało się wczytać operacji.',
    retryOperations: 'Wczytaj operacje ponownie',
    dataPrepAction: 'Przygotowanie danych',
    depNames: { postgres: 'PostgreSQL', redis: 'Redis', typesense: 'Typesense', storage: 'Magazyn S3', mail: 'SMTP' },
  },
};

export function getAdminCopy(locale: string | undefined): AdminCopy {
  return COPY[resolveAdminLocale(locale)];
}

/**
 * Derives honest, verified operational alerts strictly from real API snapshots.
 * Never invents metrics or fabricates healthy states when checks are unverified.
 */
export function buildPlatformAlerts(params: {
  copy: AdminCopy;
  canViewHealth: boolean;
  canViewIntegrations: boolean;
  canViewCorpus: boolean;
  health: HealthResponse | null;
  readiness: ReadinessResponse | null;
  healthProblem: boolean;
  providers: AIProviderResponse[] | null;
  corpus: LegalCorpusAdminStatus | null;
}): TelemetryAlert[] {
  const { copy, canViewHealth, canViewIntegrations, canViewCorpus, health, readiness, healthProblem, providers, corpus } = params;
  const alerts: TelemetryAlert[] = [];

  if (canViewHealth) {
    if (healthProblem || (!health && !readiness)) {
      alerts.push({
        id: 'health-unverified',
        severity: 'danger',
        message: copy.alertHealthUnverified,
        href: '/admin/health',
        actionLabel: copy.infraOpenDiag,
      });
    } else if (readiness) {
      const downCritical = DEPENDENCY_KEYS.filter((k) => k !== 'mail' && readiness.dependencies?.[k]?.status === 'down');
      if (downCritical.length > 0 || readiness.status === 'down') {
        const names = downCritical.map((k) => copy.depNames[k]).join(', ');
        alerts.push({
          id: 'infra-critical-down',
          severity: 'danger',
          message: names ? `${copy.alertCriticalDep}: ${names}.` : `${copy.alertCriticalDep}.`,
          href: '/admin/health',
          actionLabel: copy.infraOpenDiag,
        });
      }
      if (readiness.dependencies?.mail?.status === 'down') {
        alerts.push({
          id: 'infra-mail-down',
          severity: 'warning',
          message: copy.alertOptionalMail,
          href: '/admin/health',
          actionLabel: copy.infraOpenDiag,
        });
      }
    }
  }

  if (canViewIntegrations && providers) {
    const failing = providers.filter((p) => p.enabled && (p.status === 'ERROR' || p.status === 'DEGRADED'));
    if (failing.length > 0) {
      alerts.push({
        id: 'ai-degraded',
        severity: failing.some((p) => p.status === 'ERROR') ? 'danger' : 'warning',
        message: `${copy.alertAiIssue}: ${failing.map((p) => p.name).join(', ')}.`,
        href: '/admin/settings/integrations/ai',
        actionLabel: copy.aiOpenIntegrations,
      });
    }
  }

  if (canViewCorpus && corpus) {
    const corpusNeedsAttention =
      corpus.sync?.hasError ||
      corpus.sync?.paused ||
      corpus.job?.hasError ||
      (corpus.index && corpus.index.status !== 'READY' && corpus.index.status !== 'NOT_INDEXED');
    if (corpusNeedsAttention) {
      alerts.push({
        id: 'corpus-attention',
        severity: corpus.sync?.hasError || corpus.job?.hasError ? 'danger' : 'warning',
        message: copy.alertCorpusIssue,
        href: '/admin/settings/integrations/ai',
        actionLabel: copy.corpusOpenSettings,
      });
    }
  }

  return alerts;
}


export function operationFilterLabels(copy: AdminCopy): Record<OperationFilter, string> {
  return {
    ALL: copy.filterAll, ACTIVE: copy.filterActive, PREPARATION: copy.filterPreparation,
    DRAFT: copy.filterDraft, CLOSED: copy.filterClosed, ARCHIVED: copy.filterArchived,
  };
}

const normalizeOperationSearch = (text: string) => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

export function filterAdminOperations<T extends { name: string; slug: string; status: string }>(
  events: readonly T[], filter: OperationFilter, query: string, labels: Record<OperationFilter, string>,
): T[] {
  const tokens = normalizeOperationSearch(query).trim().split(/\s+/).filter(Boolean);
  return events.filter(event => {
    if (filter !== 'ALL' && event.status !== filter) return false;
    if (!tokens.length) return true;
    const statusLabel = Object.hasOwn(labels, event.status) ? labels[event.status as OperationFilter] : '';
    const haystack = normalizeOperationSearch([event.name, event.slug, event.status, statusLabel].join(' '));
    return tokens.every(token => haystack.includes(token));
  });
}
