'use client';
import { useEffect, useState } from 'react';
import { useParams } from 'next/navigation';
import Link from 'next/link';
import { useAuth } from '@/contexts/AuthContext';
import { usePreferences } from '@/contexts/PreferencesContext';
import { PrintField, PrintSection, PrintSheet } from '@/components/print/PrintSheet';
import { ct } from '../../court-i18n';
import { courtApi } from '../../court-api';
import {
  buildSanitizedCourtExport,
  formatHumanLabel,
  isCompleteCourtReport,
  type CourtPrintableReportView,
} from '../../court-workspace-model';

export default function PrintableCourtMatter() {
  const p = useParams();
  const eventId = p.eventId as string;
  const id = p.courtCaseId as string;
  const { currentUser, viewAs, loading } = useAuth();
  const { locale } = usePreferences();
  if (loading) return <p role="status">{ct(locale,'docket.loading')}</p>;
  const permissions = currentUser?.memberships.find(m => m.eventId === eventId)?.permissions;
  const scope = JSON.stringify([eventId,id,currentUser?.user.id,permissions,currentUser?.platformPermissions,viewAs?.id]);
  return <CourtPrintRecord key={scope} eventId={eventId} id={id} />;
}

function CourtPrintRecord({ eventId, id }: { eventId: string; id: string }) {
  const { locale, formatTime } = usePreferences();
  const tr = (key: Parameters<typeof ct>[1]) => ct(locale, key);
  const [result, setResult] = useState<CourtPrintableReportView | 'denied' | 'failed' | null>(null);
  const [attempt, retry] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    void courtApi.getPrintableReport(eventId, id, controller.signal).then(({ok,status,data}) => {
      if (controller.signal.aborted) return;
      if (status === 401 || status === 403 || status === 404) {
        setResult('denied');
      } else {
        setResult(ok && isCompleteCourtReport(data,eventId,id) ? data : 'failed');
      }
    }).catch(() => { if (!controller.signal.aborted) setResult('failed'); });
    return () => controller.abort();
  }, [eventId, id, attempt]);

  const report = typeof result === 'object' ? result : null;
  const handleDownloadJson = () => {
    if (!report) return;
    const payload = buildSanitizedCourtExport(report);
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${report.courtCase.courtCaseNumber.replace(/[^a-zA-Z0-9_-]/g, '_')}-docket.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  if (result === null) return <p role="status">{tr('docket.loading')}</p>;
  if (!report) return (
    <main style={{padding:24}}>
      <p role="alert">{tr(result === 'denied' ? 'print.unavailable' : 'print.failed')}</p>
      <div style={{display:'flex',flexWrap:'wrap',gap:8,marginTop:16}}>
        {result === 'failed' && <button type="button" className="btn btn-primary" onClick={() => {
          setResult(null);
          retry(n => n + 1);
        }}>{tr('print.retry')}</button>}
        <Link className="btn btn-secondary" href={`/events/${encodeURIComponent(eventId)}/court/${encodeURIComponent(id)}`}>{tr('print.back')}</Link>
      </div>
    </main>
  );

  const caseFile = report.courtCase;
  const at = (date: string | null | undefined) => (date ? formatTime(date) : '—');
  const statusKey = `status.${caseFile.status}` as Parameters<typeof ct>[1];
  const caseStatusLabel = ct(locale, statusKey) || caseFile.status;
  const courtInstitution =
    locale === 'cs'
      ? 'Soudní senát / Justice'
      : locale === 'de'
        ? 'Gerichtssenat / Justiz'
        : locale === 'pl'
          ? 'Sąd / Wymiar sprawiedliwości'
          : 'Judicial Chamber';

  return (
    <PrintSheet
      title="Soudní spis / Judicial case file"
      identifier={caseFile.courtCaseNumber}
      subtitle={caseFile.title}
      institution={courtInstitution}
      documentStatus={caseStatusLabel}
      metadata={[
        { label: tr('docket.colStatus'), value: caseStatusLabel },
        { label: tr('docket.colOpened'), value: at(caseFile.openedAt) },
        { label: tr('docket.colOrigin'), value: caseFile.originatingCaseNumber || '—' },
        {
          label:
            locale === 'cs'
              ? 'Vyhotovil'
              : locale === 'de'
                ? 'Erstellt von'
                : locale === 'pl'
                  ? 'Sporządził'
                  : 'Prepared by',
          value: report.generatedBy || '—',
        },
      ]}
    >
      <style>{'@media print { .court-print-toolbar { display: none !important; } }'}</style>
      <div className="court-print-toolbar" style={{ marginBottom: 14, display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
        <small style={{ color: '#445165' }}>{tr('print.simulationBanner')}</small>
        <button
          type="button"
          onClick={handleDownloadJson}
          style={{
            cursor: 'pointer',
            border: '1px solid #365779',
            borderRadius: 6,
            background: '#f2f4f7',
            color: '#142132',
            padding: '6px 12px',
            fontWeight: 600,
          }}
        >
          {tr('print.downloadJson')}
        </button>
      </div>

      <PrintSection title={tr('tab.overview')}>
        <PrintField label={tr('docket.colStatus')} value={caseStatusLabel} />
        <PrintField label={tr('docket.colOpened')} value={at(caseFile.openedAt)} />
        <PrintField label={tr('status.CLOSED')} value={at(caseFile.closedAt)} />
        <PrintField label={tr('overview.summaryTitle')} value={caseFile.summary || '—'} />
        <PrintField label={tr('docket.colOrigin')} value={caseFile.originatingCaseNumber || '—'} />
      </PrintSection>

      <PrintSection title={`${tr('tab.parties')} (${caseFile.parties.length})`}>
        {caseFile.parties.length === 0 ? (
          <p>{tr('parties.empty')}</p>
        ) : (
          caseFile.parties.map((x) => (
            <PrintField
              key={x.id}
              label={x.partyRole}
              value={[formatHumanLabel(null, x.partyName, tr('parties.unnamed')), x.notes].filter(Boolean).join(' · ')}
            />
          ))
        )}
      </PrintSection>

      <PrintSection title={`${tr('tab.charges')} (${caseFile.charges.length})`}>
        {caseFile.charges.length === 0 ? (
          <p>{tr('charges.empty')}</p>
        ) : (
          caseFile.charges.map((x) => (
            <PrintField
              key={x.id}
              label={`${x.title} · ${x.status}`}
              value={[x.code, x.description].filter(Boolean).join('\n')}
            />
          ))
        )}
      </PrintSection>

      <PrintSection title={`${tr('tab.exhibits')} (${caseFile.exhibits.length})`}>
        {caseFile.exhibits.length === 0 ? (
          <p>{tr('exhibits.empty')}</p>
        ) : (
          caseFile.exhibits.map((x) => (
            <PrintField
              key={x.id}
              label={`${x.exhibitNumber} · ${x.status}`}
              value={[x.evidenceNumber, x.evidenceDescription, x.documentTitle, x.decisionReason]
                .filter(Boolean)
                .join('\n')}
            />
          ))
        )}
      </PrintSection>

      <PrintSection title={`${tr('tab.hearings')} (${caseFile.hearings.length})`}>
        {caseFile.hearings.length === 0 ? (
          <p>{tr('hearings.empty')}</p>
        ) : (
          caseFile.hearings.map((x) => (
            <PrintField
              key={x.id}
              label={`${x.title} · ${x.status}`}
              value={[at(x.scheduledAt), x.locationName, x.notes].filter(Boolean).join('\n')}
            />
          ))
        )}
      </PrintSection>

      <PrintSection title={`${tr('tab.filings')} (${caseFile.filings.length})`}>
        {caseFile.filings.length === 0 ? (
          <p>{tr('filings.empty')}</p>
        ) : (
          caseFile.filings.map((x) => (
            <PrintField
              key={x.id}
              label={x.filingType}
              value={[x.documentNumber, x.documentTitle, at(x.filedAt), x.notes].filter(Boolean).join('\n')}
            />
          ))
        )}
      </PrintSection>

      <PrintSection title={`${tr('tab.decisions')} (${caseFile.decisions.length})`}>
        {caseFile.decisions.length === 0 ? (
          <p>{tr('decisions.empty')}</p>
        ) : (
          caseFile.decisions.map((x) => (
            <PrintField
              key={x.id}
              label={`${x.decisionType} · ${at(x.decidedAt)}`}
              value={[x.summary, x.reasoning].filter(Boolean).join('\n')}
            />
          ))
        )}
      </PrintSection>

      {report.disclosures.length > 0 && (
        <PrintSection title={`${tr('tab.disclosures')} (${report.disclosures.length})`}>
          {report.disclosures.map((d) => (
            <PrintField
              key={d.id}
              label={`${d.targetIdentifier} → ${d.principalLabel} · ${
                d.status === 'HISTORICAL' ? tr('disclosures.statusHistorical') : d.active ? tr('disclosures.statusActive') : tr('disclosures.statusRevoked')
              }`}
              value={[
                d.targetTitle,
                d.reason,
                `${d.actorDisplayName} · ${at(d.disclosedAt)}`,
                !d.active && (d.revokedByDisplayName || d.revokedAt || d.revocationReason)
                  ? `${tr('disclosures.revokedBy')}: ${d.revokedByDisplayName || '—'}${
                      d.revokedAt ? ` · ${at(d.revokedAt)}` : ''
                    }${d.revocationReason ? ` — ${d.revocationReason}` : ''}`
                  : null,
              ]
                .filter(Boolean)
                .join('\n')}
            />
          ))}
        </PrintSection>
      )}

      {!report.requestsIncluded && (
        <PrintSection title={tr('tab.requests')}>
          <p>{tr('role.boundaryNote')}</p>
        </PrintSection>
      )}

      {report.requestsIncluded && report.requests.length > 0 && (
        <PrintSection title={`${tr('tab.requests')} (${report.requests.length})`}>
          {report.requests.map((x) => (
            <PrintField
              key={x.id}
              label={`${x.kind} · ${x.status}`}
              value={[
                x.subject,
                x.details,
                x.linkedResource ? `${tr('requests.linkedRecord')}: ${x.linkedResource.identifier} · ${x.linkedResource.title}` : null,
                ...x.history.map(
                  (update) =>
                    `${update.status} · ${at(update.createdAt)}${update.actorDisplayName ? ` · ${update.actorDisplayName}` : ''}\n${update.response}${
                      update.linkedResource
                        ? `\n${tr('requests.linkedRecord')}: ${update.linkedResource.identifier} · ${update.linkedResource.title}`
                        : ''
                    }`
                ),
                ...(!x.history.length && x.response ? [x.response] : []),
              ]
                .filter(Boolean)
                .join('\n\n')}
            />
          ))}
        </PrintSection>
      )}

      {report.auditHistory.length > 0 && (
        <PrintSection title={`${tr('audit.title')} (${report.auditHistory.length})`}>
          {report.auditHistory.map((a) => (
            <PrintField
              key={a.id}
              label={`${at(a.occurredAt)} · ${a.actorDisplayName}`}
              value={[a.summary, a.reason].filter(Boolean).join('\n')}
            />
          ))}
        </PrintSection>
      )}
    </PrintSheet>
  );
}
