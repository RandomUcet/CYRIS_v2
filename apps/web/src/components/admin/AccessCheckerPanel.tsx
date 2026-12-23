'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { CheckCircle2, HelpCircle, ShieldAlert, Search } from 'lucide-react';
import {
  EVENT_PERMISSION_SPECS,
  type AccessCheckRequest,
  type AccessCheckResponse,
} from '@cyris/contracts';
import { apiClient } from '@/lib/api-client';
import { usePreferences } from '@/contexts/PreferencesContext';

type CheckerLocale = 'cs' | 'en' | 'de' | 'pl';
function pickLocale(locale?: string): CheckerLocale {
  return locale === 'cs' || locale === 'de' || locale === 'pl' ? locale : 'en';
}

const AGENDA_LABELS: Record<string, Record<CheckerLocale, string>> = {
  tasks: { cs: 'Úkoly', en: 'Tasks', de: 'Aufgaben', pl: 'Zadania' },
  investigation: { cs: 'Vyšetřování a případy', en: 'Investigation & cases', de: 'Ermittlung & Fälle', pl: 'Śledztwa i sprawy' },
  incident_operations: { cs: 'Incidenty', en: 'Incidents', de: 'Vorfälle', pl: 'Incydenty' },
  evidence: { cs: 'Důkazy', en: 'Evidence', de: 'Beweismittel', pl: 'Dowody' },
  registry: { cs: 'Registr', en: 'Registry', de: 'Register', pl: 'Rejestr' },
  documents: { cs: 'Dokumenty', en: 'Documents', de: 'Dokumente', pl: 'Dokumenty' },
  chemical_analysis: { cs: 'Chemická laboratoř', en: 'Chemical laboratory', de: 'Chemielabor', pl: 'Laboratorium chemiczne' },
  digital_forensics: { cs: 'Digitální forenzika', en: 'Digital forensics', de: 'Digitale Forensik', pl: 'Informatyka śledcza' },
  technical_operations: { cs: 'Bezpečnostní události', en: 'Technical indicators', de: 'Technische Indikatoren', pl: 'Wskaźniki techniczne' },
  medical_operations: { cs: 'Zdravotnictví', en: 'Medical', de: 'Medizin', pl: 'Medycyna' },
  court_proceedings: { cs: 'Soudní řízení', en: 'Court proceedings', de: 'Gerichtsverfahren', pl: 'Postępowanie sądowe' },
  prosecution: { cs: 'Obžaloba', en: 'Prosecution', de: 'Anklage', pl: 'Oskarżenie' },
  crisis_management: { cs: 'Operační situace', en: 'Command', de: 'Führung', pl: 'Dowodzenie' },
  communications: { cs: 'Komunikace a briefingy', en: 'Communications', de: 'Kommunikation', pl: 'Komunikacja' },
  scenario_control: { cs: 'Řízení scénáře', en: 'Scenario control', de: 'Szenariosteuerung', pl: 'Sterowanie scenariuszem' },
  evaluation: { cs: 'Evaluace', en: 'Evaluation', de: 'Auswertung', pl: 'Ocena' },
  operation: { cs: 'Operace', en: 'Operation', de: 'Operation', pl: 'Operacja' },
  timeline: { cs: 'Časová osa', en: 'Timeline', de: 'Zeitachse', pl: 'Oś czasu' },
  administration: { cs: 'Správa operace', en: 'Operation admin', de: 'Einsatzverwaltung', pl: 'Administracja operacji' },
};

const SCOPE_HUMAN: Record<string, Record<CheckerLocale, string>> = {
  PLATFORM: { cs: 'Celá platforma', en: 'Whole platform', de: 'Gesamte Plattform', pl: 'Cała platforma' },
  EVENT: { cs: 'Celá operace', en: 'Whole operation', de: 'Gesamte Operation', pl: 'Cała operacja' },
  UNIT: { cs: 'Tento tým', en: 'Assigned team', de: 'Zugewiesenes Team', pl: 'Przypisany zespół' },
  OWN: { cs: 'Vlastní záznamy', en: 'Own records', de: 'Eigene Einträge', pl: 'Własne zapisy' },
  ASSIGNED: { cs: 'Přidělené záznamy', en: 'Assigned records', de: 'Zugewiesene Einträge', pl: 'Przypisane zapisy' },
};

const COPY = {
  cs: {
    title: 'Ověřit přístup',
    subtitle: 'Používá stejnou serverovou autorizační logiku jako ostré API.',
    user: 'Uživatel',
    selectUser: 'Vyberte uživatele…',
    action: 'Akce',
    unit: 'Tým (volitelné)',
    anyUnit: '— Bez zúžení na tým —',
    recordType: 'Typ záznamu (volitelné)',
    noRecord: '— Bez konkrétního záznamu —',
    record: 'Konkrétní záznam',
    selectRecord: 'Vyberte záznam…',
    check: 'Ověřit přístup',
    checking: 'Ověřuji…',
    allowed: 'Povoleno',
    denied: 'Nepovoleno',
    needsRecord: 'Vyberte záznam pro ověření',
    sourcesTitle: 'Zdroj rozhodnutí',
    noSources: 'Uživatel nemá pro tuto akci žádné platné oprávnění.',
    inactiveUnit: 'tým je archivovaný nebo odebraný',
    error: 'Ověření přístupu selhalo.',
    reasons: {
      ALLOWED_PLATFORM_ADMIN: 'Uživatel je správcem celé platformy.',
      ALLOWED_PLATFORM_PERMISSION: 'Oprávnění pochází z role platformy.',
      ALLOWED_EVENT_GRANT: 'Uživatel má právo pro celou operaci.',
      ALLOWED_UNIT_GRANT: 'Uživatel má právo v rámci zvoleného týmu.',
      ALLOWED_RESOURCE_OWNER: 'Uživatel je vlastníkem vybraného záznamu.',
      ALLOWED_RESOURCE_ASSIGNEE: 'Vybraný záznam je uživateli přímo přidělen.',
      DENIED_USER_INACTIVE: 'Uživatelský účet není aktivní.',
      DENIED_NO_MEMBERSHIP: 'Uživatel nemá aktivní členství v této operaci.',
      DENIED_NO_MATCHING_GRANT: 'Žádná přiřazená role neuděluje tuto akci.',
      DENIED_UNIT_ARCHIVED_OR_UNASSIGNED: 'Role je vázána na archivovaný nebo odebraný tým.',
      DENIED_SCOPE_MISMATCH: 'Oprávnění platí jen pro jiný tým, vlastní nebo přidělené záznamy.',
      DENIED_RECORD_UNAVAILABLE: 'Záznam neexistuje nebo k němu nemáte oprávnění nahlížet.',
      NEEDS_RECORD_FOR_CONTEXTUAL_SCOPE: 'Právo je podmíněné konkrétním týmem nebo přiřazením. Vyberte záznam.',
    },
  },
  en: {
    title: 'Check access',
    subtitle: 'Uses the same server-side authorization policy as live API requests.',
    user: 'User',
    selectUser: 'Select user…',
    action: 'Action',
    unit: 'Team (optional)',
    anyUnit: '— No specific team —',
    recordType: 'Record type (optional)',
    noRecord: '— No specific record —',
    record: 'Record',
    selectRecord: 'Select record…',
    check: 'Check access',
    checking: 'Checking…',
    allowed: 'Allowed',
    denied: 'Denied',
    needsRecord: 'Select a record to verify',
    sourcesTitle: 'Decision sources',
    noSources: 'User holds no matching grant for this action.',
    inactiveUnit: 'team is archived or removed',
    error: 'Access check failed.',
    reasons: {
      ALLOWED_PLATFORM_ADMIN: 'User is a platform administrator.',
      ALLOWED_PLATFORM_PERMISSION: 'Granted by a platform-level role.',
      ALLOWED_EVENT_GRANT: 'Granted across the entire operation.',
      ALLOWED_UNIT_GRANT: 'Granted for the selected team.',
      ALLOWED_RESOURCE_OWNER: 'User owns the selected record.',
      ALLOWED_RESOURCE_ASSIGNEE: 'Selected record is directly assigned to this user.',
      DENIED_USER_INACTIVE: 'User account is inactive.',
      DENIED_NO_MEMBERSHIP: 'User has no active membership in this operation.',
      DENIED_NO_MATCHING_GRANT: 'No assigned role grants this action.',
      DENIED_UNIT_ARCHIVED_OR_UNASSIGNED: 'Role is bound to an archived or removed team.',
      DENIED_SCOPE_MISMATCH: 'Grant applies only to another team, own records, or assigned records.',
      DENIED_RECORD_UNAVAILABLE: 'Record does not exist or you are not permitted to inspect it.',
      NEEDS_RECORD_FOR_CONTEXTUAL_SCOPE: 'Grant depends on team or record assignment. Select a record.',
    },
  },
  de: {
    title: 'Zugriff prüfen',
    subtitle: 'Nutzt dieselbe serverseitige Autorisierung wie die Live-API.',
    user: 'Benutzer',
    selectUser: 'Benutzer wählen…',
    action: 'Aktion',
    unit: 'Team (optional)',
    anyUnit: '— Kein bestimmtes Team —',
    recordType: 'Datensatztyp (optional)',
    noRecord: '— Kein bestimmter Datensatz —',
    record: 'Datensatz',
    selectRecord: 'Datensatz wählen…',
    check: 'Zugriff prüfen',
    checking: 'Prüfe…',
    allowed: 'Erlaubt',
    denied: 'Verweigert',
    needsRecord: 'Datensatz zur Prüfung wählen',
    sourcesTitle: 'Entscheidungsgrundlage',
    noSources: 'Keine passende Berechtigung für diese Aktion.',
    inactiveUnit: 'Team archiviert oder entfernt',
    error: 'Zugriffsprüfung fehlgeschlagen.',
    reasons: {
      ALLOWED_PLATFORM_ADMIN: 'Benutzer ist Plattformadministrator.',
      ALLOWED_PLATFORM_PERMISSION: 'Durch eine Plattformrolle gewährt.',
      ALLOWED_EVENT_GRANT: 'Für die gesamte Operation gewährt.',
      ALLOWED_UNIT_GRANT: 'Für das gewählte Team gewährt.',
      ALLOWED_RESOURCE_OWNER: 'Benutzer ist Eigentümer des Datensatzes.',
      ALLOWED_RESOURCE_ASSIGNEE: 'Datensatz ist direkt zugewiesen.',
      DENIED_USER_INACTIVE: 'Benutzerkonto ist inaktiv.',
      DENIED_NO_MEMBERSHIP: 'Keine aktive Mitgliedschaft in dieser Operation.',
      DENIED_NO_MATCHING_GRANT: 'Keine zugewiesene Rolle erlaubt diese Aktion.',
      DENIED_UNIT_ARCHIVED_OR_UNASSIGNED: 'Rolle ist an ein archiviertes oder entferntes Team gebunden.',
      DENIED_SCOPE_MISMATCH: 'Gilt nur für ein anderes Team, eigene oder zugewiesene Einträge.',
      DENIED_RECORD_UNAVAILABLE: 'Datensatz nicht verfügbar oder nicht einsehbar.',
      NEEDS_RECORD_FOR_CONTEXTUAL_SCOPE: 'Berechtigung ist kontextabhängig. Bitte Datensatz wählen.',
    },
  },
  pl: {
    title: 'Sprawdź dostęp',
    subtitle: 'Używa tej samej logiki autoryzacji po stronie serwera co API.',
    user: 'Użytkownik',
    selectUser: 'Wybierz użytkownika…',
    action: 'Akcja',
    unit: 'Zespół (opcjonalnie)',
    anyUnit: '— Bez konkretnego zespołu —',
    recordType: 'Typ rekordu (opcjonalnie)',
    noRecord: '— Bez konkretnego rekordu —',
    record: 'Rekord',
    selectRecord: 'Wybierz rekord…',
    check: 'Sprawdź dostęp',
    checking: 'Sprawdzanie…',
    allowed: 'Dozwolone',
    denied: 'Odmowa',
    needsRecord: 'Wybierz rekord do weryfikacji',
    sourcesTitle: 'Źródło decyzji',
    noSources: 'Brak odpowiedniego uprawnienia dla tej akcji.',
    inactiveUnit: 'zespół zarchiwizowany lub usunięty',
    error: 'Sprawdzenie dostępu nie powiodło się.',
    reasons: {
      ALLOWED_PLATFORM_ADMIN: 'Użytkownik jest administratorem platformy.',
      ALLOWED_PLATFORM_PERMISSION: 'Uprawnienie pochodzi z roli platformy.',
      ALLOWED_EVENT_GRANT: 'Uprawnienie obejmuje całą operację.',
      ALLOWED_UNIT_GRANT: 'Uprawnienie obejmuje wybrany zespół.',
      ALLOWED_RESOURCE_OWNER: 'Użytkownik jest właścicielem rekordu.',
      ALLOWED_RESOURCE_ASSIGNEE: 'Rekord jest bezpośrednio przypisany.',
      DENIED_USER_INACTIVE: 'Konto użytkownika jest nieaktywne.',
      DENIED_NO_MEMBERSHIP: 'Brak aktywnego członkostwa w operacji.',
      DENIED_NO_MATCHING_GRANT: 'Żadna rola nie nadaje tej akcji.',
      DENIED_UNIT_ARCHIVED_OR_UNASSIGNED: 'Rola powiązana ze zarchiwizowanym lub usuniętym zespołem.',
      DENIED_SCOPE_MISMATCH: 'Zakres dotyczy innego zespołu lub własnych/przypisanych rekordów.',
      DENIED_RECORD_UNAVAILABLE: 'Rekord niedostępny lub brak uprawnień do podglądu.',
      NEEDS_RECORD_FOR_CONTEXTUAL_SCOPE: 'Uprawnienie zależy od przypisania. Wybierz rekord.',
    },
  },
} as const;

export interface AccessCheckerUserOption {
  userId: string;
  displayName: string;
  email?: string;
}

export interface AccessCheckerUnitOption {
  id: string;
  name: string;
}

export function AccessCheckerPanel({
  eventId,
  users,
  units,
  defaultUserId,
  defaultUnitId,
  defaultPermissionKey = 'task.read',
}: {
  eventId: string;
  users: AccessCheckerUserOption[];
  units: AccessCheckerUnitOption[];
  defaultUserId?: string;
  defaultUnitId?: string;
  defaultPermissionKey?: string;
}) {
  const { locale } = usePreferences();
  const lang = pickLocale(locale);
  const c = COPY[lang];

  const [userId, setUserId] = useState(defaultUserId ?? '');
  const [permissionKey, setPermissionKey] = useState(defaultPermissionKey);
  const [unitId, setUnitId] = useState(defaultUnitId ?? '');
  const [resourceType, setResourceType] = useState<'' | 'TASK' | 'CASE' | 'INCIDENT' | 'EVIDENCE'>('');
  const [resourceId, setResourceId] = useState('');
  const [recordOptions, setRecordOptions] = useState<Array<{ id: string; label: string }>>([]);
  const [loadingRecords, setLoadingRecords] = useState(false);
  const [checking, setChecking] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState<AccessCheckResponse | null>(null);

  useEffect(() => {
    if (defaultUserId) setUserId(defaultUserId);
  }, [defaultUserId]);

  useEffect(() => {
    if (defaultUnitId !== undefined) setUnitId(defaultUnitId);
  }, [defaultUnitId]);

  useEffect(() => {
    setResult(null);
    setResourceId('');
    setRecordOptions([]);
    if (!resourceType || !eventId) return;
    let alive = true;
    setLoadingRecords(true);
    const load = async () => {
      if (resourceType === 'TASK') {
        const res = await apiClient.listTasks(eventId, { limit: 100 });
        const rows = (res.data as { items?: Array<{ id: string; taskNumber?: string; title?: string }> } | undefined)?.items ?? (Array.isArray(res.data) ? res.data : []);
        return rows.map((r: any) => ({ id: r.id, label: [r.taskNumber, r.title].filter(Boolean).join(' · ') || r.id }));
      }
      if (resourceType === 'CASE') {
        const res = await apiClient.getCases(eventId);
        return (Array.isArray(res.data) ? res.data : []).map((r: any) => ({ id: r.id, label: [r.caseNumber, r.title].filter(Boolean).join(' · ') || r.id }));
      }
      if (resourceType === 'INCIDENT') {
        const res = await apiClient.getIncidents(eventId);
        return (Array.isArray(res.data) ? res.data : []).map((r: any) => ({ id: r.id, label: [r.incidentNumber, r.title].filter(Boolean).join(' · ') || r.id }));
      }
      const res = await apiClient.getEvidence(eventId);
      return (Array.isArray(res.data) ? res.data : []).map((r: any) => ({ id: r.id, label: [r.evidenceNumber, r.title].filter(Boolean).join(' · ') || r.id }));
    };
    void load()
      .then((opts) => {
        if (alive) setRecordOptions(opts);
      })
      .catch(() => {
        if (alive) setRecordOptions([]);
      })
      .finally(() => {
        if (alive) setLoadingRecords(false);
      });
    return () => {
      alive = false;
    };
  }, [eventId, resourceType]);

  const groupedSpecs = useMemo(() => {
    const map = new Map<string, typeof EVENT_PERMISSION_SPECS[number][]>();
    for (const spec of EVENT_PERMISSION_SPECS) {
      const list = map.get(spec.agendaKey) ?? [];
      list.push(spec);
      map.set(spec.agendaKey, list);
    }
    return Array.from(map.entries());
  }, []);

  async function runCheck(e: React.FormEvent) {
    e.preventDefault();
    if (!userId || !permissionKey || checking) return;
    setChecking(true);
    setError('');
    setResult(null);
    const payload: AccessCheckRequest = {
      userId,
      permissionKey,
      ...(unitId ? { unitId } : {}),
      ...(resourceType && resourceId ? { resourceType, resourceId } : {}),
    };
    try {
      const res = await apiClient.checkAccess(eventId, payload);
      if (!res.ok || !res.data) {
        setError(res.error || c.error);
        return;
      }
      setResult(res.data);
    } catch (err) {
      setError(err instanceof Error ? err.message : c.error);
    } finally {
      setChecking(false);
    }
  }

  return (
    <section
      style={{
        border: '1px solid var(--border-default)',
        background: 'var(--bg-panel)',
        borderRadius: 'var(--radius-sm)',
        padding: '14px 16px',
        display: 'grid',
        gap: '12px',
      }}
      aria-label={c.title}
    >
      <div>
        <h3 style={{ margin: 0, fontSize: '14px', fontWeight: 700, display: 'flex', alignItems: 'center', gap: '6px' }}>
          <Search size={14} aria-hidden="true" style={{ color: 'var(--accent-active)' }} />
          {c.title}
        </h3>
        <p style={{ margin: '2px 0 0', fontSize: '12px', color: 'var(--text-secondary)' }}>{c.subtitle}</p>
      </div>

      <form onSubmit={(e) => void runCheck(e)} style={{ display: 'grid', gap: '10px', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', alignItems: 'end' }}>
        <label style={{ display: 'grid', gap: '4px', fontSize: '12px', fontWeight: 500 }}>
          {c.user}
          <select value={userId} onChange={(e) => { setUserId(e.target.value); setResult(null); }} required>
            <option value="">{c.selectUser}</option>
            {users.map((u) => (
              <option key={u.userId} value={u.userId}>
                {u.displayName}{u.email ? ` (${u.email})` : ''}
              </option>
            ))}
          </select>
        </label>

        <label style={{ display: 'grid', gap: '4px', fontSize: '12px', fontWeight: 500 }}>
          {c.action}
          <select value={permissionKey} onChange={(e) => { setPermissionKey(e.target.value); setResult(null); }}>
            {groupedSpecs.map(([agendaKey, specs]) => (
              <optgroup key={agendaKey} label={AGENDA_LABELS[agendaKey]?.[lang] ?? agendaKey}>
                {specs.map((spec) => (
                  <option key={spec.permissionKey} value={spec.permissionKey}>
                    {spec.labels[lang]}
                  </option>
                ))}
              </optgroup>
            ))}
          </select>
        </label>

        <label style={{ display: 'grid', gap: '4px', fontSize: '12px', fontWeight: 500 }}>
          {c.unit}
          <select value={unitId} onChange={(e) => { setUnitId(e.target.value); setResult(null); }}>
            <option value="">{c.anyUnit}</option>
            {units.map((u) => (
              <option key={u.id} value={u.id}>{u.name}</option>
            ))}
          </select>
        </label>

        <label style={{ display: 'grid', gap: '4px', fontSize: '12px', fontWeight: 500 }}>
          {c.recordType}
          <select
            value={resourceType}
            onChange={(e) => setResourceType(e.target.value as typeof resourceType)}
          >
            <option value="">{c.noRecord}</option>
            <option value="TASK">{AGENDA_LABELS.tasks[lang]}</option>
            <option value="CASE">{AGENDA_LABELS.investigation[lang]}</option>
            <option value="INCIDENT">{AGENDA_LABELS.incident_operations[lang]}</option>
            <option value="EVIDENCE">{AGENDA_LABELS.evidence[lang]}</option>
          </select>
        </label>

        {resourceType && (
          <label style={{ display: 'grid', gap: '4px', fontSize: '12px', fontWeight: 500 }}>
            {c.record}
            <select
              value={resourceId}
              disabled={loadingRecords}
              onChange={(e) => { setResourceId(e.target.value); setResult(null); }}
            >
              <option value="">{loadingRecords ? '…' : c.selectRecord}</option>
              {recordOptions.map((rec) => (
                <option key={rec.id} value={rec.id}>{rec.label}</option>
              ))}
            </select>
          </label>
        )}

        <button type="submit" className="btn btn-primary" disabled={!userId || checking} style={{ minHeight: '34px' }}>
          {checking ? c.checking : c.check}
        </button>
      </form>

      {error && <p role="alert" style={{ margin: 0, fontSize: '12.5px', color: 'var(--status-danger)' }}>{error}</p>}

      {result && (
        <div
          role="status"
          style={{
            border: `1px solid ${
              result.decision === 'ALLOWED'
                ? 'var(--status-success)'
                : result.decision === 'NEEDS_RECORD'
                  ? 'var(--status-warning)'
                  : 'var(--status-danger)'
            }`,
            background:
              result.decision === 'ALLOWED'
                ? 'var(--status-success-bg, rgba(8,123,87,0.08))'
                : result.decision === 'NEEDS_RECORD'
                  ? 'var(--status-warning-bg, rgba(152,85,0,0.08))'
                  : 'var(--status-danger-bg, rgba(180,35,43,0.08))',
            borderRadius: 'var(--radius-xs)',
            padding: '10px 12px',
            display: 'grid',
            gap: '8px',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', fontWeight: 700, fontSize: '13.5px' }}>
            {result.decision === 'ALLOWED' ? (
              <CheckCircle2 size={16} style={{ color: 'var(--status-success)' }} />
            ) : result.decision === 'NEEDS_RECORD' ? (
              <HelpCircle size={16} style={{ color: 'var(--status-warning)' }} />
            ) : (
              <ShieldAlert size={16} style={{ color: 'var(--status-danger)' }} />
            )}
            <span>{result.decision === 'ALLOWED' ? c.allowed : result.decision === 'NEEDS_RECORD' ? c.needsRecord : c.denied}</span>
          </div>
          <p style={{ margin: 0, fontSize: '12.5px', color: 'var(--text-primary)' }}>
            {c.reasons[result.reasonCode]}
          </p>
          <div style={{ fontSize: '12px', color: 'var(--text-secondary)' }}>
            <strong>{c.sourcesTitle}:</strong>{' '}
            {result.sources.length === 0 ? (
              <span>{c.noSources}</span>
            ) : (
              <ul style={{ margin: '4px 0 0', paddingLeft: '18px', display: 'grid', gap: '3px' }}>
                {result.sources.map((src, idx) => (
                  <li key={`${src.roleId ?? src.kind}-${src.scope}-${idx}`}>
                    <strong style={{ color: 'var(--text-primary)' }}>{src.roleName}</strong>
                    {' · '}
                    <span>{SCOPE_HUMAN[src.scope]?.[lang] ?? src.scope}</span>
                    {src.unitName ? ` (${src.unitName}${src.unitActive === false ? ` — ${c.inactiveUnit}` : ''})` : ''}
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      )}
    </section>
  );
}
