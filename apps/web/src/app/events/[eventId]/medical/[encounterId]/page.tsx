'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { AppShell } from '@/components/layout/AppShell';
import styles from './MedicalDetail.module.css';
import { useDialogAccessibility } from '@/hooks/useDialogAccessibility';
import { RecordIdentifier, StatusBadge } from '@/components/common/Badges';
import { LoadingState, EmptyState, ErrorState } from '@/components/common/StateViews';
import { apiClient } from '@/lib/api-client';
import { useAuth } from '@/contexts/AuthContext';
import { usePreferences } from '@/contexts/PreferencesContext';
import {
  Heart,
  Activity,
  Plus,
  RefreshCw,
  Tag,
  Truck,
  CheckCircle,
  X,
  FileText,
  Clock,
  ArrowRight,
  Shield,
  AlertTriangle,
} from 'lucide-react';
import type {
  MedicalEncounterDetail,
  MedicalTriageCategory,
  MedicalObservationType,
  MedicalIntervention,
  MedicalObservation,
} from '@cyris/contracts';
import { TriageBadge } from '@/components/medical/TriageBadge';

const medicalDialogTranslations: Record<string, string> = {
  "Assign Triage Category": "Nastavit kategorii třídění",
  "Triage Category": "Kategorie třídění",
  "Clinical Justification / Note": "Zdůvodnění / poznámka",
  "Justification for category change...": "Důvod změny kategorie…",
  "Record Observation / Vital": "Zaznamenat vitální funkce",
  "Observation Type": "Druh pozorování",
  "Value": "Hodnota",
  "Unit": "Jednotka",
  "Observation Note": "Poznámka k pozorování",
  "e.g. 115": "Např. 115",
  "e.g. bpm": "Např. tepů/min",
  "e.g. Tachycardia following chemical inhalation": "Např. tachykardie po inhalaci",
  "Record Medical Intervention": "Zaznamenat zdravotnický zákrok",
  "Intervention Type": "Druh zákroku",
  "Description": "Popis zákroku",
  "Outcome": "Výsledek",
  "e.g. OXYGEN_ADMINISTRATION, DECONTAMINATION": "Např. OXYGEN_ADMINISTRATION, DECONTAMINATION",
  "Details of procedure performed...": "Popište provedený zákrok…",
  "e.g. STABILIZED, IMPROVED, UNCHANGED": "Např. STABILIZED, IMPROVED, UNCHANGED",
  "Transfer Casualty Disposition": "Předání pacienta",
  "Destination Disposition": "Místo předání",
  "Transfer Notes / Handoff Summary": "Předávací zpráva",
  "Receiving team, transport callsign, vital trends...": "Přebírající tým, transport a vývoj vitálních funkcí…",
  "Field Aid Station": "Polní ošetřovna",
  "Ambulance Transport": "Převoz sanitkou",
  "General Hospital / Trauma Center": "Nemocnice / traumatologické centrum",
  "Morgue (Deceased)": "Márnice (zemřelý)",
  "Discharged / Returned to Duty": "Propuštěn / návrat do služby",
  "Cancel": "Zrušit",
  "Set Triage": "Uložit třídění",
  "Updating...": "Ukládám…",
  "Save Observation": "Uložit pozorování",
  "Saving...": "Ukládám…",
  "Record Procedure": "Uložit zákrok",
  "Recording...": "Ukládám…",
  "Execute Transfer": "Potvrdit předání",
  "Transferring...": "Předávám…",
  "Close": "Zavřít",
  "IMMEDIATE (Red - Life-threatening)": "Okamžitě (červená – ohrožení života)",
  "DELAYED (Yellow - Serious)": "Odloženě (žlutá – závažný stav)",
  "MINOR (Green - Walking wounded)": "Lehké (zelená – chodící ranění)",
  "EXPECTANT (Black - Non-viable)": "Velmi závažné (černá)",
  "UNKNOWN": "Neurčeno",
  "HEART_RATE (bpm)": "Srdeční frekvence (tepů/min)",
  "BLOOD_PRESSURE (e.g. 120/80)": "Krevní tlak (např. 120/80)",
  "SPO2 (%)": "Saturace kyslíkem (%)",
  "TEMPERATURE (°C)": "Tělesná teplota (°C)",
  "RESPIRATORY_RATE (/min)": "Dechová frekvence (/min)",
  "GCS (Glasgow Coma Scale)": "GCS (Glasgowská škála bezvědomí)",
  "OTHER": "Jiné"
};

export default function MedicalDetailPage() {
  const params = useParams();
  const router = useRouter();
  const eventId = params.eventId as string;
  const encounterId = params.encounterId as string;
  const { user, hasPermission, viewAs } = useAuth();
  const {formatTime, locale, t} = usePreferences();
  const trDialog = (value: string): string => locale === 'cs' ? medicalDialogTranslations[value] ?? value : value;
  const tr = (csText: string, enText: string, deText: string, plText: string): string =>
    locale === 'cs' ? csText : locale === 'de' ? deText : locale === 'pl' ? plText : enText;

  const [encounter, setEncounter] = useState<MedicalEncounterDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Tabs: Overview, Observations, Interventions, Transfers
  const [activeTab, setActiveTab] = useState<'OVERVIEW' | 'OBSERVATIONS' | 'INTERVENTIONS' | 'TRANSFERS'>('OVERVIEW');

  // Quick Action Modals
  const [showTriageModal, setShowTriageModal] = useState(false);
  const [newTriage, setNewTriage] = useState<MedicalTriageCategory>('UNKNOWN');
  const [triageNote, setTriageNote] = useState('');

  const [showObservationModal, setShowObservationModal] = useState(false);
  const [obsForm, setObsForm] = useState<{
    observationType: MedicalObservationType;
    value: string;
    unit?: string;
    note?: string;
  }>({
    observationType: 'HEART_RATE',
    value: '',
    unit: 'bpm',
    note: '',
  });

  const [showInterventionModal, setShowInterventionModal] = useState(false);
  const [intForm, setIntForm] = useState<{
    interventionType: string;
    description: string;
    outcome?: string;
  }>({
    interventionType: 'AIRWAY_MANAGEMENT',
    description: '',
    outcome: 'IMPROVED',
  });

  const [showTransferModal, setShowTransferModal] = useState(false);
  const [transferForm, setTransferForm] = useState<{
    disposition: string;
    transferNotes?: string;
    locationId?: string;
    receivingUnitId?: string;
  }>({
    disposition: 'AID_STATION',
    transferNotes: '',
  });

  const [transferLocations, setTransferLocations] = useState<Array<{id:string;name:string}>>([]);
  const transferPageSize=50;
  const [transferLocationSearch,setTransferLocationSearch]=useState('');
  const [transferLocationQuery,setTransferLocationQuery]=useState('');
  const [transferOffset,setTransferOffset]=useState(0);
  const [transferNextOffset,setTransferNextOffset]=useState<number|null>(null);
  const [transferLocationTotal,setTransferLocationTotal]=useState(0);
  const [transferReload,setTransferReload]=useState(0);
  const [transferUnitsLoading,setTransferUnitsLoading]=useState(false);
  const [transferUnitsUnavailable,setTransferUnitsUnavailable]=useState(false);
  const [transferUnits, setTransferUnits] = useState<Array<{id:string;name:string}>>([]);
  const [transferOptionsLoading, setTransferOptionsLoading] = useState(false);
  const [transferOptionsError, setTransferOptionsError] = useState('');
  const [handoffSuccess, setHandoffSuccess] = useState('');
  const [receiveSuccess, setReceiveSuccess] = useState('');

  useEffect(() => {
    if (!showTransferModal || !eventId) return;
    let active=true;
    const controller=new AbortController();
    setTransferOptionsLoading(true);setTransferOptionsError('');setTransferLocations([]);setTransferNextOffset(null);setTransferLocationTotal(0);
    void apiClient.getMedicalTransferDestinations(eventId,encounterId,{limit:transferPageSize,offset:transferOffset,q:transferLocationQuery||undefined},controller.signal).then(loc=>{
      if(!active)return;
      if(!loc.ok||!loc.data)throw Error(loc.error||t('medical.destinationLoadError'));
      const page=loc.data;
      if(page.hasMore&&(page.nextOffset===null||page.nextOffset<=transferOffset))throw Error(t('medical.destinationLoadError'));
      setTransferLocations(page.items);setTransferLocationTotal(page.total);setTransferNextOffset(page.hasMore?page.nextOffset:null);
      setTransferForm(prev=>prev.locationId&&!page.items.some(item=>item.id===prev.locationId)?{...prev,locationId:undefined}:prev);
    }).catch(err=>{
      if(active)setTransferOptionsError(err instanceof Error?err.message:t('medical.destinationLoadError'));
    }).finally(()=>{if(active)setTransferOptionsLoading(false);});
    return()=>{active=false;controller.abort();};
  },[showTransferModal,eventId,encounterId,transferOffset,transferLocationQuery,transferReload,t]);

  useEffect(()=>{
    if(!showTransferModal||!eventId)return;
    let active=true;
    setTransferUnitsLoading(true);setTransferUnitsUnavailable(false);setTransferUnits([]);
    void apiClient.getUnits(eventId).then(units=>{
      if(!active)return;
      if(!units.ok||!Array.isArray(units.data))throw Error('Unavailable');
      const available=units.data.filter((unit:{archivedAt?:string|null;capabilities?:string[]})=>!unit.archivedAt&&unit.capabilities?.includes('medical_operations'));
      setTransferUnits(available);
      setTransferForm(prev=>prev.receivingUnitId&&!available.some(unit=>unit.id===prev.receivingUnitId)?{...prev,receivingUnitId:undefined}:prev);
    }).catch(()=>{if(active){setTransferUnitsUnavailable(true);setTransferForm(prev=>({...prev,receivingUnitId:undefined}));}}).finally(()=>{if(active)setTransferUnitsLoading(false);});
    return()=>{active=false;};
  },[showTransferModal,eventId]);

  function changeDestinationPage(offset:number,query=transferLocationQuery){
    setTransferForm(prev=>({...prev,locationId:undefined}));
    setTransferOptionsLoading(true);setTransferOptionsError('');setTransferLocations([]);setTransferNextOffset(null);
    setTransferOffset(offset);setTransferLocationQuery(query);setTransferReload(n=>n+1);
  }

  const [actionPending, setActionPending] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  useDialogAccessibility(showTriageModal || showObservationModal || showInterventionModal || showTransferModal, () => { if (!actionPending) { setShowTriageModal(false); setShowObservationModal(false); setShowInterventionModal(false); setShowTransferModal(false); setActionError(null); } });

  const canTriage = !viewAs && hasPermission('medical.triage', eventId);
  const canObserve = !viewAs && hasPermission('medical.observe', eventId);
  const canIntervene = !viewAs && hasPermission('medical.intervene', eventId);
  const canTransfer = !viewAs && hasPermission('medical.transfer', eventId);
  const canClose = !viewAs && hasPermission('medical.close', eventId);
  const clinicalActionsAvailable = !!encounter && !['TRANSFERRED', 'CLOSED', 'DECEASED'].includes(encounter.status);
  const clinicalUnavailableMessage = encounter?.status === 'TRANSFERRED'
    ? tr('Nejprve potvrďte převzetí pacienta.', 'Acknowledge the patient handoff before recording care.', 'Bestätigen Sie zuerst die Patientenübernahme.', 'Najpierw potwierdź przejęcie pacjenta.')
    : tr('Případ je uzavřen. Klinické záznamy jsou pouze ke čtení.', 'The encounter is finalized. Clinical records are read-only.', 'Der Fall ist abgeschlossen. Klinische Einträge sind schreibgeschützt.', 'Sprawa jest zakończona. Dane kliniczne są tylko do odczytu.');

  const fetchEncounter = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiClient.getMedicalEncounter(eventId, encounterId);
      if (res.ok && res.data) {
        setEncounter(res.data);
      } else {
        setError(res.error || 'Failed to load medical encounter');
      }
    } catch (err: any) {
      setError(err.message || 'Network error');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (eventId && encounterId) {
      fetchEncounter();
    }
  }, [eventId, encounterId]);

  const handleTriageSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if(actionPending||!canTriage||!encounter||['TRANSFERRED','CLOSED','DECEASED'].includes(encounter.status))return;
    setActionPending(true);
    setActionError(null);
    try {
      const res = await apiClient.triageMedicalEncounter(eventId, encounterId, {
        triageCategory: newTriage,
        notes: triageNote.trim() || undefined,
      });
      if (res.ok && res.data) {
        setEncounter(res.data);
        setShowTriageModal(false);
        setTriageNote('');
      } else {
        setActionError(res.error || 'Failed to update triage category');
      }
    } catch (err: any) {
      setActionError(err.message);
    } finally {
      setActionPending(false);
    }
  };

  const handleObservationSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (actionPending || !canObserve || !encounter || !clinicalActionsAvailable) return;
    if (!obsForm.value.trim()) {
      setActionError(tr('Zadejte hodnotu měření.', 'Measurement value is required.', 'Geben Sie einen Messwert ein.', 'Wprowadź wartość pomiaru.'));
      return;
    }
    setActionPending(true);
    setActionError(null);
    try {
      const res = await apiClient.addMedicalObservation(eventId, encounterId, {
        observationType: obsForm.observationType,
        value: obsForm.value.trim(),
        unit: obsForm.unit?.trim() || undefined,
        note: obsForm.note?.trim() || undefined,
      });
      if (res.ok && res.data) {
        setShowObservationModal(false);
        setObsForm({ observationType: 'HEART_RATE', value: '', unit: 'bpm', note: '' });
        fetchEncounter();
      } else {
        setActionError(res.error || tr('Měření se nepodařilo uložit.', 'Failed to record vital observation.', 'Der Messwert konnte nicht gespeichert werden.', 'Nie udało się zapisać pomiaru.'));
      }
    } catch (err: any) {
      setActionError(err.message);
    } finally {
      setActionPending(false);
    }
  };

  const handleInterventionSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (actionPending || !canIntervene || !encounter || !clinicalActionsAvailable) return;
    if (!intForm.description.trim()) {
      setActionError(tr('Zadejte popis zákroku.', 'Intervention description is required.', 'Geben Sie eine Beschreibung der Maßnahme ein.', 'Wprowadź opis interwencji.'));
      return;
    }
    setActionPending(true);
    setActionError(null);
    try {
      const res = await apiClient.addMedicalIntervention(eventId, encounterId, {
        interventionType: intForm.interventionType,
        description: intForm.description.trim(),
        outcome: intForm.outcome?.trim() || undefined,
      });
      if (res.ok && res.data) {
        setShowInterventionModal(false);
        setIntForm({ interventionType: 'AIRWAY_MANAGEMENT', description: '', outcome: 'IMPROVED' });
        fetchEncounter();
      } else {
        setActionError(res.error || tr('Zákrok se nepodařilo uložit.', 'Failed to record medical intervention.', 'Die Maßnahme konnte nicht gespeichert werden.', 'Nie udało się zapisać interwencji.'));
      }
    } catch (err: any) {
      setActionError(err.message);
    } finally {
      setActionPending(false);
    }
  };

  const handleTransferSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canTransfer || actionPending || transferOptionsLoading || transferUnitsLoading || !!transferOptionsError) return;
    if (!transferForm.locationId || !transferLocations.some(loc=>loc.id===transferForm.locationId)) {
      setActionError(t('medical.destinationRequired'));
      return;
    }
    if (actionPending) return;
    setActionPending(true);
    setActionError(null);
    setHandoffSuccess('');
    try {
      const notes = (transferForm.transferNotes || '').trim();
      const disposition = [transferForm.disposition, notes].filter(Boolean).join(' — ');
      const res = await apiClient.transferMedicalEncounter(eventId, encounterId, {
        disposition,
        targetLocationId: transferForm.locationId,
        receivingUnitId: transferForm.receivingUnitId || undefined,
      });
      if (res.ok && res.data) {
        setEncounter(res.data);
        setShowTransferModal(false);
        setHandoffSuccess(locale === 'cs'
          ? 'Předání pacienta bylo úspěšně zaznamenáno. Při předání jinému týmu se přístup ke zdravotnickému záznamu přesune na přijímající tým.'
          : 'Patient handoff recorded. If assigned to another team, access to the record moves to the receiving team.');
      } else {
        setActionError(res.error || 'Failed to transfer casualty');
      }
    } catch (err: unknown) {
      setActionError(err instanceof Error ? err.message : 'Network error');
    } finally {
      setActionPending(false);
    }
  };

  const handleReceive = async () => {
    if (actionPending) return;
    setActionPending(true);
    setActionError(null);
    setReceiveSuccess('');
    try {
      const result = await apiClient.receiveMedicalEncounter(eventId, encounterId);
      if (!result.ok || !result.data) {
        setActionError(result.error || (locale === 'cs' ? 'Pacienta se nepodařilo převzít.' : 'Unable to receive patient.'));
        return;
      }
      setEncounter(result.data);
      setReceiveSuccess(locale === 'cs'
        ? 'Převzetí pacienta potvrzeno. Nyní můžete pokračovat v péči. Historie předání zůstala zachována.'
        : 'Handoff acknowledged. You can now continue care; transfer history is preserved.');
    } catch (err: unknown) {
      setActionError(err instanceof Error ? err.message : 'Network error');
    } finally {
      setActionPending(false);
    }
  };

  const handleStabilize = async () => {
    setActionPending(true);
    setActionError(null);
    try {
      const res = await apiClient.stabilizeMedicalEncounter(eventId, encounterId);
      if (res.ok && res.data) {
        setEncounter(res.data);
      } else {
        setActionError(res.error || 'Failed to stabilize encounter');
      }
    } catch (err: any) {
      setActionError(err.message);
    } finally {
      setActionPending(false);
    }
  };

  const handleClose = async () => {
    setActionPending(true);
    setActionError(null);
    try {
      const res = await apiClient.closeMedicalEncounter(eventId, encounterId, {
        status: 'CLOSED',
        disposition: 'Discharged / Closed by medical officer',
      });
      if (res.ok && res.data) {
        setEncounter(res.data);
      } else {
        setActionError(res.error || 'Failed to close encounter');
      }
    } catch (err: any) {
      setActionError(err.message);
    } finally {
      setActionPending(false);
    }
  };

  return (
    <AppShell
      title={encounter ? `${encounter.medicalNumber} — ${tr('Zdravotnický záznam', 'Casualty Encounter', 'Sanitätseinsatz', 'Zdarzenie medyczne')}` : tr('Zdravotnický záznam', 'Medical Encounter', 'Sanitätseinsatz', 'Zdarzenie medyczne')}
      breadcrumbs={[
        { label: tr('Zdravotnická služba', 'Medical', 'Sanitätsdienst', 'Służba medyczna'), href: `/events/${eventId}/medical` },
        { label: encounter?.medicalNumber || tr('Detail', 'Detail', 'Detail', 'Szczegóły'), href: `/events/${eventId}/medical/${encounterId}` },
      ]}
      actions={
        <div className={styles.actionsBar}>
          <Link href={`/events/${eventId}/medical`} className="btn btn-ghost">
            {tr('Zpět na přehled', 'Back to Medical', 'Zurück zur Übersicht', 'Powrót do listy')}
          </Link>
          <a href={'/events/' + eventId + '/medical/' + encounterId + '/print'}
            target="_blank" rel="noopener noreferrer" className="btn btn-secondary">
            <FileText size={14}/> {tr('Vytisknout zdravotnickou zprávu', 'Print medical report', 'Sanitätsbericht drucken', 'Drukuj raport medyczny')}
          </a>
          <button
            type="button"
            onClick={fetchEncounter}
            className="btn btn-secondary"
          >
            <RefreshCw size={13} className={loading ? 'animate-spin' : ''} />
            {tr('Obnovit', 'Refresh', 'Aktualisieren', 'Odśwież')}
          </button>
          {canTriage && encounter && !['TRANSFERRED', 'CLOSED', 'DECEASED'].includes(encounter.status) && (
            <button
              type="button"
              onClick={() => {setNewTriage(encounter.triageCategory);setTriageNote('');setActionError(null);setShowTriageModal(true);}}
              className="btn btn-primary"
            >
              <Tag size={13} />
              {trDialog('Set Triage')}
            </button>
          )}
          {canIntervene && encounter?.status === 'TRANSFERRED' && (
            <button
              type="button"
              onClick={handleReceive}
              disabled={actionPending}
              className="btn btn-primary"
            >
              <CheckCircle size={13} />
              {actionPending
                ? tr('Přebírám…', 'Receiving…', 'Übernahme…', 'Przyjmowanie…')
                : tr('Převzít pacienta', 'Receive Patient', 'Patient übernehmen', 'Przyjmij pacjenta')}
            </button>
          )}
          {canIntervene && encounter && ['RECEIVED', 'TRIAGED', 'UNDER_CARE'].includes(encounter.status) && (
            <button
              type="button"
              onClick={handleStabilize}
              disabled={actionPending}
              className="btn btn-secondary"
            >
              <Activity size={13} />
              {tr('Označit jako stabilizovaného', 'Mark Stabilized', 'Als stabilisiert markieren', 'Oznacz jako ustabilizowanego')}
            </button>
          )}
          {canTransfer && encounter && ['RECEIVED', 'TRIAGED', 'UNDER_CARE', 'STABILIZED'].includes(encounter.status) && (
            <button
              type="button"
              onClick={()=>{setTransferForm(prev=>({...prev,locationId:undefined,receivingUnitId:undefined}));setTransferLocationSearch('');changeDestinationPage(0,'');setShowTransferModal(true);}}
              className="btn btn-primary"
            >
              <Truck size={13} />
              {tr('Předat pacienta', 'Transfer', 'Übergabe', 'Przekaż')}
            </button>
          )}
          {canClose && encounter && ['RECEIVED', 'TRIAGED', 'UNDER_CARE', 'STABILIZED'].includes(encounter.status) && (
            <button
              type="button"
              onClick={handleClose}
              disabled={actionPending}
              className="btn btn-secondary"
            >
              <CheckCircle size={13} />
              {tr('Uzavřít záznam', 'Close Record', 'Fall abschließen', 'Zamknij kartę')}
            </button>
          )}
        </div>
      }
    >
      <div className={styles.workspace}>
        {loading ? (
          <LoadingState message={tr('Načítám zdravotnický záznam…', 'Loading casualty medical record...', 'Sanitätsakte wird geladen…', 'Wczytywanie karty medycznej…')} />
        ) : error ? (
          <ErrorState message={error} onRetry={fetchEncounter} />
        ) : !encounter ? (
          <EmptyState
            title={tr('Záznam nenalezen', 'Encounter not found', 'Fall nicht gefunden', 'Nie znaleziono karty')}
            description={tr('Zdravotnický záznam nebylo možné načíst.', 'The medical encounter record could not be loaded.', 'Die Sanitätsakte konnte nicht geladen werden.', 'Nie udało się wczytać karty medycznej.')}
          />
        ) : (
          <>
            {/* Header Banner */}
            <div className={styles.card}>
              <div className={styles.headerRow}>
                <div className={styles.headerIdentity}>
                  <div className={styles.titleLine}>
                    <RecordIdentifier code={encounter.medicalNumber} />
                    <span aria-hidden="true">·</span>
                    <h2 className={styles.patientTitle}>
                      {encounter.personDisplayName || (
                        <span className={styles.patientUnknown}>
                          {tr('Neidentifikovaná osoba', 'Unknown casualty', 'Unbekannte Person', 'Osoba niezidentyfikowana')}
                        </span>
                      )}
                    </h2>
                  </div>
                  <div className={styles.metaRow}>
                    <span>{tr('Založeno', 'Opened', 'Eröffnet', 'Otwarto')}: {formatTime(encounter.openedAt)}</span>
                    <span aria-hidden="true">·</span>
                    <span>
                      {tr('Dispozice', 'Disposition', 'Verbleib', 'Dyspozycja')}:{' '}
                      <strong className={styles.metaStrong}>{encounter.disposition || tr('Místo zásahu', 'Scene', 'Einsatzort', 'Miejsce zdarzenia')}</strong>
                    </span>
                    {encounter.assignedUnitName && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span>
                          {tr('Zasahující tým', 'Unit', 'Einheit', 'Zespół')}:{' '}
                          <strong className={styles.metaStrong}>{encounter.assignedUnitName}</strong>
                        </span>
                      </>
                    )}
                  </div>
                </div>

                <div className={styles.badgesRow}>
                  <TriageBadge category={encounter.triageCategory} />
                  <StatusBadge status={encounter.status} />
                </div>
              </div>
            </div>

            {encounter.status === 'TRANSFERRED' && (
              <p role="status" className={styles.infoBanner}>
                {tr(
                  'Pacient byl předán. Přijímající zdravotnický tým musí potvrdit převzetí před pokračováním v péči.',
                  'Patient transferred. The receiving medical team must acknowledge the handoff before care continues.',
                  'Patient wurde übergeben. Das aufnehmende Sanitätsteam muss die Übernahme bestätigen, bevor die Versorgung fortgesetzt wird.',
                  'Pacjent został przekazany. Przyjmujący zespół medyczny musi potwierdzić przejęcie przed kontynuacją opieki.'
                )}
              </p>
            )}
            {receiveSuccess && <p role="status" className={styles.successBanner}>{receiveSuccess}</p>}
            {actionError && (
              <div role="alert" className={styles.errorBanner}>
                {actionError}
              </div>
            )}

            {/* Navigation Tabs */}
            <div className={styles.tabs} role="tablist" aria-label={tr('Sekce zdravotnického záznamu', 'Medical encounter sections', 'Bereiche der Sanitätsakte', 'Sekcje karty medycznej')}>
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === 'OVERVIEW'}
                onClick={() => setActiveTab('OVERVIEW')}
                className={`${styles.tabBtn} ${activeTab === 'OVERVIEW' ? styles.tabBtnActive : ''}`}
              >
                {tr('Přehled', 'Overview', 'Übersicht', 'Przegląd')}
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === 'OBSERVATIONS'}
                onClick={() => setActiveTab('OBSERVATIONS')}
                className={`${styles.tabBtn} ${activeTab === 'OBSERVATIONS' ? styles.tabBtnActive : ''}`}
              >
                {tr('Vitální funkce', 'Observations', 'Vitalwerte', 'Parametry życiowe')} ({encounter.observations.length})
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === 'INTERVENTIONS'}
                onClick={() => setActiveTab('INTERVENTIONS')}
                className={`${styles.tabBtn} ${activeTab === 'INTERVENTIONS' ? styles.tabBtnActive : ''}`}
              >
                {tr('Zákroky', 'Interventions', 'Maßnahmen', 'Interwencje')} ({encounter.interventions.length})
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === 'TRANSFERS'}
                onClick={() => setActiveTab('TRANSFERS')}
                className={`${styles.tabBtn} ${activeTab === 'TRANSFERS' ? styles.tabBtnActive : ''}`}
              >
                {tr('Předání a log', 'Transfers & Log', 'Übergaben & Verlauf', 'Przekazania i dziennik')}
              </button>
            </div>

            {/* TAB CONTENT */}
            {activeTab === 'OVERVIEW' && (
              <div className={styles.sectionStack}>
                <div className={`${styles.card} ${styles.fieldGrid}`}>
                  <div>
                    <h4 className={styles.fieldLabel}>
                      {tr('Hlavní potíže', 'Chief Complaint', 'Hauptbeschwerde', 'Główna dolegliwość')}
                    </h4>
                    <p className={styles.fieldPrimary}>
                      {encounter.chiefComplaint || tr('Hlavní potíže nejsou zaznamenány.', 'No chief complaint recorded', 'Keine Hauptbeschwerde dokumentiert', 'Brak zapisanej głównej dolegliwości')}
                    </p>
                  </div>

                  <div>
                    <h4 className={styles.fieldLabel}>
                      {tr('Mechanismus zranění', 'Mechanism of Injury', 'Verletzungsmechanismus', 'Mechanizm urazu')}
                    </h4>
                    <p className={styles.fieldText}>
                      {encounter.mechanismOfInjury || tr('Neuvedeno', 'No mechanism specified', 'Nicht angegeben', 'Nie określono')}
                    </p>
                  </div>

                  <div>
                    <h4 className={styles.fieldLabel}>
                      {tr('Klinické zhodnocení', 'Clinical Assessment Summary', 'Klinische Beurteilung', 'Ocena kliniczna')}
                    </h4>
                    <p className={styles.fieldText}>
                      {encounter.assessmentSummary || tr('Zatím bez klinického zhodnocení.', 'No clinical assessment summary recorded.', 'Keine klinische Beurteilung vorhanden.', 'Brak oceny klinicznej.')}
                    </p>
                  </div>
                </div>
              </div>
            )}

            {activeTab === 'OBSERVATIONS' && (
              <div className={styles.sectionStack}>
                <div className={styles.sectionHeader}>
                  <h3 className={styles.sectionHeading}>
                    {tr('Strukturovaná pozorování a vitální funkce', 'Structured Observations & Vitals', 'Beobachtungen & Vitalwerte', 'Obserwacje i parametry życiowe')}
                  </h3>
                  {canObserve && clinicalActionsAvailable && (
                    <button
                      disabled={actionPending}
                      type="button"
                      onClick={() => { setActionError(null); setShowObservationModal(true); }}
                      className="btn btn-primary"
                    >
                      <Plus size={13} />
                      {tr('Zaznamenat měření', 'Record Observation', 'Messwert erfassen', 'Zapisz pomiar')}
                    </button>
                  )}
                </div>

                {!clinicalActionsAvailable && <p className={styles.mutedCell} role="status">{clinicalUnavailableMessage}</p>}

                {encounter.observations.length === 0 ? (
                  <div className={styles.emptyCard}>
                    {tr('Zatím nejsou zaznamenány žádné vitální funkce.', 'No vitals or observations recorded yet.', 'Noch keine Vitalwerte dokumentiert.', 'Nie zapisano jeszcze parametrów życiowych.')}
                  </div>
                ) : (
                  <div className={styles.tableWrap}>
                    <table className={styles.table}>
                      <thead>
                        <tr>
                          <th>{tr('Čas', 'Time', 'Zeit', 'Czas')}</th>
                          <th>{tr('Typ pozorování', 'Observation Type', 'Art', 'Typ pomiaru')}</th>
                          <th>{tr('Hodnota', 'Value', 'Wert', 'Wartość')}</th>
                          <th>{tr('Poznámka', 'Notes', 'Hinweis', 'Uwagi')}</th>
                        </tr>
                      </thead>
                      <tbody>
                        {encounter.observations.map((obs) => (
                          <tr key={obs.id}>
                            <td className={`${styles.mono} ${styles.mutedCell}`}>
                              {formatTime(obs.observedAt)}
                            </td>
                            <td className={styles.mono}>
                              {obs.observationType}
                            </td>
                            <td className={styles.vitalValue}>
                              {obs.value} {obs.unit && <span className={styles.mutedCell}>{obs.unit}</span>}
                            </td>
                            <td className={styles.mutedCell}>
                              {obs.note || '—'}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            )}

            {activeTab === 'INTERVENTIONS' && (
              <div className={styles.sectionStack}>
                <div className={styles.sectionHeader}>
                  <h3 className={styles.sectionHeading}>
                    {tr('Zdravotnické výkony a zákroky', 'Medical Procedures & Interventions', 'Medizinische Maßnahmen', 'Procedury i interwencje medyczne')}
                  </h3>
                  {canIntervene && clinicalActionsAvailable && (
                    <button
                      type="button"
                      disabled={actionPending}
                      onClick={() => { setActionError(null); setShowInterventionModal(true); }}
                      className="btn btn-primary"
                    >
                      <Plus size={13} />
                      {tr('Zaznamenat zákrok', 'Record Intervention', 'Maßnahme erfassen', 'Zapisz interwencję')}
                    </button>
                  )}
                </div>

                {!clinicalActionsAvailable && <p className={styles.mutedCell} role="status">{clinicalUnavailableMessage}</p>}

                {encounter.interventions.length === 0 ? (
                  <div className={styles.emptyCard}>
                    {tr('Zatím nejsou zaznamenány žádné zákroky.', 'No medical interventions recorded yet.', 'Noch keine Maßnahmen dokumentiert.', 'Nie zapisano jeszcze żadnych interwencji.')}
                  </div>
                ) : (
                  <div className={styles.tableWrap}>
                    <table className={styles.table}>
                      <thead>
                        <tr>
                          <th>{tr('Čas', 'Time', 'Zeit', 'Czas')}</th>
                          <th>{tr('Typ', 'Type', 'Art', 'Typ')}</th>
                          <th>{tr('Popis', 'Description', 'Beschreibung', 'Opis')}</th>
                          <th>{tr('Výsledek', 'Outcome', 'Ergebnis', 'Wynik')}</th>
                        </tr>
                      </thead>
                      <tbody>
                        {encounter.interventions.map((intItem) => (
                          <tr key={intItem.id}>
                            <td className={`${styles.mono} ${styles.mutedCell}`}>
                              {formatTime(intItem.performedAt)}
                            </td>
                            <td className={styles.mono}>
                              {intItem.interventionType}
                            </td>
                            <td>
                              {intItem.description}
                            </td>
                            <td className={styles.outcomeCell}>
                              {intItem.outcome || '—'}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            )}

            {activeTab === 'TRANSFERS' && (
              <div className={styles.sectionStack}>
                <div className={styles.card}>
                  <h3 className={styles.sectionHeading}>
                    {tr('Předání a dispozice pacienta', 'Operational Transfer & Disposition', 'Übergabe & Verbleib', 'Przekazanie i dyspozycja')}
                  </h3>

                  <div className={styles.dispositionList}>
                    <div>{tr('Aktuální dispozice', 'Current Disposition', 'Aktueller Verbleib', 'Aktualna dyspozycja')}: <strong>{encounter.disposition || tr('Místo zásahu', 'Scene', 'Einsatzort', 'Miejsce zdarzenia')}</strong></div>
                    {encounter.transferredAt && (
                      <div>{tr('Předáno', 'Transferred At', 'Übergeben am', 'Przekazano')}: {formatTime(encounter.transferredAt)}</div>
                    )}
                    {encounter.stabilizedAt && (
                      <div>{tr('Stabilizováno', 'Stabilized At', 'Stabilisiert am', 'Ustabilizowano')}: {formatTime(encounter.stabilizedAt)}</div>
                    )}
                    {encounter.closedAt && (
                      <div>{tr('Uzavřeno', 'Closed At', 'Abgeschlossen am', 'Zamknięto')}: {formatTime(encounter.closedAt)}</div>
                    )}
                  </div>
                </div>
                <section aria-label={tr('Historie předání pacienta', 'Patient handoff history', 'Übergabeverlauf', 'Historia przekazań pacjenta')} className={styles.card}>
                  <h4 className={styles.sectionHeading}>
                    {tr('Historie předání a převzetí', 'Handoff and receipt history', 'Übergabe- und Übernahmeverlauf', 'Historia przekazań i przyjęć')}
                  </h4>
                  {encounter.timeline.filter(entry => ['medical.transferred', 'medical.transfer.received'].includes(entry.activityType)).length === 0 ? (
                    <p className={styles.mutedCell} style={{ marginTop: 10, fontSize: 13 }}>
                      {tr('Zatím není evidováno žádné předání.', 'No recorded handoffs yet.', 'Noch keine Übergaben dokumentiert.', 'Brak zarejestrowanych przekazań.')}
                    </p>
                  ) : (
                    <ol className={styles.handoffList}>
                      {encounter.timeline
                        .filter(entry => ['medical.transferred', 'medical.transfer.received'].includes(entry.activityType))
                        .map(entry => (
                          <li key={entry.id} className={styles.handoffItem}>
                            <time className={styles.handoffTime}>{formatTime(entry.occurredAt)}</time>
                            <span>
                              {entry.activityType === 'medical.transfer.received'
                                ? tr('Pacient převzat do aktivní péče', 'Patient received into active care', 'Patient in aktive Versorgung übernommen', 'Pacjent przejęty do aktywnej opieki')
                                : tr('Pacient předán', 'Patient transferred', 'Patient übergeben', 'Pacjent przekazany')}
                            </span>
                          </li>
                        ))}
                    </ol>
                  )}
                </section>
              </div>
            )}
          </>
        )}
      </div>

      {/* Set Triage Modal */}
      {showTriageModal && (
        <div className="dialog-overlay medical-dialog-overlay" role="presentation">
          <form
            onSubmit={handleTriageSubmit}
            className="dialog-surface medical-dialog-surface" role="dialog" aria-modal="true" aria-labelledby="triage-dialog-title" aria-busy={actionPending}
          >
            <div className="dialog-header medical-dialog-header">
              <h4 id="triage-dialog-title">{trDialog('Assign Triage Category')}</h4>
              <button
                type="button"
                onClick={() => {if(!actionPending)setShowTriageModal(false);}}
                disabled={actionPending}
                className="medical-dialog-dismiss" aria-label={trDialog("Close")}
              >
                <X size={16} />
              </button>
            </div>

            <div className="dialog-body medical-dialog-body">
              <div>
                <label htmlFor="medical-triage-category" className="medical-dialog-label">{trDialog("Triage Category")}</label>
                <select
                  id="medical-triage-category"
                  disabled={actionPending}
                  value={newTriage}
                  onChange={(e) => setNewTriage(e.target.value as MedicalTriageCategory)}
                  className="medical-dialog-control"
                >
                  <option value="IMMEDIATE">{trDialog("IMMEDIATE (Red - Life-threatening)")}</option>
                  <option value="DELAYED">{trDialog("DELAYED (Yellow - Serious)")}</option>
                  <option value="MINOR">{trDialog("MINOR (Green - Walking wounded)")}</option>
                  <option value="EXPECTANT">{trDialog("EXPECTANT (Black - Non-viable)")}</option>
                  <option value="UNKNOWN">{trDialog("UNKNOWN")}</option>
                </select>
              </div>

              <div>
                <label htmlFor="medical-triage-note" className="medical-dialog-label">{trDialog("Clinical Justification / Note")}</label>
                <textarea
                  id="medical-triage-note"
                  disabled={actionPending}
                  maxLength={2000}
                  value={triageNote}
                  onChange={(e) => setTriageNote(e.target.value)}
                  rows={3}
                  placeholder={trDialog("Justification for category change...")}
                  className="medical-dialog-control"
                />
              </div>
            </div>

            {actionError && <p className="medical-dialog-error" role="alert">{actionError}</p>}
            <div className="dialog-footer medical-dialog-footer">
              <button
                type="button"
                onClick={() => setShowTriageModal(false)}
                disabled={actionPending}
                className="btn btn-secondary"
              >
                {trDialog("Cancel")}
              </button>
              <button
                type="submit"
                disabled={actionPending}
                className="btn btn-primary"
              >
                {trDialog(actionPending ? 'Updating...' : 'Set Triage')}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Record Observation Modal */}
      {showObservationModal && (
        <div className="dialog-overlay medical-dialog-overlay" role="presentation">
          <form
            onSubmit={handleObservationSubmit}
            className="dialog-surface medical-dialog-surface" role="dialog" aria-modal="true" aria-labelledby="observation-dialog-title" aria-busy={actionPending}
          >
            <div className="dialog-header medical-dialog-header">
              <h4 id="observation-dialog-title">{trDialog('Record Observation / Vital')}</h4>
              <button
                type="button"
                onClick={() => setShowObservationModal(false)}
                disabled={actionPending}
                className="medical-dialog-dismiss" aria-label={trDialog("Close")}
              >
                <X size={16} />
              </button>
            </div>

            <div className="dialog-body medical-dialog-body">
              <div>
                <label htmlFor="medical-observation-observationType" className="medical-dialog-label">{trDialog("Observation Type")}</label>
                <select
                  id="medical-observation-observationType" disabled={actionPending}
                    value={obsForm.observationType}
                  onChange={(e) => {
                    const t = e.target.value as MedicalObservationType;
                    let u = '';
                    if (t === 'HEART_RATE') u = 'bpm';
                    else if (t === 'BLOOD_PRESSURE') u = 'mmHg';
                    else if (t === 'SPO2') u = '%';
                    else if (t === 'TEMPERATURE') u = '°C';
                    else if (t === 'RESPIRATORY_RATE') u = '/min';
                    else if (t === 'GCS') u = 'points';
                    setObsForm({ ...obsForm, observationType: t, unit: u });
                  }}
                  className="medical-dialog-control"
                >
                  <option value="HEART_RATE">{trDialog("HEART_RATE (bpm)")}</option>
                  <option value="BLOOD_PRESSURE">{trDialog("BLOOD_PRESSURE (e.g. 120/80)")}</option>
                  <option value="SPO2">{trDialog("SPO2 (%)")}</option>
                  <option value="TEMPERATURE">{trDialog("TEMPERATURE (°C)")}</option>
                  <option value="RESPIRATORY_RATE">{trDialog("RESPIRATORY_RATE (/min)")}</option>
                  <option value="GCS">{trDialog("GCS (Glasgow Coma Scale)")}</option>
                  <option value="OTHER">{trDialog("OTHER")}</option>
                </select>
              </div>

              <div className="medical-dialog-two-col">
                <div>
                  <label htmlFor="medical-observation-value" className="medical-dialog-label">{trDialog("Value")} <span className="medical-required">*</span></label>
                  <input
                    type="text"
                    id="medical-observation-value" disabled={actionPending}
                    value={obsForm.value}
                    onChange={(e) => setObsForm({ ...obsForm, value: e.target.value })}
                    placeholder={trDialog("e.g. 115")}
                    className="medical-dialog-control"
                    required
                  />
                </div>
                <div>
                  <label htmlFor="medical-observation-unit" className="medical-dialog-label">{trDialog("Unit")}</label>
                  <input
                    type="text"
                    id="medical-observation-unit" disabled={actionPending}
                    value={obsForm.unit || ''}
                    onChange={(e) => setObsForm({ ...obsForm, unit: e.target.value })}
                    placeholder={trDialog("e.g. bpm")}
                    className="medical-dialog-control"
                  />
                </div>
              </div>

              <div>
                <label htmlFor="medical-observation-note" className="medical-dialog-label">{trDialog("Observation Note")}</label>
                <input
                  type="text"
                  id="medical-observation-note" disabled={actionPending}
                    value={obsForm.note || ''}
                  onChange={(e) => setObsForm({ ...obsForm, note: e.target.value })}
                  placeholder={trDialog("e.g. Tachycardia following chemical inhalation")}
                  className="medical-dialog-control"
                />
              </div>
            </div>

            {!clinicalActionsAvailable && <p className="medical-dialog-error" role="status">{clinicalUnavailableMessage}</p>}
            {actionError && <p className="medical-dialog-error" role="alert">{actionError}</p>}
            <div className="dialog-footer medical-dialog-footer">
              <button
                type="button"
                onClick={() => setShowObservationModal(false)}
                disabled={actionPending}
                className="btn btn-secondary"
              >
                {trDialog("Cancel")}
              </button>
              <button
                type="submit"
                disabled={actionPending || !canObserve || !clinicalActionsAvailable}
                className="btn btn-primary"
              >
                {trDialog(actionPending ? 'Saving...' : 'Save Observation')}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Record Intervention Modal */}
      {showInterventionModal && (
        <div className="dialog-overlay medical-dialog-overlay" role="presentation">
          <form
            onSubmit={handleInterventionSubmit}
            className="dialog-surface medical-dialog-surface" role="dialog" aria-modal="true" aria-labelledby="intervention-dialog-title" aria-busy={actionPending}
          >
            <div className="dialog-header medical-dialog-header">
              <h4 id="intervention-dialog-title">{trDialog('Record Medical Intervention')}</h4>
              <button
                type="button"
                onClick={() => setShowInterventionModal(false)}
                disabled={actionPending}
                className="medical-dialog-dismiss" aria-label={trDialog("Close")}
              >
                <X size={16} />
              </button>
            </div>

            <div className="dialog-body medical-dialog-body">
              <div>
                <label className="medical-dialog-label">{trDialog("Intervention Type")}</label>
                <input
                  type="text"
                  disabled={actionPending || !canIntervene || !clinicalActionsAvailable}
                  value={intForm.interventionType}
                  onChange={(e) => setIntForm({ ...intForm, interventionType: e.target.value })}
                  placeholder={trDialog("e.g. OXYGEN_ADMINISTRATION, DECONTAMINATION")}
                  className="medical-dialog-control"
                  required
                />
              </div>

              <div>
                <label className="medical-dialog-label">{trDialog("Description")} <span className="medical-required">*</span></label>
                <textarea
                  disabled={actionPending || !canIntervene || !clinicalActionsAvailable}
                  value={intForm.description}
                  onChange={(e) => setIntForm({ ...intForm, description: e.target.value })}
                  rows={3}
                  placeholder={trDialog("Details of procedure performed...")}
                  className="medical-dialog-control"
                  required
                />
              </div>

              <div>
                <label className="medical-dialog-label">{trDialog("Outcome")}</label>
                <input
                  type="text"
                  disabled={actionPending || !canIntervene || !clinicalActionsAvailable}
                  value={intForm.outcome || ''}
                  onChange={(e) => setIntForm({ ...intForm, outcome: e.target.value })}
                  placeholder={trDialog("e.g. STABILIZED, IMPROVED, UNCHANGED")}
                  className="medical-dialog-control"
                />
              </div>
            </div>

            {!clinicalActionsAvailable && <p className="medical-dialog-error" role="status">{clinicalUnavailableMessage}</p>}
            {actionError && <p className="medical-dialog-error" role="alert">{actionError}</p>}
            <div className="dialog-footer medical-dialog-footer">
              <button
                type="button"
                onClick={() => setShowInterventionModal(false)}
                disabled={actionPending}
                className="btn btn-secondary"
              >
                {trDialog("Cancel")}
              </button>
              <button
                type="submit"
                disabled={actionPending || !canIntervene || !clinicalActionsAvailable}
                className="btn btn-primary"
              >
                {actionPending ? tr('Ukládám…', 'Recording…', 'Wird gespeichert…', 'Zapisywanie…') : tr('Uložit zákrok', 'Record Procedure', 'Maßnahme speichern', 'Zapisz interwencję')}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Transfer Casualty Modal */}
      {handoffSuccess && <div role="status" className={styles.successBanner}>{handoffSuccess}</div>}
      {showTransferModal && (
        <div className="dialog-overlay medical-dialog-overlay" role="presentation">
          <form
            onSubmit={handleTransferSubmit}
            className="dialog-surface medical-dialog-surface" role="dialog" aria-modal="true" aria-labelledby="transfer-dialog-title"
          >
            <div className="dialog-header medical-dialog-header">
              <h4 id="transfer-dialog-title">{trDialog('Transfer Casualty Disposition')}</h4>
              <button
                type="button"
                onClick={() => setShowTransferModal(false)}
                className="medical-dialog-dismiss" aria-label={trDialog("Close")}
              >
                <X size={16} />
              </button>
            </div>

            <div className="dialog-body medical-dialog-body">
              <div>
                <label className="medical-dialog-label" htmlFor="transfer-location-search">{t('medical.destinationSearch')}</label>
                <div style={{display:'flex',gap:8,flexWrap:'wrap',marginBottom:8}}>
                  <input id="transfer-location-search" type="search" className="medical-dialog-control" maxLength={120} value={transferLocationSearch} disabled={actionPending} onChange={e=>setTransferLocationSearch(e.target.value)} onKeyDown={e=>{if(e.key==='Enter'){e.preventDefault();changeDestinationPage(0,transferLocationSearch.trim());}}} style={{flex:'1 1 180px',minWidth:0}}/>
                  <button type="button" className="btn btn-secondary" disabled={actionPending} onClick={()=>changeDestinationPage(0,transferLocationSearch.trim())}>{t('docs.apply')}</button>
                  <button type="button" className="btn btn-ghost" disabled={actionPending} onClick={()=>{setTransferLocationSearch('');changeDestinationPage(0,'');}}>{t('docs.clear')}</button>
                </div>
                <label className="medical-dialog-label" htmlFor="transfer-destination-location">{t('medical.destinationLabel')}</label>
                <select id="transfer-destination-location" required value={transferForm.locationId || ''}
                  onChange={(e) => setTransferForm(prev => ({...prev, locationId: e.target.value || undefined}))}
                  className="medical-dialog-control" disabled={actionPending || transferOptionsLoading || !!transferOptionsError}>
                  <option value="">{transferOptionsLoading?t('medical.destinationLoading'):t('medical.destinationSelect')}</option>
                  {transferLocations.map(loc => <option key={loc.id} value={loc.id}>{loc.name}</option>)}
                </select>
                {!transferOptionsLoading&&!transferOptionsError&&<div style={{display:'flex',gap:8,flexWrap:'wrap',alignItems:'center',marginTop:8}}>
                  <span role="status">{t('medical.destinationRange',{from:transferLocations.length?transferOffset+1:0,to:transferLocations.length?transferOffset+transferLocations.length:0,total:transferLocationTotal})}</span>
                  <button type="button" className="btn btn-secondary" disabled={actionPending||transferOffset===0} onClick={()=>changeDestinationPage(Math.max(0,transferOffset-transferPageSize))}>{t('docs.previous')}</button>
                  <button type="button" className="btn btn-secondary" disabled={actionPending||transferNextOffset===null} onClick={()=>{if(transferNextOffset!==null)changeDestinationPage(transferNextOffset);}}>{t('docs.next')}</button>
                </div>}
                {transferOptionsError&&<button type="button" className="btn btn-secondary" disabled={actionPending} onClick={()=>changeDestinationPage(transferOffset)}>{t('state.retry')}</button>}
              </div>
              <div>
                <label className="medical-dialog-label" htmlFor="transfer-receiving-team">{locale === 'cs' ? 'Přijímající tým (volitelné)' : 'Receiving team (optional)'}</label>
                <select id="transfer-receiving-team" value={transferForm.receivingUnitId || ''}
                  onChange={(e) => setTransferForm(prev => ({...prev, receivingUnitId: e.target.value || undefined}))}
                  className="medical-dialog-control" disabled={actionPending||transferUnitsLoading||transferUnitsUnavailable}>
                  <option value="">{locale === 'cs' ? 'Ponechat současný tým' : 'Keep current team'}</option>
                  {transferUnits.map(unit => <option key={unit.id} value={unit.id}>{unit.name}</option>)}
                </select>
              </div>
              {transferUnitsUnavailable&&<p role="status">{t('medical.destinationUnitsUnavailable')}</p>}
              {transferOptionsError && <p className="medical-dialog-error" role="alert">{transferOptionsError}</p>}
              {!transferOptionsLoading && !transferOptionsError && transferLocations.length === 0 &&
                <p className="medical-dialog-error" role="status">{t('medical.destinationNone')}</p>}
              <div>
                <label className="medical-dialog-label">{trDialog("Destination Disposition")}</label>
                <select
                  value={transferForm.disposition}
                  onChange={(e) => setTransferForm({ ...transferForm, disposition: e.target.value })}
                  className="medical-dialog-control"
                >
                  <option value="AID_STATION">{trDialog("Field Aid Station")}</option>
                  <option value="AMBULANCE">{trDialog("Ambulance Transport")}</option>
                  <option value="HOSPITAL">{trDialog("General Hospital / Trauma Center")}</option>
                  <option value="MORGUE">{trDialog("Morgue (Deceased)")}</option>
                  <option value="DISCHARGED">{trDialog("Discharged / Returned to Duty")}</option>
                </select>
              </div>

              <div>
                <label className="medical-dialog-label">{trDialog("Transfer Notes / Handoff Summary")}</label>
                <textarea
                  value={transferForm.transferNotes || ''}
                  onChange={(e) => setTransferForm({ ...transferForm, transferNotes: e.target.value })}
                  rows={3}
                  maxLength={1200}
                  placeholder={trDialog("Receiving team, transport callsign, vital trends...")}
                  className="medical-dialog-control"
                />
              </div>
            </div>

            {actionError && <p className="medical-dialog-error" role="alert">{actionError}</p>}
            <div className="dialog-footer medical-dialog-footer">
              <button
                type="button"
                onClick={() => setShowTransferModal(false)}
                className="btn btn-secondary"
              >
                {trDialog("Cancel")}
              </button>
              <button
                type="submit"
                disabled={actionPending || transferOptionsLoading || transferUnitsLoading || !!transferOptionsError || !transferForm.locationId || !transferLocations.some(loc=>loc.id===transferForm.locationId)}
                className="btn btn-primary"
              >
                {actionPending ? trDialog('Transferring...') : trDialog('Execute Transfer')}
              </button>
            </div>
          </form>
        </div>
      )}
    </AppShell>
  );
}
