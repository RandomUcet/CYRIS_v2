import test from 'node:test';import assert from 'node:assert/strict';import {readFileSync} from 'node:fs';import ts from 'typescript';
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
test('central request queue offers canonical case-scoped creation only to authorized users',()=>{
 const s=read('app/events/[eventId]/legal-requests/page.tsx');
 for(const term of ['mayCreate=!viewAs','court.request.create','court.read','<CourtRequestsPanel','onChanged={()=>setRefresh'])assert.ok(s.includes(term),term);
 assert.match(s,/if \(!composer \|\| !mayCreate\) return;/);
 assert.match(s,/apiClient\.listCourtCases\(eventId, \{ page: casePage, limit: CASE_PAGE_SIZE, q: caseSearch \}\)/);
 assert.match(s,/row\.eventId === eventId && row\.status !== 'CLOSED'/);
 assert.match(s,/cases\?\.some\(row=>row\.id===caseId\)/);
 assert.match(s,/page \* limit < total/);
});
test('specialist request attachments use canonical resource type and translated labels',async()=>{
 const code=ts.transpileModule(read('lib/legal-request-labels.ts'),{compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022}}).outputText;
 const {legalAttachmentType,legalRequestLabel}=await import('data:text/javascript;base64,'+Buffer.from(code).toString('base64'));
 assert.equal(legalAttachmentType('LAB_REPORT'),'lab_analysis');assert.equal(legalAttachmentType('FORENSIC_REPORT'),'forensic_analysis');assert.equal(legalAttachmentType('MEDICAL_REPORT'),'medical_encounter');assert.equal(legalAttachmentType('EVIDENCE'),'evidence');assert.equal(legalAttachmentType('OTHER'),undefined);
 for(const locale of ['cs','en','de','pl'])assert.notEqual(legalRequestLabel(locale,'FULFILLED'),'FULFILLED');
 const p=read('components/court/CourtRequestsPanel.tsx');assert.match(p,/setLinkedType\(defaultLinkTypeForRequestKind\(req.kind\)\)/);assert.match(p,/disabled=\{busy\|\|Boolean\(legalAttachmentType\(req.kind\)\)\}/);assert.match(p,/types=\{linkedType\}/);
});
test('review publication explicitly checks scoped rights and exposes failures',()=>{
 const s=read('app/events/[eventId]/evaluation/after-action/page.tsx');assert.ok(s.includes("!viewAs&&hasPermission('evaluation.publish',eventId)"));assert.ok(s.includes('Publication could not be confirmed.'));assert.ok(s.includes('disabled={publishing||!publishReady}'));
});

test('inbox and delivered history are syntactically valid TSX and use only authorized metadata',()=>{
 const page=read('app/events/[eventId]/legal-requests/page.tsx');
 const history=read('components/court/RequestDeliveryHistory.tsx');
 for(const [name,source] of [['inbox.tsx',page],['history.tsx',history]]){
  const parsed=ts.createSourceFile(name,source,ts.ScriptTarget.Latest,true,ts.ScriptKind.TSX);
  assert.deepEqual(parsed.parseDiagnostics.map(d=>ts.flattenDiagnosticMessageText(d.messageText,' ')),[]);
 }
 assert.ok(page.includes('<RequestDeliveryHistory eventId={eventId} request={req}/>'));
 assert.ok(history.includes('record={request.linkedResource}'));assert.ok(history.includes('record={update.linkedResource}'));
 assert.ok(history.includes('buildCourtResourceHref(eventId, record.type, record.id)'));assert.ok(!history.includes('record={request.linkedResourceId}'));
 assert.ok(history.includes("ct(locale, 'requests.history')"));
});

test('after-action status is readable on screen and in print in every supported locale',async()=>{
 const code=ts.transpileModule(read('app/events/[eventId]/evaluation/after-action/review-status-copy.ts'),{compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022}}).outputText;
 const {reviewStatusLabel}=await import('data:text/javascript;base64,'+Buffer.from(code).toString('base64'));
 for(const [locale,locked,published] of [
  ['cs','Uzamčeno','Zveřejněno'],['en','Locked','Published'],['de','Gesperrt','Veröffentlicht'],['pl','Zablokowano','Opublikowano'],
 ]){
  assert.equal(reviewStatusLabel(locale,'LOCKED'),locked);
  assert.equal(reviewStatusLabel(locale,'PUBLISHED'),published);
  assert.equal(new Set(['DRAFT','ACTIVE','LOCKED','PUBLISHED','__proto__',null].map(value=>reviewStatusLabel(locale,value))).size,5);
 }
 const page=read('app/events/[eventId]/evaluation/after-action/page.tsx');
 assert.match(page,/<strong>\{aar\?reviewStatusLabel\(locale, aar.status\)/);
 assert.ok(page.includes('documentStatus={reviewStatusLabel(locale, aar.status)}'));
});

test('a temporary case note read failure does not consume the pending note link',()=>{
 const s=read('components/legal/CaseLegalNotes.tsx');
 assert.ok(s.includes("if (!requestedNote || !result || typeof result !== 'object' || completedJump.current) return;"));
 assert.ok(s.includes('retry(previous => previous + 1)'));
});
