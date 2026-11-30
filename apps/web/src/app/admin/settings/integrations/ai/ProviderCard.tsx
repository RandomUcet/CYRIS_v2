'use client';

import { useId } from 'react';
import { Activity, Cpu, Pencil, Trash2 } from 'lucide-react';
import type { AIProviderResponse, TestConnectionResponse } from '@cyris/contracts';
import { usePreferences } from '@/contexts/PreferencesContext';
import styles from './providers.module.css';

interface Props {
  provider: AIProviderResponse;
  busy: boolean;
  pending: 'toggle' | 'test' | 'delete' | 'inference' | null;
  inference?:{success:boolean;category:string;durationMs:number;model:string}|null;
  onInference?:()=>void;
  error: string;
  test: TestConnectionResponse | null;
  otherActive?: string;
  onToggle: () => void;
  onTest: () => void;
  onEdit?: () => void;
  onDelete?: () => void;
}

function checkLabel(status: string, t: (key: string) => string) {
  switch (status) {
    case 'OPERATIONAL': return t('ai.settings.operational');
    case 'DEGRADED': return t('ai.settings.degraded');
    case 'ERROR': return t('ai.settings.connectionError');
    default: return t('ai.settings.notChecked');
  }
}

export function ProviderCard({ provider, busy, pending, error, test, otherActive, onToggle, onTest, onEdit, onDelete, inference,onInference }: Props) {
  const { t, formatTime } = usePreferences();
  const heading = useId();
  const switchLabel = useId();
  const spark = provider.systemProfile === 'DGX_SPARK';
  const status = test?.status ?? (provider.lastCheckedAt ? provider.status : 'NOT_CONFIGURED');
  const checking = pending === 'test';
  const chatAvailable = test?.success || test?.status === 'DEGRADED';
  const lastError = test ? test.error : provider.lastError;
  const endpoints = [{ label: 'Chat', model: provider.chatModel, address: provider.endpoint }];
  if (provider.embeddingModel) {
    endpoints.push({
      label: t('ai.settings.embeddings'),
      model: provider.embeddingModel,
      address: provider.embeddingEndpoint || provider.endpoint,
    });
  }

  return <section className={styles.card} aria-labelledby={heading}>
    <header className={styles.header}>
      <div className={styles.title}>
        <Cpu size={22} aria-hidden="true" />
        <h2 id={heading}>{provider.name}</h2>
      </div>
      {!spark && <div className={styles.actions}>
        <button type="button" className="btn btn-secondary" disabled={busy} onClick={onEdit}>
          <Pencil size={14} aria-hidden="true" />{t('action.edit')}
        </button>
        <button type="button" className="btn btn-secondary" disabled={busy} onClick={onDelete}>
          <Trash2 size={14} aria-hidden="true" />{t('action.delete')}
        </button>
      </div>}
    </header>

    <div className={styles.switchRow}>
      <div>
        <span className={styles.controlLabel} id={switchLabel}>
          {spark ? (t('ai.settings.useSpark'))
            : (t('ai.settings.useProvider'))}
        </span>
        {otherActive && <p className={styles.help}>{t('ai.settings.switchWarning', { provider: otherActive })}</p>}
      </div>
      <label className={styles.switch}>
        <input type="checkbox" role="switch" aria-labelledby={switchLabel}
          checked={provider.enabled} disabled={busy} onChange={onToggle} />
        <span className={styles.switchTrack} aria-hidden="true" />
        <span className={styles.switchState} aria-live="polite">
          {pending === 'toggle' ? (t('ai.settings.saving')) :
            (provider.enabled ? (t('ai.settings.on')) : (t('ai.settings.off')))}
        </span>
      </label>
    </div>

    <dl className={styles.endpoints}>
      {endpoints.map(({ label, model, address }) => <div key={label}>
        <dt>{label}</dt>
        <dd><code>{model}</code><code className={styles.address}>{address}</code></dd>
      </div>)}
    </dl>

    <details className={styles.settings}>
      <summary>{t('ai.settings.connection')}</summary>
      <dl>
        <div><dt>{t('ai.settings.timeout')}</dt><dd>{provider.timeoutSeconds} s</dd></div>
        <div><dt>{t('ai.settings.key')}</dt><dd>{provider.hasApiKey
          ? (t('ai.settings.saved')) : (t('ai.settings.noKey'))}</dd></div>
        <div><dt>TLS</dt><dd>{[provider.endpoint, provider.embeddingEndpoint].some(url => url?.startsWith('https://'))
          ? (provider.tlsVerify ? (t('ai.settings.tlsOn')) : (t('ai.settings.tlsOff')))
          : 'HTTP'}</dd></div>
        {!spark && <div><dt>{t('ai.settings.capabilities')}</dt><dd>{provider.capabilities.join(' · ')}</dd></div>}
      </dl>
    </details>

    <div className={styles.diagnostics}>
      <div className={styles.checkRow}>
        <div>
          <h3>{t('ai.settings.lastCheck')}</h3>
          <div className={styles.checkMeta} aria-live="polite">
            <span className={styles.checkStatus} data-state={status}>{checkLabel(status, t)}</span>
            {provider.lastCheckedAt && <time dateTime={provider.lastCheckedAt}>{formatTime(provider.lastCheckedAt)}</time>}
          </div>
        </div>
        <button type="button" className="btn btn-secondary" disabled={busy} aria-busy={checking} onClick={onTest}>
          <Activity size={15} aria-hidden="true" />
          {checking ? (t('ai.settings.checking')) : (t('ai.settings.test'))}
        </button>
      </div>
      {test && <dl className={styles.testResults}>
        <div><dt>Chat</dt><dd>{chatAvailable ? (t('ai.settings.operational')) : (t('ai.settings.error'))}
          {chatAvailable && test.latencyMs !== undefined && ` · ${test.latencyMs} ms`}</dd></div>
        {provider.embeddingModel && <div><dt>{t('ai.settings.embeddings')}</dt><dd>
          {test.embedding ? checkLabel(test.embedding.status, t) : (t('ai.settings.unchecked'))}
        </dd></div>}
      </dl>}
      {spark&&<div className={styles.checkRow}>
        <div><h3>{t('ai.settings.inference')}</h3><p className={styles.help}>{t('ai.settings.inferenceHelp')}</p></div>
        <button type="button" className="btn btn-secondary" disabled={busy} onClick={onInference}>{pending==='inference'?(t('ai.settings.generating')):(t('ai.settings.testGeneration'))}</button>
      </div>}
      {spark&&inference&&<p role="status" className={inference.success?styles.help:styles.error}>{inference.success?(t('ai.settings.inferenceOk')):(t('ai.settings.inferenceFail'))} · {inference.category} · {(inference.durationMs/1000).toFixed(1)} s · {inference.model}</p>}
      {lastError && <p className={styles.error}>{lastError}</p>}
    </div>
    {error && <p className={styles.error} role="alert">{error}</p>}
  </section>;
}
