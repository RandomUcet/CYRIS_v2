import test from 'node:test';
import assert from 'node:assert/strict';
import {labIntakeChecklistV1,LabIntakeChecklistSubmissionSchema,createLabIntakeChecklistSnapshot,ConfirmLabSampleReceiptSchema,LabSampleReceiptSchema} from './laboratory.js';
const actor='00000000-0000-4000-8000-000000000001';
const transferId='00000000-0000-4000-8000-000000000002';
const evidenceId='00000000-0000-4000-8000-000000000003';
const recordedAt='2026-11-30T12:00:00Z';
const answers=()=>labIntakeChecklistV1.map(item=>({id:item.id,state:'DONE' as const}));
test('intake requires exact version, each item once, and reason for every exception',()=>{
 const valid={version:'lab-intake-v1' as const,answers:answers()};
 assert.ok(LabIntakeChecklistSubmissionSchema.safeParse(valid).success);
 assert.equal(LabIntakeChecklistSubmissionSchema.safeParse({...valid,version:'unknown'}).success,false);
 assert.equal(LabIntakeChecklistSubmissionSchema.safeParse({...valid,answers:valid.answers.slice(1)}).success,false);
 assert.equal(LabIntakeChecklistSubmissionSchema.safeParse({...valid,answers:[valid.answers[0],...valid.answers.slice(0,3)]}).success,false);
 assert.equal(LabIntakeChecklistSubmissionSchema.safeParse({...valid,answers:[{...valid.answers[0],state:'NOT_APPLICABLE',note:'  '},...valid.answers.slice(1)]}).success,false);
 assert.equal(LabIntakeChecklistSubmissionSchema.safeParse({...valid,answers:[{...valid.answers[0],state:'NOT_DONE',note:'Documented exception'},...valid.answers.slice(1)]}).success,true);
 assert.equal(LabIntakeChecklistSubmissionSchema.safeParse({...valid,answers:[{...valid.answers[0],en:'Forged label'},...valid.answers.slice(1)]}).success,false);
});
test('canonical snapshot binds server actor/time and copies four locale labels in canonical order',()=>{
 const submission={version:'lab-intake-v1' as const,answers:answers().reverse()};
 const snapshot=createLabIntakeChecklistSnapshot(submission,actor,recordedAt);
 assert.equal(snapshot.recordedBy,actor);assert.equal(snapshot.recordedAt,recordedAt);
 assert.deepEqual(snapshot.answers.map(x=>x.id),labIntakeChecklistV1.map(x=>x.id));
 assert.equal(snapshot.answers[0].de,labIntakeChecklistV1[0].de);
 submission.answers[0].id='changed';
 assert.equal(snapshot.answers.length,4);assert.equal(snapshot.answers[0].id,'identity');
 assert.ok(LabSampleReceiptSchema.safeParse({transferId,receivedAt:recordedAt,condition:'Recorded',checklist:snapshot}).success);
});
test('legacy receipt submissions and historical reads remain valid',()=>{
 assert.ok(ConfirmLabSampleReceiptSchema.safeParse({evidenceId,transferId,condition:'Recorded'}).success);
 assert.ok(LabSampleReceiptSchema.safeParse({transferId,receivedAt:recordedAt,condition:'Recorded'}).success);
 assert.equal(ConfirmLabSampleReceiptSchema.safeParse({evidenceId,transferId,condition:'Recorded',checklist:{version:'lab-intake-v1',answers:[]}}).success,false);
});
