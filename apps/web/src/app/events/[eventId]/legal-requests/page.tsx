'use client';
import { useEffect, useMemo, useState, useRef } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { AppShell } from '@/components/layout/AppShell';
import { apiClient } from '@/lib/api-client';
import { usePreferences } from '@/contexts/PreferencesContext';
import { useAuth } from '@/contexts/AuthContext';
import { CourtRequestsPanel } from '@/components/court/CourtRequestsPanel';
import { FileText, RefreshCw, Plus } from 'lucide-react';
import { ResourcePicker } from '@/components/common/ResourcePicker';
import { ct } from '@/app/events/[eventId]/court/court-i18n';
import { buildCourtResourceHref,formatHumanLabel } from '@/app/events/[eventId]/court/court-workspace-model';
import { legalRequestLabel, legalAttachmentType } from '@/lib/legal-request-labels';
import { legalRequestQueue,legalRequestCounts,requestOverdue } from '@/lib/legal-request-queue';
import type { CourtRequestItem, CourtCaseListItemDto } from '@cyris/contracts';

type DeliveredResource={id:string;type:string;identifier:string;title:string};
type InboxRequest=CourtRequestItem&{linkedResource?:DeliveredResource|null;requestedFromUnitName?:string|null;requestedByDisplayName?:string|null;respondedByDisplayName?:string|null;history:Array<CourtRequestItem['history'][number]&{linkedResource?:DeliveredResource|null;actorDisplayName?:string|null}>};

function DeliveredRecord({eventId,record}:{eventId:string;record:DeliveredResource|null|undefined}){
 const {locale}=usePreferences();
 if(!record||!['document','evidence','lab_analysis','forensic_analysis','medical_encounter'].includes(record.type))return null;
 return <Link className="btn btn-secondary btn-sm" style={{justifySelf:'start',maxWidth:'100%',whiteSpace:'normal'}} href={buildCourtResourceHref(eventId,record.type,record.id)}>{ct(locale,'requests.linkedRecord')}: {formatHumanLabel(record.identifier,record.title,record.type)}</Link>;
}

export default function LegalRequestInboxPage() {
  const params=useParams(),eventId=params.eventId as string;
  const {currentUser,viewAs}=useAuth();
  return <LegalRequestInbox key={[eventId,currentUser?.user.id??'',viewAs?.id??''].join(':')} eventId={eventId}/>;
}
function LegalRequestInbox({eventId}:{eventId:string}) {
  const {locale,formatTime,formatDate}=usePreferences();
  const {hasPermission,viewAs,loading:authLoading}=useAuth();
  const mayRead=hasPermission('court.request.read',eventId);
  const mayCreate=!viewAs&&mayRead&&hasPermission('court.request.create',eventId)&&hasPermission('court.read',eventId);
  const [composer,setComposer]=useState(false),[caseId,setCaseId]=useState(''),[cases,setCases]=useState<CourtCaseListItemDto[]|null>(null),[caseError,setCaseError]=useState('');
  useEffect(()=>{
    if(!composer||!mayCreate)return;
    let alive=true;setCases(null);setCaseError('');
    void apiClient.getCourtCases(eventId).then(result=>{if(!alive)return;if(!result.ok||!result.data)throw Error(result.error||'Unable to load cases');setCases(result.data.filter(row=>row.status!=='CLOSED'));}).catch(()=>{if(alive)setCaseError('Unable to load cases');});
    return()=>{alive=false;};
  },[composer,mayCreate,eventId]);
  const cs=locale==='cs', tr=(c:string,e:string)=>cs?c:e;
  const display=(value:string)=>legalRequestLabel(locale,value);
  const [requests,setRequests]=useState<InboxRequest[]>([]);
  const [loading,setLoading]=useState(true),[error,setError]=useState('');
  const [status,setStatus]=useState('ALL'),[query,setQuery]=useState('');
  const [refresh,setRefresh]=useState(0);
  const [kind,setKind]=useState('ALL'),[deadline,setDeadline]=useState('ALL');
  const [now,setNow]=useState(()=>Date.now());
  useEffect(()=>{const timer=window.setInterval(()=>setNow(Date.now()),60000);return()=>window.clearInterval(timer);},[]);
  useEffect(()=>{
    if(authLoading||!mayRead)return;
    let active=true;
    const controller=new AbortController();
    setLoading(true);setError('');
    void apiClient.listLegalRequests(eventId,controller.signal).then(res=>{
      if(!active)return;
      if(!res.ok)throw new Error(res.error||'Unable to load legal requests');
      setRequests((res.data??[]).filter(row=>row.eventId===eventId));setError('');setNow(Date.now());
    }).catch(e=>{if(active&&!controller.signal.aborted){setRequests([]);setError(e instanceof Error?e.message:'Error');}})
      .finally(()=>{if(active)setLoading(false)});
    return ()=>{active=false;controller.abort();};
  },[eventId,refresh,authLoading,mayRead]);
  const visible=useMemo(()=>legalRequestQueue(requests,{status,kind,query,deadline},now) as InboxRequest[],[requests,status,kind,query,deadline,now]);
  const counts=legalRequestCounts(requests,now);
  if(authLoading)return <AppShell><p role="status">{tr('Načítám…','Loading…')}</p></AppShell>;
  if(!mayRead)return <AppShell><p role="alert">{tr('Přístup k žádostem není povolen.','Request access denied.')}</p></AppShell>;
  return <AppShell title={tr('Žádosti o důkazy a posudky','Evidence and expert requests')} breadcrumbs={[{label:tr('Operativa','Operations'),href:'/events/'+eventId+'/overview'},
    {label:tr('Právní spolupráce','Legal collaboration')}]}>
    <div className="legal-inbox-workspace">
      <header style={{display:'flex',gap:12,alignItems:'center',flexWrap:'wrap',justifyContent:'space-between'}}>
        <div>
          <h2 style={{display:'flex',gap:9,alignItems:'center',fontSize:16}}><FileText size={22}/>
            {tr('Žádosti státního zástupce a soudu','Prosecution and court requests')}</h2>
          <p>{tr('Důkazy, posudky, zprávy a dokumenty napříč soudními spisy.',
          'Evidence, expert opinions, reports and documents across judicial cases.')}</p>
        </div>
        <div className="legal-inbox-actions">{hasPermission('court.request.create',eventId)&&<Link className="btn btn-secondary" href={'/events/'+eventId+'/legal-library'}>{tr('Právní rešerše','Legal research')}</Link>}
        {mayCreate&&<button type="button" className="btn btn-primary" aria-expanded={composer} onClick={()=>{setComposer(v=>!v);setCaseId('');}}><Plus size={15}/>{composer?tr('Zavřít formulář','Close form'):tr('Nová žádost','New request')}</button>}
        <button type="button" className="btn btn-secondary" disabled={loading}
          onClick={()=>setRefresh(x=>x+1)}><RefreshCw size={15}/> {tr('Obnovit','Refresh')}</button></div>
      </header>
      {mayCreate&&composer&&<section className="legal-inbox-composer" aria-label={tr('Nová žádost','New request')}>
        <label>{tr('Soudní spis','Judicial case')}<select className="field-input" value={caseId} onChange={e=>setCaseId(e.target.value)} disabled={!cases}><option value="">{tr('Vyberte spis','Select a case')}</option>{cases?.map(row=><option key={row.id} value={row.id}>{row.courtCaseNumber} · {row.title}</option>)}</select></label>
        {caseError&&<p role="alert">{tr('Spisy se nepodařilo načíst. Zavřete a znovu otevřete formulář.','Unable to load cases. Close and reopen the form.')}</p>}
        {!cases&&!caseError&&<p role="status">{tr('Načítám spisy…','Loading cases…')}</p>}
        {cases?.length===0&&<p>{tr('Nemáte dostupný otevřený soudní spis.','No accessible open judicial case.')} <Link href={'/events/'+eventId+'/court'}>{tr('Otevřít soudní agendu','Open court workspace')}</Link></p>}
        {caseId&&cases?.some(row=>row.id===caseId)&&<CourtRequestsPanel key={caseId} eventId={eventId} courtCaseId={caseId} onChanged={()=>setRefresh(v=>v+1)}/>}
      </section>}
      <div style={{display:'flex',gap:8,flexWrap:'wrap',margin:'16px 0'}}>
        {[[tr('Všechny','All'),counts.total,'ALL'],[tr('Nevyřízené','Pending'),counts.pending,'PENDING'],[tr('Po termínu','Overdue'),counts.overdue,'OVERDUE'],[tr('Vyřízené','Fulfilled'),counts.fulfilled,'FULFILLED']].map(([label,count,key])=><button type="button" key={key} className="btn btn-secondary" aria-pressed={key==='OVERDUE'?deadline==='OVERDUE':status===key&&deadline==='ALL'} onClick={()=>{setStatus(key==='OVERDUE'?'PENDING':String(key));setDeadline(key==='OVERDUE'?'OVERDUE':'ALL');}}>{label} · {count}</button>)}
      </div>
      <div style={{display:'flex',gap:12,flexWrap:'wrap',margin:'16px 0'}}>
        <label style={{display:'grid',flex:'1 1 220px',gap:5}}>
          {tr('Hledat','Search')}
          <input style={{width:'100%',padding:9,background:'var(--bg-panel)',color:'var(--text-primary)',
            border:'1px solid var(--border-default)',borderRadius:6}} value={query} type="search"
            onChange={e=>setQuery(e.target.value)}
            placeholder={tr('Předmět nebo typ žádosti…','Request subject or type…')}/>
        </label>
        <label style={{display:'grid',gap:5,minWidth:160}}>
          {tr('Stav','Status')}
          <select style={{padding:9,background:'var(--bg-panel)',color:'var(--text-primary)',
            border:'1px solid var(--border-default)',borderRadius:6}} value={status} onChange={e=>setStatus(e.target.value)}>
            {['ALL','PENDING','OPEN','IN_PROGRESS','FULFILLED','DECLINED','CANCELLED'].map(value=>
              <option key={value} value={value}>{display(value)}</option>)}
          </select>
        </label>
        <label style={{display:'grid',gap:5,minWidth:160}}>{tr('Typ podkladu','Material type')}<select className="field-input" value={kind} onChange={e=>setKind(e.target.value)}>{['ALL','EVIDENCE','DOCUMENT','FORENSIC_REPORT','LAB_REPORT','MEDICAL_REPORT','EXPERT_OPINION','OTHER'].map(value=><option key={value} value={value}>{display(value)}</option>)}</select></label>
        <label style={{display:'grid',gap:5,minWidth:140}}>{tr('Termín','Deadline')}<select className="field-input" value={deadline} onChange={e=>setDeadline(e.target.value)}><option value="ALL">{tr('Všechny','All')}</option><option value="OVERDUE">{tr('Po termínu','Overdue')}</option></select></label>
        <button type="button" className="btn btn-secondary" onClick={()=>{setStatus('ALL');setKind('ALL');setDeadline('ALL');setQuery('');}}>{tr('Vymazat filtry','Clear filters')}</button>
      </div>
      {!loading&&!error&&<p role="status">{visible.length} / {counts.total} {tr('žádostí','requests')}</p>}
      {error&&<div role="alert" className="legal-inbox-empty"><strong>{tr('Žádosti se nepodařilo načíst','Unable to load requests')}</strong><p>{error}</p><button type="button" className="btn btn-secondary" onClick={()=>setRefresh(x=>x+1)}>{tr('Zkusit znovu','Try again')}</button></div>}
      {loading?<p role="status">{tr('Načítám…','Loading…')}</p>:error?null:visible.length===0
        ?<div className="legal-inbox-empty"><FileText size={28}/><strong>{tr('Žádné odpovídající žádosti','No matching requests')}</strong><p>{counts.total?tr('Změňte nastavení filtrů.','Adjust your filters.'):tr('Žádosti se zde zobrazí po vytvoření v soudním spisu.','Requests appear here after creation in a judicial case.')}</p></div>
        :<div style={{display:'grid',gap:12}}>{visible.map(req=><article key={req.id}
          style={{padding:15,background:'var(--bg-panel)',border:'1px solid var(--border-default)',
            borderRadius:8,display:'grid',gap:9}}>
          <div style={{display:'flex',gap:12,justifyContent:'space-between',flexWrap:'wrap'}}>
            <strong>{req.subject}</strong>
            <span>{display(req.status)}</span>
          </div>
          <small>{display(req.kind)} · {formatTime(req.createdAt)} · {tr('Revize','Revision')} {req.revision} · {tr('Vyjádření','Replies')}: {req.history.length}</small>
          {(req.requestedFromUnitName||req.requestedByDisplayName)&&<small>{[req.requestedFromUnitName,req.requestedByDisplayName].filter(Boolean).join(' · ')}</small>
          {req.dueAt&&<p style={{color:requestOverdue(req,now)?'var(--status-danger)':'var(--text-secondary)'}}>{tr('Termín','Due')}: {formatDate(req.dueAt)} · {formatTime(req.dueAt)}{requestOverdue(req,now)?' · '+tr('Po termínu','Overdue'):''}</p>}
          <p style={{whiteSpace:'pre-wrap',overflowWrap:'anywhere'}}>{req.details}</p>
          {req.response&&<p style={{padding:8,borderLeft:'3px solid var(--border-focus)'}}>
            <strong>{ct(locale,'requests.response')}{req.respondedByDisplayName?' · '+req.respondedByDisplayName:''}:</strong> {req.response}</p>}
          <DeliveredRecord eventId={eventId} record={req.linkedResource}/>
          {req.history.length>0&&<details><summary>{ct(locale,'requests.history')} ({req.history.length})</summary><ol style={{display:'grid',gap:10,paddingLeft:20,overflowWrap:'anywhere'}}>{req.history.map(update=><li key={update.id}><strong>{display(update.status)}</strong> · {formatTime(update.createdAt)}{update.actorDisplayName?' · '+update.actorDisplayName:''}<p style={{whiteSpace:'pre-wrap'}}>{update.response}</p><DeliveredRecord eventId={eventId} record={update.linkedResource}/></li>)}</ol></details>}
          {!viewAs&&req.canRespond&&<AssignedReply key={req.id+':'+req.revision} eventId={eventId} request={req} onSaved={()=>setRefresh(v=>v+1)}/>}
          {req.canOpenCase!==false&&<Link className="btn btn-secondary" style={{justifySelf:'start'}}
            href={'/events/'+eventId+'/court/'+req.courtCaseId+'?tab=requests'}>
            {tr('Otevřít žádost v soudním spisu','Open in judicial case')}
          </Link>}
        </article>)}</div>}
    </div>
  </AppShell>;
}

function AssignedReply({eventId,request,onSaved}:{eventId:string;request:CourtRequestItem;onSaved:()=>void}){
 const {locale}=usePreferences(),{hasPermission,viewAs}=useAuth();
 const cs=locale==='cs',tr=(c:string,e:string)=>cs?c:e;
 const [open,setOpen]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState(''),[response,setResponse]=useState(''),[linkedId,setLinkedId]=useState(''),[status,setStatus]=useState<'IN_PROGRESS'|'FULFILLED'|'DECLINED'>('FULFILLED');
 const lock=useRef(false),alive=useRef(true);
 useEffect(()=>{alive.current=true;return()=>{alive.current=false;};},[]);
 const allowed=!viewAs&&request.canRespond&&request.eventId===eventId&&hasPermission('court.request.respond',eventId)&&hasPermission('court.request.read',eventId);
 if(!allowed)return null;
 async function save(){
  if(!allowed||lock.current||response.trim().length<5)return;
  lock.current=true;setBusy(true);setError('');
  try{
   const result=await apiClient.replyAssignedLegalRequest(eventId,request.id,{expectedRevision:request.revision,status,response:response.trim(),linkedResourceId:linkedId||undefined});
   if(!alive.current)return;
   if(!result.ok||result.data?.id!==request.id||result.data.eventId!==eventId)throw Error(result.error||tr('Odpověď se nepodařilo uložit.','Unable to save response.'));
   setOpen(false);setResponse('');setLinkedId('');onSaved();
  }catch(cause){if(alive.current)setError(cause instanceof Error?cause.message:tr('Odpověď se nepodařilo uložit.','Unable to save response.'));}
  finally{lock.current=false;if(alive.current)setBusy(false);}
 }
 if(!open)return <button type="button" className="btn btn-primary" style={{justifySelf:'start'}} onClick={()=>setOpen(true)}>{tr('Vyřídit žádost','Respond to request')}</button>;
 return <form className="legal-inbox-composer" onSubmit={e=>{e.preventDefault();void save();}}>
  <label>{tr('Stav odpovědi','Response status')}<select className="field-input" value={status} disabled={busy} onChange={e=>setStatus(e.target.value as typeof status)}>{(['IN_PROGRESS','FULFILLED','DECLINED'] as const).map(s=><option key={s} value={s}>{legalRequestLabel(locale,s)}</option>)}</select></label>
  <label style={{maxWidth:'none'}}>{tr('Odpověď / závěr','Response / conclusion')}<textarea className="field-input" value={response} required minLength={5} maxLength={8000} rows={4} disabled={busy} onChange={e=>setResponse(e.target.value)}/></label>
  <ResourcePicker eventId={eventId} value={linkedId} onChange={setLinkedId} types={legalAttachmentType(request.kind)??'document,evidence,lab_analysis,forensic_analysis,medical_encounter'} label={tr('Přiložit dostupný podklad','Attach accessible record')} disabled={busy}/>
  {error&&<p role="alert">{error}</p>}
  <div className="legal-inbox-actions"><button className="btn btn-primary" disabled={busy||response.trim().length<5}>{tr('Odeslat odpověď','Submit response')}</button><button type="button" className="btn btn-secondary" disabled={busy} onClick={()=>setOpen(false)}>{tr('Zrušit','Cancel')}</button></div>
 </form>;
}
