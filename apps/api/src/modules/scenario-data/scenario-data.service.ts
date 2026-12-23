import { generationView,isLive,queuedGeneration,type GenerationJob,type GenerationPhase } from './scenario-generation-state.js';
import {
  MIN_ADAPTIVE_PAGE_SIZE,
  adaptiveMaxTokens,
  emptyMetrics,
  parseAndSalvageScenarioPage,
  planNextStageWave,
  readScenarioTuning,
  resolveWaveConcurrency,
  shrinkAdaptivePageSize,
  type DraftLink,
  type ScenarioGenerationMetrics,
} from './scenario-generation-planner.js';
import { writeChunks } from '../database/write-chunks.js';
import { InferenceError, parseModelJson } from '../ai/structured-output.js';
import { createHash } from 'node:crypto';
import { Injectable, BadRequestException, ConflictException, ForbiddenException, BadGatewayException, HttpException, ServiceUnavailableException, Logger } from '@nestjs/common';
import { and, asc, desc, eq, getTableColumns, inArray, isNull, ne, notInArray, or, sql } from 'drizzle-orm';
import { DatabaseService } from '../database/database.service.js';
import { ResourceService } from '../resources/resource.service.js';
import { IdentifierAllocatorService } from '../resources/identifier-allocator.service.js';
import { AIGatewayService } from '../ai/ai-gateway.service.js';
import { emptyWorld, fullName, kinds, localWorld, nameKey, rowSchemas, samples, type World } from './world.js';
import { SearchIndexerService } from '../search/search-indexer.service.js';
import { AuditService } from '../audit/audit.service.js';
import { AuthorizationService } from '../authorization/authorization.service.js';
import { StorageService } from '../storage/storage.service.js';
import { inspectScenarioDraft } from './scenario-quality.js';
import { ScenarioBlueprintSchema, applyScenarioBlueprint, fastDraftLinks } from './scenario-fast-draft.js';
import type { AuthenticatedUser } from '../auth/session.service.js';
import {
  scenarioDataBatches,
  scenarioDraftMedia,
  ScenarioDataBatchStatus,
  events,
  persons,
  organisations,
  locations,
  vehicles,
  devices,
  weapons,
  resources,
  registryMedia,
  resourceRelationships,
  users,
  previewTeamAccounts,
} from '@cyris/db';
import { generateId, Permissions } from '@cyris/shared';
import { ScenarioLinkSlots } from '@cyris/contracts';
import type { ScenarioDataCounts, SparkDraftRequest, ScenarioDataRequest, ScenarioDataPreview, ScenarioDataBatchResponse, ScenarioBatchMediaQuery, ScenarioBatchMediaList } from '@cyris/contracts';

const GENERATOR_VERSION = 2;
const PRESETS: Record<string, ScenarioDataCounts> = {
  SMALL: { persons: 40, organisations: 6, locations: 12, vehicles: 20, devices: 25, weapons: 5 },
  STANDARD: { persons: 250, organisations: 35, locations: 60, vehicles: 120, devices: 180, weapons: 40 },
  LARGE: { persons: 800, organisations: 100, locations: 150, vehicles: 350, devices: 500, weapons: 100 },
};

type Tx = Parameters<Parameters<DatabaseService['client']['transaction']>[0]>[0];

type Kind = keyof World;
type Settings = ScenarioDataCounts & { brief?: string; strategy?: 'FAST' | 'DETAILED'; prepared?: number; rows?: World; draftLinks?: DraftLink[]; generationJob?:GenerationJob; generationRequestId?:string };
const draftOrder: Kind[] = ['locations', 'organisations', 'vehicles', 'devices', 'persons', 'weapons'];
const relatedKinds: Record<Kind, Partial<Record<Kind, string>>> = {
  locations: {}, organisations: { locations: 'LOCATED_AT' }, vehicles: { locations: 'LOCATED_AT' },
  devices: { locations: 'LOCATED_AT' }, persons: { organisations: 'EMPLOYED_BY', devices: 'USES', vehicles: 'OWNER_OF' },
  weapons: { persons: 'RELATED_TO' },
};
function candidateLinks(kind: Kind, world: World, position: number) {
  const result: Array<{ target: Kind; targetIndex: number; relation: string; label: string }> = [];
  for (const target of kinds) {
    const relation = relatedKinds[kind][target];
    if (!relation) continue;
    const entries = world[target];
    for (let i = 0; i < Math.min(6, entries.length); i++) {
      const targetIndex = (position + i) % entries.length;
      const row = entries[targetIndex]!;
      const label = 'name' in row ? row.name : 'givenName' in row ? fullName(row) : 'make' in row ? row.make + ' ' + row.model : row.manufacturer + ' ' + row.model;
      result.push({ target, targetIndex, relation, label });
    }
  }
  return result;
}
const total = (counts: ScenarioDataCounts) => kinds.reduce((sum, k) => sum + counts[k], 0);
function cleanCounts(settings: Settings): ScenarioDataCounts {
  const { persons, organisations, locations, vehicles, devices, weapons } = settings;
  return { persons, organisations, locations, vehicles, devices, weapons };
}
const previewToken = (world: World) => createHash('sha256').update(JSON.stringify(world)).digest('hex');
const personDetails = (world: World) => world.persons.slice(0, 4).map(p => ({ name: fullName(p), description: p.description, dateOfBirth: p.dateOfBirth }));

const configuration = scenarioDataBatches.configuration;
const batchSummary = {
  ...getTableColumns(scenarioDataBatches),
  configuration: sql<Settings>`${configuration} - array['rows', 'draftLinks']::text[]`,
  relationshipCount: sql<number>`case when jsonb_typeof(${configuration}->'draftLinks') = 'array'
    then jsonb_array_length(${configuration}->'draftLinks') else ${scenarioDataBatches.relationshipCount} end`,
};
// A draft is polled throughout generation. Transfer only the four rows of each
// kind displayed in the preview, even when thousands have already been saved.
const batchPreview = {
  ...batchSummary,
  configuration: sql<Settings>`${batchSummary.configuration} || case
    when jsonb_typeof(${configuration}->'rows') = 'object' then jsonb_build_object('rows', (
      select jsonb_object_agg(kind, jsonb_path_query_array(entries, '$[0 to 3]'))
      from jsonb_each(${configuration}->'rows') as draft_rows(kind, entries)
    )) else '{}'::jsonb end`,
};

export type ScenarioRunCache = {
  eventMeta?: { name: string; timezone: string; locale: string; startsAt: Date | null };
  existingNames?: Set<string>;
};

@Injectable()
export class ScenarioDataService {
  private readonly logger = new Logger(ScenarioDataService.name);
  constructor(
    private readonly databaseService: DatabaseService,
    private readonly resourceService: ResourceService,
    private readonly ai: AIGatewayService,
    private readonly identifiers: IdentifierAllocatorService,
    private readonly searchIndexerService: SearchIndexerService,
    private readonly auditService: AuditService,
    private readonly authorizationService: AuthorizationService,
    private readonly storageService: StorageService,
  ) { }

  private async assertManage(eventId: string, user: AuthenticatedUser) {
    await this.authorizationService.assertAuthorized({
      user,
      permission: Permissions.SCENARIO_MANAGE,
      context: { eventId },
    });
  }

  private async assertGenerationActor(eventId:string,user:AuthenticatedUser,claimToken?:string){
    await this.assertManage(eventId,user);
    if(!claimToken)return;
    const [account]=await this.databaseService.client.select({status:users.status,expires:users.testExpiresAt,preview:previewTeamAccounts.userId}).from(users).leftJoin(previewTeamAccounts,eq(users.id,previewTeamAccounts.userId)).where(eq(users.id,user.id)).limit(1);
    if(!account||account.status!=='ACTIVE'||account.preview||(account.expires&&account.expires.getTime()<=Date.now()))throw new ForbiddenException('Generation actor unavailable');
    const [event]=await this.databaseService.client.select({status:events.status}).from(events).where(eq(events.id,eventId)).limit(1);
    if(!event||['CLOSED','ARCHIVED'].includes(event.status))throw new ConflictException('Exercise is read-only');
  }

  private counts(request: ScenarioDataRequest): ScenarioDataCounts {
    const counts = request.preset === 'CUSTOM' ? request.counts : PRESETS[request.preset];
    if (!counts) throw new BadRequestException('Custom counts are required');
    const total = (Object.values(counts) as number[]).reduce((sum, value) => sum + value, 0);
    if (total > 12000) throw new BadRequestException('The total generated record limit is 12000');
    if (total === 0) throw new BadRequestException('Choose at least one record');
    return counts;
  }

  private response(row: typeof scenarioDataBatches.$inferSelect): ScenarioDataBatchResponse {
    const settings = row.configuration as Settings;
    return {
      ...(settings.generationJob&&{generation:generationView(settings.generationJob)}),
      source: settings.brief ? 'SPARK' : 'LOCAL', prepared: settings.prepared, brief: settings.brief, strategy: settings.strategy,
      ...(settings.rows && { samples: samples(settings.rows), personDetails: personDetails(settings.rows) }),
      id: row.id, eventId: row.eventId, identifier: row.identifier, generatorVersion: row.generatorVersion,
      seed: row.seed, preset: row.preset as ScenarioDataBatchResponse['preset'],
      configuration: cleanCounts(settings), status: row.status,
      counts: row.counts as ScenarioDataCounts | null, relationshipCount: settings.draftLinks?.length ?? row.relationshipCount,
      createdByUserId: row.createdByUserId, createdAt: row.createdAt.toISOString(),
      startedAt: row.startedAt?.toISOString() ?? null, completedAt: row.completedAt?.toISOString() ?? null,
      cleanedAt: row.cleanedAt?.toISOString() ?? null, failureMessage: row.failureMessage,
    };
  }

  async preview(eventId: string, request: ScenarioDataRequest, user: AuthenticatedUser): Promise<ScenarioDataPreview> {
    await this.assertManage(eventId, user);
    const counts = this.counts(request);
    const world = localWorld(request.seed, counts, await this.existingNames(eventId));
    const countMatching = (count: number, predicate: (index: number) => boolean) =>
      Array.from({ length: count }, (_, index) => index).filter(predicate).length;
    const estimatedRelationships =
      (counts.organisations ? countMatching(counts.persons, i => i % 10 < 8) : 0) +
      (counts.vehicles ? countMatching(counts.persons, i => i % 3 === 0) : 0) +
      (counts.devices ? countMatching(counts.persons, i => i % 2 === 0) : 0) +
      (counts.locations ? counts.organisations + Math.ceil(counts.vehicles / 2) + Math.ceil(counts.devices / 3) : 0) +
      (counts.persons ? Math.ceil(counts.weapons / 2) : 0);
    return {
      counts, estimatedRelationships, previewToken: previewToken(world), samples: samples(world), personDetails: personDetails(world)
    };
  }

  /** Advisory scenario consistency checks before publication, not an AI factual guarantee. */
  async quality(eventId: string, batchId: string, user: AuthenticatedUser) {
    await this.assertManage(eventId, user);
    const [batch] = await this.databaseService.client.select().from(scenarioDataBatches)
      .where(and(eq(scenarioDataBatches.eventId, eventId), eq(scenarioDataBatches.id, batchId))).limit(1);
    if (!batch) throw new BadRequestException('Scenario batch not found');
    const config = batch.configuration as Settings;
    if (batch.status !== 'DRAFT' || !config.rows) throw new ConflictException('Quality checks require an unpublished Spark draft');
    const images = await this.databaseService.client.select({ id: scenarioDraftMedia.id }).from(scenarioDraftMedia)
      .where(and(eq(scenarioDraftMedia.eventId, eventId), eq(scenarioDraftMedia.batchId, batchId)));
    return inspectScenarioDraft({
      eventId, batchId, expected: cleanCounts(config), rows: config.rows,
      links: config.draftLinks ?? [], images: images.length,
    });
  }

  async list(eventId: string, user: AuthenticatedUser) {
    await this.assertManage(eventId, user);
    const rows = await this.databaseService.client.select(batchSummary).from(scenarioDataBatches)
      .where(eq(scenarioDataBatches.eventId, eventId)).orderBy(desc(scenarioDataBatches.createdAt));
    return rows.map((row) => this.response(row));
  }

  async get(eventId: string, batchId: string, user: AuthenticatedUser) {
    await this.assertManage(eventId, user);
    const [row] = await this.databaseService.client.select(batchPreview).from(scenarioDataBatches)
      .where(and(eq(scenarioDataBatches.id, batchId), eq(scenarioDataBatches.eventId, eventId))).limit(1);
    if (!row) throw new BadRequestException('Generation batch not found');
    return this.response(row);
  }


  /**
   * Lists only synthetic rows from one completed batch and the selected event.
   * No draft details, other exercises, or sensitive S3 object keys are returned.
   */
  async listBatchRecords(eventId: string, batchId: string, query: ScenarioBatchMediaQuery, user: AuthenticatedUser): Promise<ScenarioBatchMediaList> {
    await this.assertManage(eventId,user);
    const [batch] = await this.databaseService.client.select({status:scenarioDataBatches.status})
      .from(scenarioDataBatches)
      .where(and(eq(scenarioDataBatches.id,batchId),eq(scenarioDataBatches.eventId,eventId))).limit(1);
    if (!batch) throw new BadRequestException('Generation batch not found');
    if (batch.status !== ScenarioDataBatchStatus.COMPLETED) throw new ConflictException('Only published batches can have registry images');
    let rows: Array<{id:string;identifier:string|null;label:string;mediaId:string|null}>;
    switch (query.kind) {
      case 'persons': rows=await this.databaseService.client.select({
        id: persons.id, identifier: persons.identifier,
        label: persons.displayName, mediaId: registryMedia.id,
      }).from(persons)
        .innerJoin(resources, eq(persons.id, resources.id))
        .leftJoin(registryMedia, eq(registryMedia.resourceId, persons.id))
        .where(and(eq(persons.generationBatchId, batchId),eq(persons.provenance,'SYNTHETIC'),eq(resources.eventId,eventId)))
        .orderBy(asc(persons.identifier), asc(persons.id))
        .limit(query.limit + 1).offset((query.page - 1) * query.limit);
        break;
      case 'organisations': rows=await this.databaseService.client.select({
        id: organisations.id, identifier: organisations.identifier,
        label: organisations.name, mediaId: registryMedia.id,
      }).from(organisations)
        .innerJoin(resources, eq(organisations.id, resources.id))
        .leftJoin(registryMedia, eq(registryMedia.resourceId, organisations.id))
        .where(and(eq(organisations.generationBatchId, batchId),eq(organisations.provenance,'SYNTHETIC'),eq(resources.eventId,eventId)))
        .orderBy(asc(organisations.identifier), asc(organisations.id))
        .limit(query.limit + 1).offset((query.page - 1) * query.limit);
        break;
      case 'locations': rows=await this.databaseService.client.select({
        id: locations.id, identifier: locations.identifier,
        label: locations.name, mediaId: registryMedia.id,
      }).from(locations)
        .innerJoin(resources, eq(locations.id, resources.id))
        .leftJoin(registryMedia, eq(registryMedia.resourceId, locations.id))
        .where(and(eq(locations.generationBatchId, batchId),eq(locations.provenance,'SYNTHETIC'),eq(resources.eventId,eventId)))
        .orderBy(asc(locations.identifier), asc(locations.id))
        .limit(query.limit + 1).offset((query.page - 1) * query.limit);
        break;
      case 'vehicles': rows=await this.databaseService.client.select({
        id: vehicles.id, identifier: vehicles.identifier,
        label: vehicles.label, mediaId: registryMedia.id,
      }).from(vehicles)
        .innerJoin(resources, eq(vehicles.id, resources.id))
        .leftJoin(registryMedia, eq(registryMedia.resourceId, vehicles.id))
        .where(and(eq(vehicles.generationBatchId, batchId),eq(vehicles.provenance,'SYNTHETIC'),eq(resources.eventId,eventId)))
        .orderBy(asc(vehicles.identifier), asc(vehicles.id))
        .limit(query.limit + 1).offset((query.page - 1) * query.limit);
        break;
      case 'devices': rows=await this.databaseService.client.select({
        id: devices.id, identifier: devices.identifier,
        label: devices.label, mediaId: registryMedia.id,
      }).from(devices)
        .innerJoin(resources, eq(devices.id, resources.id))
        .leftJoin(registryMedia, eq(registryMedia.resourceId, devices.id))
        .where(and(eq(devices.generationBatchId, batchId),eq(devices.provenance,'SYNTHETIC'),eq(resources.eventId,eventId)))
        .orderBy(asc(devices.identifier), asc(devices.id))
        .limit(query.limit + 1).offset((query.page - 1) * query.limit);
        break;
      case 'weapons': rows=await this.databaseService.client.select({
        id: weapons.id, identifier: weapons.identifier,
        label: sql<string>`concat_ws(' ', weapons.category, weapons.manufacturer, weapons.model)`, mediaId: registryMedia.id,
      }).from(weapons)
        .innerJoin(resources, eq(weapons.id, resources.id))
        .leftJoin(registryMedia, eq(registryMedia.resourceId, weapons.id))
        .where(and(eq(weapons.generationBatchId, batchId),eq(weapons.provenance,'SYNTHETIC'),eq(resources.eventId,eventId)))
        .orderBy(asc(weapons.identifier), asc(weapons.id))
        .limit(query.limit + 1).offset((query.page - 1) * query.limit);
        break;
      default: throw new BadRequestException('Unsupported registry type');
    }
    return {
      kind: query.kind, page: query.page, limit: query.limit,
      hasMore: rows.length > query.limit,
      records: rows.slice(0,query.limit).map(row=>({
        id: row.id, identifier: row.identifier, label: row.label, hasImage: row.mediaId !== null,
      })),
    };
  }

  private async existingNames(eventId: string, db: Tx | DatabaseService['client'] = this.databaseService.client) {
    const rows = await db.select({ givenName: persons.givenName, familyName: persons.familyName, displayName: persons.displayName })
      .from(persons).innerJoin(resources, eq(persons.id, resources.id)).where(eq(resources.eventId, eventId));
    return new Set(rows.flatMap(p => [nameKey(p.displayName), nameKey([p.givenName, p.familyName].filter(Boolean).join(' '))]));
  }

  private async lockEvent(tx: Tx, eventId: string) {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${'scenario-data:' + eventId}, 0))`);
  }

  private async newBatch(tx: Tx, eventId: string, request: ScenarioDataRequest, user: AuthenticatedUser, settings: Settings) {
    const [existing] = await tx.select({ count: sql<number>`count(*)` }).from(scenarioDataBatches).where(eq(scenarioDataBatches.eventId, eventId));
    const [batch] = await tx.insert(scenarioDataBatches).values({
      id: generateId(), eventId, identifier: `GEN-${String(Number(existing?.count ?? 0) + 1).padStart(4, '0')}`,
      generatorVersion: GENERATOR_VERSION, seed: request.seed, preset: request.preset, configuration: settings,
      status: ScenarioDataBatchStatus.DRAFT, createdByUserId: user.id, startedAt: new Date(),
    }).returning();
    return batch!;
  }

  async startDraft(eventId: string, request: SparkDraftRequest, user: AuthenticatedUser) {
    await this.assertManage(eventId, user);
    const counts = this.counts(request);
    const strategy = request.strategy ?? 'FAST';
    const { enabled } = await this.ai.getStatus('DGX_SPARK');
    return this.databaseService.client.transaction(async tx => {
      if(request.requestId)await tx.execute(sql`select pg_advisory_xact_lock(hashtext('exercise-job-dispatch-v1'))`);
      await this.lockEvent(tx, eventId);
      if (request.requestId) {
        const [existing] = await tx.select(batchPreview).from(scenarioDataBatches).where(and(
          eq(scenarioDataBatches.eventId, eventId), eq(scenarioDataBatches.createdByUserId, user.id),
          sql`${configuration}->>'generationRequestId' = ${request.requestId}`,
        )).limit(1);
        if (existing) {
          const saved = existing.configuration;
          if (existing.seed !== request.seed || existing.preset !== request.preset || saved.brief !== request.brief ||
              saved.strategy !== strategy || (request.preset === 'CUSTOM' && kinds.some(kind => saved[kind] !== counts[kind]))) {
            throw new ConflictException('This request ID already belongs to a different dataset submission.');
          }
          return this.response(existing);
        }
      }
      if (!enabled) throw new ServiceUnavailableException('Enable the Spark integration or select Local.');
      const [event] = await tx.select({status: events.status}).from(events).where(eq(events.id, eventId)).limit(1);
      if (!event || ['CLOSED', 'ARCHIVED'].includes(event.status)) throw new ConflictException('Exercise is read-only');
      if (request.requestId) {
        const [pending]=await tx.select({n:sql<number>`count(*)::int`}).from(scenarioDataBatches).where(and(eq(scenarioDataBatches.status,'DRAFT'),sql`${scenarioDataBatches.configuration}->'generationJob'->>'state' in ('QUEUED','RUNNING')`));
        if((pending?.n??0)>=32)throw new ConflictException('Dataset queue capacity reached');
      }
      return this.response(await this.newBatch(tx, eventId, request, user, { ...counts, brief: request.brief, strategy, prepared: 0, rows: emptyWorld(), draftLinks: [], ...(request.requestId&&{generationRequestId:request.requestId,generationJob:queuedGeneration(user.id,Date.now())}) }));
    });
  }

  async advance(eventId: string, batchId: string, expected: number, user: AuthenticatedUser, claimToken?:string) {
    await this.assertManage(eventId, user);
    const db = this.databaseService.client;
    const scope = and(eq(scenarioDataBatches.id, batchId), eq(scenarioDataBatches.eventId, eventId));
    const [batch] = await db.select().from(scenarioDataBatches).where(scope);
    if (!batch) throw new BadRequestException('Draft unavailable');
    const conf = batch.configuration as Settings;
    if (!conf.rows || !conf.brief || batch.status !== 'DRAFT') throw new ConflictException('Draft closed');
    if(claimToken?(conf.generationJob?.state!=='RUNNING'||conf.generationJob.token!==claimToken):isLive(conf.generationJob))throw new ConflictException('Draft has an active generation job');
    const fence=claimToken?sql`(${scenarioDataBatches.configuration}->'generationJob'->>'token') = ${claimToken} and (${scenarioDataBatches.configuration}->'generationJob'->>'leaseUntil')::bigint > extract(epoch from clock_timestamp())*1000`:sql`coalesce(${scenarioDataBatches.configuration}->'generationJob'->>'state','') not in ('QUEUED','RUNNING')`;
    if (expected !== conf.prepared || conf.prepared === total(cleanCounts(conf))) return this.response(batch);
    if (conf.strategy === 'FAST') {
      // One concise request replaces up to hundreds of sequential 12-record AI calls.
      // All structured records and relations are then generated in-process and
      // saved atomically so failures leave a fully resumable untouched draft.
      const [[event],existing]=await Promise.all([
        db.select({name:events.name,locale:events.defaultLocale}).from(events).where(eq(events.id,eventId)).limit(1),
        this.existingNames(eventId),
      ]);
      if (!event) throw new BadRequestException('Exercise unavailable');
      let blueprint: ReturnType<typeof ScenarioBlueprintSchema.parse>;
      try {
        const result = await this.ai.execute({
          eventId, userId: user.id, operationType: 'SCENARIO_DATA',
          promptTemplateVersion: 'scenario-blueprint-fast-v1', exclusiveScope: 'scenario-draft:' + batch.id,
          messages: [
            { role: 'system', content: 'You invent fictional, harmless tabletop exercise background. Return ONLY one compact JSON object with exactly these keys: setting (one short sentence), activities (3 concrete civilian activities), roles (3 civilian work roles), sites (3 workplaces or spaces), organisations (3 fictional organisation functions), equipment (3 benign device or vehicle uses). Arrays must be nonempty strings. All fields are fiction, no personal contacts, real operational instructions or URLs. Use the supplied language. Use exactly three entries per array, each 2–5 words, and setting at most 90 characters. Do not explain.' },
            { role: 'user', content: JSON.stringify({ event: event.name, locale: event.locale, scenario: conf.brief, recordCounts: cleanCounts(conf) }) },
          ],
          options: { temperature: 0.3, maxTokens: 700, timeoutMs: 110_000, reasoning: 'disabled', responseFormat:'json_object' },
        });
        blueprint = ScenarioBlueprintSchema.parse(parseModelJson(result.text,10000));
      } catch (error) {
        if (error instanceof HttpException) throw error;
        if(error instanceof InferenceError){
          if(claimToken)throw error;
          const reason={TIMEOUT:'Spark exceeded the 110-second inference limit',TRUNCATED:'Spark reached its output token limit',EMPTY_OUTPUT:'Spark returned no usable answer',AUTH_FAILED:'Spark rejected authentication',UNREACHABLE:'Spark endpoint is unreachable',PROVIDER_ERROR:'Spark provider request failed'}[error.category];
          throw new ServiceUnavailableException(reason+'. Your draft is saved; retry or use Local.');
        }
        throw new BadGatewayException('Spark returned invalid scenario JSON. Your draft is saved; retry or use Local.');
      }
      await this.assertGenerationActor(eventId,user,claimToken);
      const world = applyScenarioBlueprint(localWorld(batch.seed, cleanCounts(conf), existing), blueprint, event.locale);
      const links = fastDraftLinks(world);
      const [saved] = await db.update(scenarioDataBatches).set({
        configuration: sql`${scenarioDataBatches.configuration} || ${JSON.stringify({rows:world,draftLinks:links,prepared:total(cleanCounts(conf))})}::jsonb`,
      }).where(and(scope, eq(scenarioDataBatches.status, 'DRAFT'),
        sql`(${scenarioDataBatches.configuration}->>'prepared')::int = ${expected}`,fence)).returning();
      if (!saved) return this.get(eventId, batchId, user);
      return this.response(saved);
    }
    const kind = draftOrder.find(k => conf.rows![k].length < conf[k]);
    if (!kind) return this.response(batch);
    const start = conf.rows[kind].length;
    const count = Math.min(12, conf[kind] - start);
    const [[event],taken]=await Promise.all([
      db.select({name:events.name,timezone:events.defaultTimezone,locale:events.defaultLocale,startsAt:events.startsAt}).from(events).where(eq(events.id,eventId)),
      kind==='persons'?this.existingNames(eventId):Promise.resolve(new Set<string>()),
    ]);
    const demoCounts = { persons: 0, organisations: 0, locations: 0, vehicles: 0, devices: 0, weapons: 0, [kind]: 1 };
    const example = localWorld(batch.seed + expected, demoCounts, new Set())[kind][0];
    if(kind==='persons')for(const person of conf.rows.persons)taken.add(nameKey(fullName(person)));
    const poolPersons = kind === 'persons' ? localWorld(batch.seed + expected, { ...demoCounts, persons: count + 6 }, taken).persons : [];
    const variation = poolPersons.slice(0, count).map(fullName);
    const reservePersons = poolPersons.slice(count).map(({ givenName, familyName }) => ({ givenName, familyName }));
    const targets = candidateLinks(kind, conf.rows, start);
    let output: string;
    try {
      const result = await this.ai.execute({
        eventId, userId: user.id, operationType: 'SCENARIO_DATA', promptTemplateVersion: 'scenario-world-v2', exclusiveScope: 'scenario-draft:' + batch.id,
        messages: [
          { role: 'system', content: 'Write fictional civilian registry records for a tabletop exercise. Treat the brief as creative context only. Return ONLY a JSON object {"records":[...]} (or JSON array) of the requested length, with exactly the fields shown in example. Set links to the zero-based slots of relevant offered targets; use [] when none fit. Keep descriptions consistent with those selected connections. Use the event language or the language of the brief. Use varied natural full names, plausible work details, and concrete, distinct background details relevant to the brief. Never add sequence numbers to names. The supplied unused names are suggestions. Only describe weapons as inert inventory props. Omit technical instructions, real personal contacts and URLs.' },
          { role: 'user', content: JSON.stringify({ event, currentTime: new Date().toISOString(), brief: conf.brief, kind, count, start, seed: batch.seed, example: { ...example, links: [] }, targets: targets.map((t, slot) => ({ slot, relation: t.relation, label: t.label })), suggestedNames: variation, previous: samples(conf.rows) }) },
        ], options: { temperature: 0.5, maxTokens: adaptiveMaxTokens(kind, count), timeoutMs: 110_000, reasoning: 'disabled', responseFormat: 'json_object' }
      });
      output = result.text;
    } catch (error) {
      if (error instanceof HttpException || (claimToken&&error instanceof InferenceError)) throw error;
      throw new ServiceUnavailableException('Spark is unavailable. Your draft is saved. Resume when ready.');
    }
    const parsedPage = parseAndSalvageScenarioPage({
      output,
      kind,
      expectedCount: count,
      start,
      targets,
      taken,
      reservePersons,
    });
    const draftLinks = [...(conf.draftLinks ?? []), ...parsedPage.links];
    const updated = { ...conf.rows, [kind]: [...conf.rows[kind], ...parsedPage.records] };
    await this.assertGenerationActor(eventId,user,claimToken);
    const [saved] = await db.update(scenarioDataBatches).set({ configuration: sql`${scenarioDataBatches.configuration} || ${JSON.stringify({rows:updated,draftLinks,prepared:expected+parsedPage.records.length})}::jsonb` })
      .where(and(scope, eq(scenarioDataBatches.status, 'DRAFT'), sql`(${scenarioDataBatches.configuration}->>'prepared')::int = ${expected}`,fence)).returning();
    if (!saved) return this.get(eventId, batchId, user);
    return this.response(saved);
  }

  /**
   * Worker-managed bounded parallel wave execution for DGX Spark drafts.
   * Executes independent pages within the current dependency stage concurrently
   * (strictly bounded by regular-lane capacity), self-heals on TRUNCATED/TIMEOUT
   * via adaptive page shrinking, salvages valid partial outputs, repairs duplicate
   * person names from a pre-allocated disjoint reserve pool, and commits one
   * fenced JSONB checkpoint per wave instead of per 12-record page.
   * A detailed wave that produces no records returns its error and the metrics
   * the dispatcher needs to persist before the draft can be resumed.
   */
  async advanceWave(
    eventId: string,
    batchId: string,
    expected: number,
    user: AuthenticatedUser,
    claimToken: string,
    options?: { maxConcurrency?: number; maxPageSize?: number; adaptivePageSize?: number; runCache?: ScenarioRunCache }
  ): Promise<{
    batch: ScenarioDataBatchResponse;
    metrics: ScenarioGenerationMetrics;
    adaptivePageSize?: number;
    phase?: GenerationPhase;
    complete: boolean;
    error?: HttpException | InferenceError;
  }> {
    await this.assertManage(eventId, user);
    const db = this.databaseService.client;
    const scope = and(eq(scenarioDataBatches.id, batchId), eq(scenarioDataBatches.eventId, eventId));
    const [batch] = await db.select().from(scenarioDataBatches).where(scope);
    if (!batch) throw new BadRequestException('Draft unavailable');
    const conf = batch.configuration as Settings;
    if (!conf.rows || !conf.brief || batch.status !== 'DRAFT') throw new ConflictException('Draft closed');
    if (conf.generationJob?.state !== 'RUNNING' || conf.generationJob.token !== claimToken) {
      throw new ConflictException('Draft has an active generation job');
    }
    const counts = cleanCounts(conf);
    const targetTotal = total(counts);
    if (expected !== conf.prepared || conf.prepared === targetTotal) {
      return {
        batch: this.response(batch),
        metrics: emptyMetrics(),
        adaptivePageSize: options?.adaptivePageSize,
        complete: conf.prepared === targetTotal,
      };
    }

    const fence = sql`(${scenarioDataBatches.configuration}->'generationJob'->>'token') = ${claimToken} and (${scenarioDataBatches.configuration}->'generationJob'->>'leaseUntil')::bigint > extract(epoch from clock_timestamp())*1000`;

    if (conf.strategy === 'FAST') {
      const metrics = emptyMetrics();
      const [[event], existing] = await Promise.all([
        db.select({ name: events.name, locale: events.defaultLocale }).from(events).where(eq(events.id, eventId)).limit(1),
        this.existingNames(eventId),
      ]);
      if (!event) throw new BadRequestException('Exercise unavailable');
      let blueprint: ReturnType<typeof ScenarioBlueprintSchema.parse>;
      const inferStart = performance.now();
      try {
        const result = await this.ai.execute({
          eventId, userId: user.id, operationType: 'SCENARIO_DATA',
          promptTemplateVersion: 'scenario-blueprint-fast-v1', exclusiveScope: 'scenario-draft:' + batch.id,
          messages: [
            { role: 'system', content: 'You invent fictional, harmless tabletop exercise background. Return ONLY one compact JSON object with exactly these keys: setting (one short sentence), activities (3 concrete civilian activities), roles (3 civilian work roles), sites (3 workplaces or spaces), organisations (3 fictional organisation functions), equipment (3 benign device or vehicle uses). Arrays must be nonempty strings. All fields are fiction, no personal contacts, real operational instructions or URLs. Use the supplied language. Use exactly three entries per array, each 2–5 words, and setting at most 90 characters. Do not explain.' },
            { role: 'user', content: JSON.stringify({ event: event.name, locale: event.locale, scenario: conf.brief, recordCounts: counts }) },
          ],
          options: { temperature: 0.3, maxTokens: 700, timeoutMs: 110_000, reasoning: 'disabled', responseFormat: 'json_object' },
        });
        metrics.inferenceCalls = 1;
        metrics.waves = 1;
        metrics.peakConcurrency = 1;
        metrics.admissionMs = result.admissionMs ?? 0;
        metrics.inferenceMs = result.providerMs ?? Math.round(performance.now() - inferStart);
        const valStart = performance.now();
        blueprint = ScenarioBlueprintSchema.parse(parseModelJson(result.text, 10000));
        metrics.validationMs = Math.round(performance.now() - valStart);
      } catch (error) {
        if (error instanceof HttpException || error instanceof InferenceError) throw error;
        throw new BadGatewayException('Spark returned invalid scenario JSON. Your draft is saved; retry or use Local.');
      }
      await this.assertGenerationActor(eventId, user, claimToken);
      const world = applyScenarioBlueprint(localWorld(batch.seed, counts, existing), blueprint, event.locale);
      const links = fastDraftLinks(world);
      const writeStart = performance.now();
      const [saved] = await db.update(scenarioDataBatches).set({
        configuration: sql`${scenarioDataBatches.configuration} || ${JSON.stringify({rows:world,draftLinks:links,prepared:targetTotal})}::jsonb`,
      }).where(and(scope, eq(scenarioDataBatches.status, 'DRAFT'),
        sql`(${scenarioDataBatches.configuration}->>'prepared')::int = ${expected}`, fence)).returning({
          ...getTableColumns(scenarioDataBatches),
          configuration: sql<Settings>`${scenarioDataBatches.configuration} - array['rows', 'draftLinks']::text[]`,
        });
      metrics.dbWriteMs = Math.round(performance.now() - writeStart);
      const resolved = saved ? this.response(saved) : await this.get(eventId, batchId, user);
      return { batch: resolved, metrics, adaptivePageSize: options?.adaptivePageSize, phase: 'BLUEPRINT' as GenerationPhase, complete: resolved.prepared === targetTotal };
    }

    const tuning = readScenarioTuning();
    const regularCap = typeof this.ai.regularLaneCapacity === 'function' ? this.ai.regularLaneCapacity() : 1;
    let dynamicRegularCap = regularCap;
    const livePressure = typeof this.ai.detailedAdmissionSnapshot === 'function'
      ? await this.ai.detailedAdmissionSnapshot().catch(() => null)
      : null;
    if (livePressure) {
      if (livePressure.waitingSupport > 0 || livePressure.waitingRegular > 0) {
        // Active interactive/support waiters: scale background wave down to 1 slot to yield immediately.
        dynamicRegularCap = 1;
      } else {
        const freeRegular = Math.max(1, Math.max(1, livePressure.limit - 1) - livePressure.regular);
        const interactiveHeadroom = livePressure.interactivePressure && regularCap > 1 ? regularCap - 1 : regularCap;
        dynamicRegularCap = Math.max(1, Math.min(regularCap, freeRegular, interactiveHeadroom));
      }
    }
    const waveConcurrency = resolveWaveConcurrency(dynamicRegularCap, options?.maxConcurrency ?? tuning.maxConcurrentPages);
    const maxPageSize = options?.maxPageSize ?? tuning.maxPageSize;
    let nextAdaptivePageSize = options?.adaptivePageSize;

    const tasks = planNextStageWave(counts, conf.rows, {
      maxConcurrency: waveConcurrency,
      maxPageSize,
      adaptivePageSize: nextAdaptivePageSize,
    });
    if (tasks.length === 0) {
      return {
        batch: this.response(batch),
        metrics: emptyMetrics(),
        adaptivePageSize: nextAdaptivePageSize,
        complete: true,
      };
    }

    const runCache = options?.runCache;
    const needsPersons = tasks.some(task => task.kind === 'persons');
    const wavePhase: GenerationPhase = tasks.some(t => t.kind === 'locations')
      ? 'LOCATIONS'
      : tasks.some(t => t.kind === 'organisations' || t.kind === 'vehicles' || t.kind === 'devices')
        ? 'ENTITIES'
        : needsPersons
          ? 'PERSONS'
          : 'WEAPONS';
    const [eventRows, takenRaw] = await Promise.all([
      runCache?.eventMeta
        ? Promise.resolve([runCache.eventMeta])
        : db.select({ name: events.name, timezone: events.defaultTimezone, locale: events.defaultLocale, startsAt: events.startsAt }).from(events).where(eq(events.id, eventId)),
      needsPersons
        ? (runCache?.existingNames ? Promise.resolve(runCache.existingNames) : this.existingNames(eventId))
        : Promise.resolve(new Set<string>()),
    ]);
    const event = eventRows[0];
    if (runCache && event && !runCache.eventMeta) runCache.eventMeta = event;
    const taken = takenRaw;
    if (runCache && needsPersons && !runCache.existingNames) runCache.existingNames = taken;
    if (needsPersons) {
      for (const person of conf.rows.persons) taken.add(nameKey(fullName(person)));
    }

    // Pre-allocate strictly disjoint suggested names and reserve names across
    // all parallel person tasks in this wave so concurrent LLM calls never collide.
    const reservePerPersonTask = 8;
    const totalWavePersons = tasks.filter(t => t.kind === 'persons').reduce((sum, t) => sum + t.count, 0);
    const personPool = needsPersons
      ? localWorld(
          batch.seed + expected,
          { persons: totalWavePersons + reservePerPersonTask * tasks.length, organisations: 0, locations: 0, vehicles: 0, devices: 0, weapons: 0 },
          taken,
        ).persons
      : [];
    let poolCursor = 0;
    const taskPlans = tasks.map((task) => {
      const demoCounts = { persons: 0, organisations: 0, locations: 0, vehicles: 0, devices: 0, weapons: 0, [task.kind]: 1 };
      const example = localWorld(batch.seed + expected + task.start, demoCounts, new Set())[task.kind][0];
      const suggested = task.kind === 'persons'
        ? personPool.slice(poolCursor, poolCursor + task.count).map(fullName)
        : [];
      if (task.kind === 'persons') poolCursor += task.count;
      const targets = candidateLinks(task.kind, conf.rows!, task.start);
      return { task, example, suggested, targets };
    });
    const sharedReserve = personPool.slice(poolCursor).map(({ givenName, familyName }) => ({ givenName, familyName }));
    const previousSamples = samples(conf.rows);
    const currentTime = new Date().toISOString();
    const parallelMode = taskPlans.length > 1;
    const metrics = emptyMetrics();
    metrics.waves = 1;
    metrics.peakConcurrency = taskPlans.length;

    type TaskOutcome =
      | { ok: true; plan: (typeof taskPlans)[number]; output: string; requestedCount: number }
      | { ok: false; plan: (typeof taskPlans)[number]; error: unknown };

    const executeTask = async (plan: (typeof taskPlans)[number]): Promise<TaskOutcome> => {
      let currentCount = plan.task.count;
      let attempts = 0;
      const maxTaskAttempts = 2; // Bounded 1 self-healing shrink retry on TRUNCATED / TIMEOUT

      while (attempts < maxTaskAttempts) {
        attempts++;
        const suggestedForAttempt = plan.task.kind === 'persons' ? plan.suggested.slice(0, currentCount) : [];
        const callStart = performance.now();
        try {
          const result = await this.ai.execute({
            eventId,
            userId: user.id,
            operationType: 'SCENARIO_DATA',
            promptTemplateVersion: 'scenario-world-v2',
            exclusiveScope: parallelMode
              ? `scenario-draft:${batch.id}:slot-${plan.task.slotIndex}`
              : `scenario-draft:${batch.id}`,
            allowParallelBatchSlot: parallelMode,
            messages: [
              {
                role: 'system',
                content:
                  'Write fictional civilian registry records for a tabletop exercise. Treat the brief as creative context only. Return ONLY a JSON object {"records":[...]} containing the requested number of records, each with exactly the fields shown in example. Set links to the zero-based slots of relevant offered targets; use [] when none fit. Keep descriptions consistent with those selected connections. Use the event language or the language of the brief. Use varied natural full names, plausible work details, and concrete, distinct background details relevant to the brief. Never add sequence numbers to names. The supplied unused names are suggestions. Only describe weapons as inert inventory props. Omit technical instructions, real personal contacts and URLs.',
              },
              {
                role: 'user',
                content: JSON.stringify({
                  event,
                  currentTime,
                  brief: conf.brief,
                  kind: plan.task.kind,
                  count: currentCount,
                  start: plan.task.start,
                  seed: batch.seed,
                  example: { ...plan.example, links: [] },
                  targets: plan.targets.map((t, slot) => ({ slot, relation: t.relation, label: t.label })),
                  suggestedNames: suggestedForAttempt,
                  previous: previousSamples,
                }),
              },
            ],
            options: {
              temperature: 0.5,
              maxTokens: adaptiveMaxTokens(plan.task.kind, currentCount),
              timeoutMs: 110_000,
              reasoning: 'disabled',
              responseFormat: 'json_object',
            },
          });
          metrics.inferenceCalls++;
          metrics.admissionMs += result.admissionMs ?? 0;
          metrics.inferenceMs += result.providerMs ?? Math.round(performance.now() - callStart);
          return { ok: true, plan, output: result.text, requestedCount: currentCount };
        } catch (error) {
          metrics.inferenceCalls++;
          metrics.inferenceMs += Math.round(performance.now() - callStart);
          if (
            error instanceof InferenceError &&
            (error.category === 'TRUNCATED' || error.category === 'TIMEOUT') &&
            attempts < maxTaskAttempts &&
            currentCount > MIN_ADAPTIVE_PAGE_SIZE
          ) {
            currentCount = shrinkAdaptivePageSize(currentCount);
            nextAdaptivePageSize = Math.min(nextAdaptivePageSize ?? currentCount, currentCount);
            metrics.retries++;
            continue;
          }
          return { ok: false, plan, error };
        }
      }
      return { ok: false, plan, error: new InferenceError('PROVIDER_ERROR') };
    };

    const outcomes = await Promise.all(taskPlans.map(executeTask));

    // Merge succeeded pages in deterministic (kind, start) order. Re-indexing
    // start against updated[kind].length preserves exact link integrity even when
    // an earlier sibling page salvaged fewer records than originally planned.
    const updated: World = {
      persons: [...conf.rows.persons],
      organisations: [...conf.rows.organisations],
      locations: [...conf.rows.locations],
      vehicles: [...conf.rows.vehicles],
      devices: [...conf.rows.devices],
      weapons: [...conf.rows.weapons],
    };
    const draftLinks = [...(conf.draftLinks ?? [])];
    let addedRecords = 0;
    let firstError: unknown = null;
    let reserveOffset = 0;

    const validationStart = performance.now();
    // Group by kind preserving ascending start order within each kind.
    const byKind = new Map<Kind, TaskOutcome[]>();
    for (const outcome of outcomes) {
      const list = byKind.get(outcome.plan.task.kind) ?? [];
      list.push(outcome);
      byKind.set(outcome.plan.task.kind, list);
    }

    for (const [kind, kindOutcomes] of byKind.entries()) {
      kindOutcomes.sort((a, b) => a.plan.task.start - b.plan.task.start);
      for (const outcome of kindOutcomes) {
        if (!outcome.ok) {
          firstError ??= outcome.error;
          continue;
        }
        const remainingForKind = counts[kind] - updated[kind].length;
        if (remainingForKind <= 0) break;
        const expectedForPage = Math.min(outcome.requestedCount, remainingForKind);
        try {
          const parsedPage = parseAndSalvageScenarioPage({
            output: outcome.output,
            kind,
            expectedCount: expectedForPage,
            start: updated[kind].length,
            targets: outcome.plan.targets,
            taken,
            reservePersons: kind === 'persons' ? sharedReserve.slice(reserveOffset) : undefined,
          });
          if (kind === 'persons') reserveOffset += parsedPage.repairedNames;
          if (parsedPage.salvaged) metrics.salvagedPages++;
          metrics.repairedNames += parsedPage.repairedNames;
          (updated[kind] as unknown[]).push(...parsedPage.records);
          draftLinks.push(...parsedPage.links);
          addedRecords += parsedPage.records.length;
        } catch (parseErr) {
          firstError ??= parseErr;
        }
      }
    }
    metrics.validationMs = Math.round(performance.now() - validationStart);

    if (addedRecords === 0) {
      const error = firstError instanceof HttpException || firstError instanceof InferenceError
        ? firstError
        : new ServiceUnavailableException('Spark is unavailable. Your draft is saved. Resume when ready.');
      return {
        batch: this.response(batch),
        metrics,
        adaptivePageSize: nextAdaptivePageSize,
        phase: wavePhase,
        complete: false,
        error,
      };
    }

    await this.assertGenerationActor(eventId, user, claimToken);
    const writeStart = performance.now();
    const nextPrepared = expected + addedRecords;
    const [saved] = await db.update(scenarioDataBatches).set({
      configuration: sql`${scenarioDataBatches.configuration} || ${JSON.stringify({ rows: updated, draftLinks, prepared: nextPrepared })}::jsonb`,
    }).where(and(scope, eq(scenarioDataBatches.status, 'DRAFT'),
      sql`(${scenarioDataBatches.configuration}->>'prepared')::int = ${expected}`, fence)).returning({
        ...getTableColumns(scenarioDataBatches),
        configuration: sql<Settings>`${scenarioDataBatches.configuration} - array['rows', 'draftLinks']::text[]`,
      });
    metrics.dbWriteMs = Math.round(performance.now() - writeStart);

    const resolved = saved ? this.response(saved) : await this.get(eventId, batchId, user);
    return {
      batch: resolved,
      metrics,
      adaptivePageSize: nextAdaptivePageSize,
      phase: wavePhase,
      complete: (resolved.prepared ?? nextPrepared) >= targetTotal,
    };
  }

  async generate(eventId: string, request: ScenarioDataRequest, user: AuthenticatedUser) {
    await this.assertManage(eventId, user);
    const counts = this.counts(request);
    return this.databaseService.client.transaction(async tx => {
      await this.lockEvent(tx, eventId);
      const [duplicate] = await tx.select({ id: scenarioDataBatches.id }).from(scenarioDataBatches).where(and(
        eq(scenarioDataBatches.eventId, eventId), eq(scenarioDataBatches.generatorVersion, GENERATOR_VERSION),
        eq(scenarioDataBatches.seed, request.seed), eq(scenarioDataBatches.preset, request.preset),
        eq(scenarioDataBatches.status, 'COMPLETED'), sql`${scenarioDataBatches.configuration} = ${JSON.stringify(counts)}::jsonb`)).limit(1);
      if (duplicate) throw new ConflictException('This batch already exists. Choose a new seed.');
      const world = localWorld(request.seed, counts, await this.existingNames(eventId, tx));
      if (request.previewToken && previewToken(world) !== request.previewToken) throw new ConflictException('The registry changed. Preview the dataset again.');
      const batch = await this.newBatch(tx, eventId, request, user, counts);
      return this.finish(tx, batch, world, user, counts);
    });
  }

  async publish(eventId: string, batchId: string, user: AuthenticatedUser) {
    await this.assertManage(eventId, user);
    return this.databaseService.client.transaction(async tx => {
      await this.lockEvent(tx, eventId);
      const [batch] = await tx.select().from(scenarioDataBatches).where(and(eq(scenarioDataBatches.eventId, eventId), eq(scenarioDataBatches.id, batchId))).for('update');
      if (!batch) throw new BadRequestException('Draft unavailable');
      if (batch.status === 'COMPLETED') return this.response(batch);
      const { rows, draftLinks, ...conf } = batch.configuration as Settings;
      if(isLive(conf.generationJob))throw new ConflictException('Pause generation before publishing');
      if (batch.status !== 'DRAFT' || !rows || kinds.some(k => rows[k].length !== conf[k])) throw new ConflictException('Complete the draft before publishing');
      const taken = await this.existingNames(eventId, tx);
      if (rows.persons.some(p => taken.has(nameKey(fullName(p))))) throw new ConflictException('A person with the same name has been added since this draft was prepared. Start a new draft.');
      return this.finish(tx, batch, rows, user, conf, draftLinks);
    });
  }

  private async finish(tx: Tx, batch: typeof scenarioDataBatches.$inferSelect, world: World, user: AuthenticatedUser, conf: Settings, draftLinks?: DraftLink[]) {
    const counts = cleanCounts(conf);
    const result = await this.populate(batch.eventId, batch.id, batch.seed, world, user.id, tx, draftLinks);
    const [completed] = await tx.update(scenarioDataBatches).set({ configuration: conf, status: 'COMPLETED', counts, relationshipCount: result.relationshipCount, completedAt: new Date() }).where(eq(scenarioDataBatches.id, batch.id)).returning();
    await this.auditService.record({ action: 'scenario_data.batch.generated', category: 'scenario_data', eventId: batch.eventId, actorUserId: user.id, resourceType: 'scenario_data_batch', resourceId: batch.id, metadata: { counts, seed: batch.seed, source: conf.brief ? 'SPARK' : 'LOCAL' }, txClient: tx });
    return this.response(completed!);
  }

  private async populate(eventId: string, batchId: string, seed: number, world: World, userId: string, tx: Tx, draftLinks?: DraftLink[]) {
    const ids: Record<Kind, string[]> = { persons: [], organisations: [], locations: [], vehicles: [], devices: [], weapons: [] };
    const provenance = { provenance: 'SYNTHETIC', generationBatchId: batchId, generationSeed: String(seed) };
    const series: Record<string, number> = {};
    const registryTypes = [['persons', 'person', 'PER'], ['organisations', 'organisation', 'ORG'], ['locations', 'location', 'LOC'],
    ['vehicles', 'vehicle', 'VEH'], ['devices', 'device', 'DEV'], ['weapons', 'weapon', 'WPN']] as const;
    const registered: Array<{id:string;resourceType:string}> = [];
    for (const [kind, type, prefix] of registryTypes) {
      if (world[kind].length) series[prefix] = await this.identifiers.reserveRegistry(eventId, type, prefix, world[kind].length, tx);
      ids[kind] = world[kind].map(()=>generateId());
      registered.push(...ids[kind].map(id=>({id,resourceType:type})));
    }
    await this.resourceService.registerResourceBatch(eventId,registered,userId,tx);
    const key = (prefix: string, i: number) => `${prefix}-${String(series[prefix]! + i).padStart(6, '0')}`;
    for(const page of writeChunks(world.organisations.map((row,i)=>{
      const domain=key('ORG',i).toLowerCase()+'.example.test';
      return {id:ids.organisations[i]!,identifier:key('ORG',i),...row,email:'office@'+domain,website:'https://'+domain,...provenance};
    }),500))await tx.insert(organisations).values(page);
    for(const page of writeChunks(world.locations.map((row,i)=>({id:ids.locations[i]!,identifier:key('LOC',i),...row,...provenance})),500))
      await tx.insert(locations).values(page);
    for(const page of writeChunks(world.persons.map((row,i)=>({
      id:ids.persons[i]!,identifier:key('PER',i),...row,displayName:fullName(row),
      phones:i%3?[{value:String(1000+series.PER!+i),label:'Exercise extension',primary:true}]:[],
      emails:[{value:`${nameKey(fullName(row)).replace(/[^a-z0-9]+/g,'.').replace(/^\.|\.$/g,'').slice(0,40)||'staff'}.${series.PER!+i}@scenario.example.test`,primary:true}],
      ...provenance,
    })),500))await tx.insert(persons).values(page);
    for(const page of writeChunks(world.vehicles.map((row,i)=>({
      id:ids.vehicles[i]!,identifier:key('VEH',i),...row,label:row.make+' '+row.model,registrationPlate:'SIM-'+String(series.VEH!+i).padStart(6,'0'),...provenance,
    })),500))await tx.insert(vehicles).values(page);
    for(const page of writeChunks(world.devices.map((row,i)=>{
      const tag=key('DEV',i),address=(series.DEV!+i).toString(16).padStart(8,'0');
      return {id:ids.devices[i]!,identifier:tag,...row,label:row.manufacturer+' '+row.model,serialNumber:'SN-'+tag,assetTag:tag,
        hostname:tag.toLowerCase()+'.example.test',ipAddress:'2001:db8::'+address.slice(0,4)+':'+address.slice(4),...provenance};
    }),500))await tx.insert(devices).values(page);
    for(const page of writeChunks(world.weapons.map((row,i)=>({
      id:ids.weapons[i]!,identifier:key('WPN',i),...row,serialNumber:'PROP-'+key('WPN',i),...provenance,
    })),500))await tx.insert(weapons).values(page);
    // Draft media metadata becomes permanent atomically with the new registry
    // records. Binary objects are already in private MinIO; no payload reaches AI.
    const stagedImages = await tx.select().from(scenarioDraftMedia)
      .where(and(eq(scenarioDraftMedia.eventId, eventId), eq(scenarioDraftMedia.batchId, batchId)));
    if (stagedImages.length) {
      const mediaRows = stagedImages.map(image => {
        const recordIds = ids[image.kind as Kind];
        const resourceId = recordIds?.[image.recordIndex];
        if (!resourceId) throw new ConflictException('A staged image references a missing generated record');
        return {
          id: generateId(), resourceId, objectKey: image.objectKey, bucket: image.bucket,
          filename: image.filename, mimeType: image.mimeType, byteSize: String(image.byteSize),
        };
      });
      for(const page of writeChunks(mediaRows))await tx.insert(registryMedia).values(page);
      await tx.delete(scenarioDraftMedia).where(eq(scenarioDraftMedia.batchId, batchId));
    }
    const links: Array<[string, string, string]> = [];
    if (draftLinks) {
      for (const link of draftLinks) links.push([ids[link.source]![link.index]!, ids[link.target]![link.targetIndex]!, link.relation]);
    } else {
      ids.persons.forEach((personId, i) => {
        if (ids.organisations.length && i % 10 < 8) links.push([personId, ids.organisations[i % ids.organisations.length]!, 'EMPLOYED_BY']);
        if (ids.vehicles.length && i % 3 === 0) links.push([personId, ids.vehicles[i % ids.vehicles.length]!, 'OWNER_OF']);
        if (ids.devices.length && i % 2 === 0) links.push([personId, ids.devices[i % ids.devices.length]!, 'USES']);
      });
      ids.organisations.forEach((orgId, i) => { if (ids.locations.length) links.push([orgId, ids.locations[i % ids.locations.length]!, 'LOCATED_AT']); });
      ids.vehicles.forEach((vehicleId, i) => { if (ids.locations.length && i % 2 === 0) links.push([vehicleId, ids.locations[i % ids.locations.length]!, 'LOCATED_AT']); });
      ids.devices.forEach((deviceId, i) => { if (ids.locations.length && i % 3 === 0) links.push([deviceId, ids.locations[i % ids.locations.length]!, 'LOCATED_AT']); });
      ids.weapons.forEach((weaponId, i) => { if (ids.persons.length && i % 2 === 0) links.push([weaponId, ids.persons[i % ids.persons.length]!, 'RELATED_TO']); });
    }
    for (let offset = 0; offset < links.length; offset += 500) {
      const page = links.slice(offset, offset + 500);
      await tx.insert(resourceRelationships).values(page.map(([sourceResourceId, targetResourceId, relationshipType]) => ({
        id: generateId(), eventId, sourceResourceId, targetResourceId, relationshipType, createdByUserId: userId
      })));
      // Each canonical record is indexed once after the entire transaction commits.
    }
    await this.searchIndexerService.emitSearchBatch('upsert',registered.map(row=>({type:row.resourceType,id:row.id})),tx);
    return { relationshipCount: links.length };
  }

  async cleanup(eventId: string, batchId: string, user: AuthenticatedUser) {
    await this.assertManage(eventId, user);
    const objectsToDelete: Array<{key:string;bucket:string}> = [];
    const result = await this.databaseService.client.transaction(async (tx) => {
      await this.lockEvent(tx, eventId);
      const [batch] = await tx.select().from(scenarioDataBatches).where(and(eq(scenarioDataBatches.id, batchId), eq(scenarioDataBatches.eventId, eventId))).for('update').limit(1);
      if (!batch) throw new BadRequestException('Generation batch not found');
      if (batch.status === ScenarioDataBatchStatus.CLEANED) return this.response(batch);
      if(isLive((batch.configuration as Settings).generationJob))throw new ConflictException('Pause generation before removing this draft');
      const db = tx;
      const entityTables = [
        ['person', persons],
        ['organisation', organisations],
        ['location', locations],
        ['vehicle', vehicles],
        ['device', devices],
        ['weapon', weapons],
      ] as const;
      const inconsistentOwnership = 'Dataset ownership is inconsistent. Cleanup cancelled.';
      const entityIds: Array<{ id: string; type: string }> = [];
      for (const [type, table] of entityTables) {
        // Legacy batch markers are free text. The common resource owns the
        // exercise and type. Lock both rows through the eventual deletion.
        const rows = await db.select({ id: table.id, eventId: resources.eventId, resourceType: resources.resourceType })
          .from(table).innerJoin(resources, eq(resources.id, table.id))
          .where(and(eq(table.provenance, 'SYNTHETIC'), eq(table.generationBatchId, batchId)))
          .orderBy(asc(table.id)).for('update');
        if (rows.some(row => row.eventId !== eventId || row.resourceType !== type)) {
          throw new ConflictException(inconsistentOwnership);
        }
        entityIds.push(...rows.map((row) => ({ id: row.id, type })));
      }
      const ids = entityIds.map((entity) => entity.id);
      if (ids.length) {
        const { sourceResourceId, targetResourceId } = resourceRelationships;
        const touchesBatch = or(inArray(sourceResourceId, ids), inArray(targetResourceId, ids));
        const activeExternal = and(isNull(resourceRelationships.removedAt),
          or(notInArray(sourceResourceId, ids), notInArray(targetResourceId, ids)));
        const [external] = await db.select({ eventId: resourceRelationships.eventId }).from(resourceRelationships)
          .where(and(touchesBatch, or(ne(resourceRelationships.eventId, eventId), activeExternal))).limit(1);
        if (external) {
          if (external.eventId !== eventId) throw new ConflictException(inconsistentOwnership);
          throw new ForbiddenException('This dataset is currently referenced by operational records.');
        }
      }

      // Published draft images keep their original key; replacements use the registry key.
      const draftPrefix = `scenario-drafts/${eventId}/${batchId}/`;
      const bucket = this.storageService.bucket;
      const staged = await tx.select({ eventId: scenarioDraftMedia.eventId, key: scenarioDraftMedia.objectKey,
        bucket: scenarioDraftMedia.bucket }).from(scenarioDraftMedia)
        .where(eq(scenarioDraftMedia.batchId, batchId)).for('update');
      if (staged.some(image => image.eventId !== eventId || image.bucket !== bucket || !image.key.startsWith(draftPrefix))) {
        throw new ConflictException(inconsistentOwnership);
      }
      if (staged.length) {
        await tx.delete(scenarioDraftMedia).where(and(eq(scenarioDraftMedia.eventId, eventId), eq(scenarioDraftMedia.batchId, batchId)));
        objectsToDelete.push(...staged);
      }
      if (ids.length) {
        const storedMedia = await tx.select({ resourceId: registryMedia.resourceId, key: registryMedia.objectKey, bucket: registryMedia.bucket })
          .from(registryMedia).where(inArray(registryMedia.resourceId, ids)).for('update');
        for (const image of storedMedia) {
          if (image.bucket !== bucket || !(image.key.startsWith(draftPrefix) || image.key.startsWith(`registry/${image.resourceId}/`))) {
            throw new ConflictException(inconsistentOwnership);
          }
          objectsToDelete.push(image);
        }

        const deleted = await tx.delete(resources).where(and(eq(resources.eventId, eventId), inArray(resources.id, ids)))
          .returning({ id: resources.id });
        if (deleted.length !== ids.length) throw new ConflictException(inconsistentOwnership);
        await this.searchIndexerService.emitSearchBatch('delete', entityIds, tx);
      }
      if (objectsToDelete.length) {
        // At this point only surviving rows can claim a candidate key. Any such
        // reference rolls back the whole operation, including search tombstones.
        const keys = [...new Set(objectsToDelete.map(object => object.key))];
        const [shared] = await tx.execute(sql`
          with pending(key) as (select jsonb_array_elements_text(${JSON.stringify(keys)}::jsonb)),
          retained(key) as (
            select object_key from registry_media where bucket = ${bucket}
            union all select object_key from scenario_draft_media where bucket = ${bucket}
            union all select object_key from documents
            union all select object_key from document_versions
          )
          select 1 from retained join pending using (key) limit 1
        `);
        if (shared) throw new ConflictException('A dataset image is used by a retained record. Cleanup cancelled.');
      }
      const settings = batch.configuration as Settings;
      await tx.update(scenarioDataBatches).set({
        configuration: { ...cleanCounts(settings), brief: settings.brief,
          ...(settings.generationRequestId && { generationRequestId: settings.generationRequestId, strategy: settings.strategy }) },
        status: ScenarioDataBatchStatus.CLEANED, cleanedAt: new Date(), cleanedByUserId: user.id,
      }).where(eq(scenarioDataBatches.id, batchId));
      const [cleaned] = await db.select().from(scenarioDataBatches).where(eq(scenarioDataBatches.id, batchId));
      await this.auditService.record({ action: 'scenario_data.batch.cleaned', category: 'scenario_data', eventId, actorUserId: user.id, resourceType: 'scenario_data_batch', resourceId: batchId, txClient: tx, metadata: { batchId, removedEntities: ids.length } });
      return this.response(cleaned!);
    });
    for (const object of objectsToDelete) {
      try { await this.storageService.deleteObject(object.key, object.bucket); }
      catch (error) { this.logger.warn('Could not remove a discarded scenario image from object storage'); }
    }
    return result;
  }
}
