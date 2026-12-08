import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
test('document catalog searches and pages at the server, preserving scope and stale-response guards',()=>{
 const s=read('app/events/[eventId]/documents/page.tsx'),api=read('lib/api-client.ts');
 assert.match(s,/q:submitted \|\| undefined,page,limit:pageSize/);
 assert.match(s,/setTotal\(res.data.total\)/);
 assert.match(s,/page\*pageSize>=total/);
 assert.match(s,/request!==listRequest.current/);
 assert.doesNotMatch(s,/documents.filter\(/);
 assert.match(api,/if \(query\?\.q\?\.trim\(\)\) params.set\('q', query.q.trim\(\)\)/);
});
test('JSOC keeps synthetic-only scope checks and separate record inspector',()=>{
 const s=read('app/events/[eventId]/jsoc/page.tsx');
 assert.match(s,/result.data\?\.simulation===true&&result.data.eventId===eventId/);
 assert.match(s,/aria-pressed=\{selected\?\.id===entry.id\}/);
 assert.match(s,/className=\{styles.split\}/);
 assert.match(s,/current\?\.canGenerate&&!viewAs/);
 assert.match(s,/\{allowed&&<div><strong>\{t\('jsoc.excon'\)\}/);
 assert.match(s,/sourceRecordId:sourceFilter\?\.id/);
 assert.doesNotMatch(s,/formatDate\((?:entry|selected)\.observedAt\)/);
 assert.match(read('lib/api-client.ts'),/if\(query.sourceRecordId\)params.set\('sourceRecordId',query.sourceRecordId\)/);
});
test('new document and JSOC keys exist in all four catalogs',()=>{
 const dict=read('lib/i18n.ts');
 for(const key of ["docs.title","docs.subtitle","docs.upload","docs.search","docs.allTypes","docs.count","docs.page","docs.none","docs.noneHelp","docs.loading","docs.download","docs.identifier","docs.file","docs.category","docs.size","docs.textStatus","docs.type.REPORT","docs.type.PHOTO","docs.type.FORENSIC_REPORT","docs.type.LAB_REPORT","docs.type.INTERVIEW","docs.type.COURT_FILING","docs.type.EXHIBIT","docs.type.BRIEFING_ATTACHMENT","docs.type.OTHER","docs.text.PENDING","docs.text.COMPLETED","docs.text.FAILED","docs.text.NO_TEXT","docs.previous","docs.next","docs.apply","docs.clear","docs.detailLoading","jsoc.title","jsoc.simulation","jsoc.events","jsoc.cat.AUTH","jsoc.cat.NETWORK","jsoc.cat.DNS","jsoc.cat.ENDPOINT","jsoc.cat.APPLICATION","jsoc.sev.INFO","jsoc.sev.LOW","jsoc.sev.MEDIUM","jsoc.sev.HIGH","jsoc.sev.CRITICAL","jsoc.category","jsoc.severity","jsoc.allCategories","jsoc.allSeverities","jsoc.search","jsoc.detail","jsoc.inspect","jsoc.time","jsoc.source","jsoc.event","jsoc.matching","jsoc.generate","docs.final"]) assert.equal(dict.split("'"+key+"':").length-1,4,key);
});
