'use client';

import { useEffect, useState } from 'react';
import { useParams, useSearchParams } from 'next/navigation';
import Link from 'next/link';
import { OfficialLegalUrlSchema, type LegalProvisionRecord } from '@cyris/contracts';
import { AppShell } from '@/components/layout/AppShell';
import { useAuth } from '@/contexts/AuthContext';
import { usePreferences } from '@/contexts/PreferencesContext';
import { apiClient } from '@/lib/api-client';
import { isCitedWording, parseLegalCitation } from '@/lib/legal-citation-location';
import { getLegalLibraryCopy } from '../legal-library-copy';
import styles from '../legal-library.module.css';

const labels = {
  cs: { title: 'Citované znění', link: 'Otevřít právní knihovnu', invalid: 'Odkaz na citaci není úplný nebo platný.', missing: 'Přesné citované znění se k uvedenému datu nepodařilo ověřit. Jiné znění se nezobrazuje.', external: 'Otevřít zdroj v e-Sbírce (nová karta)' },
  en: { title: 'Cited wording', link: 'Open the legal library', invalid: 'The citation link is incomplete or invalid.', missing: 'The exact cited wording could not be verified for this date. No other version is shown.', external: 'Open the source in e-Sbírka (new tab)' },
  de: { title: 'Zitierte Fassung', link: 'Rechtsbibliothek öffnen', invalid: 'Der Zitatlink ist unvollständig oder ungültig.', missing: 'Die genaue zitierte Fassung konnte für dieses Datum nicht verifiziert werden. Es wird keine andere Fassung angezeigt.', external: 'Quelle in e-Sbírka öffnen (neuer Tab)' },
  pl: { title: 'Cytowane brzmienie', link: 'Otwórz bibliotekę prawną', invalid: 'Link do cytatu jest niekompletny lub nieprawidłowy.', missing: 'Nie udało się potwierdzić dokładnego cytowanego brzmienia na tę datę. Inna wersja nie jest wyświetlana.', external: 'Otwórz źródło w e-Sbírka (nowa karta)' },
} as const;

export default function LegalCitationPage() {
  const {eventId} = useParams<{eventId: string}>();
  const cite = parseLegalCitation(useSearchParams());
  const {currentUser, viewAs, hasPermission, loading} = useAuth();
  const {locale} = usePreferences();
  const copy = getLegalLibraryCopy(locale);
  const local = labels[locale] ?? labels.en;
  const canRead = ['scenario.manage', 'court.read', 'court.request.read', 'case.read']
    .some(permission => hasPermission(permission, eventId));
  return (
    <AppShell title={local.title}>
      <div className={styles.workspace}>
        <Link className={styles.smallBtn} style={{alignSelf:'flex-start'}} href={'/events/' + encodeURIComponent(eventId) + '/legal-library'}>{local.link}</Link>
        {loading ? <p role="status" className={styles.infoBox}>{copy.searching}</p>
          : !canRead ? <p role="alert" className={styles.alertBox}>{copy.accessDenied}</p>
          : !cite ? <p role="alert" className={styles.alertBox}>{local.invalid}</p>
          : <CitationReader key={JSON.stringify([eventId, currentUser?.user.id, viewAs?.id, cite])}
              eventId={eventId} cite={cite} locale={locale} />}
      </div>
    </AppShell>
  );
}

function CitationReader({eventId, cite, locale}: {
  eventId: string; cite: NonNullable<ReturnType<typeof parseLegalCitation>>; locale: keyof typeof labels;
}) {
  const copy = getLegalLibraryCopy(locale);
  const local = labels[locale] ?? labels.en;
  const [result, setResult] = useState<LegalProvisionRecord | 'denied' | 'unavailable' | 'missing' | null>(null);
  const [attempt, retry] = useState(0);
  const { act, asOf, provision, sourceId, origin, sha256 } = cite;

  useEffect(() => {
    const controller = new AbortController();
    void apiClient.getLegalActProvisions(eventId, act, asOf, provision, controller.signal).then(({ok, data, status}) => {
      if (controller.signal.aborted) return;
      if (status === 401 || status === 403 || status === 404) { setResult('denied'); return; }
      if (!ok || data?.act !== act || data.asOf !== asOf || !Array.isArray(data.provisions)) {
        setResult('unavailable');
        return;
      }
      const exact = data.provisions.find(row => row && isCitedWording(row, {act, asOf, provision, sourceId, origin, sha256}, eventId));
      setResult(exact ?? 'missing');
    }).catch(() => { if (!controller.signal.aborted) setResult('unavailable'); });
    return () => controller.abort();
  }, [eventId, act, asOf, provision, sourceId, origin, sha256, attempt]);

  const source = result && typeof result === 'object' ? OfficialLegalUrlSchema.safeParse(result.sourceUrl) : null;
  return (
    <section className={styles.pane} aria-label={local.title}>
      <h2 className={styles.provisionTitle}>{provision} · {act} Sb.</h2>
      <p className={styles.metaRow}>{copy.relevantDate}: <time dateTime={asOf}>{asOf}</time></p>
      {result === null ? <p role="status" className={styles.infoBox}>{copy.searching}</p>
        : result === 'denied' ? <p role="alert" className={styles.alertBox}>{copy.readerDenied}</p>
        : result === 'missing' ? <p role="status" className={styles.infoBox}>{local.missing}</p>
        : result === 'unavailable' ? <div className={styles.alertBox}>
            <p role="alert">{copy.readerUnavailable}</p>
            <button type="button" className="btn btn-secondary" onClick={() => {setResult(null); retry(n => n + 1);}}>{copy.readerRetry}</button>
          </div>
        : <>
            <h3 className={styles.provisionTitle}>{result.heading}</h3>
            <p className={styles.metaRow}>{copy.effectiveRange(result.effectiveFrom, result.effectiveTo)} · {result.origin === 'OFFICIAL_GLOBAL_CORPUS' ? copy.originBadgeOfficial : copy.originBadgeCurated}</p>
            <p className={styles.provisionBody}>{result.text}</p>
            {source?.success && <a className={styles.smallBtn} style={{alignSelf:'flex-start'}} href={source.data} target="_blank" rel="noopener noreferrer">{local.external}</a>}
          </>}
    </section>
  );
}
