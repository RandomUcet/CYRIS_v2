'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import type { ScenarioBatchMediaList, ScenarioDataBatchResponse } from '@cyris/contracts';
import { useAuth } from '@/contexts/AuthContext';
import { usePreferences } from '@/contexts/PreferencesContext';
import { apiClient } from '@/lib/api-client';
import styles from './ScenarioBatchMediaManager.module.css';
import { getScenarioCopy } from './scenario-data-copy';

type Kind = ScenarioBatchMediaList['kind'];
const kinds: Kind[] = ['persons', 'organisations', 'locations', 'vehicles', 'devices', 'weapons'];
const allowed = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/gif']);
const maxBytes = 5 * 1024 * 1024;

function asBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Cannot read image'));
    reader.onload = () => {
      const result = reader.result;
      if (typeof result !== 'string' || !result.startsWith('data:') || !result.includes(',')) {
        reject(new Error('Invalid image data'));
        return;
      }
      resolve(result.slice(result.indexOf(',') + 1));
    };
    reader.readAsDataURL(file);
  });
}

export function ScenarioBatchMediaManager({ eventId, batch }: { eventId: string; batch: ScenarioDataBatchResponse }) {
  const { hasPermission, isPlatformAdmin, viewAs } = useAuth();
  const { locale } = usePreferences();
  const copy = getScenarioCopy(locale);

  const canUpload = !viewAs && (isPlatformAdmin || hasPermission('registry.update', eventId));
  const canRead = isPlatformAdmin || hasPermission('registry.read', eventId);
  const [kind, setKind] = useState<Kind>('persons');
  const [page, setPage] = useState(1);
  const [loaded, setLoaded] = useState<ScenarioBatchMediaList | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [pending, setPending] = useState<string | null>(null);
  const [revision, setRevision] = useState(0);
  const [imageVersion, setImageVersion] = useState(0);

  useEffect(() => { setPage(1); }, [eventId, batch.id, kind]);
  useEffect(() => {
    let live = true;
    setLoaded(null);
    setLoading(true);
    setError('');
    setNotice('');
    void apiClient
      .getScenarioBatchRecords(eventId, batch.id, kind, page)
      .then(response => {
        if (!live) return;
        if (response.ok && response.data) setLoaded(response.data);
        else setError(response.error || copy.requestFailed);
      })
      .catch(cause => {
        if (live) setError(cause instanceof Error ? cause.message : String(cause));
      })
      .finally(() => {
        if (live) setLoading(false);
      });
    return () => { live = false; };
  }, [eventId, batch.id, kind, page, revision]);

  async function upload(resourceId: string, file: File) {
    if (!canUpload || pending) return;
    setError('');
    setNotice('');
    if (!allowed.has(file.type)) {
      setError(copy.invalidImageType);
      return;
    }
    if (file.size === 0 || file.size > maxBytes) {
      setError(copy.invalidImageSize);
      return;
    }
    setPending(resourceId);
    try {
      const data = await asBase64(file);
      const result = await apiClient.uploadRegistryPrimaryMedia(eventId, resourceId, {
        filename: file.name,
        mimeType: file.type,
        data,
      });
      if (!result.ok) throw new Error(result.error || copy.requestFailed);
      setLoaded(current =>
        current
          ? { ...current, records: current.records.map(row => (row.id === resourceId ? { ...row, hasImage: true } : row)) }
          : current,
      );
      setImageVersion(n => n + 1);
      setNotice(copy.imageSaved);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setPending(null);
    }
  }

  async function remove(resourceId: string) {
    if (!canUpload || pending) return;
    if (!window.confirm(copy.removeImageConfirm)) return;
    setPending(resourceId);
    setError('');
    setNotice('');
    try {
      const result = await apiClient.removeRegistryPrimaryMedia(eventId, resourceId);
      if (!result.ok) throw new Error(result.error || copy.requestFailed);
      setLoaded(current =>
        current
          ? { ...current, records: current.records.map(row => (row.id === resourceId ? { ...row, hasImage: false } : row)) }
          : current,
      );
      setNotice(copy.imageRemoved);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setPending(null);
    }
  }

  return (
    <section className={styles.manager} aria-label={copy.batchMediaAria}>
      <header className={styles.header}>
        <div>
          <h3>{copy.batchMediaTitle} · {batch.identifier}</h3>
          <p>{copy.batchMediaDesc}</p>
        </div>
        <button type="button" onClick={() => setRevision(v => v + 1)} disabled={loading || Boolean(pending)}>
          {copy.refreshAction}
        </button>
      </header>

      {!canUpload && <p className={styles.notice} role="status">{copy.registryEditRequired}</p>}

      <div className={styles.toolbar}>
        <label className={styles.selector}>
          {copy.recordTypeLabel}
          <select value={kind} onChange={e => setKind(e.target.value as Kind)}>
            {kinds.map(value => (
              <option key={value} value={value}>{copy.kinds[value]}</option>
            ))}
          </select>
        </label>
      </div>

      {error && <p className={styles.error} role="alert">{error}</p>}
      {notice && <p className={styles.notice} role="status">{notice}</p>}

      {loading ? (
        <p className={styles.notice}>{copy.loadingRecords}</p>
      ) : loaded && (
        <>
          {loaded.records.length === 0 ? (
            <p className={styles.notice}>{copy.noBatchRecords}</p>
          ) : (
            <div className={styles.records}>
              {loaded.records.map((record, idx) => (
                <article className={styles.record} key={record.id}>
                  <div className={styles.thumbnail}>
                    {record.hasImage && canRead ? (
                      <img src={apiClient.getRegistryPrimaryMediaUrl(eventId, record.id) + '?v=' + imageVersion} alt={record.label} loading="lazy" />
                    ) : (
                      <span aria-hidden="true">▧</span>
                    )}
                  </div>
                  <div className={styles.recordText}>
                    <strong>{record.label}</strong>
                    <small>{record.identifier ?? `${copy.recordNumberPrefix} #${(page - 1) * 20 + idx + 1}`}</small>
                    <Link href={`/events/${eventId}/registry/${kind}/${record.id}`}>{copy.openInRegistry}</Link>
                  </div>
                  <div className={styles.actions}>
                    <span>{record.hasImage ? copy.imageAttached : copy.noImage}</span>
                    {canUpload && (
                      <label className={styles.fileButton}>
                        {pending === record.id ? '…' : record.hasImage ? copy.replaceImage : copy.uploadImage}
                        <input
                          type="file"
                          accept="image/jpeg,image/png,image/webp,image/gif"
                          disabled={Boolean(pending)}
                          onChange={e => {
                            const file = e.currentTarget.files?.[0];
                            e.currentTarget.value = '';
                            if (file) void upload(record.id, file);
                          }}
                        />
                      </label>
                    )}
                    {canUpload && record.hasImage && (
                      <button type="button" disabled={Boolean(pending)} onClick={() => void remove(record.id)}>
                        {copy.removeImage}
                      </button>
                    )}
                  </div>
                </article>
              ))}
            </div>
          )}
          <nav className={styles.pagination} aria-label={copy.paginationAria}>
            <button type="button" disabled={page <= 1 || loading || Boolean(pending)} onClick={() => setPage(v => Math.max(1, v - 1))}>
              {copy.previousPage}
            </button>
            <span>{copy.pageLabel} {page}</span>
            <button type="button" disabled={!loaded.hasMore || loading || Boolean(pending)} onClick={() => setPage(v => v + 1)}>
              {copy.nextPage}
            </button>
          </nav>
        </>
      )}
    </section>
  );
}
