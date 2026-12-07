'use client';

import React, { useEffect, useState, useMemo } from 'react';
import { useParams } from 'next/navigation';
import Link from 'next/link';
import { AppShell } from '@/components/layout/AppShell';
import { useDialogAccessibility } from '@/hooks/useDialogAccessibility';
import { DataTable, Column } from '@/components/common/DataTable';
import { FilterBar } from '@/components/common/FilterBar';
import { INDICATOR_VERIFICATION_OPTIONS, DEFAULT_INDICATOR_VERIFICATION, indicatorVerificationLabel, matchesIndicatorVerification } from './indicator-verification';
import { LoadingState, EmptyState, ErrorState } from '@/components/common/StateViews';
import { apiClient } from '@/lib/api-client';
import { useAuth } from '@/contexts/AuthContext';
import { usePreferences } from '@/contexts/PreferencesContext';
import { Hash, Plus, RefreshCw, X, ArrowLeft } from 'lucide-react';
import type { TechnicalIndicatorDto, IndicatorType, IndicatorVerificationStateValue } from '@cyris/contracts';

export default function TechnicalIndicatorsPage() {
  const params = useParams();
  const eventId = params.eventId as string;
  const { hasPermission, viewAs, currentUser, loading } = useAuth();
  if (loading) return <AppShell><LoadingState /></AppShell>;
  const canCreate = !viewAs && hasPermission('indicator.create', eventId);
  return <TechnicalIndicatorsWorkspace key={JSON.stringify([eventId,currentUser?.user.id,viewAs?.id,canCreate])} eventId={eventId} canCreate={canCreate}/>;
}

function TechnicalIndicatorsWorkspace({eventId,canCreate}:{eventId:string;canCreate:boolean}) {
  const { formatDate, locale } = usePreferences();
  const tr=(en:string,cs:string,de:string,pl:string)=>locale==='cs'?cs:locale==='de'?de:locale==='pl'?pl:en;
  const verificationLabel=(state:string)=>indicatorVerificationLabel(state,locale);
  const verificationOptions=INDICATOR_VERIFICATION_OPTIONS.map(value=>({value,label:verificationLabel(value)}));
  const alive=React.useRef(false),requestSequence=React.useRef(0);

  const [indicators, setIndicators] = useState<TechnicalIndicatorDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Filters
  const [search, setSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState('');
  const [stateFilter, setStateFilter] = useState('');

  // Modal: Add Indicator
  const [showModal, setShowModal] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  useDialogAccessibility(showModal, () => { if (!submitting) setShowModal(false); });
  const [formError, setFormError] = useState<string | null>(null);
  const [formData, setFormData] = useState<{
    indicatorType: IndicatorType;
    value: string;
    description: string;
    verificationState: IndicatorVerificationStateValue;
  }>({
    indicatorType: 'IP',
    value: '',
    description: '',
    verificationState: DEFAULT_INDICATOR_VERIFICATION,
  });

  const fetchIndicators = async () => {
    const sequence=++requestSequence.current;
    setLoading(true);
    setError(null);
    setIndicators([]);
    try {
      const res = await apiClient.getTechnicalIndicators(eventId);
      if(!alive.current||sequence!==requestSequence.current)return;
      if (res.ok && res.data) {
        setIndicators(res.data);
      } else {
        setError(res.error || tr("Failed to load technical indicators","Technické indikátory se nepodařilo načíst","Technische Indikatoren konnten nicht geladen werden","Nie udało się wczytać wskaźników technicznych"));
      }
    } catch {
      if(alive.current&&sequence===requestSequence.current)setError(tr("Network error","Chyba spojení","Verbindungsfehler","Błąd połączenia"));
    } finally {
      if(alive.current&&sequence===requestSequence.current)setLoading(false);
    }
  };

  useEffect(() => {
    alive.current=true;
    if(eventId)void fetchIndicators();
    return()=>{alive.current=false;requestSequence.current++;};
  }, [eventId]);

  const filteredIndicators = useMemo(() => {
    return indicators.filter((ind) => {
      const matchSearch =
        !search ||
        ind.value.toLowerCase().includes(search.toLowerCase()) ||
        ind.normalizedValue.toLowerCase().includes(search.toLowerCase()) ||
        ind.description?.toLowerCase().includes(search.toLowerCase());

      const matchType = !typeFilter || ind.indicatorType === typeFilter;
      const matchState = matchesIndicatorVerification(ind.verificationState,stateFilter);
      return matchSearch && matchType && matchState;
    });
  }, [indicators, search, typeFilter, stateFilter]);

  const handleCreateIndicator = async (e: React.FormEvent) => {
    e.preventDefault();
    if(!canCreate||submitting)return;
    if (!formData.value.trim()) {
      setFormError(tr("Indicator value is required","Hodnota indikátoru je povinná","Der Indikatorwert ist erforderlich","Wartość wskaźnika jest wymagana"));
      return;
    }

    setSubmitting(true);
    setFormError(null);
    try {
      const res = await apiClient.createTechnicalIndicator(eventId, {
        indicatorType: formData.indicatorType,
        value: formData.value.trim(),
        description: formData.description.trim() || undefined,
        verificationState: formData.verificationState,
      });

      if(!alive.current)return;
      if (res.ok && res.data) {
        setShowModal(false);
        setFormData({
          indicatorType: 'IP',
          value: '',
          description: '',
          verificationState: DEFAULT_INDICATOR_VERIFICATION,
        });
        fetchIndicators();
      } else {
        setFormError(res.error || tr("Failed to add indicator","Indikátor se nepodařilo přidat","Indikator konnte nicht hinzugefügt werden","Nie udało się dodać wskaźnika"));
      }
    } catch {
      if(alive.current)setFormError(tr("Network error","Chyba spojení","Verbindungsfehler","Błąd połączenia"));
    } finally {
      if(alive.current)setSubmitting(false);
    }
  };

  const columns: Column<TechnicalIndicatorDto>[] = [
    {
      header: tr("Type","Typ","Typ","Typ"),
      accessor: (row) => (
        <span
          className="badge badge-neutral"
          style={{ fontSize: '11px', fontFamily: 'monospace', fontWeight: 600 }}
        >
          {row.indicatorType}
        </span>
      ),
      width: '120px',
    },
    {
      header: tr("Indicator Value","Hodnota indikátoru","Indikatorwert","Wartość wskaźnika"),
      accessor: (row) => (
        <div>
          <span
            style={{
              fontFamily: 'monospace',
              fontSize: '13px',
              fontWeight: 600,
              color: 'var(--color-accent-ops)',
              wordBreak: 'break-all',
            }}
          >
            {row.value}
          </span>
          {row.description && (
            <div style={{ fontSize: '12px', color: 'var(--color-text-dim)', marginTop: '2px' }}>
              {row.description}
            </div>
          )}
        </div>
      ),
    },
    {
      header: tr("Verification State","Stav ověření","Verifizierungsstatus","Stan weryfikacji"),
      accessor: (row) => <span className="badge badge-neutral">{verificationLabel(row.verificationState)}</span>,
      width: '140px',
    },
    {
      header: tr("First Seen / Added","Zaznamenáno","Erfasst","Zarejestrowano"),
      accessor: (row) => (
        <span style={{ fontSize: '12px', color: 'var(--color-text-dim)' }}>
          {formatDate(row.createdAt)}
        </span>
      ),
      width: '130px',
    },
  ];

  return (
    <AppShell
      breadcrumbs={[
        { label: tr("Event","Operace","Operation","Operacja"), href: `/events/${eventId}/overview` },
        { label: tr("Forensics","Forenzní analýza","Forensik","Informatyka śledcza"), href: `/events/${eventId}/forensics` },
        { label: tr("Technical Indicators","Technické indikátory","Technische Indikatoren","Wskaźniki techniczne"), href: `/events/${eventId}/forensics/indicators` },
      ]}
    >
      <div className="workspace-container">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px' }}>
          <div>
            <h1 style={{ fontSize: '20px', fontWeight: 700, color: 'var(--color-text-bright)', margin: 0, display: 'flex', alignItems: 'center', gap: '8px' }}>
              <Hash size={20} color="var(--color-accent-ops)" />
              {tr("Technical Indicators (IOCs)","Technické indikátory (IOC)","Technische Indikatoren (IOC)","Wskaźniki techniczne (IOC)")}
            </h1>
            <p style={{ margin: '4px 0 0 0', fontSize: '13px', color: 'var(--color-text-dim)' }}>
              {tr("Lightweight repository of observable network, system, and cryptographic indicators.","Evidence síťových, systémových a kryptografických indikátorů.","Verzeichnis von Netzwerk-, System- und kryptografischen Indikatoren.","Rejestr wskaźników sieciowych, systemowych i kryptograficznych.")}
            </p>
          </div>

          <div style={{ display: 'flex', gap: '8px' }}>
            <Link href={`/events/${eventId}/forensics`} className="btn btn-secondary">
              <ArrowLeft size={14} style={{ marginRight: '6px' }} />
              {tr("Forensics Queue","Forenzní žádanky","Forensische Anfragen","Wnioski o analizę śledczą")}
            </Link>
            <button className="btn btn-secondary" onClick={fetchIndicators} title={tr("Refresh indicators","Obnovit indikátory","Indikatoren aktualisieren","Odśwież wskaźniki")} aria-label={tr("Refresh indicators","Obnovit indikátory","Indikatoren aktualisieren","Odśwież wskaźniki")}>
              <RefreshCw size={14} />
            </button>
            {canCreate && (
              <button className="btn btn-primary" onClick={() => setShowModal(true)}>
                <Plus size={14} style={{ marginRight: '6px' }} />
                {tr("Add Indicator","Přidat indikátor","Indikator hinzufügen","Dodaj wskaźnik")}
              </button>
            )}
          </div>
        </div>

        <FilterBar
          searchValue={search}
          onSearchChange={setSearch}
          searchPlaceholder={tr("Search indicators by IP, domain, hash, username...","Hledat IP, doménu, hash nebo uživatelské jméno…","Nach IP, Domäne, Hash oder Benutzername suchen…","Szukaj IP, domeny, skrótu lub użytkownika…")}
          filters={[
            {
              label: tr("Type","Typ","Typ","Typ"),
              value: typeFilter,
              options: [
                { label: tr("All Types","Všechny typy","Alle Typen","Wszystkie typy"), value: '' },
                { label: tr("IP Address","IP adresa","IP-Adresse","Adres IP"), value: 'IP' },
                { label: tr("Domain","Doména","Domäne","Domena"), value: 'DOMAIN' },
                { label: tr("Hostname","Název hostitele","Hostname","Nazwa hosta"), value: 'HOSTNAME' },
                { label: tr("Email","E-mail","E-Mail","E-mail"), value: 'EMAIL' },
                { label: tr("Username","Uživatelské jméno","Benutzername","Nazwa użytkownika"), value: 'USERNAME' },
                { label: tr("File Hash","Hash souboru","Dateihash","Skrót pliku"), value: 'FILE_HASH' },
                { label: 'URL', value: 'URL' },
                { label: tr("Other","Jiné","Sonstige","Inne"), value: 'OTHER' },
              ],
              onChange: setTypeFilter,
            },
            {
              label: tr("Verification","Ověření","Verifizierung","Weryfikacja"),
              value: stateFilter,
              options: [
                { label: tr("All States","Všechny stavy","Alle Zustände","Wszystkie stany"), value: '' },
                ...verificationOptions,
              ],
              onChange: setStateFilter,
            },
          ]}
        />

        {loading ? (
          <LoadingState message={tr("Loading technical indicators...","Načítání technických indikátorů…","Technische Indikatoren werden geladen…","Ładowanie wskaźników technicznych…")} />
        ) : error ? (
          <ErrorState message={error} onRetry={fetchIndicators} />
        ) : filteredIndicators.length === 0 ? (
          <EmptyState
            title={tr("No Technical Indicators Found","Žádné technické indikátory","Keine technischen Indikatoren","Brak wskaźników technicznych")}
            description={
              search || typeFilter || stateFilter
                ? tr("No indicators match the specified filters.","Žádné indikátory neodpovídají filtrům.","Keine Indikatoren entsprechen den Filtern.","Żadne wskaźniki nie pasują do filtrów.")
                : tr("No network, system, or file indicators recorded.","Zatím nejsou zaznamenány žádné indikátory.","Noch keine Indikatoren erfasst.","Nie zarejestrowano żadnych wskaźników.")
            }
            action={
              search||typeFilter||stateFilter ? (
                <button type="button" className="btn btn-secondary btn-sm" onClick={()=>{setSearch('');setTypeFilter('');setStateFilter('');}}>{tr("Clear filters","Zrušit filtry","Filter zurücksetzen","Wyczyść filtry")}</button>
              ) : canCreate ? (
                <button className="btn btn-primary btn-sm" onClick={() => setShowModal(true)}>
                  <Plus size={14} style={{ marginRight: '6px' }} />
                  {tr("Add Indicator","Přidat indikátor","Indikator hinzufügen","Dodaj wskaźnik")}
                </button>
              ) : undefined
            }
          />
        ) : (
          <div style={{ marginTop: '16px' }}>
            <DataTable
              columns={columns}
              data={filteredIndicators}
              keyExtractor={(row) => row.id}
            />
          </div>
        )}

        {/* Modal: Add Technical Indicator */}
        {showModal && canCreate && (
          <div className="modal-backdrop" role="presentation">
            <div className="modal-dialog" role="dialog" aria-modal="true" aria-label={tr("Add Technical Indicator","Přidat technický indikátor","Technischen Indikator hinzufügen","Dodaj wskaźnik techniczny")} style={{ maxWidth: '520px' }}>
              <div className="modal-header">
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <Hash size={18} style={{ color: 'var(--color-accent-ops)' }} />
                  <h3 className="modal-title">{tr("Add Technical Indicator","Přidat technický indikátor","Technischen Indikator hinzufügen","Dodaj wskaźnik techniczny")}</h3>
                </div>
                <button
                  className="btn btn-ghost btn-sm"
                  type="button" disabled={submitting}
                  aria-label={tr("Close","Zavřít","Schließen","Zamknij")}
                  onClick={() => setShowModal(false)}
                  style={{ padding: '4px' }}
                >
                  <X size={16} />
                </button>
              </div>

              <form onSubmit={handleCreateIndicator}>
                <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
                  {formError && (
                    <div role="alert"
                      style={{
                        padding: '10px 14px',
                        borderRadius: '4px',
                        background: 'rgba(239, 68, 68, 0.1)',
                        border: '1px solid var(--color-danger)',
                        color: 'var(--color-danger)',
                        fontSize: '13px',
                      }}
                    >
                      {formError}
                    </div>
                  )}

                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
                    <div>
                      <label className="field-label" htmlFor="indicator-type">{tr("Indicator Type *","Typ indikátoru *","Indikatortyp *","Typ wskaźnika *")}</label>
                      <select
                        className="field-input"
                        id="indicator-type" disabled={submitting} value={formData.indicatorType}
                        onChange={(e) =>
                          setFormData({ ...formData, indicatorType: e.target.value as IndicatorType })
                        }
                      >
                        <option value="IP">{tr("IP Address","IP adresa","IP-Adresse","Adres IP")}</option>
                        <option value="DOMAIN">{tr("Domain Name","Doména","Domänenname","Nazwa domeny")}</option>
                        <option value="HOSTNAME">{tr("Hostname","Název hostitele","Hostname","Nazwa hosta")}</option>
                        <option value="EMAIL">{tr("Email Address","E-mailová adresa","E-Mail-Adresse","Adres e-mail")}</option>
                        <option value="USERNAME">{tr("Username","Uživatelské jméno","Benutzername","Nazwa użytkownika")}</option>
                        <option value="FILE_HASH">{tr("File Hash (SHA256/MD5)","Hash souboru (SHA256/MD5)","Dateihash (SHA256/MD5)","Skrót pliku (SHA256/MD5)")}</option>
                        <option value="URL">URL</option>
                        <option value="OTHER">{tr("Other","Jiné","Sonstige","Inne")}</option>
                      </select>
                    </div>

                    <div>
                      <label className="field-label" htmlFor="indicator-verification">{tr("Verification State","Stav ověření","Verifizierungsstatus","Stan weryfikacji")}</label>
                      <select
                        className="field-input"
                        id="indicator-verification" disabled={submitting} value={formData.verificationState}
                        onChange={(e) =>
                          setFormData({ ...formData, verificationState: e.target.value as IndicatorVerificationStateValue })
                        }
                      >
                        {verificationOptions.map(option=><option key={option.value} value={option.value}>{option.label}</option>)}
                      </select>
                    </div>
                  </div>

                  <div>
                    <label className="field-label" htmlFor="indicator-value">{tr("Value *","Hodnota *","Wert *","Wartość *")}</label>
                    <input
                      type="text"
                      className="field-input"
                      placeholder={tr("e.g. 192.0.2.7, example.invalid, or SHA256","Např. 192.0.2.7, example.invalid nebo SHA256","Z. B. 192.0.2.7, example.invalid oder SHA256","Np. 192.0.2.7, example.invalid lub SHA256")}
                      id="indicator-value" disabled={submitting} value={formData.value}
                      onChange={(e) => setFormData({ ...formData, value: e.target.value })}
                      required
                    />
                  </div>

                  <div>
                    <label className="field-label" htmlFor="indicator-description">{tr("Context / Description (optional)","Kontext / popis (nepovinné)","Kontext / Beschreibung (optional)","Kontekst / opis (opcjonalnie)")}</label>
                    <input
                      type="text"
                      className="field-input"
                      placeholder={tr("Source, observation and relevant context…","Zdroj, pozorování a související kontext…","Quelle, Beobachtung und relevanter Kontext…","Źródło, obserwacja i powiązany kontekst…")}
                      id="indicator-description" disabled={submitting} value={formData.description}
                      onChange={(e) => setFormData({ ...formData, description: e.target.value })}
                    />
                  </div>
                </div>

                <div className="modal-footer" style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px' }}>
                  <button
                    type="button"
                    className="btn btn-secondary"
                    onClick={() => setShowModal(false)}
                    disabled={submitting}
                  >
                    {tr("Cancel","Zrušit","Abbrechen","Anuluj")}
                  </button>
                  <button type="submit" className="btn btn-primary" disabled={submitting||!canCreate}>
                    {submitting ? tr("Adding...","Přidávám…","Wird hinzugefügt…","Dodawanie…") : tr("Add Indicator","Přidat indikátor","Indikator hinzufügen","Dodaj wskaźnik")}
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}
      </div>
    </AppShell>
  );
}
