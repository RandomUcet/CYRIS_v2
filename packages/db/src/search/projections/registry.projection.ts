import { eq, and, inArray } from 'drizzle-orm';
import type { SearchDocument } from '@cyris/contracts';
import { normalizeSearchText, Permissions } from '@cyris/shared';
import {
  persons,
  organisations,
  locations,
  vehicles,
  devices,
  weapons,
  licences,
  resources,
} from '../../schema/index.js';
import type { CyrisDb, SearchProjectionProvider } from '../projection.interface.js';

const INDEXABLE_VISIBILITIES = ['EVENT', 'UNIT'] as const;

export class PersonSearchProjectionProvider implements SearchProjectionProvider {
  getSupportedTypes(): string[] {
    return ['person'];
  }

  async buildDocument(db: CyrisDb, _type: string, id: string): Promise<SearchDocument | null> {
    const [row] = await db
      .select({ person: persons, resource: resources })
      .from(persons)
      .innerJoin(resources, eq(persons.id, resources.id))
      .where(eq(persons.id, id))
      .limit(1);

    if (!row) return null;
    if (row.resource.visibility === 'RESTRICTED' || row.resource.visibility === 'SCENARIO') {
      return null; // Fail-closed: do not globally index restricted/scenario records
    }

    return this.mapToDocument(row.person, row.resource);
  }

  async listAllDocuments(db: CyrisDb, _type: string, eventId?: string): Promise<SearchDocument[]> {
    const visibilityFilter = inArray(resources.visibility, [...INDEXABLE_VISIBILITIES]);
    const whereClause = eventId
      ? and(eq(resources.eventId, eventId), visibilityFilter)
      : visibilityFilter;

    const rows = await db
      .select({ person: persons, resource: resources })
      .from(persons)
      .innerJoin(resources, eq(persons.id, resources.id))
      .where(whereClause);

    return rows.map((r) => this.mapToDocument(r.person, r.resource));
  }

  private mapToDocument(
    person: typeof persons.$inferSelect,
    resource: typeof resources.$inferSelect
  ): SearchDocument {
    const aliases = (person.aliases as string[]) || [];
    const nameDetails = [person.givenName, person.familyName].filter(Boolean).join(' ');
    const desc = person.description || '';
    const contacts = [
      ...((person.emails as Array<{ value: string }>) || []),
      ...((person.phones as Array<{ value: string }>) || []),
    ].map((contact) => contact.value);
    const searchable = `${person.displayName} ${nameDetails} ${aliases.join(' ')} ${contacts.join(' ')} ${person.nationality || ''} ${desc}`;

    return {
      id: `person:${person.id}`,
      canonicalId: person.id,
      resourceType: 'person',
      eventId: resource.eventId,
      title: person.displayName,
      subtitle: `Person · ${person.status}${person.nationality ? ` · ${person.nationality}` : ''}`,
      content: `${nameDetails ? `(${nameDetails}) ` : ''}${desc}`,
      normalizedContent: normalizeSearchText(searchable),
      identifiers: [person.id, person.identifier, ...aliases, ...contacts].filter(
        (value): value is string => Boolean(value)
      ),
      tags: ['person', 'registry', person.status.toLowerCase()],
      status: person.status,
      requiredPermission: Permissions.REGISTRY_READ,
      visibility: resource.visibility === 'UNIT' ? 'UNIT' : 'EVENT',
      unitIds: resource.owningUnitId ? [resource.owningUnitId] : [],
      ownerUserId: resource.ownerUserId || '',
      assignedUserIds: [],
      route: `/events/${resource.eventId}/registry/persons/${person.id}`,
      createdAt: person.createdAt ? person.createdAt.getTime() : 0,
      updatedAt: person.updatedAt ? person.updatedAt.getTime() : 0,
    };
  }
}

export class WeaponSearchProjectionProvider implements SearchProjectionProvider {
  getSupportedTypes(): string[] { return ['weapon']; }

  async buildDocument(db: CyrisDb, _type: string, id: string): Promise<SearchDocument | null> {
    const [row] = await db.select({ weapon: weapons, resource: resources })
      .from(weapons).innerJoin(resources, eq(weapons.id, resources.id))
      .where(eq(weapons.id, id)).limit(1);
    if (!row || ['RESTRICTED', 'SCENARIO'].includes(row.resource.visibility)) return null;
    return this.mapToDocument(row.weapon, row.resource);
  }

  async listAllDocuments(db: CyrisDb, _type: string, eventId?: string): Promise<SearchDocument[]> {
    const visibilityFilter = inArray(resources.visibility, [...INDEXABLE_VISIBILITIES]);
    const whereClause = eventId
      ? and(eq(resources.eventId, eventId), visibilityFilter)
      : visibilityFilter;

    const rows = await db.select({ weapon: weapons, resource: resources })
      .from(weapons).innerJoin(resources, eq(weapons.id, resources.id))
      .where(whereClause);

    return rows.map((row) => this.mapToDocument(row.weapon, row.resource));
  }

  private mapToDocument(
    weapon: typeof weapons.$inferSelect,
    resource: typeof resources.$inferSelect
  ): SearchDocument {
    const identifiers = [weapon.id, weapon.identifier, weapon.serialNumber].filter(
      (value): value is string => Boolean(value)
    );
    const searchable = `${weapon.category} ${weapon.identifier || ''} ${weapon.manufacturer || ''} ${weapon.model || ''} ${weapon.serialNumber || ''} ${weapon.calibre || ''} ${weapon.description || ''}`;
    return {
      id: `weapon:${weapon.id}`,
      canonicalId: weapon.id,
      resourceType: 'weapon',
      eventId: resource.eventId,
      title: weapon.category,
      subtitle: `Weapon · ${weapon.manufacturer || ''} ${weapon.model || ''}`,
      content: weapon.description || '',
      normalizedContent: normalizeSearchText(searchable),
      identifiers,
      tags: ['weapon', 'registry', weapon.status.toLowerCase()],
      status: weapon.status,
      requiredPermission: Permissions.REGISTRY_READ,
      visibility: resource.visibility === 'UNIT' ? 'UNIT' : 'EVENT',
      unitIds: resource.owningUnitId ? [resource.owningUnitId] : [],
      ownerUserId: resource.ownerUserId || '',
      assignedUserIds: [],
      route: `/events/${resource.eventId}/registry/weapons/${weapon.id}`,
      createdAt: weapon.createdAt.getTime(),
      updatedAt: weapon.updatedAt.getTime(),
    };
  }
}

export class OrganisationSearchProjectionProvider implements SearchProjectionProvider {
  getSupportedTypes(): string[] {
    return ['organisation'];
  }

  async buildDocument(db: CyrisDb, _type: string, id: string): Promise<SearchDocument | null> {
    const [row] = await db
      .select({ org: organisations, resource: resources })
      .from(organisations)
      .innerJoin(resources, eq(organisations.id, resources.id))
      .where(eq(organisations.id, id))
      .limit(1);

    if (!row) return null;
    if (row.resource.visibility === 'RESTRICTED' || row.resource.visibility === 'SCENARIO') {
      return null;
    }

    return this.mapToDocument(row.org, row.resource);
  }

  async listAllDocuments(db: CyrisDb, _type: string, eventId?: string): Promise<SearchDocument[]> {
    const visibilityFilter = inArray(resources.visibility, [...INDEXABLE_VISIBILITIES]);
    const whereClause = eventId
      ? and(eq(resources.eventId, eventId), visibilityFilter)
      : visibilityFilter;

    const rows = await db
      .select({ org: organisations, resource: resources })
      .from(organisations)
      .innerJoin(resources, eq(organisations.id, resources.id))
      .where(whereClause);

    return rows.map((r) => this.mapToDocument(r.org, r.resource));
  }

  private mapToDocument(
    org: typeof organisations.$inferSelect,
    resource: typeof resources.$inferSelect
  ): SearchDocument {
    const desc = org.description || '';
    const searchable = `${org.name} ${org.shortName || ''} ${(org.aliases as string[] || []).join(' ')} ${org.legalName || ''} ${org.registrationNumber || ''} ${org.email || ''} ${org.phone || ''} ${desc}`;
    const identifiers = [org.id, org.identifier, ...((org.aliases as string[]) || [])].filter(
      (value): value is string => Boolean(value)
    );
    if (org.registrationNumber) identifiers.push(org.registrationNumber);

    return {
      id: `organisation:${org.id}`,
      canonicalId: org.id,
      resourceType: 'organisation',
      eventId: resource.eventId,
      title: org.name,
      subtitle: `Organisation · ${org.status}${org.legalName ? ` · ${org.legalName}` : ''}`,
      content: desc,
      normalizedContent: normalizeSearchText(searchable),
      identifiers,
      tags: ['organisation', 'registry', org.status.toLowerCase()],
      status: org.status,
      requiredPermission: Permissions.REGISTRY_READ,
      visibility: resource.visibility === 'UNIT' ? 'UNIT' : 'EVENT',
      unitIds: resource.owningUnitId ? [resource.owningUnitId] : [],
      ownerUserId: resource.ownerUserId || '',
      assignedUserIds: [],
      route: `/events/${resource.eventId}/registry/organisations/${org.id}`,
      createdAt: org.createdAt ? org.createdAt.getTime() : 0,
      updatedAt: org.updatedAt ? org.updatedAt.getTime() : 0,
    };
  }
}

export class LocationSearchProjectionProvider implements SearchProjectionProvider {
  getSupportedTypes(): string[] {
    return ['location'];
  }

  async buildDocument(db: CyrisDb, _type: string, id: string): Promise<SearchDocument | null> {
    const [row] = await db
      .select({ loc: locations, resource: resources })
      .from(locations)
      .innerJoin(resources, eq(locations.id, resources.id))
      .where(eq(locations.id, id))
      .limit(1);

    if (!row) return null;
    if (row.resource.visibility === 'RESTRICTED' || row.resource.visibility === 'SCENARIO') {
      return null;
    }

    return this.mapToDocument(row.loc, row.resource);
  }

  async listAllDocuments(db: CyrisDb, _type: string, eventId?: string): Promise<SearchDocument[]> {
    const visibilityFilter = inArray(resources.visibility, [...INDEXABLE_VISIBILITIES]);
    const whereClause = eventId
      ? and(eq(resources.eventId, eventId), visibilityFilter)
      : visibilityFilter;

    const rows = await db
      .select({ loc: locations, resource: resources })
      .from(locations)
      .innerJoin(resources, eq(locations.id, resources.id))
      .where(whereClause);

    return rows.map((r) => this.mapToDocument(r.loc, r.resource));
  }

  private mapToDocument(
    loc: typeof locations.$inferSelect,
    resource: typeof resources.$inferSelect
  ): SearchDocument {
    const desc = loc.description || '';
    const searchable = `${loc.name} ${loc.identifier || ''} ${loc.addressText || ''} ${loc.city || ''} ${loc.region || ''} ${loc.postalCode || ''} ${loc.locationType || ''} ${desc}`;

    return {
      id: `location:${loc.id}`,
      canonicalId: loc.id,
      resourceType: 'location',
      eventId: resource.eventId,
      title: loc.name,
      subtitle: `Location · ${loc.locationType || 'General'}${loc.addressText ? ` · ${loc.addressText}` : ''}`,
      content: desc,
      normalizedContent: normalizeSearchText(searchable),
      identifiers: [loc.id, loc.identifier].filter(
        (value): value is string => Boolean(value)
      ),
      tags: ['location', 'registry', (loc.locationType || 'general').toLowerCase()],
      status: 'ACTIVE',
      requiredPermission: Permissions.REGISTRY_READ,
      visibility: resource.visibility === 'UNIT' ? 'UNIT' : 'EVENT',
      unitIds: resource.owningUnitId ? [resource.owningUnitId] : [],
      ownerUserId: resource.ownerUserId || '',
      assignedUserIds: [],
      route: `/events/${resource.eventId}/registry/locations/${loc.id}`,
      createdAt: loc.createdAt ? loc.createdAt.getTime() : 0,
      updatedAt: loc.updatedAt ? loc.updatedAt.getTime() : 0,
    };
  }
}

export class VehicleSearchProjectionProvider implements SearchProjectionProvider {
  getSupportedTypes(): string[] {
    return ['vehicle'];
  }

  async buildDocument(db: CyrisDb, _type: string, id: string): Promise<SearchDocument | null> {
    const [row] = await db
      .select({ vehicle: vehicles, resource: resources })
      .from(vehicles)
      .innerJoin(resources, eq(vehicles.id, resources.id))
      .where(eq(vehicles.id, id))
      .limit(1);

    if (!row) return null;
    if (row.resource.visibility === 'RESTRICTED' || row.resource.visibility === 'SCENARIO') {
      return null;
    }

    return this.mapToDocument(row.vehicle, row.resource);
  }

  async listAllDocuments(db: CyrisDb, _type: string, eventId?: string): Promise<SearchDocument[]> {
    const visibilityFilter = inArray(resources.visibility, [...INDEXABLE_VISIBILITIES]);
    const whereClause = eventId
      ? and(eq(resources.eventId, eventId), visibilityFilter)
      : visibilityFilter;

    const rows = await db
      .select({ vehicle: vehicles, resource: resources })
      .from(vehicles)
      .innerJoin(resources, eq(vehicles.id, resources.id))
      .where(whereClause);

    return rows.map((r) => this.mapToDocument(r.vehicle, r.resource));
  }

  private mapToDocument(
    vehicle: typeof vehicles.$inferSelect,
    resource: typeof resources.$inferSelect
  ): SearchDocument {
    const identifiers = [vehicle.id, vehicle.identifier].filter(
      (value): value is string => Boolean(value)
    );
    if (vehicle.registrationPlate) identifiers.push(vehicle.registrationPlate);
    if (vehicle.vin) identifiers.push(vehicle.vin);

    const desc = vehicle.description || '';
    const searchable = `${vehicle.label} ${vehicle.identifier || ''} ${vehicle.registrationPlate || ''} ${vehicle.vin || ''} ${vehicle.make || ''} ${vehicle.model || ''} ${vehicle.variant || ''} ${vehicle.colour || ''} ${desc}`;

    return {
      id: `vehicle:${vehicle.id}`,
      canonicalId: vehicle.id,
      resourceType: 'vehicle',
      eventId: resource.eventId,
      title: vehicle.label,
      subtitle: `Vehicle · ${vehicle.registrationPlate || 'No Plate'} · ${vehicle.make || ''} ${vehicle.model || ''} (${vehicle.colour || ''})`,
      content: desc,
      normalizedContent: normalizeSearchText(searchable),
      identifiers,
      tags: ['vehicle', 'registry', vehicle.status.toLowerCase()],
      status: vehicle.status,
      requiredPermission: Permissions.REGISTRY_READ,
      visibility: resource.visibility === 'UNIT' ? 'UNIT' : 'EVENT',
      unitIds: resource.owningUnitId ? [resource.owningUnitId] : [],
      ownerUserId: resource.ownerUserId || '',
      assignedUserIds: [],
      route: `/events/${resource.eventId}/registry/vehicles/${vehicle.id}`,
      createdAt: vehicle.createdAt ? vehicle.createdAt.getTime() : 0,
      updatedAt: vehicle.updatedAt ? vehicle.updatedAt.getTime() : 0,
    };
  }
}

export class DeviceSearchProjectionProvider implements SearchProjectionProvider {
  getSupportedTypes(): string[] {
    return ['device'];
  }

  async buildDocument(db: CyrisDb, _type: string, id: string): Promise<SearchDocument | null> {
    const [row] = await db
      .select({ device: devices, resource: resources })
      .from(devices)
      .innerJoin(resources, eq(devices.id, resources.id))
      .where(eq(devices.id, id))
      .limit(1);

    if (!row) return null;
    if (row.resource.visibility === 'RESTRICTED' || row.resource.visibility === 'SCENARIO') {
      return null;
    }

    return this.mapToDocument(row.device, row.resource);
  }

  async listAllDocuments(db: CyrisDb, _type: string, eventId?: string): Promise<SearchDocument[]> {
    const visibilityFilter = inArray(resources.visibility, [...INDEXABLE_VISIBILITIES]);
    const whereClause = eventId
      ? and(eq(resources.eventId, eventId), visibilityFilter)
      : visibilityFilter;

    const rows = await db
      .select({ device: devices, resource: resources })
      .from(devices)
      .innerJoin(resources, eq(devices.id, resources.id))
      .where(whereClause);

    return rows.map((r) => this.mapToDocument(r.device, r.resource));
  }

  private mapToDocument(
    device: typeof devices.$inferSelect,
    resource: typeof resources.$inferSelect
  ): SearchDocument {
    const identifiers = [device.id, device.identifier, device.assetTag].filter(
      (value): value is string => Boolean(value)
    );
    if (device.serialNumber) identifiers.push(device.serialNumber);
    if (device.hostname) identifiers.push(device.hostname);

    const desc = device.description || '';
    const searchable = `${device.label} ${device.identifier || ''} ${device.assetTag || ''} ${device.deviceType} ${device.manufacturer || ''} ${device.model || ''} ${device.serialNumber || ''} ${device.hostname || ''} ${device.operatingSystem || ''} ${device.macAddress || ''} ${device.ipAddress || ''} ${desc}`;

    return {
      id: `device:${device.id}`,
      canonicalId: device.id,
      resourceType: 'device',
      eventId: resource.eventId,
      title: device.label,
      subtitle: `Device · ${device.deviceType} · ${device.manufacturer || ''} ${device.model || ''}`,
      content: desc,
      normalizedContent: normalizeSearchText(searchable),
      identifiers,
      tags: ['device', 'registry', device.deviceType.toLowerCase(), device.status.toLowerCase()],
      status: device.status,
      requiredPermission: Permissions.REGISTRY_READ,
      visibility: resource.visibility === 'UNIT' ? 'UNIT' : 'EVENT',
      unitIds: resource.owningUnitId ? [resource.owningUnitId] : [],
      ownerUserId: resource.ownerUserId || '',
      assignedUserIds: [],
      route: `/events/${resource.eventId}/registry/devices/${device.id}`,
      createdAt: device.createdAt ? device.createdAt.getTime() : 0,
      updatedAt: device.updatedAt ? device.updatedAt.getTime() : 0,
    };
  }
}

export class LicenceSearchProjectionProvider implements SearchProjectionProvider {
  getSupportedTypes(): string[] { return ['licence']; }

  async buildDocument(db: CyrisDb, _type: string, id: string): Promise<SearchDocument | null> {
    const [row] = await db.select({ licence: licences, resource: resources })
      .from(licences).innerJoin(resources, eq(licences.id, resources.id))
      .where(eq(licences.id, id)).limit(1);
    if (!row || !['EVENT', 'UNIT'].includes(row.resource.visibility)) return null;
    return this.mapToDocument(row.licence, row.resource);
  }

  async listAllDocuments(db: CyrisDb, _type: string, eventId?: string): Promise<SearchDocument[]> {
    const visibilityFilter = inArray(resources.visibility, [...INDEXABLE_VISIBILITIES]);
    const whereClause = eventId
      ? and(eq(resources.eventId, eventId), visibilityFilter)
      : visibilityFilter;

    const rows = await db
      .select({ licence: licences, resource: resources })
      .from(licences)
      .innerJoin(resources, eq(licences.id, resources.id))
      .where(whereClause);

    return rows.map((row) => this.mapToDocument(row.licence, row.resource));
  }

  private mapToDocument(
    item: typeof licences.$inferSelect,
    resource: typeof resources.$inferSelect
  ): SearchDocument {
    return {
      id: 'licence:' + item.id, canonicalId: item.id, resourceType: 'licence', eventId: resource.eventId,
      title: item.title, subtitle: 'Licence · ' + item.category, content: item.description || '',
      normalizedContent: normalizeSearchText([item.title, item.category, item.identifier, item.licenceNumber, item.description].filter(Boolean).join(' ')),
      identifiers: [item.id, item.identifier, item.licenceNumber].filter((value): value is string => Boolean(value)),
      tags: ['registry', 'licence', item.category.toLowerCase()], status: item.status,
      requiredPermission: Permissions.REGISTRY_READ,
      visibility: resource.visibility === 'UNIT' ? 'UNIT' : 'EVENT',
      unitIds: resource.owningUnitId ? [resource.owningUnitId] : [],
      ownerUserId: resource.ownerUserId || '', assignedUserIds: [],
      route: '/events/' + resource.eventId + '/registry/licences/' + item.id,
      createdAt: item.createdAt.getTime(), updatedAt: item.updatedAt.getTime(),
    };
  }
}
