'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import {
  AlertTriangle, ArrowRight, Clock3,
  RefreshCw, Radio, ShieldAlert, Users,
} from 'lucide-react';
import type { ExconDashboardResponse } from '@cyris/contracts';
import { AppShell } from '@/components/layout/AppShell';
import { exconAttention, snapshotFreshness } from '@/lib/excon-workspace';
import { ExconGenerationJobs } from '@/components/excon/ExconGenerationJobs';
import { useServiceReadOnly } from '@/hooks/useServiceStatus';
import { DefconPanel } from '@/components/command/DefconPanel';
import { ExconScenarioTimeline } from '@/components/excon/ExconScenarioTimeline';
import styles from './ExconConsole.module.css';
import { useAuth } from '@/contexts/AuthContext';
import { usePreferences } from '@/contexts/PreferencesContext';
import { apiClient } from '@/lib/api-client';

type Dashboard = ExconDashboardResponse;


function percentage(n:number,total:number) {
  return total>0?Math.max(0,Math.min(100,Math.round(100*n/total))):0;
}

function Progress({value,total,label}:{value:number;total:number;label:string}) {
  const pct=percentage(value,total);
  return <div className="space-y-1">
    <div className="flex justify-between gap-2 text-xs text-slate-400">
      <span>{label}</span><span className="tabular-nums">{value} / {total} · {total>0?pct+'%':'—'}</span>
    </div>
    {total>0&&<div role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct} className="h-1.5 overflow-hidden rounded-full bg-slate-800">
      <div className="h-full rounded-full bg-sky-500" style={{width:pct+'%'}}/>
    </div>}
  </div>;
}

function DashboardPage({eventId}:{eventId:string}) {
  const {hasPermission,viewAs,isPlatformAdmin,loading:authLoading} = useAuth();
  const {locale,t,formatTime} = usePreferences();
  const cs=locale==='cs';
  const tr=(cz:string,en:string)=>cs?cz:en;
  const allowed=!viewAs && hasPermission('scenario.manage',eventId);
  const [snapshot,setSnapshot]=useState<Dashboard|null>(null);
  const [loading,setLoading]=useState(true);
  const [refreshing,setRefreshing]=useState(false);
  const [error,setError]=useState('');
  const [autoRefresh,setAutoRefresh]=useState(true);
  const [showDefcon,setShowDefcon]=useState(false);
  const clockReadOnly=useServiceReadOnly('scenario');
  const clockMutation=useRef(false);
  const [clockBusy,setClockBusy]=useState(false);
  const [clockError,setClockError]=useState('');
  const canControlDefcon=allowed&&hasPermission('command.read',eventId)&&hasPermission('command.defcon.change',eventId);
  const [now,setNow]=useState(()=>Date.now());
  const controllerRef=useRef<AbortController|null>(null);
  useEffect(()=>{const timer=window.setInterval(()=>setNow(Date.now()),10000);return()=>window.clearInterval(timer);},[]);
  const generation=useRef(0);
  const inFlight=useRef<number|null>(null);
  const format=(value:string|null|undefined)=>value
    ? formatTime(value)
    : '—';

  const refresh=useCallback(async ()=>{
    if(authLoading||!allowed||clockMutation.current||inFlight.current!==null)return;
    const request=++generation.current;
    inFlight.current=request;
    const controller=new AbortController();controllerRef.current=controller;
    setRefreshing(true);
    try {
      const result=await apiClient.getExconDashboard(eventId,controller.signal);
      if(generation.current!==request)return;
      if(result.ok&&result.data?.event.id===eventId){setSnapshot(result.data);setNow(Date.now());setError('');}
      else {
        if(result.status===401||result.status===403||result.status===404||result.ok)setSnapshot(null);
        setError(result.error||tr('Přehled EXCON není dostupný','Unable to load EXCON overview'));
      }
    }catch(err){
      if(!controller.signal.aborted&&generation.current===request)setError(err instanceof Error?err.message:tr('Připojení není dostupné','Connection unavailable'));
    }finally{
      if(controllerRef.current===controller)controllerRef.current=null;
      if(inFlight.current===request)inFlight.current=null;
      if(generation.current===request){setLoading(false);setRefreshing(false);}
    }
  },[eventId,authLoading,allowed,cs]);

  useEffect(()=>{
    setSnapshot(null);setError('');setLoading(true);setRefreshing(false);
    if(!authLoading&&allowed)void refresh();
    return ()=>{generation.current++;inFlight.current=null;controllerRef.current?.abort();controllerRef.current=null;};
  },[refresh,authLoading,allowed]);
  useEffect(()=>{
    if(authLoading||!allowed||!autoRefresh)return;
    const poll=()=>{if(!document.hidden)void refresh();};
    const timer=window.setInterval(poll,20000);
    document.addEventListener('visibilitychange',poll);
    return ()=>{window.clearInterval(timer);document.removeEventListener('visibilitychange',poll);};
  },[refresh,authLoading,allowed,autoRefresh]);

  useEffect(()=>{
    const changed=()=>{if(!document.hidden)void refresh();};
    window.addEventListener('cyris:defcon-updated',changed);
    return ()=>window.removeEventListener('cyris:defcon-updated',changed);
  },[refresh]);

  const base='/events/'+eventId;
  if(!authLoading&&!allowed) {
    return <AppShell breadcrumbs={[{label:'EXCON'}]}>
      <div className="excon-optimized mx-auto max-w-5xl p-6">
        <h1 className="text-xl font-bold text-slate-100">{tr('EXCON – řízení operace','EXCON – operations control')}</h1>
        <p role="alert" className="mt-4 rounded border border-amber-800 bg-amber-950/30 p-4 text-slate-200">
          {tr('K souhrnu mají přístup pouze organizátoři s oprávněním spravovat scénář. Náhled účastníka zůstává oddělený.',
          'This overview requires exercise scenario management rights. Participant preview remains restricted.')}
        </p>
      </div>
    </AppShell>;
  }

  const attention=snapshot?exconAttention(snapshot).map(item=>({
    ...item,href:item.route?base+item.route:null,label:cs?item.cs:item.en,
  })):[];
  const freshness=snapshotFreshness(snapshot?.asOf,now,autoRefresh,Boolean(error));

  const canChangeClock=allowed&&!clockReadOnly&&Boolean(snapshot?.scenarioClock)&&!['CLOSED','ARCHIVED'].includes(snapshot?.event.status??'')&&freshness==='fresh'&&!refreshing&&!clockBusy;
  async function toggleClock(){
    if(!canChangeClock||!snapshot?.scenarioClock||clockMutation.current)return;
    const action=snapshot.scenarioClock.paused?'RESUME':'PAUSE';
    if(!window.confirm(action==='PAUSE'?tr('Pozastavit operační čas a automatické vydávání vstupů?','Pause operational time and automatic releases?'):tr('Obnovit operační čas a automatické vydávání vstupů?','Resume operational time and automatic releases?')))return;
    clockMutation.current=true;setClockBusy(true);setClockError('');
    try{
      const result=await apiClient.updateScenarioClock(eventId,{action});
      if(!result.ok||!result.data)throw Error(result.error||tr('Změna času se nezdařila.','Clock change failed.'));
    }catch(cause){setClockError(cause instanceof Error?cause.message:tr('Změna času se nezdařila.','Clock change failed.'));}
    finally{clockMutation.current=false;setClockBusy(false);void refresh();}
  }
  return <AppShell breadcrumbs={[
    {label:tr('Operace','Operation'),href:base+'/overview'},
    {label:'EXCON'}
  ]}>
    <div className={`excon-optimized excon-console ${styles.console}`}>
      <header className={styles.header}>
        <div>
          <h1 className={styles.title}>
            {t('workspace.excon.title')}
          </h1>
          <p className={styles.subtitle}>
            {snapshot?snapshot.event.name:tr('Načítání operace…','Loading operation…')}
            {snapshot?' · '+t('status.'+snapshot.event.status.toLowerCase()):''}
          </p>
        </div>
        <div className={styles.controls}>
          <label className="flex items-center gap-2 text-xs text-slate-300"><input type="checkbox" checked={autoRefresh} onChange={e=>setAutoRefresh(e.target.checked)}/>{tr('Živá aktualizace','Live refresh')}</label>
          <div className="text-right text-xs text-slate-400">
            <span className="block">{tr('Poslední aktualizace','Updated')}</span>
            <span className="tabular-nums text-slate-200">{snapshot?format(snapshot.asOf):'—'}</span>
          </div>
          <button type="button" disabled={refreshing||authLoading} onClick={()=>void refresh()}
            aria-label={tr('Obnovit informace','Refresh information')}
            className="flex items-center gap-2 rounded border border-slate-600 bg-slate-900 px-3 py-2 text-sm text-slate-100 hover:bg-slate-800 disabled:opacity-40">
            <RefreshCw size={15} className={refreshing?'animate-spin':''}/>{tr('Obnovit','Refresh')}
          </button>
        </div>
      </header>
      {snapshot&&<div className="excon-freshness" data-state={freshness} role="status"><span>{freshness==='fresh'?tr('Aktuální snímek','Current snapshot'):freshness==='paused'?tr('Automatická aktualizace pozastavena','Automatic refresh paused'):tr('Zobrazený stav nemusí být aktuální','Snapshot may be stale')}</span><span>{tr('Aktivní účty označují členství, nikoli právě připojené uživatele.','Active accounts indicate membership, not currently connected users.')}</span></div>}
      {!autoRefresh&&<p role="status" className="text-sm text-amber-300">{tr('Automatická aktualizace je vypnutá. Zobrazené údaje mohou být zastaralé.','Automatic refresh is paused. Displayed data may be stale.')}</p>}
      {error&&<p role="alert" className="rounded border border-amber-800 bg-amber-950/40 px-4 py-3 text-sm text-amber-200">
        {error} {snapshot?tr('Zobrazuji poslední dostupný stav.','Showing the last available snapshot.'):''}
      </p>}

      {snapshot && <>
        {snapshot.holds.active>0&&<section role="status" className="rounded-xl border border-amber-700 bg-amber-950/30 p-4">
          <div className="flex items-center gap-2 text-sm font-semibold text-amber-200"><ShieldAlert size={17}/>
            {tr('Aktivní provozní blokace','Active operational holds')} · {snapshot.holds.active}</div>
          <p className="mt-1 text-sm text-amber-100/90">
            {tr('Dotčené oblasti: ','Affected modules: ')}{snapshot.holds.modules.join(', ')}
            {' · '}{tr('Automatické odesílání se řídí pravidly blokací.','Automatic deliveries respect the active holds.')}
          </p>
        </section>}

        <section className="rounded-xl border border-slate-700 bg-slate-900 p-4 md:p-5">
          <h2 className="flex items-center gap-2 text-base font-semibold text-white"><AlertTriangle size={17}/>{tr('Vyžaduje pozornost','Needs attention')}</h2>
          {attention.length?<div className="excon-attention-list">
            {attention.map(item=>{
              const content=<><div><span className="excon-attention-count">{item.count}</span><span>{item.label}</span></div>{item.href&&<ArrowRight size={16} className="text-amber-300"/>}</>;
              const style='excon-attention-row';
              return item.href?<Link key={item.key} href={item.href} className={style}>{content}</Link>:<div key={item.key} className={style}>{content}</div>;
            })}
          </div>:<p className="mt-3 text-sm text-slate-400">{tr('V těchto sledovaných oblastech nejsou žádné otevřené položky.','No outstanding items in these monitored categories.')}</p>}
        </section>

      </>}
      <div className={styles.contextLinks}>
        {allowed&&snapshot?.scenarioClock&&<button type="button" className="btn btn-secondary" disabled={!canChangeClock} onClick={()=>void toggleClock()}>{t(snapshot.scenarioClock.paused?'control.clockResume':'control.clockPause')}</button>}
        {allowed&&isPlatformAdmin&&<Link href={base+'/excon/availability'}>{t('control.availability')}<ArrowRight size={14}/></Link>}
        {canControlDefcon&&<button type="button" className="btn btn-secondary" aria-expanded={showDefcon} onClick={()=>setShowDefcon(value=>!value)}>{t('control.defcon')}</button>}
        {hasPermission('command.read',eventId)&&<Link href={base+'/command'}>{t('workspace.excon.command')}<ArrowRight size={14}/></Link>}
        <Link href={base+'/support'}>{t('workspace.excon.support')}<ArrowRight size={14}/></Link>
      </div>

      {clockError&&<p role="alert">{clockError}</p>}
      {canControlDefcon&&showDefcon&&<DefconPanel key={eventId} eventId={eventId}/>}

      {authLoading||loading&&!snapshot?<div role="status" className="rounded-xl border border-slate-700 bg-slate-900 p-8 text-slate-300">
        {tr('Načítám stav scénáře, zpráv a zapojení týmů…','Loading scenario, messaging and team engagement…')}
      </div>:snapshot?<>

        <section className="excon-status-strip" aria-label={tr('Stav operace','Operation status')}>
          {[
            {label:tr('DEFCON','DEFCON'),value:snapshot.defcon.level?'DEFCON '+snapshot.defcon.level:tr('Nenastaven','Not set'),hint:snapshot.defcon.updatedAt?format(snapshot.defcon.updatedAt):tr('Zatím bez změny','No change yet'),icon:ShieldAlert},
            {label:tr('Aktivní účty','Active members'),value:snapshot.participation.activeUsers,hint:tr('V této operaci','In this operation'),icon:Users},
            {label:tr('Aktivní týmy','Active teams'),value:snapshot.participation.activeTeams,hint:tr('Bez archivovaných','Non-archived'),icon:Radio},
            {label:tr('Fáze scénáře','Scenario phases'),value:snapshot.phases.completed+' / '+snapshot.phases.total,hint:snapshot.activePhase?snapshot.activePhase.code+' · '+snapshot.activePhase.title:tr('Žádná aktivní fáze','No active phase'),icon:Clock3},
          ].map(item=><article key={item.label} className="excon-status-cell">
            <div className="flex items-center gap-2 text-xs font-semibold text-slate-400"><item.icon size={15}/>{item.label}</div>
            <p className={styles.metric}>{item.value}</p>
            <p className="mt-1 line-clamp-2 text-xs text-slate-400">{item.hint}</p>
          </article>)}
        </section>

      

        <div className={styles.overviewGrid}>
          <ExconScenarioTimeline snapshot={snapshot} locale={locale} freshness={freshness} href={base+'/scenario/control'}/>
          <ExconGenerationJobs key={eventId} eventId={eventId} writable={allowed&&!['CLOSED','ARCHIVED'].includes(snapshot.event.status)}/>
        </div>



        <section className="grid gap-4 xl:grid-cols-2">
          <article className="rounded-xl border border-slate-700 bg-slate-900 p-4 md:p-5">
            <h2 className="text-base font-semibold text-white">{tr('Nejbližší scénářové vstupy','Next scenario injects')}</h2>
            <p className="mt-1 text-xs text-slate-400">{tr('Plánovaný čas injectu se řídí scénářovými hodinami.','Inject schedules use scenario time, not real-world notification time.')}</p>
            {snapshot.upcomingInjects.length?<div className="mt-3 space-y-2">
              {snapshot.upcomingInjects.map(item=><Link key={item.id} href={base+'/scenario/control'}
                className="block rounded-lg border border-slate-700 bg-slate-950 px-3 py-3 hover:border-sky-700">
                <div className="flex justify-between gap-3">
                  <div className="min-w-0"><p className="text-xs font-medium text-sky-400">{item.number} · {item.priority}</p>
                    <p className="mt-1 break-words text-sm font-semibold text-slate-100">{item.title}</p></div>
                  <span className="shrink-0 text-xs font-medium text-slate-400">{item.status}</span>
                </div>
                {item.scheduledAt&&<p className="mt-1 text-xs text-slate-400">{format(item.scheduledAt)}</p>}
              </Link>)}
            </div>:<p className="mt-3 text-sm text-slate-400">{tr('Žádné čekající injecty.','No pending injects.')}</p>}
          </article>
          <article className="rounded-xl border border-slate-700 bg-slate-900 p-4 md:p-5">
            <h2 className="text-base font-semibold text-white">{tr('Naplánované zprávy EXCON','Scheduled EXCON messages')}</h2>
            <p className="mt-1 text-xs text-slate-400">{tr('Skutečný čas automatického odeslání.','Real-world automatic delivery time.')}</p>
            {snapshot.upcomingBroadcasts.length?<div className="mt-3 space-y-2">
              {snapshot.upcomingBroadcasts.map(item=><Link key={item.id} href={base+'/broadcast'}
                className="block rounded-lg border border-slate-700 bg-slate-950 px-3 py-3 hover:border-sky-700">
                <div className="flex justify-between gap-3">
                  <div className="min-w-0"><p className="break-words text-sm font-semibold text-slate-100">{item.title}</p>
                    <p className="mt-1 text-xs text-slate-400">{item.kind} · {item.audience==='ALL'?tr('Všichni','All'):item.unitName??tr('Tým','Team')}</p></div>
                  <span className={styles.time}>{format(item.scheduledAt)}</span>
                </div>
              </Link>)}
            </div>:<p className="mt-3 text-sm text-slate-400">{tr('Žádné naplánované zprávy.','No scheduled messages.')}</p>}
          </article>
        </section>

        <section className="grid gap-4 xl:grid-cols-2">
          <article className="rounded-xl border border-slate-700 bg-slate-900 p-4 md:p-5">
            <div className={styles.sectionHeading}>
              <h2 className="text-base font-semibold text-white">{tr('Scénář a injecty','Scenario injects')}</h2>
              <Link className="text-xs font-medium text-sky-400 hover:underline" href={base+'/scenario/control'}>{tr('Otevřít režii','Open run sheet')}</Link>
            </div>
            <div className="excon-metrics mt-4 grid grid-cols-3 gap-2 text-center sm:grid-cols-6">
              {[
                [tr('Celkem','Total'),snapshot.injects.total],
                [tr('Připravené','Ready'),snapshot.injects.ready],
                [tr('Blokované','Blocked'),snapshot.injects.blocked],
                [tr('Plánované','Scheduled'),snapshot.injects.scheduled],
                [tr('Vydané','Released'),snapshot.injects.released],
                [tr('Koncepty','Drafts'),snapshot.injects.draft],
              ].map(([name,value])=><div key={name} className={styles.metricCell}><p className="text-xl font-bold tabular-nums text-white">{value}</p><p className="text-[11px] text-slate-400">{name}</p></div>)}
            </div>
            <div className="mt-5">
              <Progress value={snapshot.injects.released} total={snapshot.injects.total} label={tr('Vydané vstupy','Released injects')}/>
            </div>
          </article>
          <article className="rounded-xl border border-slate-700 bg-slate-900 p-4 md:p-5">
            <div className={styles.sectionHeading}>
              <h2 className="text-base font-semibold text-white">{tr('Notifikace a zapojení','Messaging & engagement')}</h2>
              <Link className="text-xs font-medium text-sky-400 hover:underline" href={base+'/broadcast'}>{tr('Spravovat zprávy','Manage notices')}</Link>
            </div>
            <div className="excon-metrics mt-4 grid grid-cols-4 gap-2 text-center">
              {[
                [tr('Koncepty','Drafts'),snapshot.broadcasts.draft],
                [tr('Čekající','Scheduled'),snapshot.broadcasts.scheduled],
                [tr('Odeslané','Sent'),snapshot.broadcasts.sent],
                [tr('Chyby','Failed'),snapshot.broadcasts.failed],
              ].map(([name,value])=><div key={name} className={styles.metricCell}><p className="text-xl font-bold tabular-nums text-white">{value}</p><p className="text-[11px] text-slate-400">{name}</p></div>)}
            </div>
            <div className="mt-4 space-y-3">
              <Progress label={tr('Přečtení zpráv EXCON','EXCON notices read')}
                value={snapshot.participation.broadcastsRead} total={snapshot.participation.broadcastReceipts}/>
              <Progress label={tr('Přečtení briefingů','Briefing receipts read')}
                value={snapshot.participation.briefingsRead} total={snapshot.participation.briefingReceipts}/>
              <Progress label={tr('Potvrzení briefingů','Briefings acknowledged')}
                value={snapshot.participation.briefingsAcknowledged} total={snapshot.participation.briefingReceipts}/>
            </div>
          </article>
        </section>



        <section className="rounded-xl border border-slate-700 bg-slate-900 p-4 md:p-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-base font-semibold text-white">{tr('Poslední odeslaná oznámení','Recent EXCON broadcasts')}</h2>
            <span className="text-xs text-slate-400">{tr('Souhrn bez osobních údajů příjemců','Aggregate receipts; no participant identities')}</span>
          </div>
          {snapshot.recentBroadcasts.length?<div className="mt-3 grid gap-3 md:grid-cols-2 xl:grid-cols-3">
            {snapshot.recentBroadcasts.map((item,index)=><div key={item.id||index} className="rounded border border-slate-700 bg-slate-950 p-3">
              <p className="break-words text-sm font-semibold text-slate-100">{item.title}</p>
              <p className="mt-1 text-xs text-slate-400">{item.kind} · {format(item.sentAt)}</p>
              <div className="mt-3"><Progress label={tr('Přečteno','Read')} value={item.read} total={item.delivered}/></div>
            </div>)}
          </div>:<p className="mt-3 text-sm text-slate-400">{tr('Zatím nebyla odeslána žádná zpráva.','No participant announcements have been sent yet.')}</p>}
        </section>
        <footer className="text-xs text-slate-500">{tr(
          'Údaje pocházejí z databáze CYRIS, obnovují se při otevřené stránce přibližně každých 20 sekund. Nejde o potvrzení skutečného fyzického splnění úkolů.',
          'Metrics come from CYRIS records and refresh about every 20 seconds while the page is visible. They do not independently verify real-world task completion.'
        )}</footer>
      </>:null}
    </div>
  </AppShell>;
}

export default function ExconPage() {
  const params=useParams<{eventId:string}>();
  const {currentUser,viewAs}=useAuth();
  return <DashboardPage key={JSON.stringify([params.eventId,currentUser?.user.id,viewAs?.id])} eventId={params.eventId}/>;
}
