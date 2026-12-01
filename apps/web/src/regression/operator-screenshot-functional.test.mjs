import test from 'node:test';import assert from 'node:assert/strict';import {readFileSync} from 'node:fs';import ts from 'typescript';
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
test('central request queue offers canonical case-scoped creation only to authorized users',()=>{
 const s=read('app/events/[eventId]/legal-requests/page.tsx');
 for(const term of ['mayCreate=!viewAs','court.request.create','court.read','apiClient.getCourtCases(eventId)','row.status!==\'CLOSED\'','<CourtRequestsPanel','onChanged={()=>setRefresh'])assert.ok(s.includes(term),term);
});
test('specialist request attachments use canonical resource type and translated labels',async()=>{
 const code=ts.transpileModule(read('lib/legal-request-labels.ts'),{compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022}}).outputText;
 const {legalAttachmentType,legalRequestLabel}=await import('data:text/javascript;base64,'+Buffer.from(code).toString('base64'));
 assert.equal(legalAttachmentType('LAB_REPORT'),'lab_analysis');assert.equal(legalAttachmentType('FORENSIC_REPORT'),'forensic_analysis');assert.equal(legalAttachmentType('MEDICAL_REPORT'),'medical_encounter');assert.equal(legalAttachmentType('EVIDENCE'),'evidence');assert.equal(legalAttachmentType('OTHER'),undefined);
 for(const locale of ['cs','en','de','pl'])assert.notEqual(legalRequestLabel(locale,'FULFILLED'),'FULFILLED');
 const p=read('components/court/CourtRequestsPanel.tsx');assert.match(p,/setLinkedType\(defaultLinkTypeForRequestKind\(req.kind\)\)/);assert.match(p,/disabled=\{busy\|\|Boolean\(legalAttachmentType\(req.kind\)\)\}/);assert.match(p,/types=\{linkedType\}/);
});
test('review publication explicitly checks scoped rights and exposes failures',()=>{
 const s=read('app/events/[eventId]/evaluation/after-action/page.tsx');assert.ok(s.includes("!viewAs&&hasPermission('evaluation.publish',eventId)"));assert.ok(s.includes('Publication failed.'));
});

test('inbox renders only authorized enriched delivery metadata, including history',()=>{
 const s=read('app/events/[eventId]/legal-requests/page.tsx');
 assert.ok(s.includes('record={req.linkedResource}'));assert.ok(s.includes('record={update.linkedResource}'));assert.ok(s.includes('buildCourtResourceHref(eventId,record.type,record.id)'));assert.ok(!s.includes('record={req.linkedResourceId}'));assert.ok(s.includes("ct(locale,'requests.history')"));
});
