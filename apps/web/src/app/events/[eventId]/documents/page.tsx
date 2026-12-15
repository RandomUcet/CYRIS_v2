'use client';

import React, { useCallback, useEffect, useState, useRef, useId } from 'react';
import { useParams, useSearchParams } from 'next/navigation';
import { AppShell } from '@/components/layout/AppShell';
import { DataTable, Column } from '@/components/common/DataTable';
import workStyles from '@/components/common/OperationalWorkspace.module.css';
import styles from './documents.module.css';
import { DocumentItemSchema, DocumentType, DocumentStatus } from '@cyris/contracts';
import { RecordIdentifier, StatusBadge } from '@/components/common/Badges';
import { LoadingState, EmptyState, ErrorState } from '@/components/common/StateViews';
import { apiClient } from '@/lib/api-client';
import { useAuth } from '@/contexts/AuthContext';
import { usePreferences } from '@/contexts/PreferencesContext';
import { FileText, Upload, Download, RefreshCw, X, History, FileCheck } from 'lucide-react';
import type { DocumentItem, DocumentDetail } from '@cyris/contracts';

const UploadedDocumentIdentity = DocumentItemSchema.pick({ id: true, eventId: true });

/** Native modal top layer also isolates the nested version editor from its parent. */
function DocumentDialog({children,title,onClose,restoreFocus,busy=false,drawer=false}:{children:React.ReactNode;title:string;onClose:()=>void;restoreFocus?:()=>void;busy?:boolean;drawer?:boolean}){
  const ref=useRef<HTMLDialogElement>(null);
  useEffect(()=>{
    const dialog=ref.current;
    if(!dialog)return;
    const previous=document.activeElement instanceof HTMLElement?document.activeElement:null;
    dialog.showModal();
    return()=>{
      dialog.close();
      if(restoreFocus)restoreFocus();else if(previous?.isConnected)previous.focus();
    };
  },[restoreFocus]);
  return <dialog ref={ref} aria-label={title} className={drawer?styles.drawer:styles.modal} onCancel={event=>{event.preventDefault();if(!busy)onClose();}}>{children}</dialog>;
}
export default function DocumentsPage(){
  const {eventId}=useParams<{eventId:string}>();
  const {currentUser,viewAs}=useAuth();
  const scope = JSON.stringify([eventId, currentUser?.user.id, viewAs?.id,
    currentUser?.memberships.find(membership => membership.eventId === eventId),
    currentUser?.platformPermissions]);
  return <DocumentsWorkspace key={scope} eventId={eventId}/>;
}
function DocumentsWorkspace({eventId}:{eventId:string}){
  const linkedId = useSearchParams().get('document');
  const openedLink = useRef<string | null>(null);
  const {hasPermission,viewAs}=useAuth();
  const { formatTime, t, locale } = usePreferences();
  const labelValue=(prefix:string,value:string)=>{const key=prefix+value;const label=t(key);return label===key?value:label;};

  const [documents, setDocuments] = useState<DocumentItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Filters
  const [search, setSearch] = useState('');
  const [submitted,setSubmitted]=useState('');
  const [page,setPage]=useState(1);
  const [total,setTotal]=useState(0);
  const pageSize=20;
  const [typeFilter, setTypeFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const listScope = JSON.stringify([submitted, typeFilter, statusFilter, page]);
  const [loadedScope, setLoadedScope] = useState<string | null>(null);
  const scopeReady = loadedScope === listScope;
  const showStaleList = Boolean(error && scopeReady && documents.length);
  const staleNotice = locale === 'cs' ? 'Zobrazeny jsou dokumenty z posledního úspěšného načtení.'
    : locale === 'de' ? 'Dokumente aus der letzten erfolgreichen Aktualisierung werden angezeigt.'
    : locale === 'pl' ? 'Wyświetlono dokumenty z ostatniego udanego wczytania.'
    : 'Showing documents from the last successful refresh.';


  // Selected document detail drawer
  const [selectedDoc, setSelectedDoc] = useState<DocumentDetail | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailFailure, setDetailFailure] = useState<{ retryId: string | null } | null>(null);
  const detailOrigin = useRef<HTMLElement | null>(null);
  const detailRetryButton = useRef<HTMLButtonElement>(null);
  const catalogSearch = useRef<HTMLInputElement>(null);
  const focusDocumentOrigin = useCallback(() => {
    const row = detailOrigin.current;
    if (row?.isConnected && row.tabIndex >= 0) row.focus();
    else catalogSearch.current?.focus();
  }, []);
  useEffect(() => {
    if (detailFailure?.retryId && document.activeElement === detailOrigin.current) {
      detailRetryButton.current?.focus();
    }
  }, [detailFailure]);

  // Upload Document Modal
  const [showUploadModal, setShowUploadModal] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [uploadReceipt, setUploadReceipt] = useState<{ id: string | null } | null>(null);
  const uploadedDocumentButton = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!showUploadModal && uploadReceipt?.id) uploadedDocumentButton.current?.focus();
  }, [showUploadModal, uploadReceipt]);
  const [uploadForm, setUploadForm] = useState({
    title: '',
    description: '',
    documentType: 'REPORT',
    visibility: 'EVENT',
    file: null as File | null,
  });

  // Upload Version Modal
  const [showVersionModal, setShowVersionModal] = useState(false);
  const [versionNote, setVersionNote] = useState('');
  const [versionFile, setVersionFile] = useState<File | null>(null);
  const fieldId=useId();

  const canUpload=!viewAs&&(hasPermission('document.create',eventId)||hasPermission('platform.manage'));
  const canVersion=!viewAs&&(hasPermission('document.version',eventId)||hasPermission('platform.manage'));
  const listRequest=useRef(0),detailRequest=useRef(0);
  const alive=useRef(true);
  const uploadLock=useRef(false);
  useEffect(()=>{alive.current=true;return()=>{alive.current=false;listRequest.current++;detailRequest.current++;};},[]);
  const closeDetail=()=>{if(uploadLock.current)return;detailRequest.current++;setSelectedDoc(null);setDetailLoading(false);setShowVersionModal(false);};

  const fetchDocuments = async () => {
    const request=++listRequest.current;
    setLoading(true);
    setError(null);
    setDetailFailure(null);
    try {
      const res = await apiClient.listDocuments(eventId, {
        documentType: typeFilter || undefined,
        status: statusFilter || undefined,
        q:submitted || undefined,page,limit:pageSize,
      });
      if(!alive.current||request!==listRequest.current)return;
      if (res.ok && res.data && Array.isArray(res.data.items)
        && res.data.items.every(item => item?.eventId === eventId)
        && Number.isSafeInteger(res.data.total) && res.data.total >= 0
        && res.data.page === page && res.data.limit === pageSize) {
        const last=Math.max(1,Math.ceil(res.data.total/pageSize));
        if(page>last){setPage(last);return;}
        setDocuments(res.data.items);setTotal(res.data.total);setLoadedScope(listScope);
      } else {
        if ([401, 403, 404].includes(res.status ?? 0)) {
          setDocuments([]);setTotal(0);setLoadedScope(null);
          detailRequest.current++;setSelectedDoc(null);setDetailLoading(false);
          setShowVersionModal(false);setVersionFile(null);setVersionNote('');
        }
        setError(res.error || t('docs.loadFailed'));
      }
    } catch (err: any) {
      if(alive.current&&request===listRequest.current)setError(err.message || t('docs.networkError'));
    } finally {
      if(alive.current&&request===listRequest.current)setLoading(false);
    }
  };

  useEffect(() => {
    if (eventId) {
      fetchDocuments();
    }
  }, [eventId, typeFilter, statusFilter, submitted, page]);

  const openDocumentDetail = useCallback(async (docId: string, origin?: HTMLElement) => {
    if(uploadLock.current)return;
    if(origin)detailOrigin.current=origin;
    const request=++detailRequest.current;setSelectedDoc(null);setDetailLoading(true);setDetailFailure(null);
    try {
      const res=await apiClient.getDocument(eventId,docId);
      if(!alive.current||request!==detailRequest.current)return;
      if(res.ok&&res.data&&res.data.id===docId&&res.data.eventId===eventId)setSelectedDoc(res.data);
      else {
        const canRetry = !res.ok && (res.status == null || res.status >= 500 || res.status === 408 || res.status === 429);
        setDetailFailure({ retryId: canRetry ? docId : null });
      }
    }catch{if(alive.current&&request===detailRequest.current)setDetailFailure({ retryId: docId });}
    finally{if(alive.current&&request===detailRequest.current)setDetailLoading(false);}
  }, [eventId]);

  useEffect(() => {
    if (!linkedId) {
      openedLink.current = null;
      return;
    }
    if (openedLink.current === linkedId || loading || error || !scopeReady || uploadLock.current) return;
    if (!/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(linkedId)) return;
    openedLink.current = linkedId;
    detailOrigin.current = null;
    void openDocumentDetail(linkedId);
  }, [linkedId, loading, error, scopeReady, openDocumentDetail]);

  const handleFileRead = (file: File): Promise<string> => {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => {
        const result = reader.result as string;
        // strip data:...;base64,
        const base64 = result.split(',')[1] || result;
        resolve(base64);
      };
      reader.onerror = reject;
      reader.readAsDataURL(file);
    });
  };

  const handleUploadSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if(!canUpload||uploading||uploadLock.current)return;
    if (!uploadForm.file) {
      setUploadError(t('docs.missingFile'));
      return;
    }
    uploadLock.current=true;setUploading(true);
    setUploadError(null);
    setUploadReceipt(null);

    try {
      const base64Data = await handleFileRead(uploadForm.file);
      if (!alive.current) return;
      const res = await apiClient.uploadDocument(eventId, {
        title: uploadForm.title.trim() || uploadForm.file.name,
        description: uploadForm.description.trim() || undefined,
        documentType: uploadForm.documentType,
        visibility: uploadForm.visibility,
        filename: uploadForm.file.name,
        mimeType: uploadForm.file.type || 'application/octet-stream',
        data: base64Data,
      });

      if (!alive.current) return;
      if (res.ok) {
        const created = UploadedDocumentIdentity.safeParse(res.data);
        setUploadReceipt({ id: created.success && created.data.eventId === eventId ? created.data.id : null });
        setShowUploadModal(false);
        setUploadForm({ title: '', description: '', documentType: 'REPORT', visibility: 'EVENT', file: null });
        fetchDocuments();
      } else {
        setUploadError(res.error || t('docs.uploadFailed'));
      }
    } catch (err: any) {
      if (alive.current) setUploadError(err.message || t('docs.readFailed'));
    } finally {
      uploadLock.current=false;
      if (alive.current) setUploading(false);
    }
  };

  const handleVersionSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canVersion||uploading||uploadLock.current||!selectedDoc || !versionFile) return;
    const request = detailRequest.current;

    uploadLock.current=true;setUploading(true);
    setUploadError(null);
    try {
      const base64Data = await handleFileRead(versionFile);
      if (!alive.current || request !== detailRequest.current) return;
      const res = await apiClient.uploadDocumentVersion(eventId, selectedDoc.id, {
        filename: versionFile.name,
        mimeType: versionFile.type || 'application/octet-stream',
        data: base64Data,
        changeNote: versionNote.trim() || undefined,
      });

      if (!alive.current || request !== detailRequest.current) return;
      if (res.ok && res.data) {
        setSelectedDoc(res.data);
        setShowVersionModal(false);
        setVersionFile(null);
        setVersionNote('');
        fetchDocuments();
      } else {
        setUploadError(res.error || t('docs.versionFailed'));
      }
    } catch (err: any) {
      setUploadError(err.message || t('docs.readFailed'));
    } finally {
      uploadLock.current=false;setUploading(false);
    }
  };

  const formatBytes = (bytes: number) => {
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  };

  const columns: Column<DocumentItem>[] = [
    {
      key: 'documentNumber',
      header: t('docs.identifier'),
      width: '120px',
      render: (d) => d.documentNumber?<RecordIdentifier id={d.documentNumber} prefix="DOC" />:<span>{t('docs.noNumber')}</span>,
    },
    {
      key: 'title',
      header: t('docs.file'),
      render: (d) => (
        <div>
          <span style={{ fontWeight: 600, color: 'var(--text-primary)' }}>{d.title}</span>
          <div style={{ fontSize: '11px', color: 'var(--text-muted)', marginTop: '2px' }}>{d.originalFilename}</div>
        </div>
      ),
    },
    {
      key: 'documentType',
      header: t('docs.category'),
      width: '140px',
      render: (d) => (
        <span
          style={{
            display: 'inline-block',
            padding: '2px 8px',
            fontSize: '11px',
            borderRadius: '4px',
            background: 'rgba(59, 130, 246, 0.15)',
            color: 'var(--accent-primary)',
            fontFamily: 'monospace',
          }}
        >
          {t('docs.type.'+d.documentType)===('docs.type.'+d.documentType)?d.documentType:t('docs.type.'+d.documentType)}
        </span>
      ),
    },
    {
      key: 'byteSize',
      header: t('docs.size'),
      width: '100px',
      render: (d) => <span style={{ fontSize: '12px', color: 'var(--text-muted)' }}>{formatBytes(d.byteSize)}</span>,
    },
    {
      key: 'sha256',
      header: 'SHA-256',
      width: '150px',
      render: (d) => (
        <span
          style={{
            fontFamily: 'monospace',
            fontSize: '11px',
            color: 'var(--text-muted)',
          }}
          title={d.sha256}
        >
          {d.sha256.slice(0, 12)}…
        </span>
      ),
    },
    {
      key: 'textExtractionStatus',
      header: t('docs.textStatus'),
      width: '120px',
      render: (d) => (
        <span
          style={{
            fontSize: '10px',
            textTransform: 'uppercase',
            fontWeight: 700,
            padding: '2px 6px',
            borderRadius: '4px',
            background:
              d.textExtractionStatus === 'COMPLETED'
                ? 'rgba(34, 197, 94, 0.15)'
                : d.textExtractionStatus === 'FAILED'
                ? 'rgba(239, 68, 68, 0.15)'
                : 'rgba(156, 163, 175, 0.15)',
            color:
              d.textExtractionStatus === 'COMPLETED'
                ? 'var(--text-primary)'
                : d.textExtractionStatus === 'FAILED'
                ? 'var(--text-primary)'
                : 'var(--text-secondary)',
          }}
        >
          {t('docs.text.'+d.textExtractionStatus)===('docs.text.'+d.textExtractionStatus)?d.textExtractionStatus:t('docs.text.'+d.textExtractionStatus)}
        </span>
      ),
    },
    {
      key: 'actions',
      header: '',
      width: '90px',
      align: 'right',
      render: (d) => (
        <a
          href={apiClient.getDocumentDownloadUrl(eventId, d.id)}
          download
          onClick={(e) => e.stopPropagation()}
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: '4px',
            padding: '4px 8px',
            borderRadius: '4px',
            background: 'var(--bg-surface)',
            color: 'var(--accent-primary)',
            fontSize: '11px',
            textDecoration: 'none',
          }}
        >
          <Download size={13} aria-hidden="true" /> {t('docs.download')}
        </a>
      ),
    },
  ];

  const retryDetailId = detailFailure?.retryId;

  return (
    <AppShell
      breadcrumbs={[
        { label: t('nav.operations'), href: `/events/${eventId}/overview` },
        { label: t('docs.title'), href: `/events/${eventId}/documents` },
      ]}
    >
      <div className={workStyles.page}>
      <header className={workStyles.header}>
        <div className={workStyles.heading}><h1>{t('docs.title')}</h1><p>{t('docs.subtitle')}</p></div>
        <div className={workStyles.actions}>
          <button type="button" className="btn btn-secondary" disabled={loading} onClick={fetchDocuments}><RefreshCw size={15} aria-hidden="true"/>{t('action.refresh')}</button>
          {canUpload&&<button type="button" className="btn btn-primary" onClick={()=>{setUploadError(null);setShowUploadModal(true);}}><Upload size={15} aria-hidden="true"/>{t('docs.upload')}</button>}
        </div>
      </header>
      <form className={styles.filters} onSubmit={e=>{e.preventDefault();setPage(1);setSubmitted(search.trim());}}>
        <label className={styles.search}>{t('docs.search')}<input ref={catalogSearch} type="search" maxLength={120} value={search} onChange={e=>setSearch(e.target.value)}/></label>
        <label>{t('docs.category')}<select value={typeFilter} onChange={e=>{setPage(1);setTypeFilter(e.target.value);}}><option value="">{t('docs.allTypes')}</option>{Object.values(DocumentType).map(type=><option key={type} value={type}>{t('docs.type.'+type)}</option>)}</select></label>
        <label>{t('field.status')}<select value={statusFilter} onChange={e=>{setPage(1);setStatusFilter(e.target.value);}}><option value="">{t('events.allStatuses')}</option>{Object.values(DocumentStatus).map(status=><option key={status} value={status}>{status==='FINAL'?t('docs.final'):t('status.'+status.toLowerCase())}</option>)}</select></label>
        <button type="submit" className="btn btn-secondary">{t('docs.apply')}</button>
        <button type="button" className="btn btn-ghost" onClick={()=>{setSearch('');setSubmitted('');setTypeFilter('');setStatusFilter('');setPage(1);}}>{t('docs.clear')}</button>
      </form>
      {canUpload && uploadReceipt && <div className={styles.detailNotice}>
        <span role="status">{t('docs.uploadSaved')}</span>
        {uploadReceipt.id && <button ref={uploadedDocumentButton} className="btn btn-secondary" type="button"
          disabled={uploading}
          onClick={event => {
            if (uploadReceipt.id) void openDocumentDetail(uploadReceipt.id, event.currentTarget);
          }}>{t('docs.openUploaded')}</button>}
      </div>}
      {detailFailure && ((!loading && !error) || (uploadedDocumentButton.current && detailOrigin.current === uploadedDocumentButton.current)) && (
        <div className={styles.detailNotice}>
          <span role="alert">{t('docs.detailError')}</span>
          {retryDetailId && <button ref={detailRetryButton} type="button" className="btn btn-secondary" onClick={() => openDocumentDetail(retryDetailId)}>{t('state.retry')}</button>}
        </div>
      )}
      {showStaleList && !loading && <div className={styles.detailNotice}>
        <span role="alert">{staleNotice} {error}</span>
        <button type="button" className="btn btn-secondary" onClick={fetchDocuments}>{t('state.retry')}</button>
      </div>}
      {loading || (!scopeReady && !error) ? (
        <LoadingState message={t("docs.loading")} />
      ) : error && !showStaleList ? (
        <ErrorState message={error} onRetry={fetchDocuments} />
      ) : documents.length === 0 ? (
        <EmptyState
          title={t("docs.none")}
          description={t('docs.noneHelp')}
        />
      ) : (
        <DataTable
          columns={columns}
          data={documents}
          pageSize={pageSize}
          keyExtractor={(d) => d.id}
          onRowClick={error ? undefined : (d, row) => openDocumentDetail(d.id, row)}
        />
      )}

      {!loading&&!error&&scopeReady&&<nav className={styles.pagination} aria-label={t('docs.count',{count:total})}><span role="status">{t('docs.count',{count:total})}</span><button type="button" className="btn btn-secondary" disabled={page===1} onClick={()=>setPage(n=>Math.max(1,n-1))}>{t('docs.previous')}</button><span>{t('docs.page',{page,total:Math.max(1,Math.ceil(total/pageSize))})}</span><button type="button" className="btn btn-secondary" disabled={page*pageSize>=total} onClick={()=>setPage(n=>n+1)}>{t('docs.next')}</button></nav>}
      {detailLoading&&<p role="status">{t('docs.detailLoading')}</p>}
      </div>
      {/* DOCUMENT DETAIL DRAWER */}
      {selectedDoc && (
        <DocumentDialog title={selectedDoc.title} onClose={closeDetail} restoreFocus={focusDocumentOrigin} busy={uploading} drawer>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
              <div style={{minWidth:0,overflowWrap:'anywhere'}}>
                <span style={{ fontSize: '11px', color: 'var(--accent-primary)', fontWeight: 600, textTransform: 'uppercase' }}>
                  {selectedDoc.documentNumber || t('docs.noNumber')}
                </span>
                <h2 style={{ fontSize: '18px', fontWeight: 700, color: 'var(--text-primary)', margin: '4px 0 0 0' }}>
                  {selectedDoc.title}
                </h2>
                <div style={{ fontSize: '12px', color: 'var(--text-muted)', marginTop: '4px' }}>
                  {selectedDoc.originalFilename} · {formatBytes(selectedDoc.byteSize)}
                </div>
              </div>
              <button
                onClick={closeDetail}
                style={{ background: 'transparent', border: 'none', color: 'var(--text-muted)', cursor: 'pointer' }}
                aria-label={t('docs.close')}
              >
                <X size={18} />
              </button>
            </div>

            {selectedDoc.description && (
              <div style={{ fontSize: '13px', color: 'var(--text-secondary)', background: 'var(--bg-surface)', padding: '12px', borderRadius: '6px' }}>
                {selectedDoc.description}
              </div>
            )}

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(min(100%,180px),1fr))', gap: '10px' }}>
              <div style={{ background: 'var(--bg-surface)', padding: '10px', borderRadius: '6px' }}>
                <span style={{ fontSize: '11px', color: 'var(--text-muted)' }}>{t('docs.category')}</span>
                <div style={{ fontSize: '13px', fontWeight: 600, color: 'var(--text-primary)', marginTop: '2px' }}>
                  {labelValue('docs.type.',selectedDoc.documentType)}
                </div>
              </div>
              <div style={{ background: 'var(--bg-surface)', padding: '10px', borderRadius: '6px' }}>
                <span style={{ fontSize: '11px', color: 'var(--text-muted)' }}>{t('docs.textStatus')}</span>
                <div style={{ fontSize: '13px', fontWeight: 600, color: 'var(--text-primary)', marginTop: '2px' }}>
                  {labelValue('docs.text.',selectedDoc.textExtractionStatus)}
                </div>
              </div>
            </div>

            <div style={{ background: 'var(--bg-surface)', padding: '12px', borderRadius: '6px' }}>
              <span style={{ fontSize: '11px', color: 'var(--text-muted)' }}>{t('docs.hash')}</span>
              <div style={{ fontFamily: 'monospace', fontSize: '11px', color: 'var(--text-primary)', wordBreak: 'break-all', marginTop: '4px' }}>
                {selectedDoc.sha256}
              </div>
            </div>

            {selectedDoc.extractedText && (
              <div style={{ background: 'var(--bg-surface)', padding: '12px', borderRadius: '6px' }}>
                <span style={{ fontSize: '11px', color: 'var(--text-muted)', fontWeight: 600, textTransform: 'uppercase' }}>
                  {t('docs.extracted')}
                </span>
                <pre
                  style={{
                    fontFamily: 'monospace',
                    fontSize: '13px',
                    color: 'var(--text-primary)',
                    maxHeight: 'min(45vh,420px)',
                    overflowWrap: 'anywhere',
                    lineHeight: 1.6,
                    overflowY: 'auto',
                    whiteSpace: 'pre-wrap',
                    marginTop: '8px',
                    padding: '8px',
                    background: 'var(--bg-inset)',
                    borderRadius: '4px',
                  }}
                >
                  {selectedDoc.extractedText}
                </pre>
              </div>
            )}

            {/* VERSION HISTORY */}
            <div>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px' }}>
                <span style={{ fontSize: '13px', fontWeight: 600, color: 'var(--text-primary)', display: 'flex', alignItems: 'center', gap: '6px' }}>
                  <History size={15} /> {t('docs.versions')} ({selectedDoc.versions.length})
                </span>
                {canVersion && (
                  <button
                    onClick={()=>{setUploadError(null);setVersionFile(null);setVersionNote('');setShowVersionModal(true);}}
                    style={{
                      fontSize: '11px',
                      padding: '4px 8px',
                      background: 'var(--bg-surface)',
                      border: 'none',
                      borderRadius: '4px',
                      color: 'var(--accent-primary)',
                      cursor: 'pointer',
                    }}
                  >
                    {t('docs.addVersion')}
                  </button>
                )}
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                {selectedDoc.versions.map((v) => (
                  <div
                    key={v.id}
                    style={{
                      padding: '10px',
                      background: 'var(--bg-surface)',
                      borderRadius: '6px',
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                    }}
                  >
                    <div style={{minWidth:0,overflowWrap:'anywhere'}}>
                      <div style={{ fontSize: '12px', fontWeight: 600, color: 'var(--text-primary)' }}>
                        {t('docs.version',{number:v.versionNumber})} · {v.filename}
                      </div>
                      <div style={{ fontSize: '11px', color: 'var(--text-muted)', marginTop: '2px' }}>
                        {v.changeNote || t('docs.standardRevision')} · {formatTime(v.uploadedAt)}
                      </div>
                    </div>
                    <a
                      href={apiClient.getDocumentDownloadUrl(eventId, selectedDoc.id, v.versionNumber)}
                      download
                      style={{
                        padding: '4px 8px',
                        background: 'var(--bg-panel)',
                        border: '1px solid var(--border-default)',
                        borderRadius: '4px',
                        color: 'var(--accent-primary)',
                        fontSize: '11px',
                        textDecoration: 'none',
                        display: 'flex',
                        alignItems: 'center',
                        gap: '4px',
                      }}
                    >
                      <Download size={12} /> {t('docs.download')}
                    </a>
                  </div>
                ))}
              </div>
            </div>

            <div style={{ marginTop: 'auto', paddingTop: '16px' }}>
              <a
                href={apiClient.getDocumentDownloadUrl(eventId, selectedDoc.id)}
                download
                style={{
                  display: 'flex',
                  justifyContent: 'center',
                  alignItems: 'center',
                  gap: '8px',
                  width: '100%',
                  padding: '10px',
                  background: 'var(--accent-primary)',
                  borderRadius: '6px',
                  color: '#ffffff',
                  fontSize: '13px',
                  fontWeight: 600,
                  textDecoration: 'none',
                  boxSizing: 'border-box',
                }}
              >
                <Download size={16} /> {t('docs.downloadCurrent')}
              </a>
            </div>
        </DocumentDialog>
      )}

      {/* UPLOAD DOCUMENT MODAL */}
      {showUploadModal && (
        <DocumentDialog title={t('docs.uploadDocument')} onClose={()=>setShowUploadModal(false)} busy={uploading}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px' }}>
              <h3 style={{ fontSize: '16px', fontWeight: 700, color: 'var(--text-primary)', margin: 0 }}>{t('docs.uploadDocument')}</h3>
              <button type="button" disabled={uploading} aria-label={t('action.close')} onClick={()=>{if(!uploadLock.current)setShowUploadModal(false);}} style={{ background: 'transparent', border: 'none', color: 'var(--text-muted)', cursor: 'pointer' }}>
                <X size={18} />
              </button>
            </div>

            {uploadError && (
              <div style={{ padding: '8px 12px', background: 'rgba(239, 68, 68, 0.2)', border: '1px solid #ef4444', borderRadius: '6px', color: 'var(--text-primary)', fontSize: '12px', marginBottom: '12px' }}>
                {uploadError}
              </div>
            )}

            <form onSubmit={handleUploadSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
              <div>
                <label htmlFor={fieldId+'-title'} style={{ display: 'block', fontSize: '12px', fontWeight: 500, color: 'var(--text-muted)', marginBottom: '4px' }}>{t('docs.documentTitle')}</label>
                <input
                  type="text"
                  required
                  id={fieldId+'-title'} value={uploadForm.title}
                  onChange={(e) => setUploadForm({ ...uploadForm, title: e.target.value })}
                  placeholder={t('docs.titleExample')}
                  style={{ width: '100%', padding: '8px 10px', background: 'var(--bg-surface)', border: '1px solid var(--border-default)', borderRadius: '6px', color: 'var(--text-primary)', fontSize: '13px', boxSizing: 'border-box' }}
                />
              </div>

              <div>
                <label htmlFor={fieldId+'-category'} style={{ display: 'block', fontSize: '12px', fontWeight: 500, color: 'var(--text-muted)', marginBottom: '4px' }}>{t('docs.category')}</label>
                <select
                  id={fieldId+'-category'} value={uploadForm.documentType}
                  onChange={(e) => setUploadForm({ ...uploadForm, documentType: e.target.value })}
                  style={{ width: '100%', padding: '8px 10px', background: 'var(--bg-surface)', border: '1px solid var(--border-default)', borderRadius: '6px', color: 'var(--text-primary)', fontSize: '13px', boxSizing: 'border-box' }}
                >
                  {Object.values(DocumentType).map(type=><option key={type} value={type}>{labelValue('docs.type.',type)}</option>)}
                </select>
              </div>

              <div>
                <label htmlFor={fieldId+'-description'} style={{ display: 'block', fontSize: '12px', fontWeight: 500, color: 'var(--text-muted)', marginBottom: '4px' }}>{t('docs.optionalDescription')}</label>
                <textarea
                  rows={2}
                  id={fieldId+'-description'} value={uploadForm.description}
                  onChange={(e) => setUploadForm({ ...uploadForm, description: e.target.value })}
                  placeholder={t('docs.descriptionExample')}
                  style={{ width: '100%', padding: '8px 10px', background: 'var(--bg-surface)', border: '1px solid var(--border-default)', borderRadius: '6px', color: 'var(--text-primary)', fontSize: '13px', boxSizing: 'border-box' }}
                />
              </div>

              <div>
                <label htmlFor={fieldId+'-file'} style={{ display: 'block', fontSize: '12px', fontWeight: 500, color: 'var(--text-muted)', marginBottom: '4px' }}>{t('docs.selectFile')}</label>
                <input
                  type="file" id={fieldId+'-file'}
                  required
                  onChange={(e) => {
                    const f = e.target.files?.[0] || null;
                    setUploadForm({
                      ...uploadForm,
                      file: f,
                      title: uploadForm.title || (f ? f.name.replace(/\.[^/.]+$/, '') : ''),
                    });
                  }}
                  style={{ width: '100%', color: 'var(--text-muted)', fontSize: '12px' }}
                />
              </div>

              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px', marginTop: '12px' }}>
                <button
                  type="button"
                  onClick={()=>{if(!uploadLock.current)setShowUploadModal(false);}} disabled={uploading}
                  style={{ padding: '8px 14px', background: 'var(--bg-surface)', border: 'none', borderRadius: '6px', color: 'var(--text-secondary)', fontSize: '13px', cursor: 'pointer' }}
                >
                  {t('action.cancel')}
                </button>
                <button
                  type="submit"
                  disabled={uploading}
                  style={{ padding: '8px 16px', background: 'var(--accent-primary)', border: 'none', borderRadius: '6px', color: '#ffffff', fontSize: '13px', fontWeight: 600, cursor: 'pointer' }}
                >
                  {uploading ? t('docs.uploading') : t('docs.upload')}
                </button>
              </div>
            </form>
        </DocumentDialog>
      )}

      {/* UPLOAD VERSION MODAL */}
      {showVersionModal && selectedDoc && (
        <DocumentDialog title={t('docs.addVersion')} onClose={()=>setShowVersionModal(false)} busy={uploading}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px' }}>
              <h3 style={{ fontSize: '16px', fontWeight: 700, color: 'var(--text-primary)', margin: 0 }}>
                {t('docs.addVersion')}
              </h3>
              <button type="button" disabled={uploading} aria-label={t('action.close')} onClick={()=>{if(!uploadLock.current)setShowVersionModal(false);}} style={{ background: 'transparent', border: 'none', color: 'var(--text-muted)', cursor: 'pointer' }}>
                <X size={18} />
              </button>
            </div>

            {uploadError&&<p role="alert" style={{color:'var(--text-primary)',background:'var(--status-danger-bg)',padding:10}}>{uploadError}</p>}
            <form onSubmit={handleVersionSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
              <div>
                <label htmlFor={fieldId+'-note'} style={{ display: 'block', fontSize: '12px', fontWeight: 500, color: 'var(--text-muted)', marginBottom: '4px' }}>{t('docs.revisionNote')}</label>
                <input
                  type="text"
                  id={fieldId+'-note'} value={versionNote}
                  onChange={(e) => setVersionNote(e.target.value)}
                  placeholder={t('docs.revisionExample')}
                  style={{ width: '100%', padding: '8px 10px', background: 'var(--bg-surface)', border: '1px solid var(--border-default)', borderRadius: '6px', color: 'var(--text-primary)', fontSize: '13px', boxSizing: 'border-box' }}
                />
              </div>

              <div>
                <label htmlFor={fieldId+'-version-file'} style={{ display: 'block', fontSize: '12px', fontWeight: 500, color: 'var(--text-muted)', marginBottom: '4px' }}>{t('docs.selectUpdatedFile')}</label>
                <input
                  type="file" id={fieldId+'-version-file'}
                  required
                  onChange={(e) => setVersionFile(e.target.files?.[0] || null)}
                  style={{ width: '100%', color: 'var(--text-muted)', fontSize: '12px' }}
                />
              </div>

              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px', marginTop: '12px' }}>
                <button
                  type="button"
                  onClick={()=>{if(!uploadLock.current)setShowVersionModal(false);}} disabled={uploading}
                  style={{ padding: '8px 14px', background: 'var(--bg-surface)', border: 'none', borderRadius: '6px', color: 'var(--text-secondary)', fontSize: '13px', cursor: 'pointer' }}
                >
                  {t('action.cancel')}
                </button>
                <button
                  type="submit"
                  disabled={uploading}
                  style={{ padding: '8px 16px', background: 'var(--accent-primary)', border: 'none', borderRadius: '6px', color: '#ffffff', fontSize: '13px', fontWeight: 600, cursor: 'pointer' }}
                >
                  {uploading ? t('docs.uploading') : t('docs.saveVersion')}
                </button>
              </div>
            </form>
        </DocumentDialog>
      )}
    </AppShell>
  );
}
