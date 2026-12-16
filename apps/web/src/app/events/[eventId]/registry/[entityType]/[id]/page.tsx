'use client';

import React, { useEffect, useRef, useState } from 'react';
import { useParams, useRouter, useSearchParams } from 'next/navigation';
import Link from 'next/link';
import { AppShell } from '@/components/layout/AppShell';
import { useDialogAccessibility } from '@/hooks/useDialogAccessibility';
import { RecordHeader } from '@/components/common/RecordHeader';
import { RecordTabs } from '@/components/common/RecordTabs';
import { RecordInspector } from '@/components/common/RecordInspector';
import { RecordIdentifier } from '@/components/common/Badges';
import { TimelineView } from '@/components/common/TimelineView';
import { RelationshipGraph } from '@/components/common/RelationshipGraph';
import { LoadingState, EmptyState, ErrorState } from '@/components/common/StateViews';
import { apiClient } from '@/lib/api-client';
import styles from './registry-detail.module.css';
import { LicenceWorkspaceSection } from '@/components/registry/LicenceWorkspaceSection';
import { getLicenceDictionary } from '@/components/registry/licence-i18n';
import { registryReturnHref } from '@/lib/registry-list-return';
import { relationshipRecordHref } from '@/lib/relationship-routing';
import { relationshipTypeLabel, entityTypeLabel } from '@/lib/investigation-copy';
import { useAuth } from '@/contexts/AuthContext';
import { usePreferences } from '@/contexts/PreferencesContext';
import {
  Database,
  Share2,
  Clock,
  Layers,
  ArrowRight,
  Plus,
  Users,
  Building2,
  Car,
  Cpu,
  MapPin,
  Printer,
  X,
} from 'lucide-react';

export default function RegistryEntityDetailPage() {
  const params = useParams();
  const router = useRouter();
  const fromRegistry = useSearchParams().get('from') === 'registry';
  const eventId = params.eventId as string;
  const entityType = params.entityType as string; // persons, organisations, vehicles, devices, locations, weapons
  const id = params.id as string;
  const { currentUser, viewAs } = useAuth();
  const { formatTime, formatDate, locale } = usePreferences();
  const cs = locale === 'cs';
  const tr = (cz: string, en: string) => cs ? cz : en;
  const l4 = (cz: string, en: string, de: string, pl: string) =>
    locale === 'cs' ? cz : locale === 'de' ? de : locale === 'pl' ? pl : en;
  const localisedType = entityTypeLabel(locale, entityType);
  const scope=JSON.stringify([eventId,entityType,id,currentUser?.user.id,currentUser?.memberships,currentUser?.platformPermissions,viewAs?.id]);
  const scopeRef=useRef(scope);scopeRef.current=scope;
  const detailRequest=useRef(0);
  const timelineRequest=useRef(0);
  const [loadedScope,setLoadedScope]=useState('');
  const [actions,setActions]=useState<{edit:boolean;link:boolean;timeline:boolean}|null>(null);
  const canEdit = !viewAs && loadedScope===scope && Boolean(actions?.edit);
  const canLink = !viewAs && loadedScope===scope && Boolean(actions?.link);
  const canTimeline = loadedScope===scope && Boolean(actions?.timeline);
  const [timelineError,setTimelineError]=useState<string|null>(null);
  const [relationsLoadError,setRelationsLoadError]=useState<string|null>(null);

  const [activeTab, setActiveTab] = useState<'overview' | 'relations' | 'timeline'>('overview');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [entityData, setEntityData] = useState<any>(null);
  const [relationships, setRelationships] = useState<any[]>([]);
  const [timelineItems, setTimelineItems] = useState<any[]>([]);
  const [timelineLoading, setTimelineLoading] = useState(false);
  const [inspectorOverride, setInspectorOverride] = useState<boolean | null>(null);
  const [desktopInspector, setDesktopInspector] = useState(false);
  const inspectorOpen = inspectorOverride ?? desktopInspector;
  useEffect(() => {
    const query = window.matchMedia('(min-width: 1025px)');
    const update = () => setDesktopInspector(query.matches);
    update();
    query.addEventListener('change', update);
    return () => query.removeEventListener('change', update);
  }, []);
  useEffect(() => setInspectorOverride(null), [scope]);

  // Add Relationship Modal
  const [showRelModal, setShowRelModal] = useState(false);
  const [targetResourceId, setTargetResourceId] = useState('');
  const [targetQuery, setTargetQuery] = useState('');
  const [searchingTargets, setSearchingTargets] = useState(false);
  const [relType, setRelType] = useState('RELATED_TO');
  const [addingRel, setAddingRel] = useState(false);
  const [relationshipError, setRelationshipError] = useState<string | null>(null);
  const [relationshipTargets, setRelationshipTargets] = useState<Array<{ id: string; label: string }>>([]);
  const [editOpen, setEditOpen] = useState(false);
  const [editData, setEditData] = useState<Record<string, any>>({});
  const [saving, setSaving] = useState(false);
  const [confirmAction, setConfirmAction] = useState<
    | { kind: 'media' }
    | { kind: 'relationship'; relationshipId: string }
    | null
  >(null);
  useDialogAccessibility(editOpen || showRelModal || confirmAction !== null, () => {
    if (!saving && !addingRel && !mediaBusy) {
      setEditOpen(false);
      setShowRelModal(false);
      setConfirmAction(null);
    }
  });
  const [saveError, setSaveError] = useState<string | null>(null);
  const [mediaBusy, setMediaBusy] = useState(false);
  const [mediaError, setMediaError] = useState<string | null>(null);
  const [mediaVersion, setMediaVersion] = useState(0);
  const [licenceRefreshSignal, setLicenceRefreshSignal] = useState(0);
  const mediaInputRef = useRef<HTMLInputElement>(null);
  const licenceDict = getLicenceDictionary(locale);

  const fetchEntityDetails = async () => {
    if(scopeRef.current!==scope)return;
    const request=++detailRequest.current;
    const valid=()=>scopeRef.current===scope&&detailRequest.current===request;
    setLoading(true);setActions(null);
    setError(null);setRelationsLoadError(null);setRelationships([]);
    try {
      let res;
      if (entityType === 'persons') res = await apiClient.getPerson(eventId, id);
      else if (entityType === 'organisations') res = await apiClient.getOrganisation(eventId, id);
      else if (entityType === 'vehicles') res = await apiClient.getVehicle(eventId, id);
      else if (entityType === 'devices') res = await apiClient.getDevice(eventId, id);
      else if (entityType === 'locations') res = await apiClient.getLocation(eventId, id);
      else if (entityType === 'weapons') res = await apiClient.getWeapon(eventId, id);
      else if (entityType === 'licences') res = await apiClient.getLicence(eventId, id);

      if(!valid())return;
      if (!res?.ok || !res.data || res.data.eventId!==eventId || res.data.id!==id) {
        setEntityData(null);
        setError(res?.error || `Failed to load ${entityType} record`);
        return;
      }
      setEntityData(res.data);
      const [relRes,actionRes] = await Promise.allSettled([apiClient.getRelationships(id),apiClient.getRegistryRecordActions(eventId,id)]);
      if(!valid())return;
      if(relRes.status==='fulfilled'&&relRes.value.ok&&Array.isArray(relRes.value.data))setRelationships(relRes.value.data);
      else setRelationsLoadError(tr('Vazby se nepodařilo načíst.','Unable to load relationships.'));
      if(actionRes.status==='fulfilled'&&actionRes.value.ok&&actionRes.value.data)setActions(actionRes.value.data);
      setLoadedScope(scope);
    } catch (err: any) {
      if(valid()){setEntityData(null);setError(err.message || 'Network error');}
    } finally {
      if(valid())setLoading(false);
    }
  };

  const fetchTimeline = async () => {
    if(!canTimeline)return;
    const request=++timelineRequest.current;
    const valid=()=>scopeRef.current===scope&&timelineRequest.current===request;
    setTimelineLoading(true);setTimelineError(null);setTimelineItems([]);
    try {
      const res = await apiClient.getResourceTimeline(id);
      if(!valid())return;
      if (res?.ok && res.data) {
        setTimelineItems(Array.isArray(res.data.items) ? res.data.items.filter(item => item.eventId === eventId) : []);
      } else setTimelineError(res?.error||tr('Aktivita není dostupná.','Activity unavailable.'));
    } catch (err) {
      if(valid())setTimelineError(err instanceof Error?err.message:tr('Aktivita není dostupná.','Activity unavailable.'));
    } finally {
      if(valid())setTimelineLoading(false);
    }
  };

  useEffect(() => {
    setEditOpen(false);setShowRelModal(false);setActiveTab('overview');setTimelineItems([]);
    if (eventId && entityType && id) void fetchEntityDetails();
    return ()=>{++detailRequest.current;++timelineRequest.current;};
  }, [scope]);

  useEffect(() => {
    if (id && activeTab === 'timeline' && canTimeline) void fetchTimeline();
    return ()=>{++timelineRequest.current;};
  }, [scope, activeTab,canTimeline]);

  // Search only visible records in the selected exercise, without downloading
  // every person, organisation and device into the user's browser.
  useEffect(() => {
    if (!showRelModal || targetQuery.trim().length < 2) {
      setRelationshipTargets([]);
      setSearchingTargets(false);
      return;
    }
    let active = true;
    const timer = window.setTimeout(() => {
      setSearchingTargets(true);
      void apiClient.searchRegistryRecords(eventId, targetQuery.trim()).then((response) => {
        if (!active) return;
        if (response.ok && response.data) {
          setRelationshipTargets(response.data.filter((target) => target.id !== id).map((target) => ({
            id: target.id, label: `${target.identifier || target.entityType} — ${target.label}`,
          })));
        } else {
          setRelationshipTargets([]);
          setRelationshipError(response.error || 'Could not search the registry');
        }
      }).catch((err) => {
        if (active) setRelationshipError(err instanceof Error ? err.message : String(err));
      }).finally(() => { if (active) setSearchingTargets(false); });
    }, 260);
    return () => { active = false; window.clearTimeout(timer); };
  }, [eventId, id, showRelModal, targetQuery]);

  const handleAddRelationship = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canLink || !targetResourceId.trim() || targetResourceId === id) return;
    setAddingRel(true);
    setRelationshipError(null);
    try {
      const res = await apiClient.createRelationship(id, {
        targetResourceId: targetResourceId.trim(),
        relationshipType: relType,
      });
      if (res.ok) {
        setShowRelModal(false);
        setTargetResourceId('');
        setTargetQuery('');
        fetchEntityDetails();
      } else {
        setRelationshipError(res.error || 'Failed to create relationship');
      }
    } catch (err: any) {
      setRelationshipError(err.message || 'Failed to create relationship');
    } finally {
      setAddingRel(false);
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canEdit || saving || scopeRef.current!==scope) return;
    setSaving(true);
    setSaveError(null);
    const payload = Object.fromEntries(Object.entries(editData).filter(([key, value]) => !['id', 'eventId', 'identifier', 'createdAt', 'updatedAt', 'visibility', 'owningUnitId'].includes(key) && value !== null));
    const update = entityType === 'persons' ? apiClient.updatePerson(eventId, id, payload)
      : entityType === 'organisations' ? apiClient.updateOrganisation(eventId, id, payload)
      : entityType === 'locations' ? apiClient.updateLocation(eventId, id, payload)
      : entityType === 'vehicles' ? apiClient.updateVehicle(eventId, id, payload)
      : entityType === 'devices' ? apiClient.updateDevice(eventId, id, payload)
      : entityType === 'licences' ? apiClient.updateLicence(eventId,id,{
        title:editData.title,category:editData.category,licenceNumber:editData.licenceNumber || null,
        validFrom:editData.validFrom,validUntil:editData.validUntil || null,description:editData.description || null,
      })
      : apiClient.updateWeapon(eventId, id, payload);
    try {
    const result = await update;
    if(scopeRef.current!==scope)return;
    if (result.ok) {
      setEditOpen(false);
      await fetchEntityDetails();
      if (entityType === 'licences') setLicenceRefreshSignal((n) => n + 1);
    } else {
      setSaveError(result.error || 'Unable to save record');
    }
    } catch(err) {if(scopeRef.current===scope)setSaveError(err instanceof Error?err.message:'Unable to save record');}
    finally {setSaving(false);}
  };

  const updateContact = (kind: 'emails' | 'phones', index: number, field: string, value: string | boolean) => {
    const contacts = Array.isArray(editData[kind]) ? [...editData[kind]] : [];
    contacts[index] = { ...contacts[index], [field]: value };
    if (field === 'primary' && value === true) {
      contacts.forEach((contact, contactIndex) => {
        if (contactIndex !== index) contacts[contactIndex] = { ...contact, primary: false };
      });
    }
    setEditData({ ...editData, [kind]: contacts });
  };

  const addContact = (kind: 'emails' | 'phones') => {
    const contacts = Array.isArray(editData[kind]) ? [...editData[kind]] : [];
    contacts.push({ value: '', label: '', primary: contacts.length === 0 });
    setEditData({ ...editData, [kind]: contacts });
  };

  const removeContact = (kind: 'emails' | 'phones', index: number) => {
    const contacts = (Array.isArray(editData[kind]) ? editData[kind] : []).filter((_: any, i: number) => i !== index);
    setEditData({ ...editData, [kind]: contacts });
  };

  const handleMediaUpload = async (file: File) => {
    if (!canEdit || mediaBusy) return;
    setMediaError(null);
    const formats = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/gif']);
    if (!formats.has(file.type) || !file.size || file.size > 5 * 1024 * 1024) {
      setMediaError(tr('Použijte JPEG, PNG, WebP nebo GIF o velikosti maximálně 5 MB.',
        'Use a JPEG, PNG, WebP or GIF image up to 5 MB.'));
      return;
    }
    setMediaBusy(true);
    try {
      const data = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onerror = () => reject(new Error('Unable to read image'));
        reader.onload = () => resolve(String(reader.result).split(',')[1] || '');
        reader.readAsDataURL(file);
      });
      const result = await apiClient.uploadRegistryPrimaryMedia(eventId, id, {
        filename: file.name,
        mimeType: file.type,
        data,
      });
      if (!result.ok) throw new Error(result.error || 'Unable to upload image');
      setMediaVersion((version) => version + 1);
      await fetchEntityDetails();
    } catch (err: any) {
      setMediaError(err.message || 'Unable to upload image');
    } finally {
      setMediaBusy(false);
      if (mediaInputRef.current) mediaInputRef.current.value = '';
    }
  };

  const handleMediaRemove = () => {
    if (!canEdit || mediaBusy) return;
    setConfirmAction({ kind: 'media' });
  };

  const executeMediaRemove = async () => {
    if (!canEdit || mediaBusy) return;
    setMediaBusy(true);
    setMediaError(null);
    try {
      const result = await apiClient.removeRegistryPrimaryMedia(eventId, id);
      if (!result.ok) throw new Error(result.error || 'Unable to remove image');
      setMediaVersion((version) => version + 1);
      setConfirmAction(null);
      await fetchEntityDetails();
    } catch (err: any) {
      setMediaError(err.message || 'Unable to remove image');
    } finally {
      setMediaBusy(false);
    }
  };

  const handleRemoveRelationship = (relationshipId: string) => {
    if (!canLink) return;
    setConfirmAction({ kind: 'relationship', relationshipId });
  };

  const executeRemoveRelationship = async (relationshipId: string) => {
    if (!canLink) return;
    setRelationshipError(null);
    const result = await apiClient.removeRelationship(eventId, relationshipId);
    setConfirmAction(null);
    if (result.ok) await fetchEntityDetails();
    else setRelationshipError(result.error || 'Unable to remove relationship');
  };

  const origin = { eventId, entityType, recordId: id, accountId: currentUser?.user.id, previewId: viewAs?.id };
  const returnHref = registryReturnHref(origin, fromRegistry);

  if (loading || (loadedScope!==scope && !error)) {
    return (
      <AppShell
        breadcrumbs={[
          { label: l4('Rejstřík', 'Registry', 'Register', 'Rejestr'), href: returnHref },
          { label: localisedType, href: returnHref },
          { label: l4('Načítání…', 'Loading…', 'Wird geladen…', 'Ładowanie…') },
        ]}
      >
        <div style={{ padding: '40px' }}>
          <LoadingState message={l4('Načítám detail záznamu…', 'Loading registry record…', 'Registereintrag wird geladen…', 'Ładowanie rekordu rejestru…')} />
        </div>
      </AppShell>
    );
  }

  if (error || !entityData) {
    return (
      <AppShell
        breadcrumbs={[
          { label: l4('Rejstřík', 'Registry', 'Register', 'Rejestr'), href: returnHref },
          { label: localisedType, href: returnHref },
          { label: l4('Chyba', 'Error', 'Fehler', 'Błąd') },
        ]}
      >
        <div style={{ padding: '40px' }}>
          <ErrorState message={error || l4('Záznam nebyl nalezen.', 'Record not found', 'Eintrag nicht gefunden', 'Nie znaleziono rekordu')} onRetry={fetchEntityDetails} />
        </div>
      </AppShell>
    );
  }

  const getEntityTitle = () => {
    if (entityType === 'persons') {
      return entityData.displayName || [entityData.givenName, entityData.middleName, entityData.familyName].filter(Boolean).join(' ') || id;
    }
    if (entityType === 'organisations') return entityData.name;
    if (entityType === 'vehicles') return `${entityData.label || [entityData.make, entityData.model].filter(Boolean).join(' ')}${entityData.registrationPlate ? ` (${entityData.registrationPlate})` : ''}`;
    if (entityType === 'devices') return `${entityData.label || entityData.deviceType || 'Device'}${entityData.serialNumber ? ` (${entityData.serialNumber})` : ''}`;
    if (entityType === 'locations') return entityData.name;
    if (entityType === 'licences') return entityData.title;
    if (entityType === 'weapons') return `${entityData.category}${entityData.model ? ` — ${entityData.model}` : ''}`;
    return id;
  };

  const getEntityPrefix = () => {
    if (entityType === 'persons') return 'P';
    if (entityType === 'organisations') return 'ORG';
    if (entityType === 'vehicles') return 'VEH';
    if (entityType === 'devices') return 'DEV';
    if (entityType === 'locations') return 'LOC';
    if (entityType === 'weapons') return 'WPN';
    if (entityType === 'licences') return 'LIC';
    return 'RES';
  };

  const editFields: Record<string, Array<[string, string]>> = {
    persons: [
      ['displayName', l4('Zobrazované jméno', 'Display name', 'Anzeigename', 'Nazwa wyświetlana')],
      ['givenName', l4('Jméno', 'Given name', 'Vorname', 'Imię')],
      ['middleName', l4('Prostřední jméno', 'Middle name', 'Zweiter Vorname', 'Drugie imię')],
      ['familyName', l4('Příjmení', 'Family name', 'Nachname', 'Nazwisko')],
      ['dateOfBirth', l4('Datum narození', 'Date of birth', 'Geburtsdatum', 'Data urodzenia')],
      ['description', l4('Poznámky', 'Notes', 'Notizen', 'Notatki')],
    ],
    organisations: [
      ['name', l4('Název', 'Name', 'Name', 'Nazwa')],
      ['shortName', l4('Zkrácený název', 'Short name', 'Kurzname', 'Nazwa skrócona')],
      ['email', l4('E-mail', 'Email', 'E-Mail', 'E-mail')],
      ['phone', l4('Telefon', 'Phone', 'Telefon', 'Telefon')],
      ['website', l4('Web', 'Website', 'Website', 'Strona WWW')],
      ['description', l4('Poznámky', 'Notes', 'Notizen', 'Notatki')],
    ],
    locations: [
      ['name', l4('Název', 'Name', 'Name', 'Nazwa')],
      ['locationType', l4('Typ místa', 'Type', 'Typ', 'Typ')],
      ['addressText', l4('Adresa', 'Address', 'Adresse', 'Adres')],
      ['city', l4('Město', 'City', 'Stadt', 'Miasto')],
      ['region', l4('Kraj / region', 'Region', 'Region', 'Region')],
      ['postalCode', l4('PSČ', 'Postal code', 'Postleitzahl', 'Kod pocztowy')],
      ['country', l4('Stát', 'Country', 'Land', 'Kraj')],
      ['description', l4('Poznámky', 'Notes', 'Notizen', 'Notatki')],
    ],
    vehicles: [
      ['label', l4('Označení', 'Label', 'Bezeichnung', 'Etykieta')],
      ['registrationPlate', l4('Registrační značka', 'Registration plate', 'Kennzeichen', 'Numer rejestracyjny')],
      ['make', l4('Výrobce', 'Manufacturer', 'Hersteller', 'Producent')],
      ['model', l4('Model', 'Model', 'Modell', 'Model')],
      ['variant', l4('Varianta', 'Variant', 'Variante', 'Wariant')],
      ['modelYear', l4('Rok výroby', 'Year', 'Baujahr', 'Rok')],
      ['colour', l4('Barva', 'Colour', 'Farbe', 'Kolor')],
      ['description', l4('Poznámky', 'Notes', 'Notizen', 'Notatki')],
    ],
    devices: [
      ['label', l4('Označení', 'Label', 'Bezeichnung', 'Etykieta')],
      ['deviceType', l4('Typ zařízení', 'Type', 'Typ', 'Typ urządzenia')],
      ['manufacturer', l4('Výrobce', 'Manufacturer', 'Hersteller', 'Producent')],
      ['model', l4('Model', 'Model', 'Modell', 'Model')],
      ['serialNumber', l4('Sériové číslo', 'Serial number', 'Seriennummer', 'Numer seryjny')],
      ['assetTag', l4('Inventární štítek', 'Asset tag', 'Inventarnummer', 'Tag zasobu')],
      ['hostname', l4('Název hostitele', 'Hostname', 'Hostname', 'Nazwa hosta')],
      ['operatingSystem', l4('Operační systém', 'Operating system', 'Betriebssystem', 'System operacyjny')],
      ['macAddress', l4('MAC adresa', 'MAC address', 'MAC-Adresse', 'Adres MAC')],
      ['ipAddress', l4('IP adresa', 'IP address', 'IP-Adresse', 'Adres IP')],
      ['description', l4('Poznámky', 'Notes', 'Notizen', 'Notatki')],
    ],
    licences: [
      ['title', licenceDict.tableColTitle],
      ['category', licenceDict.categoryLabel],
      ['licenceNumber', licenceDict.licenceNumberLabel],
      ['validFrom', licenceDict.validFromLabel],
      ['validUntil', licenceDict.validUntilLabel],
      ['description', licenceDict.descriptionLabel],
    ],
    weapons: [
      ['category', l4('Kategorie / typ', 'Category / type', 'Kategorie / Typ', 'Kategoria / typ')],
      ['manufacturer', l4('Výrobce', 'Manufacturer', 'Hersteller', 'Producent')],
      ['model', l4('Model', 'Model', 'Modell', 'Model')],
      ['serialNumber', l4('Sériové číslo', 'Serial number', 'Seriennummer', 'Numer seryjny')],
      ['calibre', l4('Ráže / popis', 'Calibre / descriptor', 'Kaliber / Beschreibung', 'Kaliber / opis')],
      ['description', l4('Poznámky', 'Notes', 'Notizen', 'Notatki')],
    ],
  };

  return (
    <AppShell
      breadcrumbs={[
        { label: l4('Rejstřík', 'Registry', 'Register', 'Rejestr'), href: returnHref },
        { label: localisedType, href: returnHref },
        { label: getEntityTitle() },
      ]}
    >
      <div style={{ display: 'flex', flexDirection: 'column', height: '100%' }}>
        {/* Record Header */}
        <RecordHeader
          identifier={entityData.identifier || entityData.licenceNumber || getEntityPrefix()}
          title={getEntityTitle()}
          status={<span className="badge badge-neutral">{localisedType}</span>}
          priority={<span className="badge badge-neutral">{tr('ZÁZNAM REGISTRU', 'REGISTRY RECORD')}</span>}
          classification={<span className="badge badge-neutral">{tr('Viditelnost', 'Visibility')}: {entityData.visibility ?? '—'}</span>}
          actions={
            <div style={{ display: 'flex', gap: '8px' }}>
              <Link href={returnHref} className="btn btn-ghost" style={{ fontSize: '12px' }}>
                {tr('Zpět do registru', 'Back to registry')}
              </Link>
              <Link
                href={`/events/${eventId}/registry/${entityType}/${id}/print`}
                target="_blank"
                rel="noopener noreferrer"
                className="btn btn-secondary"
                style={{ fontSize: '12px', display: 'inline-flex', alignItems: 'center', gap: '5px' }}
              >
                <Printer size={13} />
                {tr('Tisk / PDF', 'Print / PDF')}
              </Link>
              {canEdit && <button
                onClick={() => { setEditData({ ...entityData }); setEditOpen(true); }}
                className="btn btn-secondary"
                style={{ fontSize: '12px' }}
              >
                {tr('Upravit záznam', 'Edit record')}
              </button>}
              <button
                type="button"
                aria-expanded={inspectorOpen}
                onClick={() => setInspectorOverride(!inspectorOpen)}
                className={`btn ${inspectorOpen ? 'btn-secondary' : 'btn-ghost'}`}
                style={{ fontSize: '12px' }}
              >
                <Layers size={13} style={{ marginRight: '4px' }} />
                {inspectorOpen ? tr('Skrýt přehled', 'Hide details') : tr('Zobrazit přehled', 'Show details')}
              </button>
            </div>
          }
        />

        {/* Tabs */}
        <RecordTabs
          tabs={[
            { id: 'overview', label: tr('Profil záznamu', 'Entity profile'), icon: <Database size={14} /> },
            { id: 'relations', label: tr('Vazby', 'Relationship graph'), count: relationships.length, icon: <Share2 size={14} /> },
            ...(canTimeline?[{ id: 'timeline', label: tr('Aktivita', 'Operational activity'), count: timelineItems.length, icon: <Clock size={14} /> }]:[]),
          ]}
          activeTab={activeTab}
          onChange={(tab) => setActiveTab(tab as any)}
        />

        {/* Body */}
        <div style={{ flex: 1, display: 'flex', position: 'relative', overflow: 'hidden' }}>
          <div style={{ flex: 1, overflowY: 'auto', padding: '20px 24px' }}>
            {/* OVERVIEW TAB */}
            {activeTab === 'overview' && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
                {entityType === 'licences' ? (
                  <LicenceWorkspaceSection
                    eventId={eventId}
                    licenceId={id}
                    locale={locale}
                    readOnlyPreview={Boolean(viewAs)}
                    refreshSignal={licenceRefreshSignal}
                    formatTime={formatTime}
                    onMutated={() => {
                      void fetchEntityDetails();
                    }}
                  />
                ) : (
                <div
                  style={{
                    background: 'var(--color-bg-surface)',
                    border: '1px solid var(--color-border-subtle)',
                    borderRadius: 'var(--radius-md)',
                    padding: '18px 22px',
                  }}
                >
                  {['persons', 'organisations', 'locations', 'vehicles', 'devices', 'weapons'].includes(entityType) && (
                    <div style={{ marginBottom: '18px', display: 'flex', alignItems: 'center', gap: '14px', flexWrap: 'wrap' }}>
                      <div style={{ width: 72, height: 72, borderRadius: 6, overflow: 'hidden', background: 'var(--color-bg-panel)', border: '1px solid var(--color-border-subtle)', display: 'grid', placeItems: 'center', color: 'var(--color-text-dim)', fontSize: 20 }}>
                        <img
                          key={mediaVersion}
                          src={`${apiClient.getRegistryPrimaryMediaUrl(eventId, id)}?v=${mediaVersion}`}
                          alt=""
                          style={{ width: '100%', height: '100%', objectFit: 'cover' }}
                          onError={(event) => { event.currentTarget.style.display = 'none'; }}
                        />
                        {getEntityTitle().slice(0, 1).toUpperCase()}
                      </div>
                      <div>
                        <div style={{ fontSize: 12, fontWeight: 600 }}>{tr('Hlavní obrázek', 'Primary image')}</div>
                        <div style={{ fontSize: 11, color: 'var(--color-text-dim)' }}>{tr('Přístupné pouze uživatelům s oprávněním k registru.', 'Visible only to users with registry access.')}</div>
                      </div>
                      {canEdit && (
                        <div style={{ display: 'flex', gap: 6, marginLeft: 'auto' }}>
                          <input
                            ref={mediaInputRef}
                            type="file"
                            accept="image/jpeg,image/png,image/webp,image/gif"
                            hidden
                            onChange={(event) => {
                              const file = event.target.files?.[0];
                              if (file) void handleMediaUpload(file);
                            }}
                          />
                          <button className="btn btn-secondary" type="button" disabled={mediaBusy} onClick={() => mediaInputRef.current?.click()}>
                            {mediaBusy ? tr('Zpracovávám…','Working…') : tr('Nahrát / nahradit','Upload / replace')}
                          </button>
                          <button className="btn btn-ghost" type="button" disabled={mediaBusy} onClick={() => void handleMediaRemove()}>
                            {tr('Odstranit','Remove')}
                          </button>
                        </div>
                      )}
                      {mediaError && <div role="alert" style={{ width: '100%', color: 'var(--color-danger)', fontSize: 12 }}>{mediaError}</div>}
                    </div>
                  )}
                  <div
                    style={{
                      fontSize: '11px',
                      fontWeight: 700,
                      textTransform: 'uppercase',
                      color: 'var(--color-text-dim)',
                      letterSpacing: '0.06em',
                      marginBottom: '14px',
                    }}
                  >
                    {tr('Údaje registru', 'Registry profile')}
                  </div>

                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: '16px' }}>
                    {Object.entries(entityData)
                      .filter(([k]) => !k.endsWith('Id') && !['id', 'createdAt', 'updatedAt', 'generationSeed', 'generationBatchId', 'expiringSoon'].includes(k))
                      .map(([key, val]) => (
                        <div key={key} style={{ padding: '8px 12px', background: 'var(--color-bg-panel)', borderRadius: 'var(--radius-sm)' }}>
                          <div style={{ fontSize: '10px', textTransform: 'uppercase', color: 'var(--color-text-dim)', fontWeight: 600, letterSpacing: '0.05em' }}>
                            {key.replace(/([A-Z])/g, ' $1')}
                          </div>
                          <div style={{ fontSize: '13px', fontWeight: 600, color: 'var(--color-text-main)', marginTop: '3px', overflowWrap: 'anywhere' }}>
                            {Array.isArray(val) ? (val.length ? val.map((entry) => typeof entry === 'string' ? entry : entry.value).join(', ') : '—') : val ? String(val) : '—'}
                          </div>
                        </div>
                      ))}
                  </div>
                </div>
                )}

                {/* Quick Relationship Preview */}
                <div
                  style={{
                    background: 'var(--color-bg-surface)',
                    border: '1px solid var(--color-border-subtle)',
                    borderRadius: 'var(--radius-md)',
                    overflow: 'hidden',
                  }}
                >
                  <div
                    style={{
                      padding: '12px 16px',
                      background: 'var(--color-bg-panel)',
                      borderBottom: '1px solid var(--color-border-subtle)',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                    }}
                  >
                    <span style={{ fontSize: '12px', fontWeight: 600, color: 'var(--color-text-main)' }}>
                      {l4('Propojené záznamy a vazby', 'Connected Entities & Graph Links', 'Verknüpfte Einträge & Beziehungen', 'Powiązane rekordy i relacje')} ({relationships.length})
                    </span>
                    <button
                      onClick={() => setActiveTab('relations')}
                      className="btn btn-ghost"
                      style={{ padding: '2px 6px', fontSize: '11px' }}
                    >
                      {l4('Zobrazit graf →', 'View Graph →', 'Graph anzeigen →', 'Pokaż graf →')}
                    </button>
                  </div>
                  <div style={{ padding: '8px 12px' }}>
                    {relationsLoadError ? <ErrorState message={relationsLoadError} onRetry={fetchEntityDetails}/> : relationships.length === 0 ? (
                      <div style={{ padding: '16px', textAlign: 'center', color: 'var(--color-text-dim)', fontSize: '12px' }}>
                        {l4('K tomuto záznamu zatím nejsou připojeny žádné vazby.', 'No relationship links attached to this record.', 'Diesem Eintrag sind noch keine Beziehungen zugeordnet.', 'Brak powiązań przypisanych do tego rekordu.')}
                      </div>
                    ) : (
                      relationships.slice(0, 5).map((rel) => (
                        <div
                          key={rel.id}
                          style={{
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'space-between',
                            padding: '8px 6px',
                            borderBottom: '1px solid var(--color-border-subtle)',
                            fontSize: '12px',
                          }}
                        >
                          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                            <span
                              style={{
                                fontSize: '10px',
                                fontWeight: 700,
                                padding: '2px 5px',
                                background: 'rgba(2, 132, 199, 0.15)',
                                color: 'var(--color-accent-ops)',
                                borderRadius: '3px',
                              }}
                            >
                              {relationshipTypeLabel(locale, rel.relationshipType)}
                            </span>
                            {(() => {
                              const other = rel.targetResourceId === id ? rel.source : rel.target;
                              const otherId = rel.targetResourceId === id ? rel.sourceResourceId : rel.targetResourceId;
                              return (
                                <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                                  {other?.identifier && <RecordIdentifier id={other.identifier} prefix="" />}
                                  {other?.title ? (
                                    <span style={{ fontWeight: 500, color: 'var(--color-text-primary)' }}>
                                      {other.type && relationshipRecordHref(eventId,{id:otherId,type:other.type}) ? <Link href={relationshipRecordHref(eventId,{id:otherId,type:other.type})!}>{other.title}</Link> : other.title}
                                    </span>
                                  ) : (
                                    <span style={{ color: 'var(--color-text-dim)' }}>{other?.type || tr('Související záznam', 'Related record')}</span>
                                  )}
                                </div>
                              );
                            })()}
                          </div>
                          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                            <span style={{ fontSize: '11px', color: 'var(--color-text-dim)' }}>{formatDate(rel.createdAt)}</span>
                            {canLink && <button className="btn btn-ghost" type="button" style={{ padding: 2 }} onClick={() => void handleRemoveRelationship(rel.id)}
                              aria-label={tr('Odstranit vazbu', 'Remove relationship')}>
                              <X size={13} />
                            </button>}
                          </div>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              </div>
            )}

            {/* RELATIONS TAB */}
            {activeTab === 'relations' && (
              <div>
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    marginBottom: '14px',
                  }}
                >
                  <div style={{ fontSize: '13px', color: 'var(--color-text-dim)' }}>
                    {tr('Vazby a souvislosti, které se vztahují k tomuto záznamu.', 'Connections and relationships associated with this record.')}
                  </div>
                  {canLink && <button
                    onClick={() => setShowRelModal(true)}
                    className="btn btn-primary"
                    style={{ fontSize: '12px', display: 'inline-flex', alignItems: 'center', gap: '5px' }}
                  >
                    <Plus size={14} /> {tr('Vytvořit vazbu','Establish graph link')}
                  </button>}
                </div>

                <RelationshipGraph
                  eventId={eventId}
                  centerResourceId={id}
                  relationships={relationships}
                  currentResourceTitle={getEntityTitle()}
                  currentResourceType={entityType.slice(0, -1).toUpperCase()}
                  height="540px"
                />
              </div>
            )}

            {/* TIMELINE TAB */}
            {activeTab === 'timeline' && canTimeline && (
              <div>
                <div style={{ marginBottom: '14px', fontSize: '13px', color: 'var(--color-text-dim)' }}>
                  {tr('Chronologický přehled událostí souvisejících se záznamem.', 'Chronological activity associated with this record.')}
                </div>
                {timelineLoading ? (
                  <LoadingState message={l4('Načítám časovou osu záznamu…', 'Reconstructing entity timeline…', 'Zeitverlauf wird geladen…', 'Ładowanie osi czasu rekordu…')} />
                ) : (
                  timelineError?<ErrorState message={timelineError} onRetry={fetchTimeline}/>:<TimelineView items={timelineItems} />
                )}
              </div>
            )}
          </div>

          {/* Contextual Right Inspector */}
          <RecordInspector
            title={tr('Přehled záznamu', 'Record Context & Controls')}
            isOpen={inspectorOpen}
            onClose={() => setInspectorOverride(false)}
            rows={[
              ...(entityData.identifier || entityData.licenceNumber
                ? [{ label: tr('Identifikátor', 'Identifier'), value: entityData.identifier || entityData.licenceNumber, copyable: true }]
                : []),
              { label: tr('Typ záznamu', 'Entity Type'), value: localisedType },
              ...(entityType === 'licences'
                ? [
                    { label: licenceDict.tableColValidUntil, value: entityData.validUntil || '—' },
                    {
                      label: licenceDict.tableColEffective,
                      value: entityData.effectiveStatus
                        ? (licenceDict.effectiveStatuses[entityData.effectiveStatus] ?? entityData.effectiveStatus)
                        : '—',
                    },
                  ]
                : []),
              { label: tr('Navázané vazby', 'Connected Links'), value: String(relationships.length) },
              { label: tr('Vytvořeno', 'Created At'), value: formatTime(entityData.createdAt) },
              { label: tr('Poslední úprava', 'Last Modified'), value: formatTime(entityData.updatedAt || entityData.createdAt) },
            ]}
            actions={
              <button
                onClick={() => setShowRelModal(true)}
                className="btn btn-secondary"
                style={{ width: '100%', justifyContent: 'center', display: canLink ? undefined : 'none' }}
                disabled={!canLink}
              >
                {tr('Vytvořit vazbu','Establish link')}
              </button>
            }
          >
            {entityType === 'licences' && entityData.expiringSoon && (
              <div style={{ marginBottom: 10 }}>
                <span className="badge badge-warning">{licenceDict.expiringSoonBadge}</span>
              </div>
            )}
          </RecordInspector>
        </div>

        {/* Modal: Add Relationship */}
        {showRelModal && canLink && (
          <div
            style={{
              position: 'fixed',
              inset: 0,
              backgroundColor: 'rgba(0, 0, 0, 0.7)',
              backdropFilter: 'blur(2px)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              zIndex: 1000,
              padding: '16px',
            }}
          >
            <div
              role="dialog"
              aria-modal="true"
              aria-label={tr('Propojit záznamy', 'Connect graph records')}
              style={{
                width: '100%',
                maxWidth: '460px',
                background: 'var(--color-bg-surface)',
                border: '1px solid var(--color-border-strong)',
                borderRadius: 'var(--radius-md)',
                boxShadow: 'var(--shadow-lg)',
                overflow: 'hidden',
              }}
            >
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  padding: '14px 18px',
                  background: 'var(--color-bg-panel)',
                  borderBottom: '1px solid var(--color-border-subtle)',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <Share2 size={15} color="var(--color-accent-ops)" />
                  <span style={{ fontSize: '14px', fontWeight: 600, color: 'var(--color-text-main)' }}>
                    {tr('Propojit záznamy', 'Connect graph records')}
                  </span>
                </div>
                <button
                  onClick={() => setShowRelModal(false)}
                  style={{ background: 'none', border: 'none', color: 'var(--color-text-dim)', cursor: 'pointer' }}
                >
                  <X size={16} />
                </button>
              </div>

              <form onSubmit={handleAddRelationship} style={{ padding: '18px' }}>
                <div style={{ marginBottom: '14px' }}>
                  <label style={{ display: 'block', fontSize: '11px', fontWeight: 600, color: 'var(--color-text-dim)', marginBottom: '6px' }}>
                    {tr('Cílový záznam registru', 'Target registry record')} *
                  </label>
                  <input type="search" className="input-field" autoFocus maxLength={80}
                    value={targetQuery} onChange={(e) => {
                      setTargetQuery(e.target.value);
                      setTargetResourceId('');
                      setRelationshipTargets([]);
                      setRelationshipError(null);
                    }} placeholder={tr('Hledat podle jména, názvu nebo identifikátoru…', 'Search by name, label or identifier…')}
                    aria-label={tr('Hledat cíl vazby', 'Search relationship target')}
                    style={{ width: '100%', marginBottom: 8 }} />
                  {searchingTargets && <p role="status" className={styles.relationSearchHelp}>
                    {tr('Hledám záznamy…', 'Searching records…')}</p>}
                  <select
                    required
                    value={targetResourceId}
                    onChange={(e) => setTargetResourceId(e.target.value)}
                    className="select-field"
                    style={{ width: '100%' }}
                    disabled={!relationshipTargets.length}
                  >
                    <option value="">{targetQuery.trim().length < 2
                      ? tr('Nejprve zadejte alespoň dva znaky', 'Enter at least two characters')
                      : tr('Vyberte odpovídající záznam', 'Select a matching record')}</option>
                    {relationshipTargets.map((target) => (
                      <option key={target.id} value={target.id}>{target.label}</option>
                    ))}
                  </select>
                  {!searchingTargets && targetQuery.trim().length >= 2 && relationshipTargets.length === 0
                    && !relationshipError && <p className={styles.relationSearchHelp}>
                      {tr('Žádné dostupné záznamy. Zkuste jiný výraz.', 'No accessible records found. Try another search.')}</p>}
                </div>
                {relationshipError && (
                  <div role="alert" style={{ marginBottom: '14px', color: 'var(--color-danger)', fontSize: '12px' }}>
                    {relationshipError}
                  </div>
                )}

                <div style={{ marginBottom: '18px' }}>
                  <label style={{ display: 'block', fontSize: '11px', fontWeight: 600, color: 'var(--color-text-dim)', marginBottom: '6px' }}>
                    {tr('Typ vazby', 'Relationship type')}
                  </label>
                  <select
                    value={relType}
                    onChange={(e) => setRelType(e.target.value)}
                    className="select-field"
                    style={{ width: '100%' }}
                  >
                    {(['RELATED_TO', 'EMPLOYED_BY', 'OWNS', 'LOCATED_AT', 'COMMUNICATED_WITH', 'ASSOCIATED_WITH'] as const).map((code) => (
                      <option key={code} value={code}>
                        {relationshipTypeLabel(locale, code)}
                      </option>
                    ))}
                  </select>
                </div>

                <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px' }}>
                  <button
                    type="button"
                    onClick={() => setShowRelModal(false)}
                    className="btn btn-secondary"
                    disabled={addingRel}
                  >
                    {tr('Zrušit', 'Cancel')}
                  </button>
                  <button type="submit" className="btn btn-primary" disabled={addingRel || !targetResourceId || targetResourceId === id}>
                    {addingRel ? tr('Propojuji…','Connecting…') : tr('Vytvořit vazbu','Connect link')}
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}
        {editOpen && canEdit && (
          <div className="modal-backdrop" role="presentation">
            <div className="modal-dialog" role="dialog" aria-modal="true" aria-labelledby="registry-edit-title" style={{ maxWidth: 640 }}>
              <div className="modal-header"><h2 id="registry-edit-title">{tr('Upravit záznam', 'Edit record')}</h2><button className="btn btn-ghost" onClick={() => setEditOpen(false)}><X size={16} /></button></div>
              <form onSubmit={handleSave} style={{ display: 'grid', gap: 12 }}>
                {saveError && <div role="alert" style={{ color: 'var(--color-danger)', fontSize: 12 }}>{saveError}</div>}
                {(editFields[entityType] || []).map(([key, label]) => (
                  <label key={key} style={{ display: 'grid', gap: 4, fontSize: 12 }}>
                    {label}
                    {entityType === 'licences' && key === 'category' ? (
                      <select className="input-field" value={editData[key] || ''} onChange={event=>setEditData({...editData,[key]:event.target.value})}>
                        {['DRIVING','FIREARMS','PROFESSIONAL','BUSINESS','SECURITY','OTHER'].map(value=><option key={value} value={value}>{licenceDict.categories[value] ?? value}</option>)}
                      </select>
                    ) : (
                      <input type={entityType==='licences' && ['validFrom','validUntil'].includes(key)?'date':'text'} className="input-field" value={editData[key] || ''} onChange={(event) => setEditData({ ...editData, [key]: event.target.value })} />
                    )}
                  </label>
                ))}
                {entityType === 'persons' && (['emails', 'phones'] as const).map((kind) => (
                  <fieldset key={kind} style={{ border: '1px solid var(--color-border-subtle)', padding: 10 }}>
                    <legend style={{ fontSize: 12, fontWeight: 600 }}>{kind === 'emails' ? tr('E-mailové adresy','Email addresses') : tr('Telefonní čísla','Phone numbers')}</legend>
                    {(Array.isArray(editData[kind]) ? editData[kind] : []).map((contact: any, index: number) => (
                      <div key={`${kind}-${index}`} className={styles.contactRow}>
                        <input className="input-field" value={contact.value || ''} placeholder={kind === 'emails' ? 'name@example.test' : '+420 …'} onChange={(event) => updateContact(kind, index, 'value', event.target.value)} />
                        <input className="input-field" value={contact.label || ''} placeholder={tr('Popisek', 'Label')} onChange={(event) => updateContact(kind, index, 'label', event.target.value)} />
                        <label style={{ fontSize: 11, whiteSpace: 'nowrap' }}><input type="checkbox" checked={contact.primary === true} onChange={(event) => updateContact(kind, index, 'primary', event.target.checked)} /> {tr('Hlavní', 'Primary')}</label>
                        <button className="btn btn-ghost" type="button" onClick={() => removeContact(kind, index)} aria-label={`Remove ${kind.slice(0, -1)}`}><X size={14} /></button>
                      </div>
                    ))}
                    <button className="btn btn-secondary" type="button" onClick={() => addContact(kind)}>+ {kind === 'emails' ? tr('Přidat e-mail','Add email') : tr('Přidat telefon','Add phone')}</button>
                  </fieldset>
                ))}
                <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
                  <button type="button" className="btn btn-secondary" onClick={() => setEditOpen(false)}>{tr('Zrušit', 'Cancel')}</button>
                  <button type="submit" className="btn btn-primary" disabled={saving}>{saving ? tr('Ukládám…', 'Saving…') : tr('Uložit změny', 'Save changes')}</button>
                </div>
              </form>
            </div>
          </div>
        )}

        {confirmAction && (
          <div className="dialog-overlay" role="presentation">
            <div
              className="dialog-surface"
              role="dialog"
              aria-modal="true"
              aria-labelledby="registry-confirm-title"
              style={{ maxWidth: 420, padding: 20, background: 'var(--color-bg-surface)', border: '1px solid var(--color-border-strong)', borderRadius: 'var(--radius-md)' }}
            >
              <h3 id="registry-confirm-title" style={{ margin: '0 0 8px', fontSize: 15, color: 'var(--color-text-main)' }}>
                {confirmAction.kind === 'media'
                  ? tr('Odstranit obrázek záznamu?', 'Remove record image?')
                  : tr('Odstranit vazbu?', 'Remove relationship?')}
              </h3>
              <p style={{ margin: '0 0 16px', fontSize: 13, color: 'var(--color-text-dim)' }}>
                {confirmAction.kind === 'media'
                  ? tr('Opravdu chcete odstranit nahraný obrázek tohoto záznamu?', 'Are you sure you want to remove the uploaded image from this record?')
                  : tr('Opravdu chcete zrušit vybranou vazbu mezi záznamy?', 'Are you sure you want to remove this relationship link?')}
              </p>
              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
                <button type="button" className="btn btn-secondary" onClick={() => setConfirmAction(null)} disabled={mediaBusy}>
                  {tr('Zrušit', 'Cancel')}
                </button>
                <button
                  type="button"
                  className="btn btn-danger"
                  disabled={mediaBusy}
                  onClick={() => {
                    if (confirmAction.kind === 'media') void executeMediaRemove();
                    else void executeRemoveRelationship(confirmAction.relationshipId);
                  }}
                >
                  {tr('Potvrdit odstranění', 'Confirm removal')}
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </AppShell>
  );
}
