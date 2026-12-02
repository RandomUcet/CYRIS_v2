'use client';

import React, { useEffect, useState } from 'react';
import { getLicenceDictionary } from './licence-i18n';
import { buildLicencePrintModel, type LicenceDossierData } from './licence-view-model';
import styles from './LicencePrintView.module.css';

interface LicencePrintViewProps {
  dossier: LicenceDossierData;
  locale: string;
  formatTime: (date: Date | string | null | undefined) => string;
  onClose: () => void;
}

export function LicencePrintView({
  dossier,
  locale,
  formatTime,
  onClose,
}: LicencePrintViewProps) {
  const dict = getLicenceDictionary(locale);
  const model = buildLicencePrintModel(dossier, locale);
  const [printedAt, setPrintedAt] = useState('');

  useEffect(() => {
    setPrintedAt(formatTime(new Date()));
  }, [formatTime]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  return (
    <div className={styles.overlay} role="dialog" aria-modal="true" aria-label={model.documentTitle}>
      <article className={`cyris-print-root ${styles.sheet}`}>
        <div className={`${styles.toolbar} no-print`}>
          <button
            type="button"
            className={styles.primaryPrintBtn}
            onClick={() => window.print()}
          >
            {dict.printNowButton}
          </button>
          <button type="button" onClick={onClose}>
            {dict.closePrintPreview}
          </button>
        </div>

        <header className={styles.header}>
          <p className={styles.banner}>{model.banner}</p>
          <p className={styles.docType}>{model.documentTitle}</p>
          <div className={styles.titleRow}>
            <h1>{model.title}</h1>
            <span className={styles.identifier}>{model.identifier}</span>
          </div>
          <p className={styles.metaLine}>
            {dict.exerciseDateLabel}: <strong>{model.asOfDate}</strong> ({model.timezone} · {model.clockModeLabel}) ·{' '}
            {dict.printGeneratedAt}: {printedAt || '—'}
          </p>
        </header>

        <div
          className={`${styles.authorityBanner} ${
            model.hasActiveLegalAuthority ? styles.authorityActive : styles.authorityInactive
          }`}
        >
          <strong>
            {model.effectiveStatusLabel} — {model.authorityStatusLabel}
          </strong>
          <p>
            {model.ownershipDistinctTitle}: {model.ownershipDistinctBody}
          </p>
        </div>

        <section className={styles.section}>
          <h2>{dict.sectionPrincipalsTitle}</h2>
          <div className={styles.grid}>
            <dl className={styles.field}>
              <dt>{dict.holderLabel}</dt>
              <dd>{model.holderDisplay}</dd>
            </dl>
            <dl className={styles.field}>
              <dt>{dict.issuerLabel}</dt>
              <dd>{model.issuerDisplay}</dd>
            </dl>
            <dl className={styles.field}>
              <dt>{dict.categoryLabel}</dt>
              <dd>{model.categoryLabel}</dd>
            </dl>
            <dl className={styles.field}>
              <dt>{dict.licenceNumberLabel}</dt>
              <dd className={styles.mono}>{model.licenceNumber}</dd>
            </dl>
            <dl className={styles.field}>
              <dt>{dict.validFromLabel}</dt>
              <dd className={styles.mono}>{model.validFrom}</dd>
            </dl>
            <dl className={styles.field}>
              <dt>{dict.validUntilLabel}</dt>
              <dd className={styles.mono}>{model.validUntil}</dd>
            </dl>
            <dl className={styles.field}>
              <dt>{dict.storedStatusLabel}</dt>
              <dd>{model.storedStatusLabel}</dd>
            </dl>
            <dl className={styles.field}>
              <dt>{dict.effectiveStatusLabel}</dt>
              <dd>{model.effectiveStatusLabel}</dd>
            </dl>
          </div>
          {dossier.licence.description && (
            <p className={styles.description}>
              <strong>{dict.descriptionLabel}: </strong>
              {model.description}
            </p>
          )}
        </section>

        <section className={styles.section}>
          <h2>{dict.sectionOwnershipVsAuthorityTitle}</h2>
          {model.ownershipRows.length === 0 ? (
            <p className={styles.empty}>{dict.noOwnedWeapons}</p>
          ) : (
            <table className={styles.table}>
              <thead>
                <tr>
                  <th>{dict.weaponColAsset}</th>
                  <th>{dict.weaponColSerial}</th>
                  <th>{dict.weaponColOwnership}</th>
                  <th>{dict.weaponColAuthority}</th>
                </tr>
              </thead>
              <tbody>
                {model.ownershipRows.map((row) => (
                  <tr key={row.weaponId}>
                    <td>
                      <span className={styles.mono}>{row.identifier}</span> · {row.label}
                    </td>
                    <td className={styles.mono}>{row.serialNumber}</td>
                    <td>{row.ownershipLabel}</td>
                    <td>{row.authorityLabel}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </section>

        <section className={styles.section}>
          <h2>{dict.sectionLinkedObjectsTitle}</h2>
          {model.linkedObjects.length === 0 ? (
            <p className={styles.empty}>{dict.noLinkedObjects}</p>
          ) : (
            <table className={styles.table}>
              <thead>
                <tr>
                  <th>{dict.tableColIdentifier}</th>
                  <th>{dict.linkTargetLabel}</th>
                  <th>{dict.linkTypeLabel}</th>
                  <th>{dict.effectiveStatusLabel}</th>
                </tr>
              </thead>
              <tbody>
                {model.linkedObjects.map((item, idx) => (
                  <tr key={`${item.identifier}-${idx}`}>
                    <td className={styles.mono}>{item.identifier}</td>
                    <td>
                      {item.label} ({item.resourceTypeLabel})
                    </td>
                    <td>{item.relationshipLabel}</td>
                    <td>{item.authorityLabel}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </section>

        <section className={styles.section}>
          <h2>{dict.sectionHistoryTitle}</h2>
          {model.historyRows.length === 0 ? (
            <p className={styles.empty}>{dict.noHistory}</p>
          ) : (
            <table className={styles.table}>
              <thead>
                <tr>
                  <th>{dict.historyColTime}</th>
                  <th>{dict.historyColAction}</th>
                  <th>{dict.historyColActor}</th>
                  <th>{dict.historyColDetails}</th>
                </tr>
              </thead>
              <tbody>
                {model.historyRows.map((entry, idx) => (
                  <tr key={`${entry.occurredAt}-${idx}`}>
                    <td className={styles.mono}>{formatTime(entry.occurredAt)}</td>
                    <td>{entry.actionLabel}</td>
                    <td>{entry.actorLabel}</td>
                    <td>{entry.detailLine}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </section>

        <footer className={styles.footer}>{model.footer}</footer>
      </article>
    </div>
  );
}
