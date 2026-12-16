'use client';
import workStyles from '@/components/common/OperationalWorkspace.module.css';

import React, { useEffect, useState } from 'react';
import { useParams, useRouter,useSearchParams } from 'next/navigation';
import Link from 'next/link';
import { AppShell } from '@/components/layout/AppShell';
import { ResourcePicker } from '@/components/common/ResourcePicker';
import { useDialogAccessibility } from '@/hooks/useDialogAccessibility';
import { useUnsavedDraft } from '@/hooks/useUnsavedDraft';
import { DataTable, Column } from '@/components/common/DataTable';
import { FilterBar } from '@/components/common/FilterBar';
import { RecordInspector } from '@/components/common/RecordInspector';
import { RecordIdentifier, StatusBadge, PriorityBadge } from '@/components/common/Badges';
import { LoadingState, EmptyState, ErrorState } from '@/components/common/StateViews';
import { apiClient } from '@/lib/api-client';
import { useAuth } from '@/contexts/AuthContext';
import { usePreferences } from '@/contexts/PreferencesContext';
import { getQueueInspectorCopy } from '@/lib/queue-inspector-copy';
import { Cpu, Plus, RefreshCw, X, ArrowRight, Eye, Hash } from 'lucide-react';
import type { ForensicAnalysisListItemDto, ForensicAnalysisType, ForensicPriority } from '@cyris/contracts';

export default function ForensicsListPage() {
  const {eventId}=useParams<{eventId:string}>();
  const {currentUser,viewAs,loading,hasPermission}=useAuth();
  if(loading)return <AppShell><LoadingState message="Loading workspace…"/></AppShell>;
  return <ForensicsWorkspace key={JSON.stringify([eventId,currentUser?.user.id,viewAs?.id,hasPermission('forensics.request',eventId)])} eventId={eventId}/>;
}
function ForensicsWorkspace({eventId}:{eventId:string}) {
  const router = useRouter();
  const { hasPermission,viewAs } = useAuth();
  const { formatDate,locale } = usePreferences();
  const cs=locale==='cs';
  const tr=(en:string,cz:string,de:string,pl:string)=>locale==='cs'?cz:locale==='de'?de:locale==='pl'?pl:en;
  const searchParams = useSearchParams();
  const sourceEvidence = searchParams.get('fromEvidence');
  const [selectedId, setSelectedId] = useState<string | null>(() => searchParams.get('selected'));
  const qCopy = getQueueInspectorCopy(locale);
  const [scope,setScope]=useState<'all'|'requested'|'assigned'>('all');
  const [units,setUnits]=useState<Array<{id:string;name:string}>>([]),[unitId,setUnitId]=useState(''),[unitsLoading,setUnitsLoading]=useState(false);

  const [unitsError,setUnitsError]=useState(false),[unitsAttempt,setUnitsAttempt]=useState(0);
  const [analyses, setAnalyses] = useState<ForensicAnalysisListItemDto[]>([]);
  const [page,setPage]=useState(1),[total,setTotal]=useState(0);
  const pageSize=25;
  const requestSequence=React.useRef(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Filters
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [typeFilter, setTypeFilter] = useState('');

  // Modal: Request Analysis
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  useDialogAccessibility(showCreateModal, () => { if (!submitting) setShowCreateModal(false); });
  const [formError, setFormError] = useState<string | null>(null);
  const [formData, setFormData] = useState<{
    analysisType: ForensicAnalysisType;
    priority: ForensicPriority;
    purpose: string;
    methodology: string;
    evidenceId?: string;
    deviceId?: string;
  }>({
    analysisType: 'DISK_IMAGE',
    priority: 'MEDIUM',
    purpose: '',
    methodology: '',
    evidenceId: '',
    deviceId: '',
  });

  const canRequest = !viewAs&&hasPermission('forensics.request',eventId);
  const alive=React.useRef(true);
  useEffect(()=>{alive.current=true;return()=>{alive.current=false;};},[]);
  const isForensicDraftDirty = Boolean(
    formData.purpose.trim() ||
      formData.methodology.trim() ||
      formData.evidenceId?.trim() ||
      formData.deviceId?.trim() ||
      formData.analysisType !== 'DISK_IMAGE' ||
      formData.priority !== 'MEDIUM'
  );
  const { hasRestoredDraft: hasForensicDraft, clearDraft: clearForensicDraft } = useUnsavedDraft({
    storageKey: `forensics-create:${eventId}`,
    value: formData,
    isDirty: isForensicDraftDirty,
    onRestore: (saved) => {
      setFormData({
        analysisType: saved.analysisType ?? 'DISK_IMAGE',
        priority: saved.priority ?? 'MEDIUM',
        purpose: saved.purpose ?? '',
        methodology: saved.methodology ?? '',
        evidenceId: saved.evidenceId ?? '',
        deviceId: saved.deviceId ?? '',
      });
    },
  });

  useEffect(()=>{
    if(!showCreateModal||!canRequest)return;
    let active=true;
    setUnitsLoading(true);setUnitsError(false);setUnits([]);setUnitId('');
    void apiClient.getForensicUnits(eventId).then(r=>{
      if(!active)return;
      if(!r.ok||!r.data){setUnitsError(true);return;}
      setUnits(r.data);if(r.data.length===1)setUnitId(r.data[0]!.id);
    }).catch(()=>{if(active)setUnitsError(true);}).finally(()=>{if(active)setUnitsLoading(false);});
    return()=>{active=false;};
  },[showCreateModal,canRequest,eventId,unitsAttempt]);
  useEffect(()=>{if(!sourceEvidence||!canRequest)return;let active=true;void apiClient.getEvidenceItem(eventId,encodeURIComponent(sourceEvidence)).then(r=>{if(!active)return;const record=r.data?.evidence??r.data;if(r.ok&&record?.id===sourceEvidence){setFormData(old=>({...old,evidenceId:record.id}));setShowCreateModal(true);}else setError(cs?'Důkaz se nepodařilo načíst.':'Evidence unavailable.');router.replace(`/events/${eventId}/forensics`,{scroll:false});});return()=>{active=false;};},[sourceEvidence,canRequest,eventId,router,cs]);
  const fetchAnalyses = async () => {
    const sequence=++requestSequence.current;
    setLoading(true);setError(null);setAnalyses([]);setTotal(0);
    try {
      const res = await apiClient.listForensicAnalyses(eventId,{mine:scope==='all'?undefined:scope,page,limit:pageSize,
        status:statusFilter||undefined,analysisType:typeFilter||undefined,search:search.trim().slice(0,200)||undefined});
      if(!alive.current||sequence!==requestSequence.current)return;
      if (res.ok && res.data) {
        setAnalyses(res.data.items);setTotal(res.data.total);
        const last=Math.max(1,Math.ceil(res.data.total/pageSize));
        if(page>last)setPage(last);
      } else setError(res.error || 'Failed to load forensic analysis queue');
    } catch (err: unknown) {
      if(alive.current&&sequence===requestSequence.current)setError(err instanceof Error?err.message:'Network error');
    } finally {
      if(alive.current&&sequence===requestSequence.current)setLoading(false);
    }
  };

  useEffect(() => {
    if(eventId)void fetchAnalyses();
    return()=>{requestSequence.current++;};
  }, [eventId,scope,page,statusFilter,typeFilter,search]);

  const filteredAnalyses=analyses;

  const handleCreateAnalysis = async (e: React.FormEvent) => {
    e.preventDefault();
    if(!canRequest||submitting||unitsLoading||unitsError||!units.some(unit=>unit.id===unitId))return;
    if (!formData.purpose.trim()) {
      setFormError(tr("Purpose / description is required","Účel rozboru je povinný","Der Untersuchungszweck ist erforderlich","Cel analizy jest wymagany"));
      return;
    }

    setSubmitting(true);
    setFormError(null);
    try {
      const payload: any = {
        analysisType: formData.analysisType,
        priority: formData.priority,
        purpose: formData.purpose.trim(),assignedUnitId:unitId,
      };
      if (formData.methodology.trim()) payload.methodology = formData.methodology.trim();
      if (formData.evidenceId?.trim()) payload.evidenceIds = [formData.evidenceId.trim()];
      if (formData.deviceId?.trim()) payload.deviceIds = [formData.deviceId.trim()];

      const res = await apiClient.createForensicAnalysis(eventId, payload);
      if(!alive.current)return;
      if (res.ok && res.data) {
        clearForensicDraft();
        setShowCreateModal(false);
        setFormData({
          analysisType: 'DISK_IMAGE',
          priority: 'MEDIUM',
          purpose: '',
          methodology: '',
          evidenceId: '',
          deviceId: '',
        });
        fetchAnalyses();
        router.push(`/events/${eventId}/forensics/${res.data.id}`);
      } else {
        setFormError(res.error || tr("Failed to request analysis","Žádost se nepodařilo odeslat","Analyseanfrage konnte nicht gesendet werden","Nie udało się wysłać wniosku"));
      }
    } catch (err: any) {
      setFormError(err.message || 'Network error');
    } finally {
      setSubmitting(false);
    }
  };

  const columns: Column<ForensicAnalysisListItemDto>[] = [
    {
      header: tr('Identifier', 'Identifikátor', 'Kennung', 'Identyfikator'),
      accessor: (row) => <RecordIdentifier value={row.analysisNumber} />,
      width: '120px',
    },
    {
      header: tr('Analysis Type', 'Typ analýzy', 'Analysetyp', 'Typ analizy'),
      accessor: (row) => (
        <span className="badge badge-neutral" style={{ fontSize: '11px', fontFamily: 'monospace' }}>
          {row.analysisType.replace(/_/g, ' ')}
        </span>
      ),
      width: '160px',
    },
    {
      header: tr('Purpose / Focus', 'Účel / zaměření', 'Zweck / Fokus', 'Cel / zakres'),
      accessor: (row) => (
        <div>
          <div style={{ fontWeight: 500, color: 'var(--text-primary)' }}>
            {row.purpose || tr('No purpose specified', 'Účel neuveden', 'Kein Zweck angegeben', 'Nie określono celu')}
          </div>
          {row.conclusion && (
            <div style={{ fontSize: '12px', color: 'var(--text-secondary)', marginTop: '2px' }}>
              {tr('Conclusion', 'Závěr', 'Fazit', 'Wniosek')}: {row.conclusion.slice(0, 80)}...
            </div>
          )}
        </div>
      ),
    },
    {
      header: tr('Priority', 'Priorita', 'Priorität', 'Priorytet'),
      accessor: (row) => <PriorityBadge priority={row.priority} />,
      width: '100px',
    },
    {
      header: tr('Status', 'Stav', 'Status', 'Status'),
      accessor: (row) => <StatusBadge status={row.status} />,
      width: '130px',
    },
    {
      header: tr('Requested', 'Zadáno', 'Angefordert', 'Zlecono'),
      accessor: (row) => (
        <span style={{ fontSize: '12px', color: 'var(--text-secondary)' }}>
          {formatDate(row.requestedAt)}
        </span>
      ),
      width: '110px',
    },
    {
      header: '',
      accessor: (row) => {
        const isSelected = selectedId === row.id;
        return (
          <div style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
            <button
              type="button"
              className={`${workStyles.rowInspectBtn} ${isSelected ? workStyles.rowInspectBtnActive : ''}`}
              aria-pressed={isSelected}
              aria-label={`${qCopy.inspect}: ${row.analysisNumber}`}
              onClick={(e) => {
                e.stopPropagation();
                setSelectedId((prev) => (prev === row.id ? null : row.id));
              }}
            >
              <Eye size={13} />
              {qCopy.inspect}
            </button>
            <Link
              href={`/events/${eventId}/forensics/${row.id}`}
              className="btn btn-secondary btn-sm"
              style={{ padding: '3px 8px' }}
            >
              {tr('View', 'Otevřít', 'Öffnen', 'Otwórz')} <ArrowRight size={13} style={{ marginLeft: '4px' }} />
            </Link>
          </div>
        );
      },
      width: '185px',
    },
  ];

  return (
    <AppShell
      breadcrumbs={[
        { label: tr('Operation', 'Operace', 'Einsatz', 'Operacja'), href: `/events/${eventId}/overview` },
        { label: tr('Digital forensics', 'Digitální forenzika', 'Digitale Forensik', 'Informatyka śledcza'), href: `/events/${eventId}/forensics` },
      ]}
    >
      <div className={workStyles.page}>
        <header className={workStyles.header}>
          <div className={workStyles.heading}>
            <h1>{tr('Digital forensics', 'Digitální forenzní analýza', 'Digitale Forensik', 'Informatyka śledcza')}</h1>
            <p>{tr('Requests, specialist analyses, assignments and results.', 'Žádanky, odborné rozbory, přidělení a výsledky.', 'Anfragen, Fachanalysen, Zuweisungen und Ergebnisse.', 'Zlecenia, analizy specjalistyczne, przydziały i wyniki.')}</p>
          </div>
          <div className={workStyles.actions}>
            <Link href={`/events/${eventId}/forensics/indicators`} className="btn btn-secondary">
              <Hash size={14} style={{ marginRight: '6px' }} />
              {tr('Technical indicators', 'Technické indikátory', 'Technische Indikatoren', 'Wskaźniki techniczne')}
            </Link>
            <button className="btn btn-secondary" onClick={fetchAnalyses} title={tr('Refresh analysis queue', 'Obnovit žádanky', 'Warteschlange aktualisieren', 'Odśwież kolejkę')} aria-label={tr('Refresh analysis queue', 'Obnovit žádanky', 'Warteschlange aktualisieren', 'Odśwież kolejkę')}>
              <RefreshCw size={14} />
            </button>
            {canRequest && (
              <button className="btn btn-primary" onClick={() => setShowCreateModal(true)}>
                <Plus size={14} style={{ marginRight: '6px' }} />
                {tr('Request forensic analysis', 'Zadat forenzní rozbor', 'Forensische Analyse anfordern', 'Zleć analizę kryminalistyczną')}
              </button>
            )}
          </div>
        </header>

        {hasForensicDraft && canRequest && !showCreateModal && (
          <div className="draft-notice" role="status">
            <span>
              {tr(
                'An unsaved forensic analysis request draft was restored.',
                'Rozpracovaná žádanka o forenzní analýzu byla obnovena.',
                'Ein ungespeicherter Entwurf für eine forensische Analyse wurde wiederhergestellt.',
                'Przywrócono niezapisaną wersję roboczą zlecenia kryminalistycznego.'
              )}
            </span>
            <div style={{ display: 'flex', gap: '8px', flexShrink: 0 }}>
              <button type="button" className="btn btn-secondary" style={{ fontSize: '11px', padding: '3px 10px' }} onClick={() => setShowCreateModal(true)}>
                {tr('Open draft', 'Otevřít koncept', 'Entwurf öffnen', 'Otwórz wersję roboczą')}
              </button>
              <button
                type="button"
                className="btn btn-ghost"
                style={{ fontSize: '11px', padding: '3px 8px' }}
                onClick={() => {
                  clearForensicDraft();
                  setFormData({
                    analysisType: 'DISK_IMAGE',
                    priority: 'MEDIUM',
                    purpose: '',
                    methodology: '',
                    evidenceId: '',
                    deviceId: '',
                  });
                }}
              >
                {tr('Discard', 'Zahodit', 'Verwerfen', 'Odrzuć')}
              </button>
            </div>
          </div>
        )}

        <div className={workStyles.views} role="group" aria-label={tr('Work view', 'Pracovní pohled', 'Arbeitsansicht', 'Widok pracy')}>{(['all','requested','assigned'] as const).map(value=><button key={value} className={workStyles.view} aria-pressed={scope===value} onClick={()=>{setScope(value);setPage(1);}}>{value==='all'?tr('All accessible','Vše dostupné','Alle zugänglichen','Wszystkie dostępne'):value==='requested'?tr('My requests','Moje žádanky','Meine Anfragen','Moje zlecenia'):tr('My work and unclaimed team requests','Moje práce a nepřevzaté žádanky týmu','Meine Arbeit & offene Teamanfragen','Moja praca i nieprzypisane zlecenia zespołu')}</button>)}</div>
        <FilterBar
          searchValue={search}
          onSearchChange={value=>{setSearch(value);setPage(1);}}
          searchPlaceholder={tr('Search identifier, purpose or type…','Hledat identifikátor, účel nebo typ…','Kennung, Zweck oder Typ suchen…','Szukaj identyfikatora, celu lub typu…')}
          filters={[
            {
              label: tr('Status', 'Stav', 'Status', 'Status'),
              value: statusFilter,
              options: [
                { label: tr('All Statuses', 'Všechny stavy', 'Alle Status', 'Wszystkie statusy'), value: '' },
                { label: tr('Requested', 'Zadáno', 'Angefordert', 'Zlecono'), value: 'REQUESTED' },
                { label: tr('Accepted', 'Přijato', 'Angenommen', 'Przyjęto'), value: 'ACCEPTED' },
                { label: tr('In Progress', 'Probíhá', 'In Bearbeitung', 'W toku'), value: 'IN_PROGRESS' },
                { label: tr('Completed', 'Dokončeno', 'Abgeschlossen', 'Zakończono'), value: 'COMPLETED' },
                { label: tr('Approved', 'Schváleno', 'Freigegeben', 'Zatwierdzono'), value: 'APPROVED' },
                { label: tr('Rejected', 'Zamítnuto', 'Abgelehnt', 'Odrzucono'), value: 'REJECTED' },
                { label: tr('Cancelled', 'Zrušeno', 'Storniert', 'Anulowano'), value: 'CANCELLED' },
              ],
              onChange: value=>{setStatusFilter(value);setPage(1);},
            },
            {
              label: tr('Analysis Type', 'Typ analýzy', 'Analysetyp', 'Typ analizy'),
              value: typeFilter,
              options: [
                { label: tr('All Types', 'Všechny typy', 'Alle Typen', 'Wszystkie typy'), value: '' },
                { label: tr('Disk Image', 'Obraz disku', 'Datenträgerabbild', 'Obraz dysku'), value: 'DISK_IMAGE' },
                { label: tr('File Analysis', 'Analýza souborů', 'Dateianalyse', 'Analiza plików'), value: 'FILE_ANALYSIS' },
                { label: tr('Memory Analysis', 'Analýza paměti', 'Speicheranalyse', 'Analiza pamięci'), value: 'MEMORY_ANALYSIS' },
                { label: tr('Network Analysis', 'Síťová analýza', 'Netzwerkanalyse', 'Analiza sieci'), value: 'NETWORK_ANALYSIS' },
                { label: tr('Mobile Device', 'Mobilní zařízení', 'Mobilgerät', 'Urządzenie mobilne'), value: 'MOBILE_DEVICE' },
                { label: tr('Malware Analysis', 'Analýza malwaru', 'Malware-Analyse', 'Analiza złośliwego oprogramowania'), value: 'MALWARE_ANALYSIS' },
                { label: tr('Log Analysis', 'Analýza logů', 'Protokollanalyse', 'Analiza logów'), value: 'LOG_ANALYSIS' },
                { label: tr('Account Analysis', 'Analýza účtu', 'Kontoanalyse', 'Analiza konta'), value: 'ACCOUNT_ANALYSIS' },
                { label: tr('Other', 'Jiné', 'Sonstiges', 'Inne'), value: 'OTHER' },
              ],
              onChange: value=>{setTypeFilter(value);setPage(1);},
            },
          ]}
        />

        {loading ? (
          <LoadingState message={tr('Loading forensic analyses...', 'Načítání forenzních žádanek…', 'Forensische Analysen werden geladen…', 'Wczytywanie analiz kryminalistycznych…')} />
        ) : error ? (
          <ErrorState message={error} onRetry={fetchAnalyses} />
        ) : filteredAnalyses.length === 0 ? (
          <EmptyState
            title={tr('No Forensic Analyses Found', 'Žádné forenzní žádanky', 'Keine forensischen Analysen gefunden', 'Brak zleceń kryminalistycznych')}
            description={
              search || statusFilter || typeFilter
                ? tr('No analyses match the current filters.', 'Aktuálním filtrům neodpovídají žádné žádanky.', 'Keine Analysen entsprechen den aktuellen Filtern.', 'Żadne analizy nie pasują do bieżących filtrów.')
                : tr('No accessible requests in this view. Check membership, role and assignment with the organizer.', 'Nemáte žádné dostupné žádanky v tomto zobrazení. Ověřte členství, roli a přidělení s organizátorem.', 'Keine zugänglichen Anfragen in dieser Ansicht. Prüfen Sie Mitgliedschaft, Rolle und Zuweisung.', 'Brak dostępnych zleceń w tym widoku. Zweryfikuj członkostwo, rolę i przydział z organizatorem.')
            }
            action={
              canRequest ? (
                <button className="btn btn-primary btn-sm" onClick={() => setShowCreateModal(true)}>
                  <Plus size={14} style={{ marginRight: '6px' }} />
                  {tr('Request forensic analysis', 'Zadat forenzní rozbor', 'Forensische Analyse anfordern', 'Zleć analizę kryminalistyczną')}
                </button>
              ) : undefined
            }
          />
        ) : (() => {
          const selectedAnalysis = filteredAnalyses.find((row) => row.id === selectedId) ?? null;
          const tableNode = (
            <div className={workStyles.splitPanel} style={selectedAnalysis ? undefined : { marginTop: '16px' }}>
              <DataTable
                columns={columns}
                data={filteredAnalyses}
                keyExtractor={(row) => row.id}
                selectedRowId={selectedAnalysis?.id ?? null}
                onRowSelect={(row) => {
                  if (selectedId) setSelectedId(row.id);
                }}
                onRowClick={(row) => router.push(`/events/${eventId}/forensics/${row.id}`)}
              />
            </div>
          );
          if (!selectedAnalysis) return tableNode;
          return (
            <div className={workStyles.splitWorkspace} style={{ marginTop: '16px' }}>
              <div className={workStyles.splitMain}>{tableNode}</div>
              <div className={workStyles.splitInspector}>
                <RecordInspector
                  title={selectedAnalysis.analysisNumber || qCopy.previewTitle}
                  isOpen
                  onClose={() => setSelectedId(null)}
                  rows={[
                    { label: qCopy.identifier, value: selectedAnalysis.analysisNumber, copyable: true },
                    { label: qCopy.type, value: selectedAnalysis.analysisType.replace(/_/g, ' ') },
                    { label: qCopy.requestedAt, value: formatDate(selectedAnalysis.requestedAt) },
                  ]}
                  actions={
                    <div className={workStyles.inspectorActions}>
                      <Link href={`/events/${eventId}/forensics/${selectedAnalysis.id}`} className="btn btn-primary btn-sm">
                        {qCopy.openFullRecord} <ArrowRight size={13} />
                      </Link>
                      <Link href={`/events/${eventId}/forensics/${selectedAnalysis.id}/indicators`} className="btn btn-secondary btn-sm">
                        {qCopy.openIndicators}
                      </Link>
                    </div>
                  }
                >
                  <div className={workStyles.inspectorBadges}>
                    <StatusBadge status={selectedAnalysis.status} />
                    <PriorityBadge priority={selectedAnalysis.priority} />
                  </div>
                  <div className={workStyles.inspectorSection}>
                    <h4 className={workStyles.inspectorSectionTitle}>{qCopy.purpose}</h4>
                    <p className={workStyles.inspectorSummary}>
                      {selectedAnalysis.purpose || qCopy.noDescription}
                    </p>
                  </div>
                  {selectedAnalysis.conclusion && (
                    <div className={workStyles.inspectorSection}>
                      <h4 className={workStyles.inspectorSectionTitle}>{tr('Conclusion', 'Závěr', 'Fazit', 'Wniosek')}</h4>
                      <p className={workStyles.inspectorSummary}>{selectedAnalysis.conclusion}</p>
                    </div>
                  )}
                  <p className={workStyles.inspectorHint}>{qCopy.keyboardHint}</p>
                </RecordInspector>
              </div>
            </div>
          );
        })()}

        {!loading&&!error&&total>0&&<nav aria-label={cs?'Stránkování žádanek':'Queue pagination'} style={{display:'flex',gap:12,alignItems:'center',justifyContent:'flex-end',marginTop:16,flexWrap:'wrap'}}>
          <span>{cs?'Dostupných žádanek':'Accessible requests'}: {total}</span>
          <button className="btn btn-secondary" disabled={page<=1} onClick={()=>setPage(p=>p-1)}>{cs?'Předchozí':'Previous'}</button>
          <span>{page} / {Math.max(1,Math.ceil(total/pageSize))}</span>
          <button className="btn btn-secondary" disabled={page*pageSize>=total} onClick={()=>setPage(p=>p+1)}>{cs?'Další':'Next'}</button>
        </nav>}

        {/* Modal: Request forensic analysis */}
        {showCreateModal && canRequest && (
          <div className="modal-backdrop" role="presentation">
            <div className="modal-dialog" role="dialog" aria-modal="true" aria-label={cs?'Zadat forenzní rozbor':'Request forensic analysis'} style={{ maxWidth: '580px' }}>
              <div className="modal-header">
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <Cpu size={18} style={{ color: 'var(--color-accent-ops)' }} />
                  <h3 className="modal-title">{cs?'Zadat forenzní rozbor':'Request forensic analysis'}</h3>
                </div>
                <button
                  className="btn btn-ghost btn-sm"
                  type="button"
                  disabled={submitting}
                  aria-label={tr("Close","Zavřít","Schließen","Zamknij")}
                  onClick={() => setShowCreateModal(false)}
                  style={{ padding: '4px' }}
                >
                  <X size={16} />
                </button>
              </div>

              <form onSubmit={handleCreateAnalysis}>
                <div style={{marginBottom:14}}>
                  <label>{tr("Responsible team","Odpovědný tým","Zuständiges Team","Zespół odpowiedzialny")}
                    <select className="input-field" style={{display:'block',width:'100%'}} value={unitId} disabled={unitsLoading||unitsError||submitting} required onChange={e=>setUnitId(e.target.value)}>
                      <option value="">{unitsLoading?tr("Loading…","Načítám…","Wird geladen…","Ładowanie…"):tr("Select team","Vyberte tým","Team auswählen","Wybierz zespół")}</option>
                      {units.map(u=><option key={u.id} value={u.id}>{u.name}</option>)}
                    </select>
                  </label>
                  {!unitsLoading&&unitsError&&<div>
                    <p role="alert">{tr("Unable to load eligible teams. Your draft is retained.","Dostupné týmy se nepodařilo načíst. Rozpracovaná žádost zůstává zachována.","Berechtigte Teams konnten nicht geladen werden. Ihr Entwurf bleibt erhalten.","Nie udało się wczytać uprawnionych zespołów. Wersja robocza została zachowana.")}</p>
                    <button type="button" className="btn btn-secondary btn-sm" disabled={submitting} onClick={()=>setUnitsAttempt(n=>n+1)}>{tr("Retry","Zkusit znovu","Erneut versuchen","Spróbuj ponownie")}</button>
                  </div>}
                  {!unitsLoading&&!unitsError&&!units.length&&<p role="alert">{tr("No available digital forensics team configured.","Žádný dostupný tým s oprávněním pro digitální forenzní analýzu.","Kein verfügbares Team für digitale Forensik konfiguriert.","Nie skonfigurowano dostępnego zespołu informatyki śledczej.")}</p>}
                  <p style={{fontSize:12}}>{tr("An eligible examiner is assigned automatically based on workload.","Pracovník bude vybrán automaticky podle vytížení.","Eine berechtigte Fachkraft wird automatisch nach Auslastung zugewiesen.","Uprawniony specjalista zostanie przydzielony automatycznie według obciążenia.")}</p>
                </div>
                <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
                  {formError && (
                    <div
                      style={{
                        padding: '10px 14px',
                        borderRadius: '4px',
                        background: 'rgba(239, 68, 68, 0.1)',
                        border: '1px solid var(--color-danger)',
                        color: 'var(--color-danger)',
                        fontSize: '13px',
                      }}
                    >
                      {formError}
                    </div>
                  )}

                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
                    <div>
                      <label className="field-label" htmlFor="forensic-request-type">{tr("Analysis Type *","Typ analýzy *","Analysetyp *","Rodzaj analizy *")}</label>
                      <select
                        className="field-input"
                        id="forensic-request-type" disabled={submitting} value={formData.analysisType}
                        onChange={(e) =>
                          setFormData({ ...formData, analysisType: e.target.value as ForensicAnalysisType })
                        }
                      >
                        <option value="DISK_IMAGE">{tr("Disk Image Analysis","Analýza obrazu disku","Datenträgerabbildanalyse","Analiza obrazu dysku")}</option>
                        <option value="FILE_ANALYSIS">{tr("File Analysis","Analýza souborů","Dateianalyse","Analiza plików")}</option>
                        <option value="MEMORY_ANALYSIS">{tr("Memory Analysis","Analýza paměti","Speicheranalyse","Analiza pamięci")}</option>
                        <option value="NETWORK_ANALYSIS">{tr("Network Packet Analysis","Analýza síťového provozu","Netzwerkpaketanalyse","Analiza pakietów sieciowych")}</option>
                        <option value="MOBILE_DEVICE">{tr("Mobile Device Extraction","Extrakce dat z mobilního zařízení","Mobilgeräteextraktion","Ekstrakcja danych z urządzenia mobilnego")}</option>
                        <option value="MALWARE_ANALYSIS">{tr("Malware Analysis","Analýza malwaru","Schadsoftwareanalyse","Analiza złośliwego oprogramowania")}</option>
                        <option value="LOG_ANALYSIS">{tr("Log Analysis","Analýza logů","Protokollanalyse","Analiza dzienników")}</option>
                        <option value="ACCOUNT_ANALYSIS">{tr("Account Analysis","Analýza účtu","Kontenanalyse","Analiza konta")}</option>
                        <option value="OTHER">{tr("Other Technical Analysis","Jiná technická analýza","Andere technische Analyse","Inna analiza techniczna")}</option>
                      </select>
                    </div>

                    <div>
                      <label className="field-label" htmlFor="forensic-request-priority">{tr("Priority","Priorita","Priorität","Priorytet")}</label>
                      <select
                        className="field-input"
                        id="forensic-request-priority" disabled={submitting} value={formData.priority}
                        onChange={(e) =>
                          setFormData({ ...formData, priority: e.target.value as ForensicPriority })
                        }
                      >
                        <option value="LOW">{tr("Low","Nízká","Niedrig","Niski")}</option>
                        <option value="MEDIUM">{tr("Medium","Střední","Mittel","Średni")}</option>
                        <option value="HIGH">{tr("High","Vysoká","Hoch","Wysoki")}</option>
                        <option value="CRITICAL">{tr("Critical","Kritická","Kritisch","Krytyczny")}</option>
                      </select>
                    </div>
                  </div>

                  <div>
                    <label className="field-label" htmlFor="forensic-request-purpose">{tr("Purpose / Focus *","Účel / zaměření *","Zweck / Schwerpunkt *","Cel / zakres *")}</label>
                    <textarea
                      className="field-input"
                      rows={3}
                      placeholder="e.g. Extract chat logs, browser history, and identify persistence mechanisms on acquired laptop image."
                      id="forensic-request-purpose" disabled={submitting} value={formData.purpose}
                      onChange={(e) => setFormData({ ...formData, purpose: e.target.value })}
                      required
                    />
                  </div>

                  <div>
                    <label className="field-label" htmlFor="forensic-request-method">{tr("Suggested Methodology / Toolchain (optional)","Navržený postup / nástroje (nepovinné)","Vorgeschlagene Methode / Werkzeuge (optional)","Sugerowana metodyka / narzędzia (opcjonalnie)")}</label>
                    <input
                      type="text"
                      className="field-input"
                      placeholder="e.g. Autopsy / Volatility 3 / Wireshark / Ghidra"
                      id="forensic-request-method" disabled={submitting} value={formData.methodology}
                      onChange={(e) => setFormData({ ...formData, methodology: e.target.value })}
                    />
                  </div>

                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
                    <ResourcePicker eventId={eventId} types="evidence" label="Evidence item (optional)" placeholder="Search by evidence number or title…" value={formData.evidenceId??''} disabled={submitting} onChange={id=>setFormData(old=>({...old,evidenceId:id}))}/>
                    <ResourcePicker eventId={eventId} types="device" label="Device (optional)" placeholder="Search by device name or identifier…" value={formData.deviceId??''} disabled={submitting} onChange={id=>setFormData(old=>({...old,deviceId:id}))}/>
                  </div>
                </div>

                <div className="modal-footer" style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px' }}>
                  <button
                    type="button"
                    className="btn btn-secondary"
                    onClick={() => setShowCreateModal(false)}
                    disabled={submitting}
                  >
                    {tr("Cancel","Zrušit","Abbrechen","Anuluj")}
                  </button>
                  <button type="submit" className="btn btn-primary" disabled={submitting||unitsLoading||unitsError||!units.some(unit=>unit.id===unitId)}>
                    {submitting ? tr("Submitting...","Odesílám…","Wird gesendet…","Wysyłanie…") : tr("Submit Request","Odeslat žádost","Anfrage senden","Wyślij wniosek")}
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}
      </div>
    </AppShell>
  );
}
