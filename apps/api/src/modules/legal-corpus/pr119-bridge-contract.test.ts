import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import type {HybridLegalSearchResult, NormalizedLegalProvision} from '@cyris/db';
import {resolveCombinedLegalSourcesForOperation} from './pr119-bridge-contract.js';

const date='2026-07-01';
const text='Synthetic official corpus test excerpt, not real law.';
const official:NormalizedLegalProvision={id:'12345678-1234-4123-8123-123456789abc',collection:'CZ_STATUTE',act:'99998/2026',actTitle:'Synthetic fixture',provision:'§ 123',heading:'Fixture',text,effectiveFrom:date,effectiveTo:'2027-01-01',sourceInclusiveEffectiveTo:'2026-12-31',sourceUrl:'https://e-sbirka.gov.cz/',eliUri:'fixture',versionUri:'fixture',versionType:'KONSOL',repealed:false,repealDate:null,amendmentRefs:[],crossReferenceIds:[],hierarchyPath:null,sortOrderHex:null,sha256:createHash('sha256').update(text).digest('hex'),sourceChannel:'ESBIRKA_SPARQL',capturedAt:'2026-12-01T10:00:00Z',informativeNotice:'Synthetic fixture',confirmedSource:true};
const local={...official,id:'12345678-1234-4123-8123-123456789abd',text:'Organizer-curated synthetic fixture, not real law.'};
const result:HybridLegalSearchResult={snapshotId:'fixture-snapshot',snapshotActivatedAt:null,decisionDate:date,collection:'CZ_STATUTE',provisions:[official],totalCandidates:1,failClosedReason:null,engine:'POSTGRES_FALLBACK',degradedReason:null,latencyMs:1};

test('official result takes precedence over an overlapping curated excerpt',async()=>{
 const mixed=await resolveCombinedLegalSourcesForOperation({searchService:{search:async()=>result},question:'fixture question',decisionDate:date,eventPrivateExcerpts:[local]});
 assert.equal(mixed.sources.length,1);
 assert.equal(mixed.sources[0]?.origin,'OFFICIAL_GLOBAL_CORPUS');
 assert.equal(mixed.sources[0]?.snapshotId,'fixture-snapshot');
 assert.equal(mixed.sources[0]?.text,text);
});
test('unbound or expired official entries cannot become sources',async()=>{
 for(const bad of [{...result,snapshotId:null},{...result,provisions:[{...official,effectiveTo:date}]}]){
  const mixed=await resolveCombinedLegalSourcesForOperation({searchService:{search:async()=>bad},question:'fixture question',decisionDate:date});
  assert.equal(mixed.sources.length,0);
  assert.ok(mixed.failClosedReason);
 }
});
