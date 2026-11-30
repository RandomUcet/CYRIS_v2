'use client';

import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import type { AIProviderResponse } from '@cyris/contracts';
import { usePreferences } from '@/contexts/PreferencesContext';
import { apiClient } from '@/lib/api-client';
import styles from './providers.module.css';

interface Props {
  provider: AIProviderResponse | null;
  onClose: () => void;
  onSaved: (saved: AIProviderResponse) => void;
}

export function ProviderEditor({ provider, onClose, onSaved }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const heading = useId();
  const { t } = usePreferences();
  const [submitting, setSubmitting] = useState(false);
  const submitLock = useRef(false);
  const [error, setError] = useState('');
  const [removeKey, setRemoveKey] = useState(false);
  const title = provider
    ? (t('ai.settings.edit'))
    : (t('ai.settings.add'));

  useEffect(() => {
    const element = dialog.current;
    element?.showModal();
    return () => { element?.close(); };
  }, []);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitLock.current) return;
    submitLock.current = true;
    const form = new FormData(event.currentTarget);
    const value = (key: string) => String(form.get(key) ?? '').trim();
    const common = {
      name: value('name'),
      endpoint: value('endpoint'),
      chatModel: value('chatModel'),
      embeddingEndpoint: value('embeddingEndpoint') || null,
      apiKey: removeKey ? undefined : value('apiKey') || undefined,
      timeoutSeconds: Number(value('timeoutSeconds')),
      tlsVerify: form.has('tlsVerify'),
    };
    const embeddingModel = value('embeddingModel');
    const enabled = form.has('enabled');
    setError('');
    setSubmitting(true);
    try {
      const response = provider
        ? await apiClient.updateAIProvider(provider.id, {
          ...common,
          embeddingModel: embeddingModel || null,
          enabled: enabled !== provider.enabled ? enabled : undefined,
          clearApiKey: removeKey,
        })
        : await apiClient.createAIProvider({
          ...common, providerType: 'OPENAI_COMPATIBLE', enabled,
          embeddingModel: embeddingModel || undefined,
        });
      if (!response.ok || !response.data) throw new Error(response.error);
      onSaved(response.data);
    } catch (cause) {
      setError((cause instanceof Error && cause.message) ||
        (t('ai.settings.editorFailed')));
    } finally {
      submitLock.current = false;
      setSubmitting(false);
    }
  }

  return <dialog ref={dialog} aria-labelledby={heading} className={styles.dialog}
    onCancel={event => { event.preventDefault(); if (!submitLock.current) onClose(); }}>
    <h2 id={heading}>{title}</h2>
    <form onSubmit={submit}>
      <fieldset disabled={submitting}>
        <label>{t('ai.settings.name')}
          <input name="name" required maxLength={128} defaultValue={provider?.name} autoFocus />
        </label>
        <label>{t('ai.settings.chatEndpoint')}
          <input name="endpoint" type="url" required defaultValue={provider?.endpoint} placeholder="https://host/v1" />
        </label>
        <label>{t('ai.settings.chatModel')}
          <input name="chatModel" required defaultValue={provider?.chatModel} />
        </label>
        <label>{t('ai.settings.embeddingEndpoint')}
          <input name="embeddingEndpoint" type="url" defaultValue={provider?.embeddingEndpoint ?? ''} />
          <small>{t('ai.settings.sharedEndpoint')}</small>
        </label>
        <label>{t('ai.settings.embeddingModel')}
          <input name="embeddingModel" defaultValue={provider?.embeddingModel ?? ''} />
        </label>
        <label>{t('ai.settings.optionalKey')}
          <input name="apiKey" type="password" autoComplete="new-password" disabled={removeKey} />
          {provider?.hasApiKey && <small>{t('ai.settings.replaceKey')}</small>}
        </label>
        {provider?.hasApiKey && <label className={styles.checkbox}>
          <input type="checkbox" checked={removeKey} onChange={event => setRemoveKey(event.target.checked)} />
          {t('ai.settings.removeKey')}
        </label>}
        <label>{t('ai.settings.timeoutSeconds')}
          <input name="timeoutSeconds" type="number" required min={5} max={300}
            defaultValue={provider?.timeoutSeconds ?? 60} />
        </label>
        <label className={styles.checkbox}>
          <input name="tlsVerify" type="checkbox" defaultChecked={provider?.tlsVerify ?? true} />
          {t('ai.settings.verifyTLS')}
        </label>
        <label className={styles.checkbox}>
          <input name="enabled" type="checkbox" defaultChecked={provider?.enabled ?? false} />
          {t('ai.settings.activeProvider')}
        </label>
      </fieldset>
      {error && <p role="alert" className={styles.error}>{error}</p>}
      <div className={styles.footer}>
        <button type="button" className="btn btn-secondary" onClick={onClose} disabled={submitting}>{t('action.cancel')}</button>
        <button type="submit" className="btn btn-primary" disabled={submitting}>
          {submitting ? (t('ai.settings.saving')) : (t('action.save'))}
        </button>
      </div>
    </form>
  </dialog>;
}
