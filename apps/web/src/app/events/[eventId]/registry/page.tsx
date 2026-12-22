'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams, useRouter, useSearchParams } from 'next/navigation';
import { AppShell } from '@/components/layout/AppShell';
import workStyles from '@/components/common/OperationalWorkspace.module.css';
import styles from './RegistryWorkspace.module.css';
import { ResourcePicker } from '@/components/common/ResourcePicker';
import { useDialogAccessibility } from '@/hooks/useDialogAccessibility';
import { DataTable, Column } from '@/components/common/DataTable';
import { FilterBar } from '@/components/common/FilterBar';
import { RecordInspector } from '@/components/common/RecordInspector';
import { RecordIdentifier } from '@/components/common/Badges';
import { LoadingState, EmptyState, ErrorState } from '@/components/common/StateViews';
import { apiClient } from '@/lib/api-client';
import { getLicenceDictionary } from '@/components/registry/licence-i18n';
import { getRegistryCopy } from '@/lib/investigation-copy';
import { getQueueInspectorCopy } from '@/lib/queue-inspector-copy';
import { DEFAULT_REGISTRY_PAGE_LIMIT, MAX_REGISTRY_PAGE_OFFSET, type RegistryListQueryInput, type RegistryProvenance } from '@cyris/contracts';
import { parseRegistryOffset, rememberRegistryList } from '@/lib/registry-list-return';
import { useAuth } from '@/contexts/AuthContext';
import { useListScrollMemory } from '@/hooks/useListScrollMemory';
import { usePreferences } from '@/contexts/PreferencesContext';
import {
  Database,
  Users,
  Building2,
  Car,
  Cpu,
  MapPin,
  Plus,
  RefreshCw,
  X,
  ArrowRight,
  Share2,
  Eye,
} from 'lucide-react';

type RegistryTab = 'persons' | 'organisations' | 'vehicles' | 'devices' | 'locations' | 'weapons' | 'licences';
const REGISTRY_TABS: readonly RegistryTab[] = ['persons', 'organisations', 'vehicles', 'devices', 'locations', 'weapons', 'licences'] as const;
const REGISTRY_PAGE_SIZE = DEFAULT_REGISTRY_PAGE_LIMIT;

const REGISTRY_FORM_LABELS = {
  cs: {
    firstName: 'Jméno *',
    lastName: 'Příjmení *',
    middleName: 'Prostřední jméno',
    alias: 'Alias',
    primaryEmail: 'Hlavní e-mail',
    primaryPhone: 'Hlavní telefon',
    nationality: 'Státní příslušnost',
    dateOfBirth: 'Datum narození',
    notes: 'Poznámky / kontext',
    orgName: 'Název organizace *',
    shortName: 'Zkrácený název',
    email: 'E-mail',
    phone: 'Telefon',
    website: 'Webová stránka',
    regNumber: 'IČO / registrační číslo',
    legalName: 'Právní název',
    legalShortCol: 'Právní / zkr. název',
    licensePlate: 'Registrační značka (SPZ) *',
    color: 'Barva',
    make: 'Značka *',
    model: 'Model *',
    vin: 'VIN',
    deviceType: 'Typ zařízení *',
    serialNumber: 'Sériové číslo',
    makeModel: 'Výrobce a model',
    ipMac: 'IP / MAC adresa',
    locationName: 'Název místa *',
    address: 'Adresa',
    city: 'Město',
    latitude: 'Zeměpisná šířka',
    longitude: 'Zeměpisná délka',
    weaponCategory: 'Kategorie / typ *',
    manufacturer: 'Výrobce',
    weaponModel: 'Model',
    calibre: 'Ráže / popis',
    cancel: 'Zrušit',
    submitting: 'Ukládám…',
    submit: 'Vytvořit záznam',
    licencePrincipalError: 'Vyberte držitele a odlišného vydavatele z výsledků vyhledávání.',
  },
  en: {
    firstName: 'First Name *',
    lastName: 'Last Name *',
    middleName: 'Middle Name',
    alias: 'Alias',
    primaryEmail: 'Primary email',
    primaryPhone: 'Primary phone',
    nationality: 'Nationality',
    dateOfBirth: 'Date of Birth',
    notes: 'Notes / Description',
    orgName: 'Organisation Name *',
    shortName: 'Short name',
    email: 'Email',
    phone: 'Phone',
    website: 'Website',
    regNumber: 'Reg. / Company ID',
    legalName: 'Legal Name',
    legalShortCol: 'Legal / short name',
    licensePlate: 'License Plate *',
    color: 'Color',
    make: 'Make *',
    model: 'Model *',
    vin: 'VIN',
    deviceType: 'Device Type *',
    serialNumber: 'Serial Number',
    makeModel: 'Make & Model',
    ipMac: 'IP / MAC Address',
    locationName: 'Location Name *',
    address: 'Address',
    city: 'City',
    latitude: 'Latitude',
    longitude: 'Longitude',
    weaponCategory: 'Category / Type *',
    manufacturer: 'Manufacturer',
    weaponModel: 'Model',
    calibre: 'Calibre / descriptor',
    cancel: 'Cancel',
    submitting: 'Saving…',
    submit: 'Register Record',
    licencePrincipalError: 'Choose a holder and a different issuing authority from the search results.',
  },
  de: {
    firstName: 'Vorname *',
    lastName: 'Nachname *',
    middleName: 'Zweiter Vorname',
    alias: 'Alias',
    primaryEmail: 'Primäre E-Mail',
    primaryPhone: 'Primäre Telefonnr.',
    nationality: 'Staatsangehörigkeit',
    dateOfBirth: 'Geburtsdatum',
    notes: 'Hinweise / Beschreibung',
    orgName: 'Organisationsname *',
    shortName: 'Kurzname',
    email: 'E-Mail',
    phone: 'Telefon',
    website: 'Website',
    regNumber: 'Registernummer',
    legalName: 'Rechtsname',
    legalShortCol: 'Rechts- / Kurzname',
    licensePlate: 'Kennzeichen *',
    color: 'Farbe',
    make: 'Hersteller *',
    model: 'Modell *',
    vin: 'FIN / VIN',
    deviceType: 'Gerätetyp *',
    serialNumber: 'Seriennummer',
    makeModel: 'Hersteller & Modell',
    ipMac: 'IP- / MAC-Adresse',
    locationName: 'Ortsbezeichnung *',
    address: 'Anschrift',
    city: 'Ort',
    latitude: 'Breitengrad',
    longitude: 'Längengrad',
    weaponCategory: 'Kategorie / Typ *',
    manufacturer: 'Hersteller',
    weaponModel: 'Modell',
    calibre: 'Kaliber / Beschreibung',
    cancel: 'Abbrechen',
    submitting: 'Wird gespeichert…',
    submit: 'Eintrag anlegen',
    licencePrincipalError: 'Wählen Sie einen Inhaber und eine andere ausstellende Stelle.',
  },
  pl: {
    firstName: 'Imię *',
    lastName: 'Nazwisko *',
    middleName: 'Drugie imię',
    alias: 'Alias',
    primaryEmail: 'Główny e-mail',
    primaryPhone: 'Główny telefon',
    nationality: 'Obywatelstwo',
    dateOfBirth: 'Data urodzenia',
    notes: 'Uwagi / opis',
    orgName: 'Nazwa organizacji *',
    shortName: 'Nazwa skrócona',
    email: 'E-mail',
    phone: 'Telefon',
    website: 'Strona internetowa',
    regNumber: 'Numer rejestrowy',
    legalName: 'Pełna nazwa prawna',
    legalShortCol: 'Nazwa prawna / skr.',
    licensePlate: 'Numer rejestracyjny *',
    color: 'Kolor',
    make: 'Marka *',
    model: 'Model *',
    vin: 'VIN',
    deviceType: 'Typ urządzenia *',
    serialNumber: 'Numer seryjny',
    makeModel: 'Producent i model',
    ipMac: 'Adres IP / MAC',
    locationName: 'Nazwa lokalizacji *',
    address: 'Adres',
    city: 'Miasto',
    latitude: 'Szerokość geograficzna',
    longitude: 'Długość geograficzna',
    weaponCategory: 'Kategoria / typ *',
    manufacturer: 'Producent',
    weaponModel: 'Model',
    calibre: 'Kaliber / opis',
    cancel: 'Anuluj',
    submitting: 'Zapisywanie…',
    submit: 'Dodaj rekord',
    licencePrincipalError: 'Wybierz posiadacza i inny organ wydający z wyników wyszukiwania.',
  },
} as const;

export default function RegistryPage() {
  const params = useParams();
  const router = useRouter();
  const searchParams = useSearchParams();
  const eventId = params.eventId as string;
  const { hasPermission, viewAs,currentUser } = useAuth();
  const { formatDate, t, locale } = usePreferences();
  const cs=locale==='cs';
  const lang = locale === 'cs' || locale === 'de' || locale === 'pl' ? locale : 'en';
  const fl = REGISTRY_FORM_LABELS[lang];
  const licenceDict=getLicenceDictionary(locale);
  const regCopy = getRegistryCopy(locale);
  const qCopy = getQueueInspectorCopy(locale);
  const tabLabel = (tab: RegistryTab): string => (tab === 'licences' ? licenceDict.tabLabel : regCopy.tabs[tab]);
  const tr=(cz:string,en:string)=>cs?cz:en;

  const initialTabParam = searchParams.get('tab');
  const initialTab: RegistryTab =
    initialTabParam && (REGISTRY_TABS as readonly string[]).includes(initialTabParam)
      ? (initialTabParam as RegistryTab)
      : 'persons';
  const initialSearch = searchParams.get('q') || '';
  const initialProvenance = searchParams.get('provenance') || '';
  const initialCategory = searchParams.get('category') || '';
  const initialStatus = searchParams.get('status') || '';

  const [activeTab, setActiveTab] = useState<RegistryTab>(initialTab);
  const [dataList, setDataList] = useState<any[]>([]);
  const [totalCount, setTotalCount] = useState(0);
  const [offset, setOffset] = useState(() => parseRegistryOffset(searchParams.get('offset')));
  const [hasMore, setHasMore] = useState(false);
  const [nextOffset, setNextOffset] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Filters (applied server-side so search covers all authorized records across pages)
  const [search, setSearch] = useState(initialSearch);
  const [debouncedSearch, setDebouncedSearch] = useState(initialSearch.trim());
  const [provenanceFilter, setProvenanceFilter] = useState(initialProvenance);
  const [categoryFilter, setCategoryFilter] = useState(initialCategory);
  const [statusFilter, setStatusFilter] = useState(initialStatus);
  const [selectedId, setSelectedId] = useState<string | null>(() => searchParams.get('selected'));

  useEffect(() => {
    const next = new URLSearchParams(searchParams.toString());
    if (activeTab !== 'persons') next.set('tab', activeTab);
    else next.delete('tab');
    if (debouncedSearch) next.set('q', debouncedSearch);
    else next.delete('q');
    if (provenanceFilter) next.set('provenance', provenanceFilter);
    else next.delete('provenance');
    if (activeTab === 'licences' && categoryFilter) next.set('category', categoryFilter);
    else next.delete('category');
    if (activeTab === 'licences' && statusFilter) next.set('status', statusFilter);
    else next.delete('status');
    if (offset > 0) next.set('offset', String(offset));
    else next.delete('offset');
    const nextQuery = next.toString();
    if (nextQuery !== searchParams.toString()) {
      router.replace(nextQuery ? `/events/${eventId}/registry?${nextQuery}` : `/events/${eventId}/registry`, { scroll: false });
    }
  }, [activeTab, debouncedSearch, provenanceFilter, categoryFilter, statusFilter, offset, eventId, router, searchParams]);

  // Creation Modal
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  useDialogAccessibility(showCreateModal, () => { if (!submitting) setShowCreateModal(false); });
  const [formError, setFormError] = useState<string | null>(null);

  // Dynamic form state
  const [formData, setFormData] = useState<Record<string, any>>({});

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedSearch(search.trim());
    }, 220);
    return () => window.clearTimeout(timer);
  }, [search]);

  const canManage = !viewAs && hasPermission('registry.create', eventId) && (activeTab !== 'licences' || hasPermission('registry.relationship.manage', eventId));
  const requestId = React.useRef(0);
  const abortRef = React.useRef<AbortController | null>(null);
  const [loadedScope,setLoadedScope] = useState('');
  const tabScope = JSON.stringify([eventId,activeTab,currentUser?.user.id,viewAs?.id,hasPermission('registry.read',eventId),canManage]);
  const priorTabScope = React.useRef<string | null>(null);
  const queryScope = JSON.stringify([
    tabScope,
    offset,
    debouncedSearch,
    provenanceFilter,
    activeTab === 'licences' ? categoryFilter : '',
    activeTab === 'licences' ? statusFilter : '',
  ]);
  const currentScope = React.useRef(queryScope);
  currentScope.current = queryScope;

  const fetchData = async (overrideOffset?: number) => {
    const effectiveOffset = overrideOffset ?? offset;
    const effectiveScope = JSON.stringify([
      tabScope,
      effectiveOffset,
      debouncedSearch,
      provenanceFilter,
      activeTab === 'licences' ? categoryFilter : '',
      activeTab === 'licences' ? statusFilter : '',
    ]);
    if (overrideOffset === undefined && effectiveScope !== currentScope.current) return;
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    const request = ++requestId.current;
    setLoading(true);
    setError(null);
    const listQuery: RegistryListQueryInput = {
      limit: REGISTRY_PAGE_SIZE,
      offset: effectiveOffset,
      q: debouncedSearch || undefined,
      provenance: (provenanceFilter || undefined) as RegistryProvenance | undefined,
      category: activeTab === 'licences' ? categoryFilter || undefined : undefined,
      status: activeTab === 'licences' ? statusFilter || undefined : undefined,
    };
    try {
      let res;
      if (activeTab === 'persons') res = await apiClient.getPersons(eventId, listQuery, controller.signal);
      else if (activeTab === 'organisations') res = await apiClient.getOrganisations(eventId, listQuery, controller.signal);
      else if (activeTab === 'vehicles') res = await apiClient.getVehicles(eventId, listQuery, controller.signal);
      else if (activeTab === 'devices') res = await apiClient.getDevices(eventId, listQuery, controller.signal);
      else if (activeTab === 'locations') res = await apiClient.getLocations(eventId, listQuery, controller.signal);
      else if (activeTab === 'weapons') res = await apiClient.getWeapons(eventId, listQuery, controller.signal);
      else if (activeTab === 'licences') res = await apiClient.getLicences(eventId, listQuery, controller.signal);

      if (controller.signal.aborted || request !== requestId.current || effectiveScope !== currentScope.current) return;
      if (res?.ok && res.data) {
        const lastOffset = Math.min(MAX_REGISTRY_PAGE_OFFSET, Math.max(0, Math.ceil(res.data.total / REGISTRY_PAGE_SIZE) - 1) * REGISTRY_PAGE_SIZE);
        if (effectiveOffset > lastOffset && res.data.items.length === 0) {
          setOffset(lastOffset);
          return;
        }
        setDataList(res.data.items);
        setTotalCount(res.data.total);
        setHasMore(res.data.hasMore);
        setNextOffset(res.data.nextOffset);
        setLoadedScope(effectiveScope);
      } else {
        setError(res?.error || `Failed to load ${activeTab}`);
      }
    } catch (err: any) {
      if (!controller.signal.aborted && request === requestId.current && effectiveScope === currentScope.current) {
        setError(err.message || 'Network error');
      }
    } finally {
      if (!controller.signal.aborted && request === requestId.current && effectiveScope === currentScope.current) {
        setLoading(false);
      }
    }
  };

  useEffect(() => {
    setShowCreateModal(false);
    setFormData({});
    setSubmitting(false);
    setFormError(null);
    if (priorTabScope.current !== null && priorTabScope.current !== tabScope) setOffset(0);
    if (currentUser || priorTabScope.current !== null) priorTabScope.current = tabScope;
  }, [tabScope]);

  useEffect(() => {
    if (eventId) {
      void fetchData();
    }
    return () => {
      ++requestId.current;
      abortRef.current?.abort();
    };
  }, [queryScope]);

  const visibleData = loadedScope === queryScope ? dataList : [];
  const { rememberScroll } = useListScrollMemory({
    userId: currentUser?.user.id,
    viewAsId: viewAs?.id,
    eventId,
    listKey: 'registry',
    query: queryScope,
    ready: !loading && !error && loadedScope === queryScope,
  });
  const hasActiveFilters = Boolean(
    debouncedSearch || provenanceFilter || (activeTab === 'licences' && (categoryFilter || statusFilter))
  );
  const currentPage = Math.floor(offset / REGISTRY_PAGE_SIZE) + 1;
  const totalPages = Math.max(1, Math.ceil(totalCount / REGISTRY_PAGE_SIZE));
  const rangeStart = totalCount === 0 ? 0 : offset + 1;
  const rangeEnd = Math.min(offset + visibleData.length, totalCount);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if(!canManage||submitting||queryScope!==currentScope.current)return;
    if(activeTab==='licences'&&(!formData.holderId||!formData.issuerId||formData.holderId===formData.issuerId)){setFormError(fl.licencePrincipalError);return;}
    setSubmitting(true);
    setFormError(null);
    try {
      let res;
      if (activeTab === 'persons') {
        const givenName = formData.firstName?.trim() || undefined;
        const familyName = formData.lastName?.trim() || undefined;
        res = await apiClient.createPerson(eventId, {
          displayName: [givenName, familyName].filter(Boolean).join(' '),
          givenName,
          middleName: formData.middleName?.trim() || undefined,
          familyName,
          dateOfBirth: formData.dateOfBirth || undefined,
          nationality: formData.nationality?.trim() || undefined,
          description: formData.notes?.trim() || undefined,
          aliases: formData.alias ? [formData.alias.trim()] : [],
          emails: formData.email ? [{ value: formData.email.trim(), label: 'Primary', primary: true }] : [],
          phones: formData.phone ? [{ value: formData.phone.trim(), label: 'Primary', primary: true }] : [],
        });
      } else if (activeTab === 'organisations') {
        res = await apiClient.createOrganisation(eventId, {
          name: formData.name?.trim(),
          shortName: formData.shortName?.trim() || undefined,
          legalName: formData.legalName?.trim() || undefined,
          email: formData.email?.trim() || undefined,
          phone: formData.phone?.trim() || undefined,
          website: formData.website?.trim() || undefined,
          registrationNumber: formData.registrationNumber?.trim() || undefined,
          description: formData.notes?.trim() || undefined,
        });
      } else if (activeTab === 'vehicles') {
        res = await apiClient.createVehicle(eventId, {
          label: [formData.make, formData.model].filter(Boolean).join(' ').trim() || formData.licensePlate?.trim(),
          make: formData.make?.trim(),
          model: formData.model?.trim(),
          registrationPlate: formData.licensePlate?.trim(),
          vin: formData.vin?.trim() || undefined,
          colour: formData.color?.trim() || undefined,
          variant: formData.variant?.trim() || undefined,
          modelYear: formData.modelYear?.trim() || undefined,
        });
      } else if (activeTab === 'devices') {
        res = await apiClient.createDevice(eventId, {
          label: [formData.make, formData.model].filter(Boolean).join(' ').trim() || formData.deviceType || 'Device',
          deviceType: formData.deviceType || 'LAPTOP',
          manufacturer: formData.make?.trim() || undefined,
          model: formData.model?.trim() || undefined,
          serialNumber: formData.serialNumber?.trim() || undefined,
          macAddress: formData.macAddress?.trim() || undefined,
          ipAddress: formData.ipAddress?.trim() || undefined,
          assetTag: formData.assetTag?.trim() || undefined,
          hostname: formData.hostname?.trim() || undefined,
          operatingSystem: formData.operatingSystem?.trim() || undefined,
        });
      } else if (activeTab === 'locations') {
        res = await apiClient.createLocation(eventId, {
          name: formData.name?.trim(),
          addressText: formData.address?.trim() || undefined,
          city: formData.city?.trim() || undefined,
          postalCode: formData.postalCode?.trim() || undefined,
          latitude: formData.latitude ? Number(formData.latitude) : undefined,
          longitude: formData.longitude ? Number(formData.longitude) : undefined,
        });
      } else if (activeTab === 'licences') {
        res = await apiClient.createLicence(eventId,{
          title:formData.title?.trim(),category:formData.category || 'OTHER',
          holderId:formData.holderId,issuerId:formData.issuerId,
          licenceNumber:formData.licenceNumber?.trim() || undefined,
          validFrom:formData.validFrom,validUntil:formData.validUntil || null,
          status:formData.status || 'ISSUED',description:formData.notes?.trim() || undefined,
        });
      } else if (activeTab === 'weapons') {
        res = await apiClient.createWeapon(eventId, {
          category: formData.category?.trim(),
          manufacturer: formData.manufacturer?.trim() || undefined,
          model: formData.model?.trim() || undefined,
          serialNumber: formData.serialNumber?.trim() || undefined,
          calibre: formData.calibre?.trim() || undefined,
          description: formData.notes?.trim() || undefined,
        });
      }

      if(queryScope!==currentScope.current)return;
      if (res?.ok) {
        setShowCreateModal(false);
        setFormData({});
        if (offset !== 0) {
          setOffset(0);
        } else {
          void fetchData(0);
        }
      } else {
        setFormError(res?.error || 'Registration failed');
      }
    } catch (err: any) {
      if(queryScope===currentScope.current)setFormError(err.message || 'Error occurred');
    } finally {
      if(queryScope===currentScope.current)setSubmitting(false);
    }
  };

  const getColumns = (): Column<any>[] => {
    const c = regCopy.cols;
    if (activeTab === 'persons') {
      return [
        {
          header: c.identifier,
          accessor: (item) => <RecordIdentifier id={item.identifier || item.id} prefix={item.identifier ? '' : 'PER'} />,
          width: '120px',
        },
        {
          header: c.fullName,
          accessor: (item) => (
            <span style={{ fontWeight: 600, color: 'var(--color-text-main)' }}>
              {item.displayName}
            </span>
          ),
          sortKey: 'lastName',
        },
        {
          header: c.contactEmail,
          accessor: (item) => <span style={{ fontFamily: 'var(--font-mono)', fontSize: '12px' }}>{item.emails?.[0]?.value || '—'}</span>,
          width: '180px',
        },
        {
          header: c.dateOfBirth,
          accessor: (item) => (
            <span style={{ fontSize: '12px', color: 'var(--color-text-dim)' }}>
              {item.dateOfBirth ? formatDate(item.dateOfBirth) : '—'}
            </span>
          ),
          width: '120px',
        },
        {
          header: c.aliasesNotes,
          accessor: (item) => (
            <span style={{ fontSize: '12px', color: 'var(--color-text-dim)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', maxWidth: '300px' }}>
              {item.aliases?.join(', ') || '—'}
            </span>
          ),
        },
      ];
    }

    if (activeTab === 'organisations') {
      return [
        {
          header: c.identifier,
          accessor: (item) => <RecordIdentifier id={item.identifier || item.id} prefix={item.identifier ? '' : 'ORG'} />,
          width: '120px',
        },
        {
          header: c.orgName,
          accessor: (item) => <span style={{ fontWeight: 600, color: 'var(--color-text-main)' }}>{item.name}</span>,
          sortKey: 'name',
        },
        {
          header: c.regNumber,
          accessor: (item) => <span style={{ fontFamily: 'var(--font-mono)', fontSize: '12px' }}>{item.registrationNumber || '—'}</span>,
          width: '160px',
        },
        {
          header: fl.legalShortCol,
          accessor: (item) => <span style={{ fontSize: '12px', color: 'var(--color-text-dim)' }}>{item.legalName || item.shortName || '—'}</span>,
          width: '160px',
        },
        {
          header: c.notes,
          accessor: (item) => <span style={{ fontSize: '12px', color: 'var(--color-text-dim)' }}>{item.description || '—'}</span>,
        },
      ];
    }

    if (activeTab === 'licences') {
      return [
        {header:licenceDict.tableColIdentifier,accessor:item=><RecordIdentifier id={item.identifier || item.id} />,width:'130px'},
        {header:licenceDict.tableColTitle,accessor:item=><span style={{fontWeight:600}}>{item.title}</span>},
        {header:licenceDict.tableColCategory,accessor:item=>licenceDict.categories[item.category] ?? item.category},
        {header:licenceDict.tableColNumber,accessor:item=><span style={{fontFamily:'var(--font-mono)',fontSize:'12px'}}>{item.licenceNumber || '—'}</span>},
        {header:licenceDict.tableColValidFrom,accessor:item=><span style={{fontFamily:'var(--font-mono)',fontSize:'12px'}}>{item.validFrom}</span>},
        {header:licenceDict.tableColValidUntil,accessor:item=><span style={{fontFamily:'var(--font-mono)',fontSize:'12px'}}>{item.validUntil || '—'}</span>},
        {
          header: licenceDict.tableColEffective,
          accessor: (item) => (
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
              <span className="badge badge-neutral" title={item.asOfDate || ''}>
                {item.effectiveStatus ? (licenceDict.effectiveStatuses[item.effectiveStatus] ?? item.effectiveStatus) : '—'}
              </span>
              {item.expiringSoon && (
                <span className="badge badge-warning">{licenceDict.expiringSoonBadge}</span>
              )}
            </span>
          ),
        },
        {header:licenceDict.tableColStatus,accessor:item=>licenceDict.statuses[item.status] ?? item.status},
      ];
    }
    if (activeTab === 'weapons') {
      return [
        { header: c.identifier, accessor: (item) => <RecordIdentifier value={item.identifier} id={item.id} prefix={item.identifier ? '' : 'WPN'} />, width: '130px' },
        { header: c.category, accessor: (item) => <span style={{ fontWeight: 600 }}>{item.category}</span> },
        { header: c.makeModel, accessor: (item) => <span>{[item.manufacturer, item.model].filter(Boolean).join(' ') || '—'}</span> },
        { header: c.serial, accessor: (item) => <span>{item.serialNumber || '—'}</span> },
        { header: c.status, accessor: (item) => <span>{item.status}</span> },
      ];
    }

    if (activeTab === 'vehicles') {
      return [
        {
          header: c.identifier,
          accessor: (item) => <RecordIdentifier id={item.identifier || item.id} prefix={item.identifier ? '' : 'VEH'} />,
          width: '120px',
        },
        {
          header: c.licensePlate,
          accessor: (item) => (
            <span
              style={{
                fontFamily: 'var(--font-mono)',
                fontWeight: 700,
                fontSize: '13px',
                padding: '2px 6px',
                background: 'var(--color-bg-subtle)',
                border: '1px solid var(--color-border-subtle)',
                borderRadius: '3px',
                color: 'var(--color-text-main)',
              }}
            >
              {item.registrationPlate || '—'}
            </span>
          ),
          sortKey: 'registrationPlate',
          width: '160px',
        },
        {
          header: c.makeModel,
          accessor: (item) => (
            <span style={{ fontWeight: 600, color: 'var(--color-text-main)' }}>
              {item.make} {item.model}
            </span>
          ),
        },
        {
          header: c.color,
          accessor: (item) => <span style={{ fontSize: '12px', color: 'var(--color-text-dim)' }}>{item.colour || '—'}</span>,
          width: '110px',
        },
        {
          header: c.vin,
          accessor: (item) => <span style={{ fontFamily: 'var(--font-mono)', fontSize: '11px', color: 'var(--color-text-dim)' }}>{item.vin || '—'}</span>,
          width: '180px',
        },
      ];
    }

    if (activeTab === 'devices') {
      return [
        {
          header: c.identifier,
          accessor: (item) => <RecordIdentifier id={item.identifier || item.id} prefix={item.identifier ? '' : 'DEV'} />,
          width: '120px',
        },
        {
          header: c.deviceType,
          accessor: (item) => <span className="badge badge-neutral">{item.deviceType || 'DEVICE'}</span>,
          width: '130px',
        },
        {
          header: c.hardwareSpecs,
          accessor: (item) => (
            <span style={{ fontWeight: 600, color: 'var(--color-text-main)' }}>
              {item.manufacturer || ''} {item.model || ''}
            </span>
          ),
        },
        {
          header: c.serialNumber,
          accessor: (item) => <span style={{ fontFamily: 'var(--font-mono)', fontSize: '11px' }}>{item.serialNumber || '—'}</span>,
          width: '160px',
        },
        {
          header: c.ipMac,
          accessor: (item) => (
            <span style={{ fontFamily: 'var(--font-mono)', fontSize: '11px', color: 'var(--color-text-dim)' }}>
              {item.ipAddress || item.macAddress || '—'}
            </span>
          ),
          width: '160px',
        },
      ];
    }

    // Locations
    return [
      {
        header: c.identifier,
        accessor: (item) => <RecordIdentifier id={item.identifier || item.id} prefix={item.identifier ? '' : 'LOC'} />,
        width: '120px',
      },
      {
        header: c.locationName,
        accessor: (item) => <span style={{ fontWeight: 600, color: 'var(--color-text-main)' }}>{item.name}</span>,
        sortKey: 'name',
      },
      {
        header: c.streetAddress,
        accessor: (item) => <span style={{ fontSize: '12px' }}>{item.addressText || '—'}</span>,
      },
      {
        header: c.city,
        accessor: (item) => <span style={{ fontSize: '12px', color: 'var(--color-text-dim)' }}>{item.city || '—'}</span>,
        width: '140px',
      },
      {
        header: c.coordinates,
        accessor: (item) => (
          <span style={{ fontFamily: 'var(--font-mono)', fontSize: '11px', color: 'var(--color-text-dim)' }}>
            {item.latitude && item.longitude ? `${item.latitude}, ${item.longitude}` : '—'}
          </span>
        ),
        width: '150px',
      },
    ];
  };

  const activeTabLabel = tabLabel(activeTab);

  return (
    <AppShell
      breadcrumbs={[
        { label: regCopy.breadcrumbSection },
        { label: regCopy.breadcrumbPage },
      ]}
    >
      <div className={styles.page}>
        <header className={styles.header}>
          <div><h1>{t('page.registry.title')}</h1><p>{t('page.registry.subtitle')}</p></div>
          <div className={styles.actions}>
            <button
              type="button"
              onClick={() => router.push(`/events/${eventId}/relationships`)}
              className="btn btn-secondary"
              style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}
            >
              <Share2 size={14} />
              {regCopy.openGraph}
            </button>
            <button
              type="button"
              onClick={() => void fetchData()}
              className="btn btn-secondary"
              style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}
            >
              <RefreshCw size={14} className={loading ? 'spin' : ''} />
              {t('action.refresh')}
            </button>
            {canManage && (
              <button
                type="button"
                onClick={() => {
                  setFormData({});
                  setShowCreateModal(true);
                }}
                className="btn btn-primary"
                style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}
              >
                <Plus size={15} />
                {regCopy.newRecord}
              </button>
            )}
          </div>
        </header>

        <nav className={styles.tabs} aria-label={regCopy.categoriesAria}>
          {[
            { id: 'persons', icon: <Users size={14} /> },
            { id: 'organisations', icon: <Building2 size={14} /> },
            { id: 'vehicles', icon: <Car size={14} /> },
            { id: 'devices', icon: <Cpu size={14} /> },
            { id: 'locations', icon: <MapPin size={14} /> },
            { id: 'weapons', icon: <Database size={14} /> },
            { id: 'licences', icon: <Database size={14} /> },
          ].map((tab) => {
            const isActive = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => {
                  setActiveTab(tab.id as RegistryTab);
                  setSearch('');
                  setDebouncedSearch('');
                  setProvenanceFilter('');
                  setCategoryFilter('');
                  setStatusFilter('');
                  setOffset(0);
                  setSelectedId(null);
                }}
                className={styles.tab}
                aria-pressed={isActive}
                style={{
                  fontSize: '12px',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '6px',
                  borderRadius: 'var(--radius-sm)',
                }}
              >
                {tab.icon}
                {tabLabel(tab.id as RegistryTab)}
              </button>
            );
          })}
        </nav>

        {/* Filter Bar (including Source/Provenance filter) */}
        <FilterBar
          searchValue={search}
          onSearchChange={(val) => {
            setSearch(val);
            setOffset(0);
          }}
          searchPlaceholder={regCopy.searchPlaceholder}
          filters={[
            {
              key: 'provenance',
              label: regCopy.provenanceLabel,
              value: provenanceFilter,
              options: [
                { label: regCopy.provenanceAll, value: '' },
                { label: regCopy.provenanceManual, value: 'MANUAL' },
                { label: regCopy.provenanceInitial, value: 'SYNTHETIC' },
                { label: regCopy.provenanceImported, value: 'IMPORTED' },
                { label: regCopy.provenanceSystem, value: 'SYSTEM' },
              ],
              onChange: (val) => {
                setProvenanceFilter(val);
                setOffset(0);
              },
            },
            ...(activeTab === 'licences'
              ? [
                  {
                    key: 'category',
                    label: licenceDict.categoryLabel,
                    value: categoryFilter,
                    options: [
                      { label: licenceDict.allCategories, value: '' },
                      ...(['DRIVING', 'FIREARMS', 'PROFESSIONAL', 'BUSINESS', 'SECURITY', 'OTHER'] as const).map(
                        (cat) => ({ label: licenceDict.categories[cat] ?? cat, value: cat })
                      ),
                    ],
                    onChange: (val: string) => {
                      setCategoryFilter(val);
                      setOffset(0);
                    },
                  },
                  {
                    key: 'status',
                    label: licenceDict.storedStatusLabel,
                    value: statusFilter,
                    options: [
                      { label: licenceDict.allStatuses, value: '' },
                      ...(['ISSUED', 'SUSPENDED', 'REVOKED', 'ARCHIVED'] as const).map((st) => ({
                        label: licenceDict.statuses[st] ?? st,
                        value: st,
                      })),
                    ],
                    onChange: (val: string) => {
                      setStatusFilter(val);
                      setOffset(0);
                    },
                  },
                ]
              : []),
          ]}
          onReset={() => {
            setSearch('');
            setDebouncedSearch('');
            setProvenanceFilter('');
            setCategoryFilter('');
            setStatusFilter('');
            setOffset(0);
          }}
          totalResults={!loading && !error && loadedScope === queryScope ? totalCount : undefined}
        />

        {/* Content */}
        {loading || (!error && loadedScope !== queryScope) ? (
          <LoadingState message={regCopy.loading(activeTabLabel)} />
        ) : error ? (
          <ErrorState message={error} onRetry={() => void fetchData()} />
        ) : totalCount === 0 && !hasActiveFilters ? (
          <EmptyState
            title={regCopy.emptyTitle(activeTabLabel)}
            description={regCopy.emptyDesc(activeTabLabel)}
            actionLabel={canManage ? regCopy.emptyAction(activeTabLabel) : undefined}
            onAction={canManage ? () => setShowCreateModal(true) : undefined}
          />
        ) : (() => {
          const selectedRecord = visibleData.find((item) => item.id === selectedId) ?? null;
          const openRegistryRecord = (item: any) => {
            rememberScroll();
            rememberRegistryList({ eventId, entityType: activeTab, recordId: item.id, accountId: currentUser?.user.id, previewId: viewAs?.id },
              { q: debouncedSearch, provenance: provenanceFilter, offset });
            router.push(`/events/${eventId}/registry/${activeTab}/${item.id}?from=registry`);
          };
          const tableColumns: Column<any>[] = [
            ...getColumns(),
            {
              header: '',
              accessor: (item) => {
                const isSelected = selectedId === item.id;
                const label = item.displayName || item.name || item.title || item.registrationPlate || item.identifier || item.id;
                return (
                  <button
                    type="button"
                    className={`${workStyles.rowInspectBtn} ${isSelected ? workStyles.rowInspectBtnActive : ''}`}
                    aria-pressed={isSelected}
                    aria-label={`${qCopy.inspect}: ${label}`}
                    onClick={(e) => {
                      e.stopPropagation();
                      setSelectedId((prev) => (prev === item.id ? null : item.id));
                    }}
                  >
                    <Eye size={13} />
                    {qCopy.inspect}
                  </button>
                );
              },
              width: '105px',
            },
          ];
          const tableNode = (
            <div className={workStyles.splitPanel}>
              <DataTable
                columns={tableColumns}
                data={visibleData}
                keyExtractor={(item) => item.id}
                selectedRowId={selectedRecord?.id ?? null}
                onRowSelect={(item) => {
                  if (selectedId) setSelectedId(item.id);
                }}
                onRowClick={openRegistryRecord}
                emptyMessage={regCopy.emptyFiltered(activeTabLabel)}
              />
              {totalCount > 0 && (
                <nav className="data-table-pagination" aria-label={regCopy.paginationAria}>
                  <span role="status">
                    {regCopy.showingRange(rangeStart, rangeEnd, totalCount)}
                  </span>
                  <button
                    type="button"
                    className="btn btn-secondary"
                    disabled={offset === 0 || loading}
                    onClick={() => setOffset(Math.max(0, offset - REGISTRY_PAGE_SIZE))}
                  >
                    {regCopy.previous}
                  </button>
                  <span>
                    {currentPage} / {totalPages}
                  </span>
                  <button
                    type="button"
                    className="btn btn-secondary"
                    disabled={!hasMore || nextOffset === null || loading}
                    onClick={() => {
                      if (nextOffset !== null) setOffset(nextOffset);
                    }}
                  >
                    {regCopy.next}
                  </button>
                </nav>
              )}
            </div>
          );
          if (!selectedRecord) return tableNode;

          const c = regCopy.cols;
          const recordTitle =
            activeTab === 'persons' ? (selectedRecord.displayName || selectedRecord.identifier || qCopy.previewTitle)
            : activeTab === 'organisations' || activeTab === 'locations' ? (selectedRecord.name || selectedRecord.identifier || qCopy.previewTitle)
            : activeTab === 'vehicles' ? ([selectedRecord.make, selectedRecord.model].filter(Boolean).join(' ') || selectedRecord.registrationPlate || selectedRecord.identifier || qCopy.previewTitle)
            : activeTab === 'devices' ? ([selectedRecord.manufacturer, selectedRecord.model].filter(Boolean).join(' ') || selectedRecord.deviceType || selectedRecord.identifier || qCopy.previewTitle)
            : activeTab === 'weapons' ? ([selectedRecord.category, selectedRecord.manufacturer, selectedRecord.model].filter(Boolean).join(' ') || selectedRecord.identifier || qCopy.previewTitle)
            : (selectedRecord.title || selectedRecord.identifier || qCopy.previewTitle);

          const previewRows = [
            { label: qCopy.identifier, value: selectedRecord.identifier || selectedRecord.id, copyable: Boolean(selectedRecord.identifier) },
            ...(activeTab === 'persons' ? [
              { label: c.contactEmail, value: selectedRecord.emails?.[0]?.value || '—' },
              { label: c.dateOfBirth, value: selectedRecord.dateOfBirth ? formatDate(selectedRecord.dateOfBirth) : '—' },
              { label: c.aliasesNotes, value: selectedRecord.aliases?.join(', ') || '—' },
            ] : activeTab === 'organisations' ? [
              { label: c.regNumber, value: selectedRecord.registrationNumber || '—' },
              { label: fl.legalShortCol, value: selectedRecord.legalName || selectedRecord.shortName || '—' },
            ] : activeTab === 'vehicles' ? [
              { label: c.licensePlate, value: selectedRecord.registrationPlate || '—' },
              { label: c.color, value: selectedRecord.colour || '—' },
              { label: c.vin, value: selectedRecord.vin || '—' },
            ] : activeTab === 'devices' ? [
              { label: c.deviceType, value: selectedRecord.deviceType || 'DEVICE' },
              { label: c.serialNumber, value: selectedRecord.serialNumber || '—' },
              { label: c.ipMac, value: selectedRecord.ipAddress || selectedRecord.macAddress || '—' },
            ] : activeTab === 'locations' ? [
              { label: c.streetAddress, value: selectedRecord.addressText || '—' },
              { label: c.city, value: selectedRecord.city || '—' },
              { label: c.coordinates, value: selectedRecord.latitude && selectedRecord.longitude ? `${selectedRecord.latitude}, ${selectedRecord.longitude}` : '—' },
            ] : activeTab === 'weapons' ? [
              { label: c.category, value: selectedRecord.category || '—' },
              { label: c.serial, value: selectedRecord.serialNumber || '—' },
              { label: c.status, value: selectedRecord.status || '—' },
            ] : [
              { label: licenceDict.tableColCategory, value: licenceDict.categories[selectedRecord.category] ?? selectedRecord.category ?? '—' },
              { label: licenceDict.tableColNumber, value: selectedRecord.licenceNumber || '—' },
              { label: licenceDict.tableColValidFrom, value: selectedRecord.validFrom || '—' },
              { label: licenceDict.tableColValidUntil, value: selectedRecord.validUntil || '—' },
              { label: licenceDict.tableColEffective, value: selectedRecord.effectiveStatus ? (licenceDict.effectiveStatuses[selectedRecord.effectiveStatus] ?? selectedRecord.effectiveStatus) : '—' },
              { label: licenceDict.tableColStatus, value: licenceDict.statuses[selectedRecord.status] ?? selectedRecord.status ?? '—' },
            ]),
          ];

          return (
            <div className={workStyles.splitWorkspace}>
              <div className={workStyles.splitMain}>{tableNode}</div>
              <div className={workStyles.splitInspector}>
                <RecordInspector
                  title={recordTitle}
                  isOpen
                  onClose={() => setSelectedId(null)}
                  rows={previewRows}
                  actions={
                    <div className={workStyles.inspectorActions}>
                      <button type="button" className="btn btn-primary btn-sm" onClick={() => openRegistryRecord(selectedRecord)}>
                        {qCopy.openFullRecord} <ArrowRight size={13} />
                      </button>
                      <Link href={`/events/${eventId}/relationships?focus=${selectedRecord.id}`} className="btn btn-secondary btn-sm">
                        {qCopy.openRelationships}
                      </Link>
                    </div>
                  }
                >
                  <div className={workStyles.inspectorBadges}>
                    <span className="badge badge-neutral">{activeTabLabel}</span>
                    {activeTab === 'licences' && selectedRecord.expiringSoon && (
                      <span className="badge badge-warning">{licenceDict.expiringSoonBadge}</span>
                    )}
                  </div>
                  {selectedRecord.description && (
                    <div className={workStyles.inspectorSection}>
                      <h4 className={workStyles.inspectorSectionTitle}>{qCopy.description}</h4>
                      <p className={workStyles.inspectorSummary}>{selectedRecord.description}</p>
                    </div>
                  )}
                  <p className={workStyles.inspectorHint}>{qCopy.keyboardHint}</p>
                </RecordInspector>
              </div>
            </div>
          );
        })()}

        {/* Modal: Register Entity */}
        {showCreateModal && canManage && (
          <div className="dialog-overlay dialog-overlay-top" role="presentation">
            <div className="dialog-surface form-dialog-surface" role="dialog" aria-modal="true" aria-label={regCopy.modalAria} style={{ maxWidth: '500px' }}>
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  padding: '14px 18px',
                  background: 'var(--bg-inset)',
                  borderBottom: '1px solid var(--border-subtle)',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <Database size={16} color="var(--accent-primary)" />
                  <span style={{ fontSize: '14px', fontWeight: 600, color: 'var(--text-primary)' }}>
                    {regCopy.modalTitle(activeTabLabel)}
                  </span>
                </div>
                <button
                  onClick={() => setShowCreateModal(false)}
                  style={{ background: 'none', border: 'none', color: 'var(--color-text-dim)', cursor: 'pointer' }}
                >
                  <X size={16} />
                </button>
              </div>

              <form onSubmit={handleCreate} style={{ padding: '18px' }}>
                {formError && (
                  <div
                    style={{
                      padding: '8px 12px',
                      marginBottom: '14px',
                      background: 'rgba(239, 68, 68, 0.12)',
                      border: '1px solid var(--color-danger)',
                      borderRadius: 'var(--radius-sm)',
                      fontSize: '12px',
                      color: 'var(--color-danger)',
                    }}
                  >
                    {formError}
                  </div>
                )}

                {/* Form fields depending on activeTab */}
                {activeTab === 'persons' && (
                  <>
                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px', marginBottom: '14px' }}>
                      <div>
                        <label style={{ display: 'block', fontSize: '11px', fontWeight: 600, color: 'var(--color-text-dim)', marginBottom: '6px' }}>
                          {fl.firstName}
                        </label>
                        <input
                          type="text"
                          required
                          value={formData.firstName || ''}
                          onChange={(e) => setFormData({ ...formData, firstName: e.target.value })}
                          className="input-field"
                          style={{ width: '100%' }}
                          autoFocus
                        />
                      </div>
                      <div>
                        <label style={{ display: 'block', fontSize: '11px', fontWeight: 600, color: 'var(--color-text-dim)', marginBottom: '6px' }}>
                          {fl.lastName}
                        </label>
                        <input
                          type="text"
                          required
                          value={formData.lastName || ''}
                          onChange={(e) => setFormData({ ...formData, lastName: e.target.value })}
                          className="input-field"
                          style={{ width: '100%' }}
                        />
                      </div>
                    </div>
                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px', marginBottom: '14px' }}>
                      <label style={{ display: 'grid', gap: 6, fontSize: 11, fontWeight: 600, color: 'var(--color-text-dim)' }}>
                        {fl.middleName}
                        <input className="input-field" value={formData.middleName || ''} onChange={(e) => setFormData({ ...formData, middleName: e.target.value })} />
                      </label>
                      <label style={{ display: 'grid', gap: 6, fontSize: 11, fontWeight: 600, color: 'var(--color-text-dim)' }}>
                        {fl.alias}
                        <input className="input-field" value={formData.alias || ''} onChange={(e) => setFormData({ ...formData, alias: e.target.value })} />
                      </label>
                    </div>
                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px', marginBottom: '14px' }}>
                      <label style={{ display: 'grid', gap: 6, fontSize: 11, fontWeight: 600, color: 'var(--color-text-dim)' }}>
                        {fl.primaryEmail}
                        <input type="email" className="input-field" value={formData.email || ''} onChange={(e) => setFormData({ ...formData, email: e.target.value })} />
                      </label>
                      <label style={{ display: 'grid', gap: 6, fontSize: 11, fontWeight: 600, color: 'var(--color-text-dim)' }}>
                        {fl.primaryPhone}
                        <input className="input-field" value={formData.phone || ''} onChange={(e) => setFormData({ ...formData, phone: e.target.value })} />
                      </label>
                    </div>
                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px', marginBottom: '14px' }}>
                      <div>
                        <label style={{ display: 'block', fontSize: '11px', fontWeight: 600, color: 'var(--color-text-dim)', marginBottom: '6px' }}>
                          {fl.nationality}
                        </label>
                        <input
                          type="text"
                          placeholder="CZ"
                          value={formData.nationality || ''}
                          onChange={(e) => setFormData({ ...formData, nationality: e.target.value })}
                          className="input-field"
                          style={{ width: '100%' }}
                        />
                      </div>
                      <div>
                        <label style={{ display: 'block', fontSize: '11px', fontWeight: 600, color: 'var(--color-text-dim)', marginBottom: '6px' }}>
                          {fl.dateOfBirth}
                        </label>
                        <input
                          type="date"
                          value={formData.dateOfBirth || ''}
                          onChange={(e) => setFormData({ ...formData, dateOfBirth: e.target.value })}
                          className="input-field"
                          style={{ width: '100%' }}
                        />
                      </div>
                    </div>
                    <div style={{ marginBottom: '16px' }}>
                      <label style={{ display: 'block', fontSize: '11px', fontWeight: 600, color: 'var(--color-text-dim)', marginBottom: '6px' }}>
                        {fl.notes}
                      </label>
                      <textarea
                        rows={3}
                        value={formData.notes || ''}
                        onChange={(e) => setFormData({ ...formData, notes: e.target.value })}
                        className="input-field"
                        style={{ width: '100%', resize: 'vertical' }}
                      />
                    </div>
                  </>
                )}

                {activeTab === 'organisations' && (
                  <>
                    <div style={{ marginBottom: '14px' }}>
                      <label style={{ display: 'block', fontSize: '11px', fontWeight: 600, color: 'var(--color-text-dim)', marginBottom: '6px' }}>
                        {fl.orgName}
                      </label>
                      <input
                        type="text"
                        required
                        placeholder="e.g. EnergoGrid Systems a.s."
                        value={formData.name || ''}
                        onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                        className="input-field"
                        style={{ width: '100%' }}
                        autoFocus
                      />
                    </div>
                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px', marginBottom: '14px' }}>
                      <label style={{ display: 'grid', gap: 6, fontSize: 11, fontWeight: 600, color: 'var(--color-text-dim)' }}>
                        {fl.shortName}
                        <input className="input-field" value={formData.shortName || ''} onChange={(e) => setFormData({ ...formData, shortName: e.target.value })} />
                      </label>
                      <label style={{ display: 'grid', gap: 6, fontSize: 11, fontWeight: 600, color: 'var(--color-text-dim)' }}>
                        {fl.email}
                        <input type="email" className="input-field" value={formData.email || ''} onChange={(e) => setFormData({ ...formData, email: e.target.value })} />
                      </label>
                    </div>
                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px', marginBottom: '14px' }}>
                      <label style={{ display: 'grid', gap: 6, fontSize: 11, fontWeight: 600, color: 'var(--color-text-dim)' }}>
                        {fl.phone}
                        <input className="input-field" value={formData.phone || ''} onChange={(e) => setFormData({ ...formData, phone: e.target.value })} />
                      </label>
                      <label style={{ display: 'grid', gap: 6, fontSize: 11, fontWeight: 600, color: 'var(--color-text-dim)' }}>
                        {fl.website}
                        <input type="url" className="input-field" value={formData.website || ''} onChange={(e) => setFormData({ ...formData, website: e.target.value })} />
                      </label>
                    </div>
                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px', marginBottom: '14px' }}>
                      <div>
                        <label style={{ display: 'block', fontSize: '11px', fontWeight: 600, color: 'var(--color-text-dim)', marginBottom: '6px' }}>
                          {fl.regNumber}
                        </label>
                        <input
                          type="text"
                          placeholder="e.g. 28491823"
                          value={formData.registrationNumber || ''}
                          onChange={(e) => setFormData({ ...formData, registrationNumber: e.target.value })}
                          className="input-field"
                          style={{ width: '100%' }}
                        />
                      </div>
                      <div>
                        <label style={{ display: 'block', fontSize: '11px', fontWeight: 600, color: 'var(--color-text-dim)', marginBottom: '6px' }}>
                          {fl.legalName}
                        </label>
                        <input
                          type="text"
                          value={formData.legalName || ''}
                          onChange={(e) => setFormData({ ...formData, legalName: e.target.value })}
                          className="input-field"
                          style={{ width: '100%' }}
                        />
                      </div>
                    </div>
                    <div style={{ marginBottom: '16px' }}>
                      <label style={{ display: 'block', fontSize: '11px', fontWeight: 600, color: 'var(--color-text-dim)', marginBottom: '6px' }}>
                        {fl.notes}
                      </label>
                      <textarea
                        rows={3}
                        value={formData.notes || ''}
                        onChange={(e) => setFormData({ ...formData, notes: e.target.value })}
                        className="input-field"
                        style={{ width: '100%', resize: 'vertical' }}
                      />
                    </div>
                  </>
                )}

                {activeTab === 'vehicles' && (
                  <>
                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px', marginBottom: '14px' }}>
                      <div>
                        <label style={{ display: 'block', fontSize: '11px', fontWeight: 600, color: 'var(--color-text-dim)', marginBottom: '6px' }}>
                          {fl.licensePlate}
                        </label>
                        <input
                          type="text"
                          required
                          placeholder="e.g. 2AB 9482"
                          value={formData.licensePlate || ''}
                          onChange={(e) => setFormData({ ...formData, licensePlate: e.target.value })}
                          className="input-field"
                          style={{ width: '100%' }}
                          autoFocus
                        />
                      </div>
                      <div>
                        <label style={{ display: 'block', fontSize: '11px', fontWeight: 600, color: 'var(--color-text-dim)', marginBottom: '6px' }}>
                          {fl.color}
                        </label>
                        <input
                          type="text"
                          value={formData.color || ''}
                          onChange={(e) => setFormData({ ...formData, color: e.target.value })}
                          className="input-field"
                          style={{ width: '100%' }}
                        />
                      </div>
                    </div>
                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px', marginBottom: '14px' }}>
                      <div>
                        <label style={{ display: 'block', fontSize: '11px', fontWeight: 600, color: 'var(--color-text-dim)', marginBottom: '6px' }}>
                          {fl.make}
                        </label>
                        <input
                          type="text"
                          required
                          placeholder="e.g. Skoda"
                          value={formData.make || ''}
                          onChange={(e) => setFormData({ ...formData, make: e.target.value })}
                          className="input-field"
                          style={{ width: '100%' }}
                        />
                      </div>
                      <div>
                        <label style={{ display: 'block', fontSize: '11px', fontWeight: 600, color: 'var(--color-text-dim)', marginBottom: '6px' }}>
                          {fl.model}
                        </label>
                        <input
                          type="text"
                          required
                          placeholder="e.g. Octavia Combi"
                          value={formData.model || ''}
                          onChange={(e) => setFormData({ ...formData, model: e.target.value })}
                          className="input-field"
                          style={{ width: '100%' }}
                        />
                      </div>
                    </div>
                    <div style={{ marginBottom: '16px' }}>
                      <label style={{ display: 'block', fontSize: '11px', fontWeight: 600, color: 'var(--color-text-dim)', marginBottom: '6px' }}>
                        {fl.vin}
                      </label>
                      <input
                        type="text"
                        placeholder="17-character VIN"
                        value={formData.vin || ''}
                        onChange={(e) => setFormData({ ...formData, vin: e.target.value })}
                        className="input-field"
                        style={{ width: '100%' }}
                      />
                    </div>
                  </>
                )}

                {activeTab === 'devices' && (
                  <>
                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px', marginBottom: '14px' }}>
                      <div>
                        <label style={{ display: 'block', fontSize: '11px', fontWeight: 600, color: 'var(--color-text-dim)', marginBottom: '6px' }}>
                          {fl.deviceType}
                        </label>
                        <select
                          value={formData.deviceType || 'LAPTOP'}
                          onChange={(e) => setFormData({ ...formData, deviceType: e.target.value })}
                          className="select-field"
                          style={{ width: '100%' }}
                        >
                          <option value="LAPTOP">Laptop</option>
                          <option value="SERVER">Server / Host</option>
                          <option value="PHONE">Mobile Phone</option>
                          <option value="ROUTER">Router / Switch</option>
                          <option value="IOT">IoT / SCADA Controller</option>
                          <option value="STORAGE">Storage / NAS</option>
                        </select>
                      </div>
                      <div>
                        <label style={{ display: 'block', fontSize: '11px', fontWeight: 600, color: 'var(--color-text-dim)', marginBottom: '6px' }}>
                          {fl.serialNumber}
                        </label>
                        <input
                          type="text"
                          value={formData.serialNumber || ''}
                          onChange={(e) => setFormData({ ...formData, serialNumber: e.target.value })}
                          className="input-field"
                          style={{ width: '100%' }}
                        />
                      </div>
                    </div>
                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px', marginBottom: '14px' }}>
                      <div>
                        <label style={{ display: 'block', fontSize: '11px', fontWeight: 600, color: 'var(--color-text-dim)', marginBottom: '6px' }}>
                          {fl.makeModel}
                        </label>
                        <input
                          type="text"
                          placeholder="e.g. Lenovo ThinkPad T14"
                          value={formData.make || ''}
                          onChange={(e) => setFormData({ ...formData, make: e.target.value })}
                          className="input-field"
                          style={{ width: '100%' }}
                        />
                      </div>
                      <div>
                        <label style={{ display: 'block', fontSize: '11px', fontWeight: 600, color: 'var(--color-text-dim)', marginBottom: '6px' }}>
                          {fl.ipMac}
                        </label>
                        <input
                          type="text"
                          placeholder="e.g. 192.168.1.104"
                          value={formData.ipAddress || ''}
                          onChange={(e) => setFormData({ ...formData, ipAddress: e.target.value })}
                          className="input-field"
                          style={{ width: '100%' }}
                        />
                      </div>
                    </div>
                  </>
                )}

                {activeTab === 'locations' && (
                  <>
                    <div style={{ marginBottom: '14px' }}>
                      <label style={{ display: 'block', fontSize: '11px', fontWeight: 600, color: 'var(--color-text-dim)', marginBottom: '6px' }}>
                        {fl.locationName}
                      </label>
                      <input
                        type="text"
                        required
                        placeholder="e.g. Central Data Center Brno"
                        value={formData.name || ''}
                        onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                        className="input-field"
                        style={{ width: '100%' }}
                        autoFocus
                      />
                    </div>
                    <div style={{ display: 'grid', gridTemplateColumns: '2fr 1fr', gap: '12px', marginBottom: '14px' }}>
                      <div>
                        <label style={{ display: 'block', fontSize: '11px', fontWeight: 600, color: 'var(--color-text-dim)', marginBottom: '6px' }}>
                          {fl.address}
                        </label>
                        <input
                          type="text"
                          value={formData.address || ''}
                          onChange={(e) => setFormData({ ...formData, address: e.target.value })}
                          className="input-field"
                          style={{ width: '100%' }}
                        />
                      </div>
                      <div>
                        <label style={{ display: 'block', fontSize: '11px', fontWeight: 600, color: 'var(--color-text-dim)', marginBottom: '6px' }}>
                          {fl.city}
                        </label>
                        <input
                          type="text"
                          placeholder="e.g. Brno"
                          value={formData.city || ''}
                          onChange={(e) => setFormData({ ...formData, city: e.target.value })}
                          className="input-field"
                          style={{ width: '100%' }}
                        />
                      </div>
                    </div>
                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px', marginBottom: '16px' }}>
                      <div>
                        <label style={{ display: 'block', fontSize: '11px', fontWeight: 600, color: 'var(--color-text-dim)', marginBottom: '6px' }}>
                          {fl.latitude}
                        </label>
                        <input
                          type="number"
                          step="any"
                          placeholder="e.g. 49.1951"
                          value={formData.latitude || ''}
                          onChange={(e) => setFormData({ ...formData, latitude: e.target.value })}
                          className="input-field"
                          style={{ width: '100%' }}
                        />
                      </div>
                      <div>
                        <label style={{ display: 'block', fontSize: '11px', fontWeight: 600, color: 'var(--color-text-dim)', marginBottom: '6px' }}>
                          {fl.longitude}
                        </label>
                        <input
                          type="number"
                          step="any"
                          placeholder="e.g. 16.6068"
                          value={formData.longitude || ''}
                          onChange={(e) => setFormData({ ...formData, longitude: e.target.value })}
                          className="input-field"
                          style={{ width: '100%' }}
                        />
                      </div>
                    </div>
                  </>
                )}

                {activeTab === 'licences' && (
                  <div style={{display:'grid',gap:12,marginBottom:16}}>
                    <p style={{fontSize:11,color:'var(--color-text-dim)',margin:0}}>{licenceDict.ownershipDistinctBody}</p>
                    <label className="form-label">{licenceDict.tableColTitle}<input required maxLength={200} className="input-field" style={{width:'100%'}} value={formData.title || ''} onChange={e=>setFormData({...formData,title:e.target.value})}/></label>
                    <label className="form-label">{licenceDict.categoryLabel}<select className="input-field" style={{width:'100%'}} value={formData.category || 'OTHER'} onChange={e=>setFormData({...formData,category:e.target.value})}>{['DRIVING','FIREARMS','PROFESSIONAL','BUSINESS','SECURITY','OTHER'].map(v=><option key={v} value={v}>{licenceDict.categories[v] ?? v}</option>)}</select></label>
                    <ResourcePicker eventId={eventId} label={licenceDict.holderLabel} types="person,organisation" required disabled={submitting} value={formData.holderId||''} onChange={id=>setFormData(old=>({...old,holderId:id,issuerId:old.issuerId===id?'':old.issuerId}))}/>
                    <ResourcePicker eventId={eventId} label={licenceDict.issuerLabel} types="organisation" required disabled={submitting} value={formData.issuerId||''} onChange={id=>setFormData(old=>({...old,issuerId:id}))}/>
                    <label className="form-label">{licenceDict.licenceNumberLabel}<input maxLength={100} className="input-field" style={{width:'100%'}} value={formData.licenceNumber || ''} onChange={e=>setFormData({...formData,licenceNumber:e.target.value})}/></label>
                    <label className="form-label">{licenceDict.validFromLabel}<input required type="date" className="input-field" style={{width:'100%'}} value={formData.validFrom || ''} onChange={e=>setFormData({...formData,validFrom:e.target.value})}/></label>
                    <label className="form-label">{licenceDict.validUntilLabel}<input type="date" min={formData.validFrom || undefined} className="input-field" style={{width:'100%'}} value={formData.validUntil || ''} onChange={e=>setFormData({...formData,validUntil:e.target.value})}/></label>
                    <label className="form-label">{licenceDict.storedStatusLabel}<select className="input-field" style={{width:'100%'}} value={formData.status || 'ISSUED'} onChange={e=>setFormData({...formData,status:e.target.value})}>{['ISSUED','SUSPENDED','REVOKED','ARCHIVED'].map(v=><option key={v} value={v}>{licenceDict.statuses[v] ?? v}</option>)}</select></label>
                    <label className="form-label">{licenceDict.descriptionLabel}<textarea rows={3} className="input-field" style={{width:'100%'}} value={formData.notes || ''} onChange={e=>setFormData({...formData,notes:e.target.value})}/></label>
                  </div>
                )}
                {activeTab === 'weapons' && (
                  <>
                    <div style={{ marginBottom: '14px' }}>
                      <label className="form-label">{fl.weaponCategory}</label>
                      <input required className="input-field" style={{ width: '100%' }} value={formData.category || ''} onChange={(e) => setFormData({ ...formData, category: e.target.value })} autoFocus />
                    </div>
                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px', marginBottom: '14px' }}>
                      <div><label className="form-label">{fl.manufacturer}</label><input className="input-field" style={{ width: '100%' }} value={formData.manufacturer || ''} onChange={(e) => setFormData({ ...formData, manufacturer: e.target.value })} /></div>
                      <div><label className="form-label">{fl.weaponModel}</label><input className="input-field" style={{ width: '100%' }} value={formData.model || ''} onChange={(e) => setFormData({ ...formData, model: e.target.value })} /></div>
                    </div>
                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px', marginBottom: '14px' }}>
                      <div><label className="form-label">{fl.serialNumber}</label><input className="input-field" style={{ width: '100%' }} value={formData.serialNumber || ''} onChange={(e) => setFormData({ ...formData, serialNumber: e.target.value })} /></div>
                      <div><label className="form-label">{fl.calibre}</label><input className="input-field" style={{ width: '100%' }} value={formData.calibre || ''} onChange={(e) => setFormData({ ...formData, calibre: e.target.value })} /></div>
                    </div>
                    <div><label className="form-label">{fl.notes}</label><textarea rows={3} className="input-field" style={{ width: '100%', resize: 'vertical' }} value={formData.notes || ''} onChange={(e) => setFormData({ ...formData, notes: e.target.value })} /></div>
                  </>
                )}

                <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px' }}>
                  <button
                    type="button"
                    onClick={() => setShowCreateModal(false)}
                    className="btn btn-secondary"
                    disabled={submitting}
                  >
                    {fl.cancel}
                  </button>
                  <button type="submit" className="btn btn-primary" disabled={submitting}>
                    {submitting ? fl.submitting : fl.submit}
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
