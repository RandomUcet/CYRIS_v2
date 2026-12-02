'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { Plus, RefreshCw } from 'lucide-react';
import type { AIProviderResponse, TestConnectionResponse } from '@cyris/contracts';
import { AppShell } from '@/components/layout/AppShell';
import { ErrorState, LoadingState } from '@/components/common/StateViews';
import { useAuth } from '@/contexts/AuthContext';
import { usePreferences } from '@/contexts/PreferencesContext';
import { apiClient } from '@/lib/api-client';
import { ProviderCard } from './ProviderCard';
import { ProviderEditor } from './ProviderEditor';
import { LegalCorpusPanel } from './LegalCorpusPanel';
import styles from './providers.module.css';

type Operation = { id: string; kind: 'toggle' | 'test' | 'delete' | 'inference' };

export default function AdminAIIntegrationsPage() {
  const { isPlatformAdmin, loading: authLoading, viewAs, currentUser } = useAuth();
  const { t } = usePreferences();
  const [providers, setProviders] = useState<AIProviderResponse[] | null>(null);
  const [fetchError, setFetchError] = useState('');
  const [refreshing, setRefreshing] = useState(false);
  const [operation, setOperation] = useState<Operation | null>(null);
  const [actionError, setActionError] = useState<{ id: string; message: string } | null>(null);
  const [inference,setInference]=useState<{success:boolean;category:string;durationMs:number;model:string}|null>(null);
  const [test, setTest] = useState<{ id: string; result: TestConnectionResponse } | null>(null);
  const [editor, setEditor] = useState<AIProviderResponse | 'new' | null>(null);
  const listRequest = useRef(0);
  const operationLock = useRef(false);

  const loadProviders = useCallback(async () => {
    const request = ++listRequest.current;
    setRefreshing(true);
    setFetchError('');
    try {
      const response = await apiClient.listAIProviders();
      if (request !== listRequest.current) return;
      if (!response.ok || !response.data) throw new Error(response.error);
      setProviders(response.data);
    } catch (cause) {
      if (request === listRequest.current) {
        setFetchError((cause instanceof Error && cause.message) ||
          (t('ai.settings.load')));
      }
    } finally {
      if (request === listRequest.current) setRefreshing(false);
    }
  }, [t]);

  useEffect(() => {
    if (isPlatformAdmin) void loadProviders();
    return () => { listRequest.current++; };
  }, [isPlatformAdmin, loadProviders]);

  function acceptProvider(provider: AIProviderResponse) {
    // Enabling a provider is a single selection across all providers.
    setProviders(previous => {
      const otherProviders = (previous ?? []).filter(item => item.id !== provider.id);
      const updated = otherProviders.map(item => provider.enabled && item.enabled ? { ...item, enabled: false } : item);
      if (!previous?.some(item => item.id === provider.id)) return [...updated, provider];
      const byId = new Map([...updated, provider].map(item => [item.id, item]));
      return previous.map(item => byId.get(item.id)!);
    });
  }

  async function runOperation(provider: AIProviderResponse, kind: Operation['kind']) {
    if (operationLock.current || refreshing || editor) return;
    if (kind === 'delete' && !window.confirm(t('ai.settings.deleteConfirm', { provider: provider.name }))) return;
    operationLock.current = true;

    const { id } = provider;
    setOperation({ id, kind });
    setActionError(null);
    try {
      if (kind === 'toggle') {
        const response = await apiClient.updateAIProvider(id, { enabled: !provider.enabled });
        if (!response.ok || !response.data) throw new Error(response.error);
        acceptProvider(response.data);
      } else if (kind === 'delete') {
        const response = await apiClient.deleteAIProvider(id);
        if (!response.ok) throw new Error(response.error);
        setProviders(previous => (previous ?? []).filter(item => item.id !== id));
      } else if(kind==='inference'){
        setInference(null);
        const response=await apiClient.testSparkInference();
        if(!response.ok||!response.data)throw new Error(response.error);
        setInference(response.data);
      } else {
        setTest(null);
        const response = await apiClient.testAIConnection({ providerId: id });
        if (!response.ok || !response.data) throw new Error(response.error);
        const result = response.data;
        setTest({ id, result });
        // Show this completed probe immediately, then get its persisted timestamp.
        const checkedAt = new Date().toISOString();
        setProviders(previous => (previous ?? []).map(item => item.id === id
          ? { ...item, status: result.status, lastCheckedAt: checkedAt, lastError: result.error ?? null }
          : item));
        await loadProviders();
      }
    } catch (cause) {
      const fallback = kind === 'test'||kind==='inference'
        ? (t('ai.settings.checkFailed'))
        : (t('ai.settings.saveFailed'));
      setActionError({ id, message: (cause instanceof Error && cause.message) || fallback });
    } finally {
      operationLock.current = false;
      setOperation(null);
    }
  }

  const title = t('nav.integrations');
  if (authLoading) return <AppShell><LoadingState /></AppShell>;
  if (!isPlatformAdmin) {
    return <AppShell><ErrorState title={t('ai.settings.denied')}
      message={t('ai.settings.denied')} /></AppShell>;
  }

  const spark = providers?.find(provider => provider.systemProfile === 'DGX_SPARK');
  const others = (providers ?? []).filter(provider => provider.systemProfile !== 'DGX_SPARK');
  const otherActive = others.find(provider => provider.enabled);
  const busy = refreshing || operation !== null || editor !== null;
  function card(provider: AIProviderResponse) {
    return <ProviderCard key={provider.id} provider={provider} busy={busy}
      pending={operation?.id === provider.id ? operation.kind : null}
      error={actionError?.id === provider.id ? actionError.message : ''}
      test={test?.id === provider.id ? test.result : null}
      onToggle={() => void runOperation(provider, 'toggle')}
      onTest={() => void runOperation(provider, 'test')}
      inference={provider.systemProfile==='DGX_SPARK'?inference:null}
      onInference={provider.systemProfile==='DGX_SPARK'?()=>void runOperation(provider,'inference'):undefined}
      onEdit={provider.systemProfile ? undefined : () => setEditor(provider)}
      onDelete={provider.systemProfile ? undefined : () => void runOperation(provider, 'delete')}
      otherActive={provider.systemProfile ? otherActive?.name : undefined} />;
  }

  return <AppShell title={title} breadcrumbs={[{ label: t('nav.administration'), href: '/admin' }, { label: title }]}
    actions={<button className="btn btn-secondary" type="button" disabled={busy}
      onClick={() => { setTest(null); setActionError(null); void loadProviders(); }}>
      <RefreshCw size={15} aria-hidden="true" />{t('action.refresh')}
    </button>}>
    <div className={styles.page}>
      <header className={styles.pageHeader}><h1>{title}</h1><p>{t('ai.settings.description')}</p></header>
      {fetchError && <ErrorState message={fetchError} onRetry={busy ? undefined : loadProviders} />}
      {providers === null && !fetchError && <LoadingState />}
      {providers && <>
        {spark ? card(spark) : <ErrorState
          title={t('ai.settings.missing')}
          message={t('ai.settings.migration')} />}
        <section className={styles.others} aria-labelledby="additional-ai-providers">
          <header className={styles.groupHeader}><h2 id="additional-ai-providers">{t('ai.settings.other')} ({others.length})</h2>
            <button type="button" className="btn btn-secondary" disabled={busy} onClick={() => setEditor('new')}>
              <Plus size={15} aria-hidden="true" />{t('ai.settings.add')}
            </button>
          </header>
          <div className={styles.othersBody}>{others.length ? others.map(card) : <p className={styles.help}>{t('ai.settings.empty')}</p>}</div>
        </section>
      </>}
      {!viewAs&&!currentUser?.viewAs&&<LegalCorpusPanel key={currentUser?.user.id}/>}
      {editor && <ProviderEditor key={editor === 'new' ? 'new' : editor.id}
        provider={editor === 'new' ? null : editor} onClose={() => setEditor(null)}
        onSaved={provider => { acceptProvider(provider); setTest(null); setActionError(null); setEditor(null); }} />}
    </div>
  </AppShell>;
}
