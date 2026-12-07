'use client';

import { useState, useEffect, useRef } from 'react';
import { SmtpDiagnosticSchema, SmtpQueueStatusSchema, type MaintenanceAction, type SmtpDiagnostic, type SmtpQueueStatus } from '@cyris/contracts';
import { useAuth } from '@/contexts/AuthContext';
import { usePreferences } from '@/contexts/PreferencesContext';
import { apiClient } from '@/lib/api-client';
import { smtpMaintenanceCopy } from './smtp-maintenance-copy';

type Action = MaintenanceAction | 'SPARK_INFERENCE';

export function MaintenanceConsole({ cs }: { cs: boolean }) {
  const { isPlatformAdmin, viewAs, currentUser } = useAuth();
  if (!isPlatformAdmin || viewAs) return null;
  return <Console key={currentUser?.user.id ?? ''} cs={cs} />;
}

function Console({ cs }: { cs: boolean }) {
  const { locale } = usePreferences();
  const copy = smtpMaintenanceCopy[locale];
  const tr = (c: string, e: string) => cs ? c : e;
  const [action, setAction] = useState<Action>('DEPENDENCY_CHECK');
  const [busy, setBusy] = useState(false);
  const [output, setOutput] = useState('');
  const [smtpResult, setSmtpResult] = useState<SmtpDiagnostic | null>(null);
  const [queueStatus, setQueueStatus] = useState<SmtpQueueStatus | null>(null);
  const [error, setError] = useState('');
  const alive = useRef(true);
  const lock = useRef(false);
  const smtpAction = action === 'SMTP_VERIFY' || action === 'SMTP_TEST_SEND' || action === 'SMTP_QUEUE';
  const actionLabel = action === 'SMTP_QUEUE' ? copy.queue : action === 'SMTP_TEST_SEND' ? copy.send : action === 'SMTP_VERIFY' ? copy.verify : tr('Spustit kontrolu', 'Run check');

  useEffect(() => {
    alive.current = true;
    return () => { alive.current = false; };
  }, []);

  async function run() {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    setOutput('');
    setSmtpResult(null);
    setQueueStatus(null);
    setError('');
    const failed = smtpAction ? copy.failed : tr('Kontrola se nezdařila.', 'Check failed.');

    try {
      const response = action === 'SPARK_INFERENCE'
        ? await apiClient.testSparkInference()
        : await apiClient.runMaintenanceCheck(action);
      if (!alive.current) return;

      if (smtpAction && action === 'SMTP_TEST_SEND' && response.status === 429) {
        setError(copy.cooldown);
      } else if (!response.ok || !response.data) {
        setError(failed);
      } else if (action === 'SMTP_QUEUE') {
        const parsed = SmtpQueueStatusSchema.safeParse(response.data);
        if (parsed.success) setQueueStatus(parsed.data);
        else setError(failed);
      } else if (smtpAction) {
        const parsed = SmtpDiagnosticSchema.safeParse(response.data);
        if (parsed.success) setSmtpResult(parsed.data);
        else setError(failed);
      } else {
        setOutput(JSON.stringify(response.data, null, 2));
      }
    } catch {
      if (alive.current) setError(failed);
    } finally {
      lock.current = false;
      if (alive.current) setBusy(false);
    }
  }

  return <section style={{ padding: 16, border: '1px solid var(--border-default)', borderRadius: 6, background: 'var(--bg-panel)', display: 'grid', gap: 12 }}>
    <h3 style={{ margin: 0 }}>{tr('Servisní konzole', 'Maintenance console')}</h3>
    <p>{tr('Pouze předem definované kontroly, s auditním záznamem. Není to systémový shell.', 'Only predefined checks, with an audit record. This is not a host shell.')}</p>
    <form onSubmit={e => { e.preventDefault(); void run(); }} style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'end' }}>
      <label>{tr('Kontrola', 'Check')}
        <select className="input-field" style={{ display: 'block' }} value={action} disabled={busy} onChange={e => setAction(e.target.value as Action)}>
          <option value="DEPENDENCY_CHECK">{tr('Databáze a služby', 'Database and services')}</option>
          <option value="API_STATUS">{tr('Stav API', 'API status')}</option>
          <option value="SPARK_INFERENCE">{tr('Test inference Sparku', 'Spark inference test')}</option>
          <option value="SMTP_VERIFY">{copy.verify}</option>
          <option value="SMTP_TEST_SEND">{copy.send}</option>
          <option value="SMTP_QUEUE">{copy.queue}</option>
        </select>
      </label>
      <button className="btn btn-primary" disabled={busy}>{busy ? smtpAction ? copy.sending : tr('Probíhá…', 'Running…') : actionLabel}</button>
    </form>
    {action === 'SMTP_TEST_SEND' && <p>{copy.destination}</p>}
    {error && <p role="alert">{error}</p>}
    {smtpResult && <div role="status" aria-label={copy.result}>
      <strong>{copy.states[smtpResult.status]}</strong>
      {smtpResult.reason && <p>{copy.reasons[smtpResult.reason]}</p>}
      {smtpResult.mode !== 'disabled' && <p>
        {smtpResult.mode === 'capture' ? copy.capture : smtpResult.mode.toUpperCase()} ·{' '}
        {smtpResult.notificationsEnabled ? copy.notificationsEnabled : copy.notificationsDisabled}
      </p>}
    </div>}
    {queueStatus && <div role="status" aria-label={copy.queue}>
      <strong>{copy.queuePeriod}</strong>
      <p>{queueStatus.enabled ? copy.notificationsEnabled : copy.notificationsDisabled}</p>
      <dl style={{ display: 'grid', gridTemplateColumns: 'max-content max-content', gap: '4px 16px' }}>
        {Object.entries({ queued: queueStatus.queued, active: queueStatus.checking + queueStatus.sending,
          accepted: queueStatus.accepted, failed: queueStatus.failed, skipped: queueStatus.skipped, unknown: queueStatus.unknown,
        }).map(([key, count]) => <div key={key} style={{ display: 'contents' }}>
          <dt>{copy.queueLabels[key as keyof typeof copy.queueLabels]}</dt><dd style={{ margin: 0 }}>{count}</dd>
        </div>)}
      </dl>
    </div>}
    {output && <pre aria-label={tr('Výsledek', 'Result')} style={{ maxHeight: 360, overflow: 'auto', whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', padding: 12, background: 'var(--bg-inset)' }}>{output}</pre>}
  </section>;
}
