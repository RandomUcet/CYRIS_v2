import {Readable} from 'node:stream';
import {DEFAULT_ESBIRKA_OPENDATA_BASE,OFFICIAL_ESBIRKA_OPENDATA_HOSTS,fetchOfficialResourceBounded,streamEsbirkaOpenDataActCatalog,ActNumberSchema} from '@cyris/db';

export const OFFICIAL_ACT_CATALOG_URL=DEFAULT_ESBIRKA_OPENDATA_BASE+'/002PravniAkt.json.gz';
const MAX_CATALOG_BYTES=24*1024*1024;
const MAX_CATALOG_EXPANDED_BYTES=256*1024*1024;
const MAX_ACTS=100_000;
// Temporary ceiling for the existing in-memory full-snapshot promotion algorithm.
// Do not lift it before bounded incremental promotion and disk capacity tests.
export const AUTOMATIC_ACT_LIMIT=50;
export const AUTOMATIC_NEW_ACTS_PER_WAVE=5;
export type OfficialCatalog={acts:readonly string[];sha256:string;rawRecords:number};
export async function fetchOfficialActCatalog(options?:{fetchImpl?:typeof fetch;signal?:AbortSignal}):Promise<OfficialCatalog>{
 const fetchImpl:typeof fetch=async(input,init)=>{
  const signal=options?.signal;
  if(signal?.aborted)throw Error('Catalog import interrupted');
  return (options?.fetchImpl??globalThis.fetch)(input,{...init,signal:signal&&init?.signal?AbortSignal.any([signal,init.signal]):signal??init?.signal});
 };
 const result=await fetchOfficialResourceBounded(OFFICIAL_ACT_CATALOG_URL,{
  allowedHosts:OFFICIAL_ESBIRKA_OPENDATA_HOSTS,timeoutMs:60_000,maxBytes:MAX_CATALOG_BYTES,maxRetries:1,
  expectedContentTypes:['application/gzip','application/x-gzip','application/octet-stream'],
  fetchImpl,
 });
 if(options?.signal?.aborted)throw Error('Catalog import interrupted');
 const acts=new Set<string>();
 const summary=await streamEsbirkaOpenDataActCatalog(Readable.from([result.body]),batch=>{
  for(const entry of batch){
   // Only canonical Sb. citations with a discovered text-version reference.
   if(!ActNumberSchema.safeParse(entry.act).success||(!entry.versionCount&&!entry.latestVersionIri))continue;
   acts.add(entry.act);
   if(acts.size>MAX_ACTS)throw Error('Catalog act limit exceeded');
  }
 },{gzip:true,maxInputBytes:MAX_CATALOG_BYTES,maxDecompressedBytes:MAX_CATALOG_EXPANDED_BYTES,batchSize:200,signal:options?.signal});
 if(!summary.completed||summary.rawSha256!==result.sha256||!acts.size)throw Error('Incomplete or empty official act catalog');
 return {acts:[...acts].sort(),sha256:summary.rawSha256,rawRecords:summary.totalItemsSeen};
}

export function planAutomaticExpansion(core:readonly string[],covered:readonly string[],catalog:readonly string[],limit=AUTOMATIC_ACT_LIMIT){
 const existing=[...new Set([...core,...covered])].sort();
 const seen=new Set(existing);
 const candidates=[...new Set(catalog)].filter(act=>ActNumberSchema.safeParse(act).success&&!seen.has(act))
  .sort((a,b)=>{const [an,ay]=a.split('/').map(Number),[bn,by]=b.split('/').map(Number);return by!-ay!||bn!-an!;});
 const room=Math.max(0,Math.min(AUTOMATIC_ACT_LIMIT,limit)-existing.length);
 const newActs=candidates.slice(0,Math.min(room,AUTOMATIC_NEW_ACTS_PER_WAVE));
 return {acts:[...existing,...newActs].sort(),newActs,remaining:candidates.length,capacityLimited:candidates.length>0&&room===0};
}
