'use client';

import { useEffect, useState } from 'react';
import { useParams } from 'next/navigation';
import { apiClient } from '@/lib/api-client';
import { usePreferences } from '@/contexts/PreferencesContext';
import { PrintField, PrintSection, PrintSheet } from '@/components/print/PrintSheet';
import { entityTypeLabel, normalizeEntityType, relationshipTypeLabel } from '@/lib/investigation-copy';
import { relationshipEndpoint } from '@/lib/relationship-filter';

const IGNORED_KEYS = new Set([
  'id',
  'eventId',
  'createdAt',
  'updatedAt',
  'owningUnitId',
  'primaryMediaId',
  'visibility',
]);

function formatValue(val: unknown): string {
  if (val === null || val === undefined || val === '') return '—';
  if (Array.isArray(val)) {
    return val.length > 0
      ? val.map((entry) => (typeof entry === 'string' ? entry : (entry as { value?: string })?.value ?? '')).filter(Boolean).join(', ') || '—'
      : '—';
  }
  return String(val);
}

export default function PrintableRegistryRecordPage() {
  const params = useParams();
  const eventId = params.eventId as string;
  const entityType = params.entityType as string;
  const id = params.id as string;
  const { locale, formatTime } = usePreferences();
  const tr = (c: string, e: string, d: string, p: string) =>
    locale === 'cs' ? c : locale === 'de' ? d : locale === 'pl' ? p : e;

  const [entityData, setEntityData] = useState<any>(null);
  const [relationships, setRelationships] = useState<any[]>([]);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    const loadRecord = async () => {
      let res: { ok: boolean; data?: any; error?: string } | undefined;
      if (entityType === 'persons') res = await apiClient.getPerson(eventId, id);
      else if (entityType === 'organisations') res = await apiClient.getOrganisation(eventId, id);
      else if (entityType === 'vehicles') res = await apiClient.getVehicle(eventId, id);
      else if (entityType === 'devices') res = await apiClient.getDevice(eventId, id);
      else if (entityType === 'locations') res = await apiClient.getLocation(eventId, id);
      else if (entityType === 'weapons') res = await apiClient.getWeapon(eventId, id);
      else if (entityType === 'licences') res = await apiClient.getLicence(eventId, id);

      if (!active) return;
      if (!res?.ok || !res.data || res.data.eventId !== eventId || res.data.id !== id) {
        setError(res?.error || tr('Záznam registru není dostupný.', 'Registry record unavailable.', 'Registerdatensatz nicht verfügbar.', 'Rekord rejestru niedostępny.'));
        return;
      }
      setEntityData(res.data);

      const relRes = await apiClient.getRelationships(id).catch(() => null);
      if (active && relRes?.ok && Array.isArray(relRes.data)) {
        setRelationships(relRes.data);
      }
    };
    void loadRecord().catch(() => {
      if (active) setError(tr('Chyba načítání záznamu.', 'Failed to load record.', 'Datensatz konnte nicht geladen werden.', 'Nie udało się wczytać rekordu.'));
    });
    return () => {
      active = false;
    };
  }, [eventId, entityType, id]);

  if (error) return <p role="alert">{error}</p>;
  if (!entityData) {
    return (
      <p>
        {tr('Načítám záznam registru…', 'Loading registry record…', 'Registerdatensatz wird geladen…', 'Wczytywanie rekordu rejestru…')}
      </p>
    );
  }

  const title = (() => {
    if (entityType === 'persons') {
      return entityData.displayName || [entityData.givenName, entityData.middleName, entityData.familyName].filter(Boolean).join(' ') || entityData.identifier || '—';
    }
    if (entityType === 'organisations') return entityData.name;
    if (entityType === 'vehicles') return `${entityData.label || [entityData.make, entityData.model].filter(Boolean).join(' ')}${entityData.registrationPlate ? ` (${entityData.registrationPlate})` : ''}`;
    if (entityType === 'devices') return `${entityData.label || entityData.deviceType || 'Device'}${entityData.serialNumber ? ` (${entityData.serialNumber})` : ''}`;
    if (entityType === 'locations') return entityData.name;
    if (entityType === 'licences') return entityData.title;
    if (entityType === 'weapons') return `${entityData.category}${entityData.model ? ` — ${entityData.model}` : ''}`;
    return entityData.identifier || '—';
  })();

  const normType = normalizeEntityType(entityType);
  const typeLabel = entityTypeLabel(locale, normType);
  const identifier = entityData.identifier || entityData.licenceNumber || typeLabel;
  const fields = Object.entries(entityData).filter(
    ([key]) => !IGNORED_KEYS.has(key) && !key.endsWith('Id')
  );

  return (
    <PrintSheet
      title={String(title || '—')}
      identifier={String(identifier)}
      subtitle={typeLabel}
      documentStatus={entityData.status ? String(entityData.status) : undefined}
      metadata={[
        { label: tr('Typ záznamu', 'Record type', 'Datensatztyp', 'Typ rekordu'), value: typeLabel },
        { label: tr('Viditelnost', 'Visibility', 'Sichtbarkeit', 'Widoczność'), value: entityData.visibility ?? '—' },
        { label: tr('Aktualizováno', 'Updated', 'Aktualisiert', 'Zaktualizowano'), value: entityData.updatedAt ? formatTime(entityData.updatedAt) : '—' },
      ]}
    >
      <PrintSection title={tr('Údaje registru', 'Registry profile', 'Registerdaten', 'Dane rejestru')}>
        {entityData.primaryMediaId && (
          <div style={{ marginBottom: '12px' }}>
            <img
              src={apiClient.getRegistryPrimaryMediaUrl(eventId, id)}
              alt=""
              style={{ maxWidth: '140px', maxHeight: '140px', objectFit: 'cover', borderRadius: '4px' }}
              onError={(e) => {
                e.currentTarget.style.display = 'none';
              }}
            />
          </div>
        )}
        {fields.map(([key, value]) => (
          <PrintField
            key={key}
            label={key.replace(/([A-Z])/g, ' $1').trim()}
            value={formatValue(value)}
          />
        ))}
      </PrintSection>

      <PrintSection title={`${tr('Propojené záznamy', 'Linked records', 'Verknüpfte Datensätze', 'Powiązane rekordy')} (${relationships.length})`}>
        {relationships.length === 0 ? (
          <p>{tr('Žádné propojené záznamy.', 'No linked records.', 'Keine verknüpften Datensätze.', 'Brak powiązanych rekordów.')}</p>
        ) : (
          relationships.map((row: any) => {
            const side = row.sourceResourceId === id || row.sourceId === id ? 'target' : 'source';
            const other = relationshipEndpoint(row, side);
            const otherLabel = other
              ? `${other.identifier ? `${other.identifier} · ` : ''}${other.title}`
              : tr('Související záznam', 'Related record', 'Verknüpfter Datensatz', 'Powiązany rekord');
            return (
              <PrintField
                key={row.id || `${row.relationshipType}-${otherLabel}`}
                label={relationshipTypeLabel(locale, row.relationshipType || 'RELATED_TO')}
                value={otherLabel}
              />
            );
          })
        )}
      </PrintSection>
    </PrintSheet>
  );
}
