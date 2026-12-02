'use client';

import { useEffect, useState } from 'react';
import type { ScenarioDraftRecordList, ScenarioDataBatchResponse, ScenarioDraftMediaItem } from '@cyris/contracts';
import { useAuth } from '@/contexts/AuthContext';
import { usePreferences } from '@/contexts/PreferencesContext';
import { apiClient } from '@/lib/api-client';
import styles from './ScenarioBatchMediaManager.module.css';
import { getScenarioCopy } from './scenario-data-copy';

type Kind = ScenarioDraftRecordList['kind'];
const kinds: Kind[] = ['persons', 'organisations', 'locations', 'vehicles', 'devices', 'weapons'];
const allowed = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/gif']);
const maxBytes = 5 * 1024 * 1024;

function encodeImage(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Cannot read image file'));
    reader.onload = () => {
      const data = reader.result;
      if (typeof data !== 'string' || !data.startsWith('data:') || !data.includes(',')) {
        reject(new Error('Invalid image'));
        return;
      }
      resolve(data.slice(data.indexOf(',') + 1));
    };
    reader.readAsDataURL(file);
  });
}

export function ScenarioDraftMediaManager({ eventId, batch }: { eventId: string; batch: ScenarioDataBatchResponse }) {
  const { hasPermission, isPlatformAdmin, viewAs } = useAuth();
  const { locale } = usePreferences();
  const copy = getScenarioCopy(locale);

  const canEdit =
    !viewAs &&
    (isPlatformAdmin || (hasPermission('scenario.manage', eventId) && hasPermission('registry.update', eventId)));

  const [kind, setKind] = useState<Kind>('persons');
  const [page, setPage] = useState(1);
  const [data, setData] = useState<ScenarioDraftRecordList | null>(null);
  const [media, setMedia] = useState<ScenarioDraftMediaItem[]>([]);
  const [revision, setRevision] = useState(0);
  const [imageVersion, setImageVersion] = useState(0);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  useEffect(() => { setPage(1); }, [eventId, batch.id, kind]);
  useEffect(() => {
    let active = true;
    setLoading(true);
    void Promise.all([
      apiClient.getScenarioDraftRecords(eventId, batch.id, kind, page),
      apiClient.getScenarioDraftMedia(eventId, batch.id),
    ])
      .then(([records, images]) => {
        if (!active) return;
        if (!records.ok) throw new Error(records.error || copy.draftUnavailable);
        if (!images.ok) throw new Error(images.error || copy.draftUnavailable);
        setData(records.data ?? null);
        setMedia(images.data ?? []);
        setError('');
      })
      .catch(reason => {
        if (active) {
          setData(null);
          setError(reason instanceof Error ? reason.message : copy.draftUnavailable);
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => { active = false; };
  }, [eventId, batch.id, batch.prepared, kind, page, revision]);

  async function upload(index: number, file: File) {
    if (!canEdit || busy) return;
    setNotice('');
    setError('');
    if (!allowed.has(file.type) || !file.size || file.size > maxBytes) {
      setError(copy.invalidDraftImage);
      return;
    }
    setBusy(true);
    try {
      const result = await apiClient.uploadScenarioDraftMedia(eventId, batch.id, {
        kind,
        index,
        filename: file.name,
        mimeType: file.type as 'image/jpeg' | 'image/png' | 'image/webp' | 'image/gif',
        data: await encodeImage(file),
      });
      if (!result.ok) throw new Error(result.error || copy.requestFailed);
      setNotice(copy.draftImageSaved);
      setRevision(v => v + 1);
      setImageVersion(v => v + 1);
    } catch (e) {
      setError(e instanceof Error ? e.message : copy.requestFailed);
    } finally {
      setBusy(false);
    }
  }

  async function remove(index: number) {
    if (!canEdit || busy) return;
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const result = await apiClient.removeScenarioDraftMedia(eventId, batch.id, kind, index);
      if (!result.ok) throw new Error(result.error || copy.requestFailed);
      setRevision(v => v + 1);
      setNotice(copy.draftImageRemoved);
    } catch (e) {
      setError(e instanceof Error ? e.message : copy.requestFailed);
    } finally {
      setBusy(false);
    }
  }

  const byIndex = new Map(media.filter(x => x.kind === kind).map(row => [row.index, row]));

  return (
    <section className={styles.manager} aria-label={copy.draftMediaAria}>
      <header className={styles.header}>
        <div>
          <h3>{copy.draftMediaTitle}</h3>
          <p>{copy.draftMediaDesc}</p>
        </div>
        <button type="button" onClick={() => setRevision(v => v + 1)} disabled={loading || busy}>
          {copy.refreshAction}
        </button>
      </header>

      <div className={styles.toolbar}>
        <label className={styles.selector}>
          {copy.recordTypeLabel}
          <select value={kind} onChange={e => setKind(e.target.value as Kind)} disabled={busy}>
            {kinds.map(value => (
              <option key={value} value={value}>{copy.kinds[value]}</option>
            ))}
          </select>
        </label>
        <span className={styles.notice} role="status">
          {copy.attachedCounter}: {media.length} / 50 · {copy.attachedLimitNote}
        </span>
      </div>

      {!canEdit && <p role="status" className={styles.notice}>{copy.draftMediaRightsRequired}</p>}
      {error && <p role="alert" className={styles.error}>{error}</p>}
      {notice && <p role="status" className={styles.notice}>{notice}</p>}

      {loading ? (
        <p className={styles.notice}>{copy.loadingRecords}</p>
      ) : data?.records.length ? (
        <>
          <div className={styles.records}>
            {data.records.map(record => {
              const existing = byIndex.get(record.index);
              return (
                <article className={styles.record} key={record.index}>
                  <div className={styles.thumbnail}>
                    {existing ? (
                      <img
                        alt={record.label}
                        loading="lazy"
                        src={apiClient.getScenarioDraftImageUrl(eventId, batch.id, kind, record.index) + '&v=' + imageVersion}
                      />
                    ) : (
                      <span aria-hidden="true">▧</span>
                    )}
                  </div>
                  <div className={styles.recordText}>
                    <strong>{record.label}</strong>
                    <small>{copy.recordNumberPrefix} #{record.index + 1}</small>
                    {existing && <small>{existing.filename} · {Math.ceil(existing.byteSize / 1024)} kB</small>}
                  </div>
                  <div className={styles.actions}>
                    <span>{existing ? copy.imageAttached : copy.noImage}</span>
                    {canEdit && (
                      <label className={styles.fileButton}>
                        {busy ? '…' : existing ? copy.replaceImage : copy.chooseImage}
                        <input
                          type="file"
                          accept="image/jpeg,image/png,image/webp,image/gif"
                          disabled={busy || loading}
                          onChange={e => {
                            const file = e.currentTarget.files?.[0];
                            e.currentTarget.value = '';
                            if (file) void upload(record.index, file);
                          }}
                        />
                      </label>
                    )}
                    {canEdit && existing && (
                      <button type="button" disabled={busy} onClick={() => void remove(record.index)}>
                        {copy.removeImage}
                      </button>
                    )}
                  </div>
                </article>
              );
            })}
          </div>
          <nav className={styles.pagination} aria-label={copy.paginationAria}>
            <button type="button" disabled={page <= 1 || busy} onClick={() => setPage(x => Math.max(1, x - 1))}>
              {copy.previousPage}
            </button>
            <span>{copy.pageLabel} {page}</span>
            <button type="button" disabled={!data.hasMore || busy} onClick={() => setPage(x => x + 1)}>
              {copy.nextPage}
            </button>
          </nav>
        </>
      ) : (
        <p className={styles.notice}>{copy.noDraftRecords}</p>
      )}
    </section>
  );
}
