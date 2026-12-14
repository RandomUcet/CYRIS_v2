'use client';

import { useEffect, useState } from 'react';
import { useParams } from 'next/navigation';
import { apiClient } from '@/lib/api-client';
import { usePreferences } from '@/contexts/PreferencesContext';
import { PrintField, PrintSection, PrintSheet } from '@/components/print/PrintSheet';

export default function PrintableCaseSummaryPage() {
  const params = useParams();
  const eventId = params.eventId as string;
  const caseId = params.caseId as string;
  const { locale, formatTime, t } = usePreferences();
  const tr = (c: string, e: string, d: string, p: string) =>
    locale === 'cs' ? c : locale === 'de' ? d : locale === 'pl' ? p : e;
  const formatEnum = (prefix: 'status' | 'priority', raw?: string | null) => {
    if (!raw) return '—';
    const key = `${prefix}.${raw.toLowerCase().replace(/_([a-z])/g, (_, g: string) => g.toUpperCase())}`;
    const label = t(key);
    return label && label !== key ? label : raw.replace(/_/g, ' ');
  };

  const [workspace, setWorkspace] = useState<any>(null);
  const [unitNames, setUnitNames] = useState<Record<string, string>>({});
  const [memberNames, setMemberNames] = useState<Record<string, string>>({});
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    void Promise.allSettled([
      apiClient.getCaseWorkspace(eventId, caseId),
      apiClient.getUnits(eventId),
      apiClient.getMemberships(eventId),
    ]).then(([wsRes, unitsRes, membersRes]) => {
      if (!active) return;
      if (wsRes.status !== 'fulfilled' || !wsRes.value.ok || !wsRes.value.data) {
        const msg = wsRes.status === 'fulfilled' ? wsRes.value.error : undefined;
        setError(msg || tr('Případ není dostupný.', 'Case summary unavailable.', 'Fallübersicht nicht verfügbar.', 'Podsumowanie sprawy niedostępne.'));
        return;
      }
      setWorkspace(wsRes.value.data);
      if (unitsRes.status === 'fulfilled' && unitsRes.value.ok && Array.isArray(unitsRes.value.data)) {
        const uMap: Record<string, string> = {};
        for (const u of unitsRes.value.data as any[]) {
          if (u?.id && u?.name) uMap[u.id] = u.name;
        }
        setUnitNames(uMap);
      }
      if (membersRes.status === 'fulfilled' && membersRes.value.ok && Array.isArray(membersRes.value.data)) {
        const mMap: Record<string, string> = {};
        for (const m of membersRes.value.data as any[]) {
          const uid = m?.userId || m?.user?.id;
          const label = m?.user?.displayName || m?.displayName || m?.user?.email;
          if (uid && label) mMap[uid] = label;
        }
        setMemberNames(mMap);
      }
    });
    return () => {
      active = false;
    };
  }, [eventId, caseId]);

  if (error) {
    return <p role="alert">{error}</p>;
  }
  if (!workspace) {
    return (
      <p>
        {tr('Načítám spis případu…', 'Loading case summary…', 'Fallzusammenfassung wird geladen…', 'Wczytywanie podsumowania sprawy…')}
      </p>
    );
  }

  const c = workspace.case ?? {};
  const related = workspace.related ?? {};
  const evidenceList: any[] = related.evidence ?? [];
  const incidentsList: any[] = related.incidents ?? [];
  const entitiesList: any[] = related.entities ?? [];
  const tasksList: any[] = related.tasks ?? [];
  const activityList: any[] = (workspace.recentActivity ?? []).slice(0, 30);

  const unitLabel =
    c.owningUnitName ||
    (c.owningUnitId ? unitNames[c.owningUnitId] : undefined) ||
    tr('Vyšetřovací tým', 'Investigation unit', 'Ermittlungsteam', 'Zespół dochodzeniowy');
  const leadLabel =
    c.leadUserDisplayName ||
    (c.leadUserId ? memberNames[c.leadUserId] : undefined) ||
    tr('Nepřiděleno', 'Unassigned', 'Nicht zugewiesen', 'Nieprzypisany');

  return (
    <PrintSheet
      title={c.title || tr('Vyšetřovací spis', 'Investigation case', 'Ermittlungsfall', 'Sprawa dochodzeniowa')}
      identifier={c.caseNumber || tr('PŘÍPAD', 'CASE', 'FALL', 'SPRAWA')}
      documentStatus={formatEnum('status', c.status)}
      metadata={[
        { label: tr('Stav', 'Status', 'Status', 'Status'), value: formatEnum('status', c.status) },
        { label: tr('Priorita', 'Priority', 'Priorität', 'Priorytet'), value: formatEnum('priority', c.priority) },
        { label: tr('Odpovědný tým', 'Owner unit', 'Zuständiges Team', 'Zespół odpowiedzialny'), value: unitLabel },
        { label: tr('Vedoucí', 'Investigative lead', 'Ermittlungsleitung', 'Prowadzący'), value: leadLabel },
      ]}
    >
      <PrintSection title={tr('Shrnutí a operativní kontext', 'Summary & operational context', 'Zusammenfassung & operativer Kontext', 'Podsumowanie i kontekst operacyjny')}>
        <p style={{ whiteSpace: 'pre-wrap' }}>
          {c.summary || tr('Bez operativního shrnutí.', 'No operational summary provided.', 'Keine operative Zusammenfassung vorhanden.', 'Brak podsumowania operacyjnego.')}
        </p>
      </PrintSection>

      <PrintSection title={`${tr('Navázané důkazy', 'Linked evidence', 'Verknüpfte Beweismittel', 'Powiązane dowody')} (${evidenceList.length})`}>
        {evidenceList.length === 0 ? (
          <p>{tr('Žádné navázané důkazy.', 'No linked evidence.', 'Keine verknüpften Beweismittel.', 'Brak powiązanych dowodów.')}</p>
        ) : (
          evidenceList.map((ev: any) => (
            <PrintField
              key={ev.id}
              label={ev.evidenceNumber || tr('Důkaz', 'Evidence', 'Beweis', 'Dowód')}
              value={`${ev.title || '—'} · ${ev.evidenceType || ev.type || '—'} · ${formatEnum('status', ev.status)}`}
            />
          ))
        )}
      </PrintSection>

      {incidentsList.length > 0 && (
        <PrintSection title={`${tr('Související incidenty', 'Related incidents', 'Verknüpfte Vorfälle', 'Powiązane incydenty')} (${incidentsList.length})`}>
          {incidentsList.map((inc: any) => (
            <PrintField
              key={inc.id}
              label={inc.incidentNumber || tr('Incident', 'Incident', 'Vorfall', 'Incydent')}
              value={`${inc.title || '—'} · ${formatEnum('status', inc.status)}`}
            />
          ))
          }
        </PrintSection>
      )}

      {entitiesList.length > 0 && (
        <PrintSection title={`${tr('Navázané subjekty registru', 'Linked registry entities', 'Verknüpfte Registereinträge', 'Powiązane rekordy rejestru')} (${entitiesList.length})`}>
          {entitiesList.map((ent: any) => (
            <PrintField
              key={ent.id}
              label={ent.identifier || ent.entityType || tr('Záznam', 'Record', 'Datensatz', 'Rekord')}
              value={ent.label || ent.title || ent.name || '—'}
            />
          ))}
        </PrintSection>
      )}

      {tasksList.length > 0 && (
        <PrintSection title={`${tr('Úkoly', 'Operational tasks', 'Aufgaben', 'Zadania operacyjne')} (${tasksList.length})`}>
          {tasksList.map((task: any) => (
            <PrintField
              key={task.id}
              label={task.taskNumber || tr('Úkol', 'Task', 'Aufgabe', 'Zadanie')}
              value={`${task.title || '—'} · ${formatEnum('status', task.status)}`}
            />
          ))}
        </PrintSection>
      )}

      {activityList.length > 0 && (
        <PrintSection title={`${tr('Nedávná aktivita', 'Recent activity', 'Aktuelle Aktivität', 'Ostatnia aktywność')} (${activityList.length})`}>
          {activityList.map((act: any) => (
            <PrintField
              key={act.id}
              label={act.occurredAt ? formatTime(act.occurredAt) : '—'}
              value={act.summary || act.action || act.activityType || '—'}
            />
          ))}
        </PrintSection>
      )}
    </PrintSheet>
  );
}
