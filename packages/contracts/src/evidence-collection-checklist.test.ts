import test from 'node:test';
import assert from 'node:assert/strict';
import {evidenceChecklistItems,evidenceChecklistV1,createEvidenceChecklistReceipt,EvidenceChecklistReceiptSchema,CreateEvidenceRequestSchema,UpdateEvidenceRequestSchema} from './evidence.js';
const actor='00000000-0000-4000-8000-000000000001',time='2026-11-30T12:00:00Z';
const answers=(type:string)=>evidenceChecklistItems(type).map(item=>({id:item.id,state:'DONE' as const}));
test('collection checklist preserves physical/digital distinction, exact IDs and exception requirements',()=>{
 const physical={version:evidenceChecklistV1.version,answers:answers('FINGERPRINT')};
 assert.equal(physical.answers.at(-1)?.id,'sample-context');
 assert.equal(answers('DIGITAL').at(-1)?.id,'digital-context');
 assert.equal(createEvidenceChecklistReceipt('DIGITAL',physical,actor,time),null);
 assert.equal(createEvidenceChecklistReceipt('FINGERPRINT',{...physical,answers:[physical.answers[0],...physical.answers.slice(0,5)]},actor,time),null);
 assert.equal(createEvidenceChecklistReceipt('FINGERPRINT',{...physical,answers:[{...physical.answers[0],state:'NOT_DONE',note:' '},...physical.answers.slice(1)]},actor,time),null);
 const receipt=createEvidenceChecklistReceipt('FINGERPRINT',{...physical,answers:physical.answers.slice().reverse()},actor,time)!;
 assert.equal(receipt.recordedBy,actor);assert.equal(receipt.recordedAt,time);
 assert.deepEqual(receipt.answers.map(x=>x.id),physical.answers.map(x=>x.id));
 assert.ok(receipt.answers.every(a=>a.cs&&a.en&&a.de&&a.pl));
 physical.answers.pop();assert.equal(receipt.answers.length,6);
});
test('historical two-language receipts and legacy create remain readable; edits cannot replace the snapshot',()=>{
 const receipt=createEvidenceChecklistReceipt('FINGERPRINT',{version:evidenceChecklistV1.version,answers:answers('FINGERPRINT')},actor,time)!;
 const legacy={...receipt,answers:receipt.answers.map(({de,pl,...rest})=>rest)};
 const parsed=EvidenceChecklistReceiptSchema.parse(legacy);
 assert.deepEqual(parsed,legacy);
 assert.equal(parsed.answers[0]?.de,undefined);
 assert.ok(CreateEvidenceRequestSchema.safeParse({title:'Training sample',evidenceType:'PHYSICAL',currentHolderId:actor}).success);
 assert.equal(UpdateEvidenceRequestSchema.safeParse({collectionChecklist:{version:evidenceChecklistV1.version,answers:answers('PHYSICAL')}}).success,false);
});
