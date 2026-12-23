'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { AlertTriangle, CheckCircle2, Clock, History, RotateCcw } from 'lucide-react';
import type {
  AnalysisReceiptState,
  AnalysisReportRevisionSummary,
  AnalysisSourceCaseLink,
} from '@cyris/contracts';
import { usePreferences } from '@/contexts/PreferencesContext';
import { useDialogAccessibility } from '@/hooks/useDialogAccessibility';

type Locale = 'cs' | 'en' | 'de' | 'pl';
function pickLocale(locale?: string): Locale {
  return locale === 'cs' || locale === 'de' || locale === 'pl' ? locale : 'en';
}

const COPY = {
  cs: {
    awaiting: 'Čeká na převzetí',
    acknowledged: 'Převzato',
    legacy: 'Převzetí neevidováno',
    requesterUnavailable: 'Žadatel je momentálně nedostupný nebo nemá aktivní přístup.',
    confirmBtn: 'Potvrdit převzetí',
    confirming: 'Potvrzuji…',
    confirmedToast: 'Převzetí výsledku bylo zaznamenáno.',
    conflict: 'Výsledek se mezitím změnil nebo bylo schválení odvoláno. Načtěte aktuální verzi.',
    reloadBtn: 'Načíst aktuální verzi',
    revokeBtn: 'Odvolat schválení',
    revokeTitle: 'Odvolat schválení výsledku',
    revokeDesc: 'Protokol bude vrácen k doplnění. Dříve vydaná revize zůstane v auditu označena jako odvolaná.',
    revokeReason: 'Důvod odvolání',
    revokePlaceholder: 'Např. doplnění naměřených hodnot nebo oprava závěru…',
    revokeConfirm: 'Potvrdit odvolání',
    revoking: 'Odvolávám…',
    cancel: 'Zrušit',
    historyTitle: 'Historie revizí protokolu',
    revActive: 'Aktuální',
    revSuperseded: 'Nahrazeno novou verzí',
    revRevoked: 'Schválení odvoláno',
    viewingSuperseded: 'Zobrazujete starší verzi protokolu.',
    viewingRevoked: 'Schválení této revize bylo odvoláno. Obsah není platným výstupem.',
    openCurrent: 'Otevřít aktuální verzi',
    sourceCases: 'Původní spis',
    revision: 'Revize',
    receivedBy: 'Převzal',
    approvedBy: 'Schválil',
    revokedBy: 'Odvolal',
    errGeneric: 'Operace se nezdařila.',
  },
  en: {
    awaiting: 'Awaiting receipt',
    acknowledged: 'Acknowledged',
    legacy: 'Receipt not recorded',
    requesterUnavailable: 'The requester is currently unavailable or lacks active access.',
    confirmBtn: 'Confirm receipt',
    confirming: 'Confirming…',
    confirmedToast: 'Result receipt has been recorded.',
    conflict: 'This report changed or its approval was revoked. Reload the current version.',
    reloadBtn: 'Load current version',
    revokeBtn: 'Revoke approval',
    revokeTitle: 'Revoke report approval',
    revokeDesc: 'The report returns to in-progress. The previous revision stays in the audit history as revoked.',
    revokeReason: 'Reason for revocation',
    revokePlaceholder: 'e.g. missing measurement or corrected conclusion…',
    revokeConfirm: 'Confirm revocation',
    revoking: 'Revoking…',
    cancel: 'Cancel',
    historyTitle: 'Report revision history',
    revActive: 'Current',
    revSuperseded: 'Superseded by newer version',
    revRevoked: 'Approval revoked',
    viewingSuperseded: 'You are viewing an earlier revision of this report.',
    viewingRevoked: 'Approval for this revision was revoked. Its content is no longer active.',
    openCurrent: 'Open current version',
    sourceCases: 'Source case',
    revision: 'Revision',
    receivedBy: 'Received by',
    approvedBy: 'Approved by',
    revokedBy: 'Revoked by',
    errGeneric: 'Operation failed.',
  },
  de: {
    awaiting: 'Wartet auf Übernahme',
    acknowledged: 'Übernommen',
    legacy: 'Übernahme nicht erfasst',
    requesterUnavailable: 'Der Antragsteller ist derzeit nicht verfügbar oder hat keinen aktiven Zugriff.',
    confirmBtn: 'Übernahme bestätigen',
    confirming: 'Wird bestätigt…',
    confirmedToast: 'Die Übernahme des Ergebnisses wurde protokolliert.',
    conflict: 'Der Bericht wurde inzwischen geändert oder widerrufen. Laden Sie die aktuelle Version.',
    reloadBtn: 'Aktuelle Version laden',
    revokeBtn: 'Freigabe widerrufen',
    revokeTitle: 'Freigabe widerrufen',
    revokeDesc: 'Der Bericht wird zur Überarbeitung zurückgegeben. Die frühere Revision bleibt als widerrufen im Prüfprotokoll.',
    revokeReason: 'Grund für den Widerruf',
    revokePlaceholder: 'z. B. Korrektur von Messwerten oder Schlussfolgerung…',
    revokeConfirm: 'Widerruf bestätigen',
    revoking: 'Wird widerrufen…',
    cancel: 'Abbrechen',
    historyTitle: 'Versionsverlauf des Berichts',
    revActive: 'Aktuell',
    revSuperseded: 'Durch neuere Version ersetzt',
    revRevoked: 'Freigabe widerrufen',
    viewingSuperseded: 'Sie sehen eine frühere Version dieses Berichts.',
    viewingRevoked: 'Die Freigabe dieser Revision wurde widerrufen.',
    openCurrent: 'Aktuelle Version öffnen',
    sourceCases: 'Ursprungsfall',
    revision: 'Revision',
    receivedBy: 'Übernommen von',
    approvedBy: 'Freigegeben von',
    revokedBy: 'Widerrufen von',
    errGeneric: 'Vorgang fehlgeschlagen.',
  },
  pl: {
    awaiting: 'Oczekuje na odbiór',
    acknowledged: 'Odebrano',
    legacy: 'Odbiór niezaewidencjonowany',
    requesterUnavailable: 'Wnioskodawca jest obecnie niedostępny lub nie ma aktywnego dostępu.',
    confirmBtn: 'Potwierdź odbiór',
    confirming: 'Potwierdzanie…',
    confirmedToast: 'Odbiór wyniku został zapisany.',
    conflict: 'Raport został w międzyczasie zmieniony lub cofnięto zatwierdzenie. Wczytaj aktualną wersję.',
    reloadBtn: 'Wczytaj aktualną wersję',
    revokeBtn: 'Cofnij zatwierdzenie',
    revokeTitle: 'Cofnij zatwierdzenie raportu',
    revokeDesc: 'Raport wróci do uzupełnienia. Poprzednia rewizja pozostanie w historii jako cofnięta.',
    revokeReason: 'Powód cofnięcia',
    revokePlaceholder: 'np. uzupełnienie wyników lub korekta wniosków…',
    revokeConfirm: 'Potwierdź cofnięcie',
    revoking: 'Cofanie…',
    cancel: 'Anuluj',
    historyTitle: 'Historia rewizji raportu',
    revActive: 'Aktualna',
    revSuperseded: 'Zastąpiona nowszą wersją',
    revRevoked: 'Zatwierdzenie cofnięte',
    viewingSuperseded: 'Przeglądasz starszą wersję raportu.',
    viewingRevoked: 'Zatwierdzenie tej rewizji zostało cofnięte.',
    openCurrent: 'Otwórz aktualną wersję',
    sourceCases: 'Sprawa źródłowa',
    revision: 'Rewizja',
    receivedBy: 'Odebrał',
    approvedBy: 'Zatwierdził',
    revokedBy: 'Cofnął',
    errGeneric: 'Operacja nie powiodła się.',
  },
} as const;

export interface AnalysisReceiptBarProps {
  eventId: string;
  basePath: string; // e.g. `/events/${eventId}/lab/${analysisId}`
  receiptState?: AnalysisReceiptState;
  currentRevision?: AnalysisReportRevisionSummary | null;
  selectedRevision?: AnalysisReportRevisionSummary | null;
  revisions?: AnalysisReportRevisionSummary[];
  canAcknowledgeReceipt?: boolean;
  canRevokeApproval?: boolean;
  requesterUnavailable?: boolean;
  sourceCases?: AnalysisSourceCaseLink[];
  readOnly?: boolean;
  onAcknowledge: (expectedRevisionId: string) => Promise<{ ok: boolean; status?: number; code?: string; error?: string }>;
  onRevokeApproval: (reason: string) => Promise<{ ok: boolean; error?: string }>;
  onReloadCurrent: () => void;
}

export function AnalysisReceiptBar({
  eventId,
  basePath,
  receiptState,
  currentRevision,
  selectedRevision,
  revisions = [],
  canAcknowledgeReceipt = false,
  canRevokeApproval = false,
  requesterUnavailable = false,
  sourceCases = [],
  readOnly = false,
  onAcknowledge,
  onRevokeApproval,
  onReloadCurrent,
}: AnalysisReceiptBarProps) {
  const { locale, formatTime } = usePreferences();
  const c = COPY[pickLocale(locale)];

  const [busyAck, setBusyAck] = useState(false);
  const [ackError, setAckError] = useState<string | null>(null);
  const [conflict, setConflict] = useState(false);
  const [ackSuccess, setAckSuccess] = useState(false);

  const [revokeOpen, setRevokeOpen] = useState(false);
  const [revokeReason, setRevokeReason] = useState('');
  const [revoking, setRevoking] = useState(false);
  const [revokeError, setRevokeError] = useState<string | null>(null);

  useDialogAccessibility(revokeOpen, () => {
    if (!revoking) {
      setRevokeOpen(false);
      setRevokeError(null);
    }
  });

  const activeRev = currentRevision ?? null;
  const viewedRev = selectedRevision ?? activeRev;
  const isViewingHistorical = Boolean(
    viewedRev && (!activeRev || viewedRev.id !== activeRev.id),
  );
  const isViewingRevoked = viewedRev?.status === 'REVOKED';
  const showReceiptBanner = Boolean(
    (receiptState && receiptState !== 'NOT_APPROVED') || isViewingHistorical || sourceCases.length > 0 || revisions.length > 0,
  );
  if (!showReceiptBanner) return null;

  async function handleAck() {
    if (busyAck || !activeRev) return;
    setBusyAck(true);
    setAckError(null);
    setConflict(false);
    setAckSuccess(false);
    try {
      const res = await onAcknowledge(activeRev.id);
      if (!res.ok) {
        if (res.status === 409 || res.code === 'REVISION_CHANGED') {
          setConflict(true);
          setAckError(c.conflict);
        } else {
          setAckError(res.error || c.errGeneric);
        }
        return;
      }
      setAckSuccess(true);
      onReloadCurrent();
    } catch (err) {
      setAckError(err instanceof Error ? err.message : c.errGeneric);
    } finally {
      setBusyAck(false);
    }
  }

  async function handleRevoke(e: React.FormEvent) {
    e.preventDefault();
    if (revoking || revokeReason.trim().length < 3) return;
    setRevoking(true);
    setRevokeError(null);
    try {
      const res = await onRevokeApproval(revokeReason.trim());
      if (!res.ok) {
        setRevokeError(res.error || c.errGeneric);
        return;
      }
      setRevokeOpen(false);
      setRevokeReason('');
      onReloadCurrent();
    } catch (err) {
      setRevokeError(err instanceof Error ? err.message : c.errGeneric);
    } finally {
      setRevoking(false);
    }
  }

  const borderColor = isViewingRevoked
    ? 'var(--status-danger)'
    : receiptState === 'AWAITING_RECEIPT'
      ? 'var(--accent-primary)'
      : receiptState === 'ACKNOWLEDGED'
        ? 'var(--status-success)'
        : 'var(--border-default)';

  return (
    <section
      aria-label={c.revision}
      style={{
        display: 'grid',
        gap: '8px',
        padding: '10px 14px',
        border: `1px solid ${borderColor}`,
        borderLeftWidth: '3px',
        borderRadius: '4px',
        background: 'var(--bg-panel)',
        fontSize: '13px',
      }}
    >
      {isViewingHistorical && viewedRev && (
        <div
          role="alert"
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '8px',
            flexWrap: 'wrap',
            justifyContent: 'space-between',
            color: isViewingRevoked ? 'var(--status-danger)' : 'var(--status-warning)',
            fontWeight: 600,
          }}
        >
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
            <AlertTriangle size={15} aria-hidden="true" />
            {isViewingRevoked ? c.viewingRevoked : c.viewingSuperseded} (v{viewedRev.revisionNumber})
          </span>
          {activeRev && (
            <Link href={`${basePath}?revision=${activeRev.id}`} className="btn btn-secondary" style={{ minHeight: '28px', fontSize: '12px' }}>
              {c.openCurrent} (v{activeRev.revisionNumber})
            </Link>
          )}
        </div>
      )}

      {receiptState && receiptState !== 'NOT_APPROVED' && !isViewingHistorical && activeRev && (
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '12px', flexWrap: 'wrap' }}>
          <div style={{ display: 'grid', gap: '2px' }}>
            <strong style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
              {receiptState === 'ACKNOWLEDGED' ? (
                <CheckCircle2 size={15} style={{ color: 'var(--status-success)' }} aria-hidden="true" />
              ) : receiptState === 'AWAITING_RECEIPT' ? (
                <Clock size={15} style={{ color: 'var(--accent-primary)' }} aria-hidden="true" />
              ) : (
                <History size={15} style={{ color: 'var(--text-secondary)' }} aria-hidden="true" />
              )}
              <span>
                {receiptState === 'ACKNOWLEDGED'
                  ? c.acknowledged
                  : receiptState === 'AWAITING_RECEIPT'
                    ? c.awaiting
                    : c.legacy}
              </span>
              <span
                style={{
                  fontSize: '11.5px',
                  fontWeight: 600,
                  padding: '1px 6px',
                  borderRadius: '3px',
                  background: 'var(--bg-surface)',
                  border: '1px solid var(--border-default)',
                  fontVariantNumeric: 'tabular-nums',
                }}
              >
                v{activeRev.revisionNumber}
              </span>
            </strong>
            <small style={{ color: 'var(--text-secondary)', fontSize: '12px' }}>
              {receiptState === 'ACKNOWLEDGED' && activeRev.receipt ? (
                <>
                  {c.receivedBy}: <strong>{activeRev.receipt.acknowledgedByName || '—'}</strong> · {formatTime(activeRev.receipt.acknowledgedAt)}
                </>
              ) : (
                <>
                  {c.approvedBy}: {activeRev.approvedByName || '—'} · {formatTime(activeRev.approvedAt)}
                </>
              )}
            </small>
            {requesterUnavailable && (
              <small style={{ color: 'var(--status-warning)', fontWeight: 600 }}>
                {c.requesterUnavailable}
              </small>
            )}
          </div>

          <div style={{ display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap' }}>
            {canAcknowledgeReceipt && !readOnly && receiptState === 'AWAITING_RECEIPT' && (
              <button
                type="button"
                className="btn btn-primary"
                disabled={busyAck || conflict}
                onClick={() => void handleAck()}
              >
                {busyAck ? c.confirming : c.confirmBtn}
              </button>
            )}
            {canRevokeApproval && !readOnly && (
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => { setRevokeError(null); setRevokeOpen(true); }}
              >
                <RotateCcw size={13} aria-hidden="true" /> {c.revokeBtn}
              </button>
            )}
          </div>
        </div>
      )}

      {ackSuccess && (
        <p role="status" style={{ color: 'var(--status-success)', fontSize: '12.5px', margin: 0 }}>
          {c.confirmedToast}
        </p>
      )}
      {ackError && (
        <div role="alert" style={{ display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap', color: 'var(--status-danger)', fontSize: '12.5px' }}>
          <span>{ackError}</span>
          {conflict && (
            <button type="button" className="btn btn-secondary" style={{ minHeight: '28px', fontSize: '12px' }} onClick={() => { setConflict(false); setAckError(null); onReloadCurrent(); }}>
              {c.reloadBtn}
            </button>
          )}
        </div>
      )}

      {sourceCases.length > 0 && (
        <div style={{ display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap', fontSize: '12px', color: 'var(--text-secondary)' }}>
          <span>{c.sourceCases}:</span>
          {sourceCases.map((sc) => (
            <Link
              key={`${sc.id}:${sc.evidenceId ?? ''}`}
              href={`/events/${eventId}/cases/${sc.id}`}
              style={{ color: 'var(--accent-primary)', fontWeight: 600, textDecoration: 'none' }}
            >
              {sc.caseNumber} · {sc.title}
              {sc.evidenceNumber ? ` (${sc.evidenceNumber})` : ''}
            </Link>
          ))}
        </div>
      )}

      {revisions.length > 0 && (
        <details style={{ fontSize: '12px' }}>
          <summary style={{ cursor: 'pointer', color: 'var(--text-secondary)', fontWeight: 600 }}>
            {c.historyTitle} ({revisions.length})
          </summary>
          <ul style={{ listStyle: 'none', padding: '6px 0 0 0', margin: 0, display: 'grid', gap: '4px' }}>
            {revisions.map((rev) => {
              const statusLabel =
                rev.status === 'ACTIVE'
                  ? c.revActive
                  : rev.status === 'SUPERSEDED'
                    ? c.revSuperseded
                    : c.revRevoked;
              const isSelected = viewedRev?.id === rev.id;
              return (
                <li
                  key={rev.id}
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    gap: '8px',
                    flexWrap: 'wrap',
                    padding: '4px 8px',
                    borderRadius: '3px',
                    background: isSelected ? 'var(--bg-surface)' : 'transparent',
                    border: '1px solid var(--border-subtle)',
                  }}
                >
                  <span>
                    <Link
                      href={`${basePath}?revision=${rev.id}`}
                      style={{ fontWeight: 700, color: 'var(--text-primary)', textDecoration: 'none' }}
                    >
                      v{rev.revisionNumber}
                    </Link>
                    {' · '}
                    <span>{statusLabel}</span>
                    {' · '}
                    <span>{formatTime(rev.approvedAt)}</span>
                    {rev.approvedByName ? ` · ${c.approvedBy}: ${rev.approvedByName}` : ''}
                    {rev.revokedAt ? ` · ${c.revokedBy}: ${rev.revokedByName || '—'} (${formatTime(rev.revokedAt)})` : ''}
                  </span>
                  <span style={{ color: 'var(--text-secondary)' }}>
                    {rev.legacyUntracked
                      ? c.legacy
                      : rev.receipt
                        ? `${c.acknowledged}: ${rev.receipt.acknowledgedByName || '—'} (${formatTime(rev.receipt.acknowledgedAt)})`
                        : rev.status === 'ACTIVE'
                          ? c.awaiting
                          : '—'}
                  </span>
                </li>
              );
            })}
          </ul>
        </details>
      )}

      {revokeOpen && (
        <div className="dialog-overlay dialog-overlay-top" role="presentation">
          <form
            role="dialog"
            aria-modal="true"
            aria-labelledby="revoke-approval-title"
            className="dialog-surface"
            onSubmit={handleRevoke}
            style={{ maxWidth: '460px', width: '100%', padding: '18px', display: 'grid', gap: '12px' }}
          >
            <h2 id="revoke-approval-title" style={{ margin: 0, fontSize: '16px' }}>{c.revokeTitle}</h2>
            <p style={{ margin: 0, fontSize: '13px', color: 'var(--text-secondary)' }}>{c.revokeDesc}</p>
            <label style={{ display: 'grid', gap: '4px', fontSize: '13px' }}>
              <span>{c.revokeReason}</span>
              <textarea
                rows={3}
                required
                minLength={3}
                maxLength={2000}
                className="field-input"
                placeholder={c.revokePlaceholder}
                value={revokeReason}
                onChange={(e) => setRevokeReason(e.target.value)}
                disabled={revoking}
              />
            </label>
            {revokeError && <p role="alert" style={{ margin: 0, color: 'var(--status-danger)', fontSize: '12.5px' }}>{revokeError}</p>}
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px' }}>
              <button type="button" className="btn btn-secondary" disabled={revoking} onClick={() => setRevokeOpen(false)}>
                {c.cancel}
              </button>
              <button type="submit" className="btn btn-danger" disabled={revoking || revokeReason.trim().length < 3}>
                {revoking ? c.revoking : c.revokeConfirm}
              </button>
            </div>
          </form>
        </div>
      )}
    </section>
  );
}
