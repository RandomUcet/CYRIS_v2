'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { AlertTriangle, CheckCircle2, Clock3, RefreshCw, Shield } from 'lucide-react';
import type { HealthResponse, ReadinessResponse } from '@cyris/contracts';
import { AppShell } from '@/components/layout/AppShell';
import { LoadingState, ErrorState } from '@/components/common/StateViews';
import { useAuth } from '@/contexts/AuthContext';
import { usePreferences } from '@/contexts/PreferencesContext';
import { apiClient } from '@/lib/api-client';
import styles from './system-health.module.css';
import { MaintenanceConsole } from './MaintenanceConsole';
import { StorageReportPanel } from './StorageReportPanel';
import { DiagnosticAnalysisPanel } from './DiagnosticAnalysisPanel';
import { smtpMaintenanceCopy } from './smtp-maintenance-copy';

type Snapshot = { health: HealthResponse | null; readiness: ReadinessResponse | null; checkedAt: Date; problem: string | null };
type Key = 'postgres' | 'redis' | 'typesense' | 'storage' | 'mail';
const keys: Key[] = ['postgres', 'redis', 'typesense', 'storage', 'mail'];
const names: Record<Key, string> = {
  postgres: 'PostgreSQL',
  redis: 'Redis',
  typesense: 'Typesense',
  storage: 'Object storage (S3)',
  mail: 'SMTP / e-mail',
};

function duration(seconds: number) {
  const minutes = Math.floor(seconds / 60);
  const hours = Math.floor(minutes / 60);
  return hours > 0 ? `${hours}h ${minutes % 60}m` : `${minutes}m`;
}
function isFresh(snapshot: Snapshot | null): boolean {
  return Boolean(snapshot && Date.now() - snapshot.checkedAt.getTime() <= 60_000);
}

export default function SystemHealthPage() {
  const { isPlatformAdmin, loading: sessionLoading, viewAs } = useAuth();
  const { locale, t, formatTime } = usePreferences();
  const cs = locale === 'cs';
  const de = locale === 'de';
  const pl = locale === 'pl';
  const tr = (cz: string, en: string, ge?: string, po?: string) =>
    cs ? cz : de && ge ? ge : pl && po ? po : en;

  const [tab, setTab] = useState<'services' | 'maintenance' | 'storage' | 'diagnostics'>('services');
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [revision, setRevision] = useState(0);
  const [,setClock]=useState(0);
  useEffect(()=>{const timer=window.setInterval(()=>setClock(n=>n+1),10000);return()=>window.clearInterval(timer);},[]);
  const request = useRef(0);
  useEffect(() => {
    if (sessionLoading || !isPlatformAdmin || viewAs) return;
    let live = true;
    let waiting = false;
    async function refresh() {
      if(waiting||document.hidden)return;
      waiting = true;
      setBusy(true);
      const ticket = ++request.current;
      try {
        const [health, readiness] = await Promise.all([apiClient.getHealth(), apiClient.getReadiness()]);
        if (!live || ticket !== request.current) return;
        const problem = !health.ok && !readiness.data ? tr('Provozní diagnostika není dostupná.', 'Operational health check is unavailable.') : null;
        setSnapshot({ health: health.data ?? null, readiness: readiness.data ?? null, problem, checkedAt: new Date() });
      } catch {
        if (live && ticket === request.current) {
          setSnapshot((old) => ({
            health: old?.health ?? null,
            readiness: old?.readiness ?? null,
            problem: tr('Nepodařilo se spojit se serverem.', 'Cannot reach the server.'),
            checkedAt: old?.checkedAt ?? new Date(0),
          }));
        }
      } finally {
        waiting = false;
        if (live) {
          setBusy(false);
          setLoading(false);
        }
      }
    }
    void refresh();
    const interval = window.setInterval(refresh, 30000);
    const onFocus = () => { void refresh(); };
    window.addEventListener('focus', onFocus);
    document.addEventListener('visibilitychange', onFocus);
    return () => {
      live = false;
      window.clearInterval(interval);
      window.removeEventListener('focus', onFocus);
      document.removeEventListener('visibilitychange', onFocus);
    };
  }, [isPlatformAdmin, sessionLoading, viewAs, locale, revision]);

  const blocked = !sessionLoading && (!isPlatformAdmin || Boolean(viewAs));
  const stale=Boolean(snapshot&&(!isFresh(snapshot)||snapshot.problem));
  const ready=snapshot?.readiness;
  const dep=ready?.dependencies;
  const severityOrder = (k: Key, s?: string) => {
    if (stale) return 1;
    if (s === 'down') return 0;
    if (s === 'up') return 2;
    return k === 'mail' ? 4 : 1;
  };
  const states = keys
    .map((key) => ({ key, status: dep?.[key]?.status, latency: dep?.[key]?.latencyMs }))
    .sort((a, b) => severityOrder(a.key, a.status) - severityOrder(b.key, b.status));
  const healthy=Boolean(snapshot&&!stale&&!snapshot.problem&&snapshot.health?.status==='ok'&&ready?.status==='ok');
  const partial=Boolean(snapshot&&!stale&&!snapshot.problem&&snapshot.health?.status==='ok'&&ready?.status==='down');

  return (
    <AppShell
      title={t('workspace.admin.health')}
      breadcrumbs={[
        { label: t('nav.administration'), href: '/admin' },
        { label: tr('Systém a provoz', 'System & operations', 'System & Betrieb', 'System i działanie') },
        { label: t('workspace.admin.health') },
      ]}
      actions={
        !blocked && !sessionLoading ? (
          <button type="button" className="btn btn-secondary" disabled={busy} onClick={()=>setRevision(n=>n+1)}>
            <RefreshCw size={14} aria-hidden="true" className={busy ? 'animate-spin' : ''} /> {t('action.refresh')}
          </button>
        ) : undefined
      }
    >
      <div className={styles.page}>
        {blocked ? (
          <div className={styles.notice} role="alert">
            <Shield size={18} />
            {tr('Tato obrazovka je dostupná pouze správci platformy.', 'This view is restricted to platform administrators.')}
          </div>
        ) : sessionLoading || loading ? (
          <LoadingState message={tr('Načítám diagnostiku…', 'Loading diagnostics…')} />
        ) : (
          <>
            {/* Compact 1-row summary */}
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '16px',
                flexWrap: 'wrap',
                padding: '10px 14px',
                border: `1px solid ${healthy ? 'var(--status-success)' : partial ? 'var(--status-warning)' : 'var(--status-danger)'}`,
                borderRadius: '4px',
                background: 'var(--bg-panel)',
                fontSize: '13px',
              }}
              aria-live="polite"
            >
              <strong style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
                {healthy ? <CheckCircle2 size={16} style={{ color: 'var(--status-success)' }} /> : <AlertTriangle size={16} style={{ color: partial ? 'var(--status-warning)' : 'var(--status-danger)' }} />}
                {healthy ? tr('Systém připraven', 'System ready', 'System bereit', 'System gotowy') : partial ? tr('Omezená dostupnost', 'Reduced availability', 'Eingeschränkt', 'Ograniczona dostępność') : tr('Neověřeno', 'Unverified', 'Nicht geprüft', 'Niezweryfikowano')}
              </strong>
              <span>{tr('Verze', 'Version', 'Version', 'Wersja')}: <strong>{snapshot?.health?.version ?? '—'}</strong></span>
              <span>API: <strong>{!stale&&snapshot?.health?.status==='ok' ? tr('Dostupné', 'Online', 'Verfügbar', 'Dostępne') : tr('Neověřeno', 'Unverified', 'Nicht geprüft', 'Niezweryfikowano')}</strong></span>
              <span>{tr('Běží', 'Uptime', 'Laufzeit', 'Czas pracy')}: <strong>{snapshot?.health ? duration(snapshot.health.uptime) : '—'}</strong></span>
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', color: 'var(--text-secondary)', marginInlineStart: 'auto' }}>
                <Clock3 size={13} /> {snapshot ? formatTime(snapshot.checkedAt.toISOString()) : '—'}
              </span>
            </div>

            {snapshot?.problem && <ErrorState message={snapshot.problem} />}

            <div className="module-section-nav" role="group">
              <button type="button" aria-pressed={tab === 'services'} onClick={() => setTab('services')}>{tr('Služby', 'Services', 'Dienste', 'Usługi')}</button>
              <button type="button" aria-pressed={tab === 'maintenance'} onClick={() => setTab('maintenance')}>{tr('Servisní kontroly', 'Maintenance', 'Wartung', 'Konserwacja')}</button>
              <button type="button" aria-pressed={tab === 'storage'} onClick={() => setTab('storage')}>{tr('Úložiště', 'Storage', 'Speicher', 'Pamięć')}</button>
              <button type="button" aria-pressed={tab === 'diagnostics'} onClick={() => setTab('diagnostics')}>{tr('Diagnostika', 'Diagnostics', 'Diagnose', 'Diagnostyka')}</button>
            </div>

            {tab === 'services' && (
              <section className={styles.services}>
                <div className={styles.tableWrap}>
                  <table>
                    <thead>
                      <tr>
                        <th>{tr('Služba', 'Service', 'Dienst', 'Usługa')}</th>
                        <th>{tr('Stav', 'Status', 'Status', 'Status')}</th>
                        <th>{tr('Odezva', 'Latency', 'Latenz', 'Opóźnienie')}</th>
                        <th>{tr('Důležitost', 'Importance', 'Wichtigkeit', 'Ważność')}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {states.map(({ key, status, latency }) => (
                        <tr key={key}>
                          <td><strong>{names[key]}</strong></td>
                          <td>
                            <span className={styles.badge} data-state={stale ? 'stale' : key === 'mail' && !status ? 'disabled' : status ?? 'unknown'}>
                              {stale
                                ? tr('Neověřeno', 'Unverified')
                                : status === 'up'
                                  ? tr('Dostupná', 'Online')
                                  : status === 'down'
                                    ? tr('Nedostupná', 'Down')
                                    : key === 'mail' && dep
                                      ? `${tr('Volitelná', 'Optional')} · ${smtpMaintenanceCopy[locale].states.disabled}`
                                      : tr('Neznámý', 'Unknown')}
                            </span>
                          </td>
                          <td>{!stale && typeof latency === 'number' ? `${latency.toFixed(0)} ms` : '—'}</td>
                          <td>{key === 'mail' ? tr('Volitelná', 'Optional') : tr('Kritická', 'Critical')}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <div className={styles.links} style={{ marginTop: '10px' }}>
                  <Link href="/admin/audit">{tr('Otevřít audit', 'Open audit')}</Link>
                  <Link href="/admin/settings/integrations/ai">{tr('Poskytovatelé AI', 'AI Providers')}</Link>
                  <Link href="/admin/settings/integrations/legal">{tr('Česká legislativa', 'Legal Corpus')}</Link>
                </div>
              </section>
            )}

            {tab === 'maintenance' && <MaintenanceConsole cs={cs} />}
            {tab === 'storage' && <StorageReportPanel cs={cs} />}
            {tab === 'diagnostics' && <DiagnosticAnalysisPanel cs={cs} />}
          </>
        )}
      </div>
    </AppShell>
  );
}
