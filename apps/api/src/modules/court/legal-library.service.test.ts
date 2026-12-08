import 'reflect-metadata';
import {test} from 'node:test';import assert from 'node:assert/strict';
import {LegalSourceInputSchema,LegalDateSchema,LegalResearchInputSchema,LegalBulkImportSchema} from '@cyris/contracts';
import {validateLegalDraft,LegalLibraryService,legalQueryTerms,selectLegalBudget} from './legal-library.service.js';
import {ForbiddenException} from '@nestjs/common';
const id='12345678-1234-4123-8123-123456789abc';
test('source requires real date, official host and explicit provenance attestation',()=>{
 const source={act:'40/2009',provision:'§ test',heading:'Fixture',text:'Fictional test only, not actual legislation.',effectiveFrom:'2026-01-01',effectiveTo:null,sourceUrl:'https://e-sbirka.gov.cz/',confirmedSource:true};
 assert.ok(LegalSourceInputSchema.safeParse(source).success);
 for(const x of [{...source,sourceUrl:'https://e-sbirka.gov.cz.evil.test/'},{...source,confirmedSource:false},{...source,effectiveTo:'2025-01-01'}])assert.ok(!LegalSourceInputSchema.safeParse(x).success);
 assert.ok(!LegalDateSchema.safeParse('2026-02-30').success);
 assert.ok(!LegalResearchInputSchema.safeParse({question:'A legal question',asOf:'2026-01-01',sourceIds:[id,id]}).success);
});
test('legal answer refuses invented citations or execution fields',()=>{
 const response={points:[{analysis:'Review this excerpt',sourceIds:[id]}],missingFacts:[],limitations:['Incomplete excerpt']};
 assert.deepEqual(validateLegalDraft(JSON.stringify(response),[id]),response);
 assert.throws(()=>validateLegalDraft(JSON.stringify(response),[]));
 assert.throws(()=>validateLegalDraft(JSON.stringify({...response,execute:true}),[id]));
});
test('unauthorized reader cannot query the database or model',async()=>{
 const service=new LegalLibraryService({} as any,{authorize:async()=>false} as any,{} as any,{} as any);
 await assert.rejects(service.search(id,{id} as any,'','2026-01-01'),ForbiddenException);
 await assert.rejects(service.research(id,{id} as any,{} as any),ForbiddenException);
});

test('automatic research is opt-in and does not mix manual ids',()=>{
 const input={question:'Jaké znaky má § 209 podle 40/2009?',asOf:'2026-01-01',sourceIds:[]};
 assert.ok(!LegalResearchInputSchema.safeParse(input).success);
 assert.ok(LegalResearchInputSchema.safeParse({...input,autoSources:true}).success);
 assert.ok(!LegalResearchInputSchema.safeParse({...input,sourceIds:[id],autoSources:true}).success);
 assert.deepEqual(legalQueryTerms(input.question).slice(0,2),['§ 209','40/2009']);
 assert.equal(selectLegalBudget([{text:'x'.repeat(12000)},{text:'y'.repeat(12000)},{text:'z'.repeat(12000)}]).length,2);
 assert.ok(!LegalBulkImportSchema.safeParse({sources:[]}).success);
});

test('unit-scoped CASE_UPDATE investigator lists and attaches notes only to updatable cases', async () => {
 const eventId = '11111111-1111-4111-8111-111111111111';
 const userId = '22222222-2222-4222-8222-222222222222';
 const noteId = '33333333-3333-4333-8333-333333333333';
 const ownUnitCaseId = '44444444-4444-4444-8444-444444444444';
 const otherUnitCaseId = '55555555-5555-4555-8555-555555555555';
 const restrictedCaseId = '66666666-6666-4666-8666-666666666666';

 // Mimics canonical team-bps-operator: event-wide CASE_READ, UNIT/OWN-scoped CASE_UPDATE (so event-only CASE_UPDATE returns false).
 const auth = {
  authorize: async ({ permission }: { permission: string }) => permission === 'case.read',
 };
 const resourceAccess = {
  filterAccessibleResourceIds: async (_u: unknown, _e: string, ids: string[], permission: string) => {
   if (permission === 'case.read') return new Set(ids.filter((x) => x !== restrictedCaseId));
   if (permission === 'case.update') return new Set(ids.filter((x) => x !== otherUnitCaseId));
   return new Set<string>();
  },
  canAccessResource: async (_u: unknown, resourceId: string, permission: string) =>
   permission === 'case.read' && resourceId !== restrictedCaseId,
  canAccessResourcePermissions: async (_u: unknown, resourceId: string, permissions: string[]) =>
   new Set(permissions.filter((permission) => permission === 'case.update' && resourceId !== otherUnitCaseId)),
 };

 const selectResults: unknown[][] = [
  // listAttachableCases: courtCases, then investigation cases
  [],
  [
   { id: ownUnitCaseId, number: 'CASE-OWN-1', title: 'Own unit case', status: 'INVESTIGATING' },
   { id: otherUnitCaseId, number: 'CASE-OTHER-1', title: 'Other unit case', status: 'INVESTIGATING' },
   { id: restrictedCaseId, number: 'CASE-RESTRICTED-1', title: 'Restricted fixture', status: 'INVESTIGATING' },
  ],
 ];
 const makeChain = (rows: unknown[]) => {
  const chain: any = {
   from: () => chain,
   innerJoin: () => chain,
   where: () => chain,
   orderBy: () => chain,
   limit: async () => rows,
   then: (resolve: (v: unknown) => void, reject: (e: unknown) => void) =>
    Promise.resolve(rows).then(resolve, reject),
  };
  return chain;
 };

 const db = {
  client: {
   select: () => makeChain(selectResults.shift() ?? []),
   update: () => ({
    set: () => ({
     where: async () => [],
    }),
   }),
  },
 };

 const service = new LegalLibraryService(
  db as any,
  auth as any,
  { record: async () => {} } as any,
  {} as any,
  undefined,
  resourceAccess as any,
 );

 const attachable = await service.listAttachableCases(eventId, { id: userId } as any);
 assert.deepEqual(attachable.courtCases, []);
 assert.deepEqual(
  attachable.investigationCases.map((c) => c.id),
  [ownUnitCaseId],
  'UNIT/OWN-scoped investigator must see only cases they can both read and update',
 );

 // Negative check: attaching to another unit's case where CASE_UPDATE is denied must throw 403
 selectResults.push(
  [{ id: noteId, eventId, authorUserId: userId, targetType: null, targetId: null }],
  [{ status: 'ACTIVE' }],
  [{ id: otherUnitCaseId }],
 );
 await assert.rejects(
  service.attachNote(eventId, { id: userId } as any, noteId, {
   targetType: 'INVESTIGATION_CASE',
   targetId: otherUnitCaseId,
  }),
  ForbiddenException,
 );

 // A case must also be readable, even when the broad update grant applies.
 selectResults.push(
  [{ id: noteId, eventId, authorUserId: userId, targetType: null, targetId: null }],
  [{ status: 'ACTIVE' }],
  [{ id: restrictedCaseId }],
 );
 await assert.rejects(
  service.attachNote(eventId, { id: userId } as any, noteId, {
   targetType: 'INVESTIGATION_CASE',
   targetId: restrictedCaseId,
  }),
  ForbiddenException,
 );

 // Positive check: attaching to own unit's case succeeds when resourceAccess grants CASE_UPDATE
 selectResults.push(
  [{ id: noteId, eventId, authorUserId: userId, targetType: null, targetId: null }],
  [{ status: 'ACTIVE' }],
  [{ id: ownUnitCaseId }],
  // listNotes refresh at end of attachNote
  [
   {
    note: {
     id: noteId,
     eventId,
     authorUserId: userId,
     title: 'Note',
     question: null,
     asOf: '2026-01-15',
     body: 'Grounded note text for unit case',
     citationsJson: [],
     targetType: 'INVESTIGATION_CASE',
     targetId: ownUnitCaseId,
     attachedAt: new Date(),
     createdAt: new Date(),
     updatedAt: new Date(),
    },
    authorName: 'BPS Lead',
   },
  ],
  [{ id: ownUnitCaseId, number: 'CASE-OWN-1', title: 'Own unit case' }],
 );
 const attached = await service.attachNote(eventId, { id: userId } as any, noteId, {
  targetType: 'INVESTIGATION_CASE',
  targetId: ownUnitCaseId,
 });
 assert.equal(attached.targetId, ownUnitCaseId);
});
