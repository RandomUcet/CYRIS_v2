import {sql,type CyrisDatabase} from '@cyris/db';
type Tx=Parameters<Parameters<CyrisDatabase['transaction']>[0]>[0];
type Action='KEEP'|'DELETE'|'DETACH_AUDIT';
type Rule={parent?:string;column:string};
const ownership:Record<string,Rule>=Object.create(null);
const roots='event_memberships organizational_units roles audit_events activity_events identifier_counters resource_assignments resource_relationships resources ai_runs scenario_deliveries scenario_inject_actions scenario_inject_conditions scenario_inject_dependencies scenario_inject_releases scenario_inject_targets scenario_injects scenario_phases documents forensic_analyses technical_indicators court_cases court_disclosures operational_tasks medical_encounters evaluation_objectives evaluation_observations notifications scenario_data_batches scenario_clocks command_defcon_states exercise_disruptions recovery_objectives recovery_reports recovery_artifacts support_requests jsoc_synthetic_logs exercise_operation_holds scenario_draft_media court_requests exercise_broadcast_plans exercise_blueprints exercise_advice legal_library legal_research_notes internal_threads internal_messages internal_message_recipients internal_message_user_deliveries internal_message_links outbound_email_dispatches exercise_jobs exercise_observations team_checklist_templates analysis_report_revisions analysis_report_receipts'.split(' ');
for(const t of roots)ownership[t]={column:'event_id'};
ownership.events={column:'id'};
const children='membership_unit_assignments:event_memberships:membership_id unit_capabilities:organizational_units:unit_id role_permissions:roles:role_id role_assignments:roles:role_id resource_access_control:resources:resource_id registry_media:resources:resource_id persons:resources:id organisations:resources:id locations:resources:id vehicles:resources:id devices:resources:id weapons:resources:id licences:resources:id incidents:resources:id cases:resources:id evidence:resources:id lab_analyses:resources:id evidence_custody_transfers:evidence:evidence_id evidence_custody_dispatches:evidence:evidence_id lab_analysis_evidence:lab_analyses:analysis_id scenario_inject_translations:scenario_injects:inject_id scenario_briefing_receipts:scenario_inject_releases:release_id document_versions:documents:document_id forensic_acquisitions:forensic_analyses:analysis_id forensic_analysis_devices:forensic_analyses:analysis_id forensic_analysis_evidence:forensic_analyses:analysis_id forensic_findings:forensic_analyses:analysis_id charges:court_cases:court_case_id court_case_parties:court_cases:court_case_id court_decisions:court_cases:court_case_id court_exhibits:court_cases:court_case_id court_filings:court_cases:court_case_id court_hearings:court_cases:court_case_id medical_interventions:medical_encounters:encounter_id medical_observations:medical_encounters:encounter_id evaluation_criteria:evaluation_objectives:objective_id court_request_updates:court_requests:request_id support_messages:support_requests:request_id'.split(' ');
for(const value of children){const [t,parent,column]=value.split(':');ownership[t!]={parent:parent!,column:column!};}
const globalTables=new Set('users user_identities user_preferences preview_team_accounts integrations integration_secrets outbox_events removed_exercise_receipts legal_corpus_snapshots legal_corpus_provisions legal_corpus_sync_jobs legal_corpus_staged_batches legal_corpus_sync_state legal_corpus_edition_staging_plans legal_corpus_staged_editions'.split(' '));
const keep=new Set('events event_memberships organizational_units membership_unit_assignments unit_capabilities roles role_permissions role_assignments identifier_counters audit_events'.split(' '));
const ident=(s:string)=>'"'+s.replaceAll('"','""')+'"';
const relation=(s:string,t:string)=>ident(s)+'.'+ident(t);
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export function retentionAction(table:string,profile:'reset'|'remove'):Action{
  if(!ownership[table])throw new Error('Unclassified table');
  if(table==='audit_events')return 'KEEP';
  return profile==='reset'&&keep.has(table)?'KEEP':'DELETE';
}
function owned(table:string,alias:string,eventId:string,depth=0):string{
  if(!uuid.test(eventId))throw new Error('Invalid event ID');
  const rule=ownership[table];if(!rule)throw new Error('Unclassified table');
  if(!rule.parent)return alias+'.'+ident(rule.column)+" = '"+eventId+"'::uuid";
  const p='owner_'+depth;
  return 'EXISTS(SELECT 1 FROM '+relation('public',rule.parent)+' '+p+' WHERE '+p+'.id='+alias+'.'+ident(rule.column)+' AND '+owned(rule.parent,p,eventId,depth+1)+')';
}
/** Fixed ownership predicate for internal relational rehearsal; never accept an arbitrary alias or table name. */
export function retentionOwnershipPredicate(table:string,eventId:string):string{
  return owned(table,'r',eventId);
}
export function childFirstRetentionOrder(tables:readonly string[],edges:readonly {child:string;parent:string}[]):string[]{
  const remaining=new Set(tables),order:string[]=[];
  if(remaining.size!==tables.length)throw new Error('Duplicate deletion table');
  while(remaining.size){
    const ready=[...remaining].filter(t=>!edges.some(e=>e.parent===t&&e.child!==t&&remaining.has(e.child))).sort();
    if(!ready.length)throw new Error('Unsupported cyclic table dependencies');
    for(const t of ready){remaining.delete(t);order.push(t);}
  }
  return order;
}
type Table={name:string;kind:string;columns:string[]};
type Edge={name:string;cs:string;ct:string;ps:string;pt:string;cc:string[];pc:string[]};
export async function inspectRelationalRetention(tx:Tx,eventId:string){
  if(!uuid.test(eventId))throw new Error('Invalid event ID');
  const catalog=await tx.execute<Table>(sql`SELECT c.relname AS name,c.relkind AS kind,
    ARRAY(SELECT a.attname::text FROM pg_attribute a WHERE a.attrelid=c.oid AND a.attnum>0 AND NOT a.attisdropped) AS columns
    FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND c.relkind IN ('r','p') ORDER BY c.relname`);
  const actual=new Map(catalog.map(t=>[t.name,t]));
  const unknownTables=catalog.filter(t=>!ownership[t.name]&&!globalTables.has(t.name)).map(t=>t.name);
  const missingTables=Object.keys(ownership).filter(t=>!actual.has(t)).sort();
  const unsupportedTables=Object.entries(ownership).filter(([name,rule])=>{
    const t=actual.get(name);return t&&(t.kind!=='r'||!t.columns.includes(rule.column)||(rule.parent&&!actual.get(rule.parent)?.columns.includes('id')));
  }).map(([name])=>name).sort();
  const usable=new Set(Object.keys(ownership).filter(t=>actual.has(t)&&!unsupportedTables.includes(t)));
  for(let i=0;i<Object.keys(ownership).length;i++)for(const t of usable){const p=ownership[t]!.parent;if(p&&!usable.has(p))usable.delete(t);}
  const tables:{table:string;count:number;reset:Action;remove:Action}[]=[];
  for(const table of [...usable].sort()){
    const [row]=await tx.execute<{count:number}>(sql.raw('SELECT count(*)::integer AS count FROM '+relation('public',table)+' r WHERE '+owned(table,'r',eventId)));
    tables.push({table,count:Number(row?.count??0),reset:retentionAction(table,'reset'),remove:retentionAction(table,'remove')});
  }
  const edges=await tx.execute<Edge>(sql`SELECT c.conname AS name,cn.nspname AS cs,ct.relname AS ct,pn.nspname AS ps,pt.relname AS pt,
    ARRAY(SELECT a.attname::text FROM unnest(c.conkey) WITH ORDINALITY k(n,o) JOIN pg_attribute a ON a.attrelid=c.conrelid AND a.attnum=k.n ORDER BY k.o) AS cc,
    ARRAY(SELECT a.attname::text FROM unnest(c.confkey) WITH ORDINALITY k(n,o) JOIN pg_attribute a ON a.attrelid=c.confrelid AND a.attnum=k.n ORDER BY k.o) AS pc
    FROM pg_constraint c JOIN pg_class ct ON ct.oid=c.conrelid JOIN pg_namespace cn ON cn.oid=ct.relnamespace
    JOIN pg_class pt ON pt.oid=c.confrelid JOIN pg_namespace pn ON pn.oid=pt.relnamespace
    WHERE c.contype='f' AND (cn.nspname='public' OR pn.nspname='public') ORDER BY cn.nspname,ct.relname,c.conname`);
  const conflicts:{child:string;parent:string;constraint:string;count:number}[]=[];
  let checkedForeignKeys=0;
  for(const e of edges){
    const c=e.cs==='public'&&usable.has(e.ct),p=e.ps==='public'&&usable.has(e.pt);
    if(!c&&!p||c&&!p&&e.ps==='public'&&globalTables.has(e.pt))continue;
    const join=e.cc.map((x,i)=>'c.'+ident(x)+'=p.'+ident(e.pc[i]!)).join(' AND ');
    if(!join||e.cc.length!==e.pc.length)throw new Error('Invalid FK catalog');
    const cm=c?'('+owned(e.ct,'c',eventId)+') IS TRUE':'FALSE',pm=p?'('+owned(e.pt,'p',eventId)+') IS TRUE':'FALSE';
    const [row]=await tx.execute<{count:number}>(sql.raw('SELECT count(*)::integer AS count FROM '+relation(e.cs,e.ct)+' c JOIN '+relation(e.ps,e.pt)+' p ON '+join+' WHERE ('+cm+') <> ('+pm+')'));
    checkedForeignKeys++;const count=Number(row?.count??0);
    if(count)conflicts.push({child:e.cs+'.'+e.ct,parent:e.ps+'.'+e.pt,constraint:e.name,count});
  }
  if(usable.has('operational_tasks')&&usable.has('resources')){
    const [row]=await tx.execute<{count:number}>(sql.raw('SELECT count(*)::integer AS count FROM public.operational_tasks c JOIN public.resources p ON c.source_resource_id=p.id WHERE (('+owned('operational_tasks','c',eventId)+') IS TRUE) <> (('+owned('resources','p',eventId)+') IS TRUE)'));
    if(row?.count)conflicts.push({child:'public.operational_tasks',parent:'public.resources',constraint:'source_resource_id (legacy)',count:Number(row.count)});
  }
  // Explicit polymorphic references are not represented by PostgreSQL FKs.
  // Platform roles are only valid as direct user grants; the authorization
  // service deliberately does not honor platform roles on event memberships.
  // Keep those inconsistent cross-scope assignments blocked by the FK checks.
  if(usable.has('resource_access_control')&&usable.has('resources')&&usable.has('organizational_units')){
    const [row]=await tx.execute<{count:number}>(sql`
      SELECT count(*)::integer AS count FROM resource_access_control acl
      JOIN resources r ON r.id=acl.resource_id
      LEFT JOIN organizational_units u ON acl.principal_type='UNIT' AND u.id=acl.principal_id
      LEFT JOIN users usr ON acl.principal_type='USER' AND usr.id=acl.principal_id
      WHERE (r.event_id=${eventId}::uuid OR u.event_id=${eventId}::uuid)
        AND (acl.principal_type NOT IN ('USER','UNIT')
          OR (acl.principal_type='UNIT' AND (u.id IS NULL OR u.event_id<>r.event_id))
          OR (acl.principal_type='USER' AND usr.id IS NULL))
    `);
    if(row?.count)conflicts.push({child:'public.resource_access_control',parent:'public.organizational_units',constraint:'principal_id (polymorphic ACL)',count:Number(row.count)});
  }
  if(usable.has('court_disclosures')&&usable.has('resources')&&usable.has('organizational_units')){
    const [row]=await tx.execute<{count:number}>(sql`
      SELECT count(*)::integer AS count FROM court_disclosures d
      JOIN resources r ON r.id=d.target_resource_id
      LEFT JOIN organizational_units u ON d.principal_type='UNIT' AND u.id=d.principal_id
      LEFT JOIN users usr ON d.principal_type='USER' AND usr.id=d.principal_id
      WHERE (d.event_id=${eventId}::uuid OR r.event_id=${eventId}::uuid OR u.event_id=${eventId}::uuid)
        AND (d.event_id<>r.event_id
          OR d.principal_type NOT IN ('USER','UNIT')
          OR (d.principal_type='UNIT' AND (u.id IS NULL OR u.event_id<>d.event_id))
          OR (d.principal_type='USER' AND usr.id IS NULL))
    `);
    if(row?.count)conflicts.push({child:'public.court_disclosures',parent:'public.organizational_units',constraint:'principal_id (polymorphic disclosure)',count:Number(row.count)});
  }
  if(usable.has('legal_research_notes')&&usable.has('court_cases')&&usable.has('resources')){
    const [row]=await tx.execute<{count:number}>(sql`
      SELECT count(*)::integer AS count FROM legal_research_notes n
      LEFT JOIN court_cases cc ON n.target_type='COURT_CASE' AND cc.id=n.target_id
      LEFT JOIN resources cr ON n.target_type='INVESTIGATION_CASE' AND cr.id=n.target_id AND cr.resource_type='case'
      WHERE n.target_id IS NOT NULL
        AND (n.event_id=${eventId}::uuid OR cc.event_id=${eventId}::uuid OR cr.event_id=${eventId}::uuid)
        AND (n.target_type NOT IN ('COURT_CASE','INVESTIGATION_CASE')
          OR (n.target_type='COURT_CASE' AND (cc.id IS NULL OR cc.event_id<>n.event_id))
          OR (n.target_type='INVESTIGATION_CASE' AND (cr.id IS NULL OR cr.event_id<>n.event_id)))
    `);
    if(row?.count)conflicts.push({child:'public.legal_research_notes',parent:'public.resources',constraint:'target_id (polymorphic case link)',count:Number(row.count)});
  }
  if(usable.has('internal_message_recipients')&&usable.has('organizational_units')){
    const [row]=await tx.execute<{count:number}>(sql`
      SELECT count(*)::integer AS count FROM internal_message_recipients r
      LEFT JOIN organizational_units u ON r.recipient_type='UNIT' AND u.id=r.recipient_id
      LEFT JOIN users usr ON r.recipient_type='USER' AND usr.id=r.recipient_id
      WHERE (r.event_id=${eventId}::uuid OR u.event_id=${eventId}::uuid)
        AND (r.recipient_type NOT IN ('USER','UNIT')
          OR (r.recipient_type='UNIT' AND (u.id IS NULL OR u.event_id<>r.event_id))
          OR (r.recipient_type='USER' AND usr.id IS NULL))
    `);
    if(row?.count)conflicts.push({child:'public.internal_message_recipients',parent:'public.organizational_units',constraint:'recipient_id (polymorphic recipient)',count:Number(row.count)});
  }
  if(usable.has('activity_events')&&usable.has('resources')){
    // Related resource arrays may refer to other exercises without an FK.
    // Do not cast arbitrary JSON strings to UUIDs or silently ignore malformed
    // arrays on target rows. Missing historical IDs are left for review too.
    const [row]=await tx.execute<{count:number}>(sql`
      SELECT count(*)::integer AS count FROM activity_events a
      WHERE (a.event_id=${eventId}::uuid AND a.related_resource_ids IS NOT NULL
        AND jsonb_typeof(a.related_resource_ids)<>'array')
      OR EXISTS (
        SELECT 1 FROM jsonb_array_elements(CASE WHEN jsonb_typeof(a.related_resource_ids)='array'
          THEN a.related_resource_ids ELSE '[]'::jsonb END) j(value)
        LEFT JOIN resources r ON jsonb_typeof(j.value)='string' AND r.id::text=(j.value #>> '{}')
        WHERE (a.event_id=${eventId}::uuid AND (r.id IS NULL OR r.event_id<>a.event_id))
          OR (r.event_id=${eventId}::uuid AND a.event_id<>r.event_id)
      )
    `);
    if(row?.count)conflicts.push({child:'public.activity_events',parent:'public.resources',constraint:'related_resource_ids (JSON)',count:Number(row.count)});
  }
  const total=(p:'reset'|'remove')=>tables.reduce((n,t)=>n+(t[p]==='DELETE'?t.count:0),0);
  return {mode:'READ_ONLY' as const,tables,unknownTables,missingTables,unsupportedTables,checkedForeignKeys,conflicts,
    resetRows:total('reset'),removeRows:total('remove'),auditRows:tables.find(t=>t.table==='audit_events')?.count??0,
    executable:false as const,unresolved:['JSON_AND_EXTERNAL_REFERENCES','RECOVERY_AND_EXECUTION_GATE']};
}
