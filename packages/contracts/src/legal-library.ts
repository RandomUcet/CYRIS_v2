import {z} from 'zod';
export const LegalDateSchema=z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine(s=>{const d=new Date(s+'T00:00:00Z');return Number.isFinite(d.getTime())&&d.toISOString().slice(0,10)===s&&s>='1900-01-01';},'Invalid date');
export const OfficialLegalUrlSchema=z.string().max(1000).url().refine(s=>{try{const u=new URL(s);return u.protocol==='https:'&&u.hostname==='e-sbirka.gov.cz'&&!u.username&&!u.password&&!u.port;}catch{return false;}},'Official e-Sbírka URL required');
export const LegalSourceInputSchema=z.object({act:z.string().trim().regex(/^\d{1,5}\/\d{4}$/),provision:z.string().trim().min(1).max(100),heading:z.string().trim().min(1).max(250),text:z.string().trim().min(20).max(12000),effectiveFrom:LegalDateSchema,effectiveTo:LegalDateSchema.nullable(),sourceUrl:OfficialLegalUrlSchema,confirmedSource:z.literal(true)}).strict().refine(x=>!x.effectiveTo||x.effectiveTo>x.effectiveFrom,'End must follow start (exclusive)');
export type LegalSourceInput=z.infer<typeof LegalSourceInputSchema>;
export const LegalBulkImportSchema=z.object({sources:z.array(LegalSourceInputSchema).min(1).max(100)}).strict().refine(x=>x.sources.reduce((n,s)=>n+s.text.length,0)<=400000,'Batch text limit exceeded');
export type LegalBulkImportResult={inserted:number;unchanged:number};
export type LegalSource=Omit<LegalSourceInput,'confirmedSource'>&{id:string;eventId:string;sha256:string;createdAt:string};
export const LegalSearchSchema=z.object({q:z.string().trim().max(160).default(''),asOf:LegalDateSchema}).strict();
export type LegalSearchResult={items:LegalSource[];asOf:string;hasMore:boolean;officialScopeDate?:string};
export const LegalResearchInputSchema=z.object({question:z.string().trim().min(10).max(3000),asOf:LegalDateSchema,sourceIds:z.array(z.string().uuid()).max(5).refine(a=>new Set(a).size===a.length),officialSourceIds:z.array(z.string().uuid()).max(5).refine(a=>new Set(a).size===a.length).optional(),autoSources:z.boolean().optional(),locale:z.enum(['cs','en','de','pl']).default('cs')}).strict().refine(x=>x.autoSources===true?(x.sourceIds.length===0&&(!x.officialSourceIds||x.officialSourceIds.length===0)):(x.sourceIds.length+(x.officialSourceIds?.length??0)>0&&x.sourceIds.length+(x.officialSourceIds?.length??0)<=5),'Choose automatic retrieval or 1-5 explicit sources');
export type LegalResearchInput=z.infer<typeof LegalResearchInputSchema>;
export const LegalResearchCoverageErrorSchema=z.object({code:z.literal('LEGAL_CORPUS_DATE_OUTSIDE_COVERAGE'),officialScopeDate:LegalDateSchema});
export type LegalResearchCoverageError=z.infer<typeof LegalResearchCoverageErrorSchema>;
export const LegalResearchDraftSchema=z.object({points:z.array(z.object({analysis:z.string().min(1).max(1600),sourceIds:z.array(z.string().uuid()).min(1).max(5)}).strict()).min(1).max(8),missingFacts:z.array(z.string().max(600)).max(8),limitations:z.array(z.string().max(600)).min(1).max(8)}).strict();
// Global citations are immutable snapshot references, not event-private library records.
export type LegalResearchSource=(LegalSource&{origin:'EXERCISE_CURATED_OVERRIDE';snapshotId:null})|(Omit<LegalSource,'eventId'|'createdAt'>&{origin:'OFFICIAL_GLOBAL_CORPUS';snapshotId:string;eventId:null});
export type LegalResearchResult=z.infer<typeof LegalResearchDraftSchema>&{sources:LegalResearchSource[];retrieval?:{engine:'TYPESENSE'|'POSTGRES_FALLBACK';snapshotId:string|null;degraded:boolean;officialScopeDate?:string};asOf:string;runId:string;model:string;durationMs:number;citationVerified?:boolean};

export const LegalBrowseQuerySchema=z.object({
  q:z.string().trim().max(160).default(''),
  asOf:LegalDateSchema,
  origin:z.enum(['ALL','OFFICIAL','CURATED']).default('ALL'),
}).strict();
export type LegalBrowseQuery=z.infer<typeof LegalBrowseQuerySchema>;

export const LegalActProvisionsQuerySchema=z.object({
  asOf:LegalDateSchema,
  q:z.string().trim().max(160).default(''),
}).strict();

export const LegalCompareQuerySchema=z.object({
  act:z.string().trim().regex(/^\d{1,5}\/\d{4}$/),
  provision:z.string().trim().min(1).max(100),
  fromDate:LegalDateSchema,
  toDate:LegalDateSchema,
}).strict();

export type LegalCorpusCoverageSummary={
  available:boolean;
  snapshotId:string|null;
  scopeDate:string|null;
  acts:number;
  provisions:number;
  versions:number;
  activatedAt:string|null;
  indexStatus:string;
  indexInSync:boolean;
  curatedCount:number;
  curatedActs:number;
  coverageKind?:'BOUNDED_PILOT_AND_CURATED'|'CURATED_ONLY'|'EMPTY';
  syncStatus?:{paused:boolean;hasError:boolean;lastSuccessAt:string|null};
};

export type LegalCatalogActItem={
  act:string;
  actTitle:string;
  provisionCount:number;
  versionCount:number;
  effectiveFromMin:string;
  effectiveToMax:string|null;
  repealedCount:number;
  origins:('OFFICIAL_GLOBAL_CORPUS'|'EXERCISE_CURATED_OVERRIDE')[];
};

export type LegalActVersionItem={
  origin:'OFFICIAL_GLOBAL_CORPUS'|'EXERCISE_CURATED_OVERRIDE';
  versionUri:string|null;
  effectiveFrom:string;
  effectiveTo:string|null;
  versionType:string;
  repealed:boolean;
  repealDate:string|null;
  provisionCount:number;
};

export type LegalProvisionRecord={
  id:string;
  origin:'OFFICIAL_GLOBAL_CORPUS'|'EXERCISE_CURATED_OVERRIDE';
  snapshotId:string|null;
  eventId:string|null;
  act:string;
  actTitle:string;
  provision:string;
  heading:string;
  text:string;
  effectiveFrom:string;
  effectiveTo:string|null;
  sourceUrl:string;
  eliUri:string|null;
  versionUri:string|null;
  versionType:string|null;
  repealed:boolean;
  repealDate:string|null;
  hierarchyPath:string|null;
  amendmentRefs:string[];
  crossReferenceIds:string[];
  sha256:string;
  citationLabel:string;
};

export type LegalUnifiedBrowseResult={
  asOf:string;
  items:LegalProvisionRecord[];
  hasMore:boolean;
  engine:'TYPESENSE'|'POSTGRES_FALLBACK'|'CURATED_ONLY';
  degraded:boolean;
  insufficientDataReason:'NONE'|'CORPUS_EMPTY'|'DATE_OUTSIDE_SCOPE'|'NO_MATCH';
  coverage:LegalCorpusCoverageSummary;
};

export type LegalDiffLine={
  kind:'unchanged'|'removed'|'added';
  text:string;
};

export type LegalVersionCompareResult={
  act:string;
  provision:string;
  fromDate:string;
  toDate:string;
  from:LegalProvisionRecord|null;
  to:LegalProvisionRecord|null;
  changed:boolean;
  diffLines:LegalDiffLine[];
  officialScopeDate:string|null;
};

export const LegalNoteCitationSchema=z.object({
  origin:z.enum(['OFFICIAL_GLOBAL_CORPUS','EXERCISE_CURATED_OVERRIDE']),
  sourceId:z.string().uuid(),
  snapshotId:z.string().max(80).nullable(),
  act:z.string().trim().min(1).max(32),
  provision:z.string().trim().min(1).max(100),
  heading:z.string().trim().min(1).max(250),
  effectiveFrom:LegalDateSchema,
  effectiveTo:LegalDateSchema.nullable(),
  sourceUrl:OfficialLegalUrlSchema,
  sha256:z.string().regex(/^[a-f0-9]{64}$/),
}).strict();
export type LegalNoteCitation=z.infer<typeof LegalNoteCitationSchema>;

export const CreateLegalResearchNoteSchema=z.object({
  title:z.string().trim().min(3).max(200),
  question:z.string().trim().max(3000).nullable().optional(),
  asOf:LegalDateSchema,
  body:z.string().trim().min(10).max(20000),
  citations:z.array(LegalNoteCitationSchema).max(12).default([]),
}).strict();
export type CreateLegalResearchNoteInput=z.infer<typeof CreateLegalResearchNoteSchema>;

export const UpdateLegalResearchNoteSchema=z.object({
  title:z.string().trim().min(3).max(200).optional(),
  question:z.string().trim().max(3000).nullable().optional(),
  body:z.string().trim().min(10).max(20000).optional(),
  citations:z.array(LegalNoteCitationSchema).max(12).optional(),
}).strict();
export type UpdateLegalResearchNoteInput=z.infer<typeof UpdateLegalResearchNoteSchema>;

export const AttachLegalResearchNoteSchema=z.object({
  targetType:z.enum(['COURT_CASE','INVESTIGATION_CASE']).nullable(),
  targetId:z.string().uuid().nullable(),
}).strict().refine(x=>(x.targetType===null&&x.targetId===null)||(x.targetType!==null&&x.targetId!==null),'targetType and targetId must both be set or both null');
export type AttachLegalResearchNoteInput=z.infer<typeof AttachLegalResearchNoteSchema>;

export type LegalResearchNote={
  id:string;
  eventId:string;
  authorUserId:string;
  authorName:string;
  title:string;
  question:string|null;
  asOf:string;
  body:string;
  citations:LegalNoteCitation[];
  targetType:'COURT_CASE'|'INVESTIGATION_CASE'|null;
  targetId:string|null;
  targetLabel:string|null;
  attachedAt:string|null;
  createdAt:string;
  updatedAt:string;
  canEdit:boolean;
};

export const LegalCorpusFailureCodeSchema=z.enum(['SOURCE_LIMIT','SOURCE_UNAVAILABLE','SOURCE_RESPONSE','PROCESSING_FAILED']);
export type LegalCorpusFailureCode=z.infer<typeof LegalCorpusFailureCodeSchema>;

/** Bounded operational summary; no source text, provider URL, query or raw error. */
export type LegalCorpusAdminStatus={
 checkedAt:string;
 catalog?:{state:'PARTIAL'|'IMPORT_PENDING'|'CAPACITY_LIMIT'|'CATALOG_COVERED'|'SOURCE_UNAVAILABLE';supportedActs:number|null;rawRecords:number|null};
 snapshot:{activatedAt:string|null;acts:number;provisions:number;versions:number;scopeDate?:string}|null;
 sync:{paused:boolean;active:boolean;lastAttemptAt:string|null;lastSuccessAt:string|null;hasError:boolean};
 index:{status:string;inSync:boolean;lastSyncAt:string|null};
 job:{status:string;totalActs:number;completedActs:number;stagedProvisions:number;updatedAt:string;hasError:boolean;scopeDate?:string;
  failure?:{reference:string;act:string;code:LegalCorpusFailureCode}}|null;
};
export const LegalCorpusControlSchema=z.discriminatedUnion('action',[
 z.object({action:z.literal('PAUSE'),expectedPaused:z.literal(false),reason:z.string().trim().min(3).max(250)}).strict(),
 z.object({action:z.literal('RESUME'),expectedPaused:z.literal(true)}).strict(),
]);
export type LegalCorpusControl=z.infer<typeof LegalCorpusControlSchema>;
export const LegalCorpusBootstrapSchema=z.object({scopeDate:LegalDateSchema}).strict();
export type LegalCorpusBootstrap=z.infer<typeof LegalCorpusBootstrapSchema>;
export type LegalCorpusBootstrapReceipt={reference:string;scopeDate:string};
