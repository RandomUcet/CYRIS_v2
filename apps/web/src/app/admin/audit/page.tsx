'use client';

import React, { useEffect, useRef, useState } from 'react';
import { AppShell } from '@/components/layout/AppShell';
import { DataTable, Column } from '@/components/common/DataTable';
import { FilterBar } from '@/components/common/FilterBar';
import { RecordInspector } from '@/components/common/RecordInspector';
import { RecordIdentifier } from '@/components/common/Badges';
import { LoadingState, EmptyState, ErrorState } from '@/components/common/StateViews';
import { auditActionLabel,auditOutcomeLabel } from '@/lib/audit-labels';
import { apiClient } from '@/lib/api-client';
import { useAuth } from '@/contexts/AuthContext';
import { usePreferences } from '@/contexts/PreferencesContext';
import { ShieldAlert, RefreshCw, Layers, FileCode, CheckCircle, AlertOctagon } from 'lucide-react';

import type { AuditEventItem as AuditEntry } from '@cyris/contracts';

const AUDIT_PAGE_SIZE = 100;

export default function AdminAuditPage() {
  const {currentUser,viewAs,loading}=useAuth();
  if(loading)return <AppShell><LoadingState message="Loading audit workspace…"/></AppShell>;
  const permissions=currentUser?.platformPermissions??[];
  if(!currentUser||viewAs||!permissions.some(p=>p==='audit.read'||p==='platform.manage'))return <AppShell><ErrorState message="Audit access required"/></AppShell>;
  return <AuditWorkspace key={JSON.stringify([currentUser.user.id,permissions])} platformAdmin={permissions.includes('platform.manage')}/>;
}
function AuditWorkspace({platformAdmin}:{platformAdmin:boolean}){
  const { formatTime, formatDate, locale } = usePreferences();
  const cs=locale==='cs';
  const tr=(cz:string,en:string)=>cs?cz:en;
  const displayDate=(stamp:string)=>stamp?formatTime(stamp):'—';
  const actorLabel=(item:AuditEntry)=>item.actorDisplayName||(item.actorUserId?tr('Neznámý účet','Unavailable account'):item.actorType==='SYSTEM'?tr('Systém','System'):item.actorType);
  const resourceLabel=(item:AuditEntry)=>item.resourceDisplayName||(item.resourceType?item.resourceType.replaceAll('_',' '):'—');
  const [entries, setEntries] = useState<AuditEntry[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const auditRequest = useRef(0);
  useEffect(()=>()=>{++auditRequest.current;},[]);
  const [error, setError] = useState<string | null>(null);

  // Filters
  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  useEffect(()=>{
    const timer=window.setTimeout(()=>setDebouncedSearch(search.trim()),300);
    return ()=>window.clearTimeout(timer);
  },[search]);
  const [categoryFilter, setCategoryFilter] = useState('');
  const [outcomeFilter,setOutcomeFilter]=useState('');
  const [page, setPage] = useState(1);
  // null until the browser URL has been read, to avoid fetching an
  // unscoped audit list before applying a deep-linked account filter.
  const [resourceFilter, setResourceFilter] = useState<string | null>(null);
  const [eventFilter,setEventFilter]=useState<string|null>(null);
  useEffect(() => {
    const params=new URLSearchParams(window.location.search);
    const valid=(v:string|null)=>v&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v)?v:'';
    setResourceFilter(valid(params.get('resourceId')));
    setEventFilter(platformAdmin?valid(params.get('eventId')):'');
  }, [platformAdmin]);
  const [selectedEntry, setSelectedEntry] = useState<AuditEntry | null>(null);

  const fetchAudit = async () => {
    if (resourceFilter===null||eventFilter===null) return;
    const request = ++auditRequest.current;
    setLoading(true);
    setSelectedEntry(null);
    setError(null);
    let correctingPage = false;
    try {
      const res = await apiClient.getAudit({
        limit: AUDIT_PAGE_SIZE,
        page,
        resourceId: resourceFilter || undefined,
        eventId:eventFilter||undefined,
        q: debouncedSearch || undefined,
        category: categoryFilter || undefined,
        outcome:outcomeFilter||undefined,
      });

      if (request !== auditRequest.current) return;
      if (res.ok && res.data && Array.isArray(res.data.items) && Number.isSafeInteger(res.data.total) && res.data.total >= 0) {
        const lastPage = Math.max(1, Math.ceil(res.data.total / AUDIT_PAGE_SIZE));
        if (page > lastPage) {
          // A refresh can shrink the current result set. Do not render the old
          // page as an empty audit; load the last valid page with the same filters.
          correctingPage = true;
          setPage(lastPage);
          return;
        }
        setEntries(res.data.items);
        setTotal(res.data.total);
      } else {
        setEntries([]);setTotal(0);
        setError(res.error || 'Failed to load institutional audit log');
      }
    } catch (err: unknown) {
      if (request === auditRequest.current) {
        setEntries([]);setTotal(0);
        setError(err instanceof Error ? err.message : 'Network error');
      }
    } finally {
      if (request === auditRequest.current && !correctingPage) setLoading(false);
    }
  };

  useEffect(() => {
    if(resourceFilter!==null&&eventFilter!==null) void fetchAudit();
  }, [categoryFilter,outcomeFilter,page,resourceFilter,eventFilter,debouncedSearch]);

  // Server-side search is applied BEFORE pagination to the full permitted audit history.
  const filteredEntries = entries;
  const searchPending=search.trim()!==debouncedSearch;

  const columns: Column<AuditEntry>[] = [
    {
      header: tr('Datum a čas','Date and time'),
      accessor: (item) => (
        <span style={{ fontFamily: 'var(--font-mono)', fontSize: '11px', color: 'var(--color-text-dim)' }}>
          <time dateTime={item.occurredAt} title={item.occurredAt}>{displayDate(item.occurredAt)}</time>
        </span>
      ),
      sortKey: 'occurredAt',
      width: '200px',
    },
    {
      header: tr('Kategorie','Category'),
      accessor: (item) => (
        <span
          style={{
            fontSize: '10px',
            fontWeight: 700,
            textTransform: 'uppercase',
            padding: '2px 5px',
            background: 'var(--color-bg-subtle)',
            border: '1px solid var(--color-border-subtle)',
            borderRadius: '3px',
            color: 'var(--color-text-muted)',
          }}
        >
          {item.category}
        </span>
      ),
      width: '120px',
    },
    {
      header: tr('Provedená akce','Action Executed'),
      accessor: (item) => (
        <span style={{ fontWeight: 600, color: 'var(--color-text-main)', fontSize: '12px' }}>
          {auditActionLabel(item.action,cs)}
        </span>
      ),
      sortKey: 'action',
    },
    {
      header: tr('Uživatel / aktér','Actor User'),
      accessor: (item) => (
        <span style={{ fontFamily: 'var(--font-mono)', fontSize: '11px', color: 'var(--color-text-dim)' }}>
          {actorLabel(item)}
        </span>
      ),
      width: '180px',
    },
    {
      header: tr('Cílový záznam','Target Resource'),
      accessor: (item) => (
        item.resourceId ? (
          <span style={{overflowWrap:'anywhere'}}>{resourceLabel(item)}</span>
        ) : (
          <span style={{ color: 'var(--color-text-dim)', fontSize: '11px' }}>—</span>
        )
      ),
      width: '130px',
    },
    {
      header: tr('Výsledek','Outcome'),
      accessor: (item) => (
        <span style={{ fontFamily: 'var(--font-mono)', fontSize: '11px', color: 'var(--color-text-dim)' }}>
          {auditOutcomeLabel(item.outcome,cs)}
        </span>
      ),
      width: '110px',
    },
  ];

  return (
    <AppShell
      breadcrumbs={[
        { label: 'Administration' },
        { label: tr('Bezpečnostní audit','Security & System Audit') },
      ]}
    >
      <div style={{ display: 'flex', flexDirection: 'column', height: '100%', overflow: 'hidden' }}>
        {/* Header */}
        <div
          style={{
            padding: '16px 24px',
            borderBottom: '1px solid var(--color-border-subtle)',
            background: 'var(--color-bg-surface)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
          }}
        >
          <div>
            <h1
              style={{
                margin: 0,
                fontSize: '18px',
                fontWeight: 700,
                color: 'var(--color-text-main)',
                display: 'flex',
                alignItems: 'center',
                gap: '8px',
              }}
            >
              <ShieldAlert size={18} color="var(--color-accent-ops)" />
              {tr('Bezpečnostní audit a historie změn','Security & audit history')}
            </h1>
            <p style={{ margin: '3px 0 0 0', fontSize: '11px', color: 'var(--color-text-dim)' }}>
              {tr('Neměnné události. Jména a názvy odpovídají aktuálním záznamům; technické identifikátory zůstávají v detailu.','Immutable events. Displayed names reflect current records; technical identifiers remain in the inspector.')}
            </p>
          </div>

          <div style={{ display: 'flex', gap: '8px' }}>
            <button
              onClick={fetchAudit}
              className="btn btn-secondary"
              style={{ display: 'inline-flex', alignItems: 'center', gap: '5px', padding: '4px 10px', fontSize: '12px' }}
            >
              <RefreshCw size={13} className={loading ? 'spin' : ''} />
              {tr('Obnovit záznamy','Refresh logs')}
            </button>
          </div>
        </div>

        {resourceFilter&&<div role="status" style={{padding:'10px 24px',background:'var(--bg-surface)',
          borderBottom:'1px solid var(--border-default)',fontSize:'12px',display:'flex',gap:12,alignItems:'center',flexWrap:'wrap'}}>
          {tr('Auditní historie účtu: ','Account audit history: ')}
          <strong>{entries.find(row=>row.resourceId===resourceFilter)?.resourceDisplayName??tr('Vybraný účet','Selected account')}</strong>
          <button type="button" className="btn btn-secondary"
            onClick={()=>{setResourceFilter('');setEventFilter('');setPage(1);setSelectedEntry(null);
              window.history.replaceState(null,'','/admin/audit');}}>
            {tr('Zobrazit všechny záznamy','Show all audit records')}</button>
        </div>}
        {eventFilter&&<div role="status" style={{padding:'10px 24px',borderBottom:'1px solid var(--border-default)',display:'flex',alignItems:'center',gap:12,flexWrap:'wrap'}}>
          <strong>{entries.find(row=>row.originalEventId===eventFilter)?.exerciseName??tr('Audit vybraného cvičení včetně zachované historie','Selected exercise audit including retained history')}</strong>
          <button type="button" className="btn btn-secondary" onClick={()=>{setEventFilter('');setResourceFilter('');setPage(1);setSelectedEntry(null);window.history.replaceState(null,'','/admin/audit');}}>{tr('Zobrazit vše','Show all')}</button>
        </div>}
        {/* Filter Bar */}
        <div style={{ padding: '12px 24px', borderBottom: '1px solid var(--color-border-subtle)' }}>
          <FilterBar
            searchValue={search}
            onSearchChange={value=>{setSearch(value);setPage(1);setSelectedEntry(null);}}
            searchPlaceholder={tr('Hledat akci, uživatele, záznam nebo IP adresu…','Search action, user, resource or IP address…')}
            filters={[
              {
                label: tr('Kategorie','Category'),
                value: categoryFilter,
                options: [
                  { label: tr('Všechny kategorie','All Categories'), value: '' },
                  { label: tr('Identity a účty','Identity and accounts'), value: 'identity' },
                  { label: tr('Oprávnění','Authorization'), value: 'authorization' },
                  { label: tr('Poskytovatelé přihlášení','Login providers'), value: 'integrations' },
                  { label: tr('Členství ve cvičení','Exercise memberships'), value: 'membership' },
                  { label: tr('Scénáře a EXCON','Scenario and EXCON'), value: 'scenario' },
                  { label: tr('Zdravotnická agenda','Medical'), value: 'medical' },
                  { label: tr('Podpora účastníků','Support'), value: 'support' },
                  { label: tr('Provoz systému','System operations'),value:'system' },
                ],
                onChange: value => {setCategoryFilter(value);setPage(1);setSelectedEntry(null);},
              },
              {label:tr('Výsledek','Outcome'),value:outcomeFilter,options:[{label:tr('Všechny výsledky','All outcomes'),value:''},...['SUCCESS','DENIED','FAILURE'].map(value=>({value,label:auditOutcomeLabel(value,cs)}))],onChange:value=>{setOutcomeFilter(value);setPage(1);setSelectedEntry(null);}},
            ]}
            onReset={() => {
              setSearch('');setDebouncedSearch('');setSelectedEntry(null);
              setCategoryFilter('');setOutcomeFilter('');
              setPage(1);
              if(resourceFilter||eventFilter){setResourceFilter('');setEventFilter('');window.history.replaceState(null,'','/admin/audit');}
            }}
            totalResults={!loading && !error && !searchPending ? total : undefined}
          />
        </div>

        {/* Workspace Canvas with Table & Inspector */}
        <div style={{ flex: 1, display: 'flex', position: 'relative', overflow: 'hidden' }}>
          <div style={{ flex: 1, overflowY: 'auto' }}>
            {loading||searchPending ? (
              <div style={{ padding: '40px' }}>
                <LoadingState message={searchPending?tr('Vyhledávám v auditní historii…','Searching full audit history…')
                  :tr('Načítám auditní záznamy…','Loading audit records…')} />
              </div>
            ) : error ? (
              <div style={{ padding: '40px' }}>
                <ErrorState message={error} onRetry={fetchAudit} />
              </div>
            ) : entries.length === 0 ? (
              <EmptyState title={tr('Žádné auditní záznamy','Audit register is empty')} description={tr('Zatím nebyla nalezena žádná zaznamenaná událost.','No audit records found.')} />
            ) : (
              <DataTable
                columns={columns}
                data={filteredEntries}
                keyExtractor={(item) => item.id}
                onRowClick={(item) => setSelectedEntry(item)}
              />
            )}
            {!loading&&!error&&!searchPending&&total>AUDIT_PAGE_SIZE&&<nav aria-label={tr('Stránkování auditních záznamů','Audit pagination')}
              style={{display:'flex',gap:12,alignItems:'center',justifyContent:'center',
                padding:'14px 20px',borderTop:'1px solid var(--border-default)',flexWrap:'wrap'}}>
              <button type="button" className="btn btn-secondary" disabled={page<=1}
                onClick={()=>{setSelectedEntry(null);setPage(value=>Math.max(1,value-1));}}>
                {tr('Předchozí','Previous')}</button>
              <span style={{fontSize:'12px',color:'var(--text-secondary)'}}>
                {tr('Strana','Page')} {page} / {Math.max(1,Math.ceil(total/AUDIT_PAGE_SIZE))}
              </span>
              <button type="button" className="btn btn-secondary" disabled={page>=Math.ceil(total/AUDIT_PAGE_SIZE)}
                onClick={()=>{setSelectedEntry(null);setPage(value=>value+1);}}>
                {tr('Další','Next')}</button>
            </nav>}
          </div>

          {/* Right Inspector: Audit Event Payload Inspector */}
          {selectedEntry && (
            <div
              style={{
                width: '380px',
                background: 'var(--color-bg-surface)',
                borderLeft: '1px solid var(--color-border-subtle)',
                display: 'flex',
                flexDirection: 'column',
                boxShadow: 'var(--shadow-md)',
              }}
            >
              <div
                style={{
                  padding: '12px 16px',
                  background: 'var(--color-bg-panel)',
                  borderBottom: '1px solid var(--color-border-subtle)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                  <FileCode size={14} color="var(--color-accent-ops)" />
                  <span style={{ fontSize: '12px', fontWeight: 600, color: 'var(--color-text-main)' }}>
                    {tr('Detail auditní události','Audit record inspector')}
                  </span>
                </div>
                <button
                  onClick={() => setSelectedEntry(null)}
                  style={{ background: 'none', border: 'none', color: 'var(--color-text-dim)', cursor: 'pointer', fontSize: '11px' }}
                >
                  {tr('Zavřít','Close')}
                </button>
              </div>

              <div style={{ padding: '16px', flex: 1, overflowY: 'auto' }}>
                <div style={{ marginBottom: '14px' }}>
                  <span
                    style={{
                      fontSize: '10px',
                      fontWeight: 700,
                      padding: '2px 6px',
                      background: 'rgba(2, 132, 199, 0.15)',
                      color: 'var(--color-accent-ops)',
                      borderRadius: '3px',
                      textTransform: 'uppercase',
                    }}
                  >
                    {selectedEntry.category}
                  </span>
                  <div style={{ fontSize: '15px', fontWeight: 700, color: 'var(--color-text-main)', marginTop: '6px' }}>
                    {auditActionLabel(selectedEntry.action,cs)}
                  </div>
                </div>

                <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', fontSize: '12px', marginBottom: '16px' }}>
                  <div>
                    <span style={{ color: 'var(--color-text-dim)' }}>{tr('Výsledek','Outcome')}: </span>
                    <strong>{auditOutcomeLabel(selectedEntry.outcome,cs)}</strong>
                  </div>
                  <div>
                    <span style={{ color: 'var(--color-text-dim)' }}>{tr('Datum a čas','Timestamp')}: </span>
                    <span>{displayDate(selectedEntry.occurredAt)}</span>
                  </div>
                  <div>
                    <span style={{ color: 'var(--color-text-dim)' }}>{tr('Aktér','Actor')}: </span>
                    <span style={{ fontFamily: 'var(--font-mono)' }}>{actorLabel(selectedEntry)}</span>
                  </div>
                  <div>
                    <span style={{ color: 'var(--color-text-dim)' }}>{tr('Cílový záznam','Target resource')}: </span>
                    <span style={{ fontFamily: 'var(--font-mono)' }}>{resourceLabel(selectedEntry)}</span>
                  </div>
                  <div>
                    <span style={{ color: 'var(--color-text-dim)' }}>{tr('IP klienta','Client IP')}: </span>
                    <span style={{ fontFamily: 'var(--font-mono)' }}>{selectedEntry.ipAddress || '—'}</span>
                  </div>
                </div>

                {platformAdmin&&selectedEntry.originalEventId&&<div style={{marginBottom:12}}>
                  {!selectedEntry.eventId&&<p>{tr('Cvičení již bylo odstraněno; audit zůstává zachován.','Exercise removed; audit history retained.')}</p>}
                  <button type="button" className="btn btn-secondary" onClick={()=>{const id=selectedEntry.originalEventId!;setEventFilter(id);setResourceFilter('');setPage(1);setSelectedEntry(null);window.history.replaceState(null,'','/admin/audit?eventId='+encodeURIComponent(id));}}>{tr('Celý audit tohoto cvičení','All audit for this exercise')}</button>
                </div>}
                <details style={{marginBottom:12,overflowWrap:'anywhere'}}><summary>{tr('Technické identifikátory','Technical identifiers')}</summary><p>{tr('Akce','Action')}: <code>{selectedEntry.action}</code></p><p>{tr('Záznam','Record')}: <code>{selectedEntry.id}</code></p><p>{tr('Aktér','Actor')}: <code>{selectedEntry.actorUserId??'—'}</code></p><p>{tr('Cíl','Target')}: <code>{selectedEntry.resourceId??'—'}</code></p><p>{tr('Požadavek','Request')}: <code>{selectedEntry.requestId??'—'}</code></p></details>
                <div style={{ borderTop: '1px solid var(--color-border-subtle)', paddingTop: '12px' }}>
                  <div style={{ fontSize: '11px', fontWeight: 700, textTransform: 'uppercase', color: 'var(--color-text-dim)', marginBottom: '8px' }}>
                    {tr('Metainformace události','Audit payload and diff')}
                  </div>
                  <pre
                    style={{
                      margin: 0,
                      padding: '10px',
                      background: 'var(--color-bg-panel)',
                      border: '1px solid var(--color-border-subtle)',
                      borderRadius: 'var(--radius-sm)',
                      fontFamily: 'var(--font-mono)',
                      fontSize: '11px',
                      color: 'var(--color-text-muted)',
                      maxHeight: '300px',
                      overflow: 'auto',
                    }}
                  >
                    {JSON.stringify({metadata:selectedEntry.metadata||{},changes:selectedEntry.changes??null}, null, 2)}
                  </pre>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </AppShell>
  );
}
