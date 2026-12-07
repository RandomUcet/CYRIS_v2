import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {mkdtemp,mkdir,readFile,writeFile,copyFile,rm} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {fileURLToPath} from 'node:url';
import postgres from 'postgres';
import {drizzle} from 'drizzle-orm/postgres-js';
import {migrate} from 'drizzle-orm/postgres-js/migrator';

const enabled=process.env.CYRIS_TEST_RETENTION_UPGRADE==='true';
const folder=fileURLToPath(new URL('../migrations',import.meta.url));
const url=process.env.CYRIS_TEST_DATABASE_URL;
const baselines=[
  {version:'2.4.22',count:35,last:'0034_legal_library',database:'cyris_upgrade_2422'},
  {version:'2.5.1',count:42,last:'0041_exercise_inject_setup',database:'cyris_upgrade_251'},
  {version:'2.5.2',count:43,last:'0042_retained_exercise_audit',database:'cyris_upgrade_252'},
  {version:'2.6.0',count:47,last:'0047_court_disclosures',database:'cyris_upgrade_260'},
] as const;
for(const baseline of baselines)test('populated schema upgrade from '+baseline.version+' preserves exercise and immutable audit',{skip:!enabled},async()=>{
  if(process.env.CYRIS_TEST_DATABASE_ISOLATED!=='true'||!url)throw Error('Dedicated isolated upgrade database required');
  const target=new URL(url);
  if(!['127.0.0.1','localhost'].includes(target.hostname)||target.pathname!=='/cyris_test')throw Error('Unexpected CI database');
  target.pathname='/'+baseline.database;
  const client=postgres(target.toString(),{max:1,prepare:false});
  const temp=await mkdtemp(join(tmpdir(),'cyris-upgrade-'));
  try{
    const existing=await client`SELECT tablename FROM pg_tables WHERE schemaname='public'`;
    assert.equal(existing.length,0,'upgrade DB must be empty');
    const journal=JSON.parse(await readFile(join(folder,'meta','_journal.json'),'utf8')) as {entries:{tag:string;idx:number}[]};
    const entries=journal.entries.slice(0,baseline.count);
    assert.equal(entries.length,baseline.count);
    assert.equal(entries.at(-1)?.tag,baseline.last);
    await mkdir(join(temp,'meta'));
    await writeFile(join(temp,'meta','_journal.json'),JSON.stringify({...journal,entries}));
    for(const entry of entries)await copyFile(join(folder,entry.tag+'.sql'),join(temp,entry.tag+'.sql'));
    const db=drizzle(client);
    await migrate(db,{migrationsFolder:temp});
    assert.equal((await client`SELECT count(*)::int AS n FROM drizzle.__drizzle_migrations`)[0]?.n,baseline.count);
    const a=randomUUID(),b=randomUUID(),user=randomUUID(),unit=randomUUID(),doc=randomUUID(),audit=randomUUID();
    await client`INSERT INTO events(id,slug,name,status) VALUES(${a},${a},'Upgrade fixture','ARCHIVED'),(${b},${b},'Other fixture','ACTIVE')`;
    await client`INSERT INTO users(id,email,display_name) VALUES(${user},${user+'@example.invalid'},'Shared user')`;
    await client`INSERT INTO event_memberships(id,event_id,user_id) VALUES(gen_random_uuid(),${a},${user}),(gen_random_uuid(),${b},${user})`;
    await client`INSERT INTO organizational_units(id,event_id,name,slug) VALUES(${unit},${a},'Team','team')`;
    await client`INSERT INTO resources(id,event_id,resource_type) VALUES(${doc},${a},'document')`;
    await client`INSERT INTO documents(id,event_id,title,original_filename,mime_type,byte_size,object_key,sha256) VALUES(${doc},${a},'Original report','report.txt','text/plain',3,${'documents/'+a+'/report'},${'a'.repeat(64)})`;
    await client`INSERT INTO audit_events(id,event_id,actor_type,action,category,metadata) VALUES(${audit},${a},'SYSTEM','upgrade.fixture','administration','{"fixture":true}'::jsonb)`;
    const before=await client`SELECT to_jsonb(e) AS event,to_jsonb(a) AS audit,to_jsonb(d) AS document FROM events e JOIN audit_events a ON a.event_id=e.id JOIN documents d ON d.event_id=e.id WHERE e.id=${a}`;
    const membershipBefore=await client`SELECT to_jsonb(m) AS membership FROM event_memberships m WHERE user_id=${user} ORDER BY id`;
    // Populate the actual pre-0047 schema even after subsequent migrations are added.
    let legacy: {ids:string[]; target:string; absent:string; acl:string; before:unknown} | undefined;
    const disclosuresIndex=journal.entries.findIndex(entry=>entry.tag==='0047_court_disclosures');
    if(baseline.version==='2.5.2' && disclosuresIndex>=baseline.count){
      const prefix=journal.entries.slice(0,disclosuresIndex);
      await writeFile(join(temp,'meta','_journal.json'),JSON.stringify({...journal,entries:prefix}));
      for(const entry of prefix.slice(baseline.count))await copyFile(join(folder,entry.tag+'.sql'),join(temp,entry.tag+'.sql'));
      await migrate(db,{migrationsFolder:temp});
      assert.equal((await client`SELECT count(*)::int AS n FROM drizzle.__drizzle_migrations`)[0]?.n,prefix.length);
      const proceeding=randomUUID(),target=randomUUID(),absent=randomUUID(),acl=randomUUID(),ids=[randomUUID(),randomUUID(),randomUUID(),randomUUID()];
      await client`INSERT INTO resources(id,event_id,resource_type,visibility) VALUES(${proceeding},${b},'court_case','EVENT'),(${target},${b},'document','RESTRICTED'),(${absent},${b},'document','RESTRICTED')`;
      await client`INSERT INTO court_cases(id,event_id,court_case_number,title) VALUES(${proceeding},${b},'MIG-0047','Legacy proceeding')`;
      await client`INSERT INTO resource_access_control(id,resource_id,principal_type,principal_id) VALUES(${acl},${target},'USER',${user})`;
      for(let i=0;i<ids.length;i++){
        const metadata={targetResourceId:i===3?target:absent,targetResourceType:'document',targetIdentifier:'MIG-DOC',targetTitle:'Legacy document',principalType:i===2?'UNKNOWN':'USER',principalId:user,reason:'Historical disclosure'};
        await client`INSERT INTO audit_events(id,event_id,actor_type,action,category,resource_type,resource_id,metadata) VALUES(${ids[i]},${b},'SYSTEM','court.resource.disclosed','court','court_case',${proceeding},${JSON.stringify(metadata)}::jsonb)`;
      }
      const history=await client`SELECT to_jsonb(a) AS row FROM audit_events a WHERE id IN ${client(ids)} ORDER BY id`;
      legacy={ids,target,absent,acl,before:history};
    }
    // Populate genuine pre-0052 internal mail, not post-migration rows.
    const commsIndex=journal.entries.findIndex(entry=>entry.tag==='0052_communications_maturity');
    assert.ok(commsIndex>=baseline.count);
    const commsPrefix=journal.entries.slice(0,commsIndex);
    await writeFile(join(temp,'meta','_journal.json'),JSON.stringify({...journal,entries:commsPrefix}));
    for(const entry of commsPrefix.slice(baseline.count))await copyFile(join(folder,entry.tag+'.sql'),join(temp,entry.tag+'.sql'));
    await migrate(db,{migrationsFolder:temp});
    const directMsg=randomUUID(),unitMsg=randomUUID(),mixedMsg=randomUUID(),recipient=randomUUID();
    await client`INSERT INTO users(id,email,display_name) VALUES(${recipient},${recipient+'@example.invalid'},'Migration recipient')`;
    const [recipientMembership]=await client`INSERT INTO event_memberships(id,event_id,user_id,status) VALUES(gen_random_uuid(),${a},${recipient},'ACTIVE') RETURNING id`;
    assert.ok(recipientMembership);
    await client`INSERT INTO membership_unit_assignments(id,membership_id,unit_id) VALUES(gen_random_uuid(),${recipientMembership.id},${unit})`;
    for(const id of [directMsg,unitMsg,mixedMsg]){
      const thread=randomUUID();
      await client`INSERT INTO internal_threads(id,event_id,subject,created_by_user_id) VALUES(${thread},${a},'Legacy mail',${user})`;
      await client`INSERT INTO internal_messages(id,thread_id,event_id,sender_user_id,subject,body,sent_at) VALUES(${id},${thread},${a},${user},'Legacy mail','Legacy body',now())`;
    }
    await client`INSERT INTO internal_message_recipients(id,message_id,event_id,recipient_type,recipient_id,folder,read_at) VALUES
      (gen_random_uuid(),${directMsg},${a},'USER',${recipient},'ARCHIVED',now()),
      (gen_random_uuid(),${unitMsg},${a},'UNIT',${unit},'INBOX',null),
      (gen_random_uuid(),${mixedMsg},${a},'USER',${user},'INBOX',null),
      (gen_random_uuid(),${mixedMsg},${a},'UNIT',${unit},'INBOX',null)`;
    await migrate(db,{migrationsFolder:folder});
    await migrate(db,{migrationsFolder:folder});
    const migratedMessages=await client`SELECT id,audience_snapshot_status,audience_snapshotted FROM internal_messages WHERE id IN (${directMsg},${unitMsg},${mixedMsg})`;
    const byId=new Map(migratedMessages.map(row=>[row.id,row]));
    assert.equal(byId.get(directMsg)?.audience_snapshot_status,'DIRECT_ONLY_MIGRATED');
    assert.equal(byId.get(unitMsg)?.audience_snapshot_status,'UNVERIFIED_LEGACY');
    assert.equal(byId.get(mixedMsg)?.audience_snapshot_status,'DIRECT_ONLY_MIGRATED');
    assert.equal(byId.get(unitMsg)?.audience_snapshotted,false);
    assert.equal(byId.get(mixedMsg)?.audience_snapshotted,false);
    const migratedDeliveries=await client`SELECT message_id,user_id,delivery_provenance,folder,read_at FROM internal_message_user_deliveries WHERE message_id IN (${directMsg},${unitMsg},${mixedMsg})`;
    assert.equal(migratedDeliveries.length,2);
    assert.ok(migratedDeliveries.every(row=>row.delivery_provenance==='DIRECT_RECIPIENT_BACKFILL'));
    const direct=migratedDeliveries.find(row=>row.message_id===directMsg);
    assert.equal(direct?.user_id,recipient);
    assert.equal(direct?.folder,'ARCHIVED');
    assert.ok(direct?.read_at);
    assert.equal(migratedDeliveries.find(row=>row.message_id===mixedMsg)?.user_id,user);
    if(legacy){
      const imported=await client`SELECT id,history_only,revoked_at FROM court_disclosures WHERE id IN ${client(legacy.ids)} ORDER BY id`;
      assert.deepEqual(imported.map(r=>r.id).sort(),[legacy.ids[0],legacy.ids[1],legacy.ids[3]].sort());
      assert.ok(imported.every(r=>r.history_only===true&&r.revoked_at===null));
      assert.equal((await client`SELECT id FROM resource_access_control WHERE resource_id=${legacy.target}`)[0]?.id,legacy.acl);
      assert.equal((await client`SELECT id FROM resource_access_control WHERE resource_id=${legacy.absent}`).length,0);
      assert.equal((await client`SELECT id FROM court_disclosures WHERE target_resource_id IN (${legacy.target},${legacy.absent}) AND NOT history_only AND revoked_at IS NULL`).length,0);
      await client`DELETE FROM resource_access_control WHERE id=${legacy.acl}`;
      assert.equal((await client`SELECT id FROM resource_access_control WHERE resource_id IN (${legacy.target},${legacy.absent})`).length,0);
      assert.deepEqual(await client`SELECT to_jsonb(a) AS row FROM audit_events a WHERE id IN ${client(legacy.ids)} ORDER BY id`,legacy.before);
    }
    assert.equal((await client`SELECT count(*)::int AS n FROM drizzle.__drizzle_migrations`)[0]?.n,journal.entries.length);
    assert.deepEqual(await client`SELECT to_jsonb(e) AS event,to_jsonb(a) AS audit,to_jsonb(d) AS document FROM events e JOIN audit_events a ON a.event_id=e.id JOIN documents d ON d.event_id=e.id WHERE e.id=${a}`,before);
    assert.deepEqual(await client`SELECT to_jsonb(m) AS membership FROM event_memberships m WHERE user_id=${user} ORDER BY id`,membershipBefore);
    assert.equal((await client`SELECT id FROM organizational_units WHERE id=${unit}`).length,1);
    assert.equal((await client`SELECT id FROM events WHERE id=${b}`).length,1);
    await assert.rejects(client`UPDATE audit_events SET action='changed' WHERE id=${audit}`,/immutable/i);
    await assert.rejects(client`INSERT INTO audit_events(id,event_id,actor_type,action,category) VALUES(gen_random_uuid(),${randomUUID()},'SYSTEM','bad','administration')`,/existing exercise/);
    assert.equal((await client`SELECT event_id FROM removed_exercise_receipts`).length,0);
  }finally{await client.end();await rm(temp,{recursive:true,force:true});}
});
