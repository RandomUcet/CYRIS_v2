
import 'reflect-metadata';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID,createHash} from 'node:crypto';
import {getDbClient,closeDatabaseConnection,sql} from '@cyris/db';
import {inspectRelationalRetention,retentionOwnershipPredicate,childFirstRetentionOrder} from './retention-relational-plan.js';
import {recordRemovedExerciseReceipt} from './retention-audit-receipt.js';
import {readRetentionCommit,type RetentionCommitIdentity} from './retention-commit-witness.js';
import {requireVerifiedIsolatedDatabase} from '../regression/isolated-postgres-harness.js';

const url=requireVerifiedIsolatedDatabase();
import {executeRehearsal,executeCombinedRehearsal} from './retention-relational-execution.js';
test('child-first order blocks cycles and does not duplicate self-references',()=>{
  assert.deepEqual(childFirstRetentionOrder(['events','resources','documents'],[{child:'resources',parent:'events'},{child:'documents',parent:'resources'},{child:'resources',parent:'resources'}]),['documents','resources','events']);
  assert.throws(()=>childFirstRetentionOrder(['a','b'],[{child:'a',parent:'b'},{child:'b',parent:'a'}]),/cyclic/);
  assert.throws(()=>retentionOwnershipPredicate('users',randomUUID()),/Unclassified/);
  assert.throws(()=>retentionOwnershipPredicate('events','not a uuid'),/Invalid/);
});
test('real relational reset and full removal execute in disposable PostgreSQL and roll back',{
  skip:!url&&'Requires verified isolated PostgreSQL',
},async()=>{
  const db=getDbClient({url:url!,max:1});
  const a=randomUUID(),b=randomUUID(),user=randomUUID(),unit=randomUUID(),unitB=randomUUID(),role=randomUUID(),membership=randomUUID(),assignment=randomUUID(),permission=randomUUID(),membershipB=randomUUID(),task=randomUUID(),taskB=randomUUID(),note=randomUUID(),audit=randomUUID(),foreignAudit=randomUUID(),link=randomUUID();
  const rollback=new Error('always roll back rehearsal');
  try{
    await db.transaction(async tx=>{
      await tx.execute(sql`INSERT INTO users(id,email,display_name) VALUES(${user},${user+'@example.invalid'},'Shared test operator')`);
      await tx.execute(sql`INSERT INTO events(id,slug,name,status) VALUES(${a},${a},'Reset fixture','ARCHIVED'),(${b},${b},'Unrelated fixture','ARCHIVED')`);
      await tx.execute(sql`INSERT INTO organizational_units(id,event_id,name,slug) VALUES(${unit},${a},'Team A','team-a'),(${unitB},${b},'Team B','team-b')`);
      await tx.execute(sql`INSERT INTO event_memberships(id,event_id,user_id) VALUES(${membership},${a},${user}),(${membershipB},${b},${user})`);
      await tx.execute(sql`INSERT INTO membership_unit_assignments(id,membership_id,unit_id) VALUES(${assignment},${membership},${unit})`);
      await tx.execute(sql`INSERT INTO roles(id,event_id,name,slug) VALUES(${role},${a},'Fixture role','fixture-role')`);
      await tx.execute(sql`INSERT INTO role_permissions(id,role_id,permission_key,scope) VALUES(${permission},${role},'registry.read','EVENT')`);
      await tx.execute(sql`INSERT INTO role_assignments(id,role_id,membership_id,unit_id) VALUES(gen_random_uuid(),${role},${membership},${unit})`);
      await tx.execute(sql`INSERT INTO resources(id,event_id,resource_type,owning_unit_id) VALUES(${task},${a},'operational_task',${unit}),(${taskB},${b},'operational_task',${unitB})`);
      await tx.execute(sql`INSERT INTO operational_tasks(id,event_id,task_number,title,status,source_type,created_by_user_id) VALUES(${task},${a},'TASK-RESET','Fixture','COMPLETED','MANUAL',${user}),(${taskB},${b},'TASK-OTHER','Other','OPEN','MANUAL',${user})`);
      await tx.execute(sql`INSERT INTO notifications(id,event_id,user_id,type,template_key) VALUES(${note},${a},${user},'TEST','test')`);
      await tx.execute(sql`INSERT INTO audit_events(id,event_id,action,category) VALUES(${audit},${a},'fixture.a','fixture'),(${foreignAudit},${b},'fixture.b','fixture')`);
      // Only inside this always-rolled-back isolated fixture: prevent prior
      // regression suites' unresolved outbox work from obscuring this test.
      await tx.execute(sql`LOCK TABLE outbox_events IN SHARE ROW EXCLUSIVE MODE`);
      await tx.execute(sql`DELETE FROM outbox_events`);
      const pendingA=randomUUID(),pendingB=randomUUID(),pendingUnit=randomUUID(),archiveA=randomUUID();
      await tx.execute(sql`INSERT INTO outbox_events(id,event_type,status,payload) VALUES
        (${pendingA},'search.upsert','PENDING',${JSON.stringify({type:'operational_task',id:task})}::jsonb),
        (${pendingB},'search.upsert','PENDING',${JSON.stringify({type:'operational_task',id:taskB})}::jsonb),
        (${pendingUnit},'search.upsert','PENDING',${JSON.stringify({type:'unit',id:unit})}::jsonb),
        (${archiveA},'audit.archival','PENDING',${JSON.stringify({eventId:a,id:audit})}::jsonb)`);
      const outboxIds=async()=> (await tx.execute<{id:string}>(sql`SELECT id FROM outbox_events ORDER BY id`)).map(x=>x.id);
      const initialOutbox=await outboxIds();
      const resetIdentity:RetentionCommitIdentity={installationId:randomUUID(),operationId:randomUUID(),eventId:a,profile:'reset',planDigest:'a'.repeat(64)};
      const removeIdentity:RetentionCommitIdentity={...resetIdentity,operationId:randomUUID(),profile:'remove',planDigest:'b'.repeat(64)};
      assert.equal(await readRetentionCommit(tx,resetIdentity),false);
      // Populate the shared corpus, including resumable statute and edition import rows.
      // Any pre-existing state is restored by the outer transaction rollback.
      const snapshot='retention-fixture-'+randomUUID(),provision=randomUUID(),job=randomUUID(),batch=randomUUID(),localA=randomUUID(),localB=randomUUID();
      const fixtureText='Synthetic retention fixture only; not real statutory wording.';
      const digest=createHash('sha256').update(fixtureText).digest('hex');
      await tx.execute(sql`UPDATE legal_corpus_snapshots SET status='VALIDATED' WHERE collection='CZ_STATUTE' AND status='ACTIVE'`);
      await tx.execute(sql`INSERT INTO legal_corpus_snapshots(id,collection,source_channel,source_endpoint,raw_sha256,normalized_sha256,provision_count,act_count,version_count,status,activated_at)
        VALUES(${snapshot},'CZ_STATUTE','ESBIRKA_SPARQL','https://opendata.eselpoint.gov.cz/sparql',${digest},${digest},1,1,1,'ACTIVE',now())`);
      await tx.execute(sql`INSERT INTO legal_corpus_provisions(snapshot_id,id,collection,act,act_title,provision,heading,text,effective_from,source_url,eli_uri,version_uri,version_type,sha256,source_channel,captured_at,informative_notice)
        VALUES(${snapshot},${provision},'CZ_STATUTE','99999/2026','Synthetic fixture','§ 1','Fixture',${fixtureText},'2026-01-01','https://e-sbirka.gov.cz/','fixture','fixture','KONSOL',${digest},'ESBIRKA_SPARQL',now(),'Synthetic test only')`);
      await tx.execute(sql`INSERT INTO legal_corpus_sync_jobs(id,collection,channel,mode,status,requested_acts_json,total_acts,staged_provisions_count,target_snapshot_id,cursor_json)
        VALUES(${job},'CZ_STATUTE','ESBIRKA_SPARQL','INCREMENTAL','PAUSED','["99999/2026","99998/2026"]'::jsonb,2,1,${snapshot},'{"lastActIndex":1}'::jsonb)`);
      await tx.execute(sql`INSERT INTO legal_corpus_staged_batches(id,job_id,act,batch_index,raw_sha256,raw_byte_length,provision_count,provisions_json)
        VALUES(${batch},${job},'99999/2026',0,${digest},100,1,${JSON.stringify([{id:provision,text:fixtureText,sha256:digest}])}::jsonb)`);
      await tx.execute(sql`INSERT INTO legal_corpus_sync_state(collection,paused,pause_reason,active_job_id,search_index_status,search_index_synced_snapshot_id)
        VALUES('CZ_STATUTE',true,'Retention fixture',${job},'READY',${snapshot})
        ON CONFLICT(collection) DO UPDATE SET paused=true,pause_reason='Retention fixture',active_job_id=${job},search_index_status='READY',search_index_synced_snapshot_id=${snapshot}`);
      const editionPlan=randomUUID();
      const stagedPayload=JSON.stringify([{id:provision,text:fixtureText,sha256:digest}]);
      await tx.execute(sql`DELETE FROM legal_corpus_edition_staging_plans WHERE collection='CZ_STATUTE'`);
      await tx.execute(sql`INSERT INTO legal_corpus_edition_staging_plans(id,collection,base_snapshot_id,base_activation_id,act,window_from,window_through,header_sha256,request_sha256)
        SELECT ${editionPlan},collection,id,activation_id,'99999/2026','2026-01-01','2026-02-01',${digest},${digest}
        FROM legal_corpus_snapshots WHERE id=${snapshot}`);
      await tx.execute(sql`INSERT INTO legal_corpus_staged_editions(plan_id,version_uri,effective_from,effective_to,reason,raw_sha256,normalized_sha256,provision_count,payload_bytes,provisions_json,verified_at)
        VALUES(${editionPlan},'/eli/cz/sb/2026/99999/2026-01-01','2026-01-01','2026-02-01','INTERVAL_CHANGED',${digest},${digest},1,${Buffer.byteLength(stagedPayload)},${stagedPayload}::jsonb,now()),
              (${editionPlan},'/eli/cz/sb/2026/99999/2026-02-01','2026-02-01',NULL,'MISSING_EDITION',NULL,NULL,NULL,NULL,NULL,NULL)`);
      await tx.execute(sql`INSERT INTO legal_library(id,event_id,act,provision,heading,text,effective_from,source_url,sha256,created_by)
        VALUES(${localA},${a},'99999/2026','§ 1','Operation A',${fixtureText},'2026-01-01','https://e-sbirka.gov.cz/',${digest},${user}),
              (${localB},${b},'99999/2026','§ 1','Operation B',${fixtureText},'2026-01-01','https://e-sbirka.gov.cz/',${digest},${user})`);
      // Compare complete rows (including hashes, text, staging payloads, timestamps, index state)
      // rather than merely asserting a table is present or its count is unchanged.
      const readCorpus=async()=>({
        snapshots:await tx.execute(sql`SELECT to_jsonb(t) AS body FROM legal_corpus_snapshots t ORDER BY id`),
        provisions:await tx.execute(sql`SELECT to_jsonb(t) AS body FROM legal_corpus_provisions t ORDER BY snapshot_id,id`),
        jobs:await tx.execute(sql`SELECT to_jsonb(t) AS body FROM legal_corpus_sync_jobs t ORDER BY id`),
        batches:await tx.execute(sql`SELECT to_jsonb(t) AS body FROM legal_corpus_staged_batches t ORDER BY id`),
        state:await tx.execute(sql`SELECT to_jsonb(t) AS body FROM legal_corpus_sync_state t ORDER BY collection`),
        editionPlans:await tx.execute(sql`SELECT to_jsonb(t) AS body FROM legal_corpus_edition_staging_plans t ORDER BY id`),
        stagedEditions:await tx.execute(sql`SELECT to_jsonb(t) AS body FROM legal_corpus_staged_editions t ORDER BY plan_id,version_uri`),
      });
      const corpusBefore=await readCorpus();
      assert.ok(Object.values(corpusBefore).every(rows=>rows.length>0),'all global corpus tables must be populated');
      const readForeignLegal=()=>tx.execute(sql`SELECT to_jsonb(t) AS body FROM legal_library t WHERE id=${localB}`);
      const foreignLegalBefore=await readForeignLegal();
      assert.equal(foreignLegalBefore.length,1);
      const beforeB=await inspectRelationalRetention(tx,b);
      const auditBefore=await tx.execute<{body:unknown}>(sql`SELECT to_jsonb(a) AS body FROM audit_events a WHERE id=${audit}`);
      // Cross-event reference must refuse the entire operation before mutation.
      await tx.execute(sql`INSERT INTO resource_relationships(id,event_id,source_resource_id,target_resource_id,relationship_type) VALUES(${link},${b},${taskB},${task},'RELATED')`);
      await assert.rejects(executeCombinedRehearsal(tx,resetIdentity),/Unsafe relational inventory/);
      assert.deepEqual(await outboxIds(),initialOutbox,'relational rejection must roll back outbox deletion');
      assert.equal(await readRetentionCommit(tx,resetIdentity),false,'failed transaction must not leave a commit witness');
      assert.equal((await tx.execute(sql`SELECT id FROM resources WHERE id=${task}`)).length,1);
      assert.deepEqual(await readCorpus(),corpusBefore,'failed retention must preserve entire global corpus');
      assert.equal((await tx.execute(sql`SELECT id FROM legal_library WHERE id=${localA}`)).length,1);
      await tx.execute(sql`DELETE FROM resource_relationships WHERE id=${link}`);
      await tx.execute(sql`UPDATE events SET status='ACTIVE' WHERE id=${a}`);
      await assert.rejects(executeRehearsal(tx,a,'reset'),/archived/);
      await tx.execute(sql`UPDATE events SET status='ARCHIVED' WHERE id=${a}`);
      const reset=await executeCombinedRehearsal(tx,resetIdentity);
      assert.equal(reset.outboxRemoved,1);
      assert.deepEqual(await outboxIds(),[pendingB,pendingUnit,archiveA,resetIdentity.operationId].sort());
      assert.equal(await readRetentionCommit(tx,resetIdentity),true);
      await assert.rejects(readRetentionCommit(tx,{...resetIdentity,planDigest:'c'.repeat(64)}),/identity collision/);
      await assert.rejects(executeCombinedRehearsal(tx,resetIdentity),/already recorded/);
      assert.ok(reset.removed>=3);
      const afterReset=await inspectRelationalRetention(tx,a);
      assert.equal(afterReset.resetRows,0);
      assert.equal((await tx.execute(sql`SELECT id FROM legal_library WHERE id=${localA}`)).length,0);
      assert.deepEqual(await readCorpus(),corpusBefore,'reset must preserve all shared corpus rows');
      assert.deepEqual(await readForeignLegal(),foreignLegalBefore,'reset must preserve foreign private excerpts');
      for(const table of ['events','organizational_units','roles','role_permissions','role_assignments','event_memberships','membership_unit_assignments','audit_events'])
        assert.equal(afterReset.tables.find(t=>t.table===table)?.count,table==='audit_events'?2:1,table);
      assert.deepEqual((await inspectRelationalRetention(tx,b)).tables,beforeB.tables);
      await assert.rejects(tx.transaction(async sub=>{
        await sub.execute(sql`DELETE FROM events WHERE id=${a}`);
      }),/matching archived removal receipt/);
      await assert.rejects(tx.transaction(async sub=>{
        await recordRemovedExerciseReceipt(sub,a);
        await sub.execute(sql`SET CONSTRAINTS removed_exercise_receipt_requires_removal IMMEDIATE`);
      }),/same transaction/);
      await assert.rejects(tx.transaction(async sub=>{
        await sub.execute(sql`INSERT INTO removed_exercise_receipts(event_id,slug,name,audit_count) VALUES(gen_random_uuid(),'missing','Missing',0)`);
      }),/matching live archived exercise/);
      await assert.rejects(tx.transaction(async sub=>{
        await sub.execute(sql`INSERT INTO removed_exercise_receipts(event_id,slug,name,audit_count) VALUES(${a},${a},'Reset fixture',999)`);
      }),/audit count does not match/);
      // Restore an operation-local excerpt so full removal also proves actual deletion,
      // independently of the earlier reset having emptied the private library.
      await tx.execute(sql`INSERT INTO legal_library(id,event_id,act,provision,heading,text,effective_from,source_url,sha256,created_by)
        VALUES(${localA},${a},'99999/2026','§ 1','Operation A',${fixtureText},'2026-01-01','https://e-sbirka.gov.cz/',${digest},${user})`);
      const removal=await executeCombinedRehearsal(tx,removeIdentity);
      assert.equal(removal.outboxRemoved,1);
      assert.deepEqual(await outboxIds(),[pendingB,archiveA,resetIdentity.operationId,removeIdentity.operationId].sort());
      assert.equal(await readRetentionCommit(tx,removeIdentity),true);
      assert.equal(await readRetentionCommit(tx,resetIdentity),true);
      const archives=await tx.execute<{id:string;eventId:string;action:string}>(sql`SELECT id,payload->>'eventId' AS "eventId",payload->>'action' AS action FROM outbox_events WHERE id IN (${resetIdentity.operationId},${removeIdentity.operationId}) AND event_type='audit.archival'`);
      assert.equal(archives.length,2);
      assert.ok(archives.every(x=>x.eventId===a&&x.action==='event.retention.relational.commit'));
      assert.ok(removal.removed>=7);
      assert.equal(removal.order.at(-1),'events');
      assert.equal((await tx.execute(sql`SELECT id FROM events WHERE id=${a}`)).length,0);
      assert.equal((await tx.execute(sql`SELECT id FROM users WHERE id=${user}`)).length,1);
      assert.equal((await tx.execute(sql`SELECT id FROM legal_library WHERE id=${localA}`)).length,0);
      assert.deepEqual(await readCorpus(),corpusBefore,'full removal must preserve all shared corpus rows');
      assert.deepEqual(await readForeignLegal(),foreignLegalBefore,'full removal must preserve foreign private excerpts');
      assert.deepEqual((await inspectRelationalRetention(tx,b)).tables,beforeB.tables);
      const [detached]=await tx.execute<{eventId:string|null;body:unknown}>(sql`SELECT event_id AS "eventId",to_jsonb(a) AS body FROM audit_events a WHERE id=${audit}`);
      assert.equal(detached?.eventId,a);assert.deepEqual(detached?.body,auditBefore[0]?.body);
      const [receipt]=await tx.execute<{eventId:string;slug:string;auditCount:number}>(sql`SELECT event_id AS "eventId",slug,audit_count AS "auditCount" FROM removed_exercise_receipts WHERE event_id=${a}`);
      assert.equal(receipt?.eventId,a);assert.equal(receipt?.slug,a);assert.equal(receipt?.auditCount,3);
      await tx.execute(sql`SET CONSTRAINTS removed_exercise_receipt_requires_removal IMMEDIATE`);
      await assert.rejects(tx.transaction(async sub=>{
        await sub.execute(sql`INSERT INTO events(id,slug,name) VALUES(${a},${a},'Reused')`);
      }),/Historical exercise identity cannot be reused/);
      await assert.rejects(tx.transaction(async sub=>{
        await sub.execute(sql`UPDATE audit_events SET event_id=${b} WHERE id=${audit}`);
      }),/Audit events are immutable/);
      await assert.rejects(tx.transaction(async sub=>{
        await sub.execute(sql`INSERT INTO audit_events(id,event_id,action,category) VALUES(gen_random_uuid(),${a},'late','fixture')`);
      }),/existing exercise/);
      // Explicit exception forces rollback even when every assertion passes.
      throw rollback;
    });
  }catch(err){if(err!==rollback)throw err;}
  finally{await closeDatabaseConnection();}
});
