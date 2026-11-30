'use client';
import workStyles from '@/components/common/OperationalWorkspace.module.css';
import {useEffect,useRef,useState} from 'react';
import Link from 'next/link';
import {useParams} from 'next/navigation';
import {AppShell} from '@/components/layout/AppShell';
import {useAuth} from '@/contexts/AuthContext';
import {usePreferences} from '@/contexts/PreferencesContext';
import {apiClient} from '@/lib/api-client';
import {CyrisWordmark} from '@/components/layout/Brand';
import type {ExerciseIntelligenceOverview} from '@cyris/contracts';

export default function PresentationPage(){
 const {eventId}=useParams<{eventId:string}>(),{currentUser,viewAs,hasPermission,loading}=useAuth();
 const {t}=usePreferences();
 if(loading)return <AppShell title={t("workspace.excon.intelligence")}><p role="status">{t("workspace.intel.loading")}</p></AppShell>;
 if(viewAs||!hasPermission('scenario.manage',eventId))return <AppShell title={t("workspace.excon.intelligence")}><p role="alert">{t("workspace.intel.denied")}</p></AppShell>;
 return <Presentation key={JSON.stringify([eventId,currentUser?.user.id])} eventId={eventId}/>;
}
function Presentation({eventId}:{eventId:string}){
 const {locale,t,formatTime}=usePreferences();
 const [data,setData]=useState<ExerciseIntelligenceOverview|null>(null),[error,setError]=useState(false),[now,setNow]=useState(Date.now),[full,setFull]=useState(false),[fullscreenError,setFullscreenError]=useState(false);
 const root=useRef<HTMLElement|null>(null);
 useEffect(()=>{
  const controller=new AbortController();let inFlight=false;
  async function refresh(){if(inFlight||document.hidden)return;inFlight=true;
   try{const r=await apiClient.getExerciseIntelligence(eventId,controller.signal);
    if(controller.signal.aborted)return;
    if(r.ok&&r.data?.eventId===eventId){setData(r.data);setError(false);}else{setData(null);setError(true);}
   }catch{if(!controller.signal.aborted){setData(null);setError(true);}}finally{inFlight=false;}
  }
  void refresh();const timer=window.setInterval(()=>void refresh(),15000);
  const clock=window.setInterval(()=>setNow(Date.now()),5000);
  const visibility=()=>{if(!document.hidden)void refresh();};document.addEventListener('visibilitychange',visibility);
  const changed=()=>setFull(document.fullscreenElement===root.current);document.addEventListener('fullscreenchange',changed);
  return()=>{controller.abort();window.clearInterval(timer);window.clearInterval(clock);document.removeEventListener('visibilitychange',visibility);document.removeEventListener('fullscreenchange',changed);};
 },[eventId]);
 const stale=!data||!Number.isFinite(Date.parse(data.asOf))||now-Date.parse(data.asOf)>45000||Date.parse(data.asOf)-now>15000;
 const value=data&&!stale?data:null;
 const seconds=(ms:number|null|undefined)=>ms==null?'—':(ms/1000).toLocaleString(locale,{maximumFractionDigits:1})+' s';
 const number=(n:number|undefined)=>n===undefined?'—':n.toLocaleString(locale);
 const cards=[
  [t('wall.attempts'),number(value?.usage.total),t('wall.recorded')],
  [t('wall.successful'),number(value?.usage.successful),t('wall.last24')],
  [t('wall.slots'),value?.admission?value.admission.active+' / '+value.admission.limit:'—',t('wall.platform')],
  [t('wall.queue'),value?.admission?value.admission.waiting+' / '+value.admission.maxPending:'—',t('wall.notGpu')],
  [t('wall.providerTime'),seconds(value?.usage.providerAverageMs),t('wall.network')],
  [t('wall.admissionTime'),seconds(value?.usage.admissionAverageMs),t('wall.waitTime')]
 ];
 const operations=(value?.usage.byOperation??[]).slice(0,8),max=Math.max(1,...operations.map(o=>o.count));
 const providerStatus=value?(!value.provider.enabled?t('ai.settings.off'):({
  OPERATIONAL:t('ai.settings.operational'),DEGRADED:t('ai.settings.degraded'),ERROR:t('ai.settings.connectionError'),NOT_CONFIGURED:t('ai.settings.notChecked')
 } as Record<string,string>)[value.provider.status]??t('wall.unknown')):'—';
 async function toggle(){setFullscreenError(false);try{if(document.fullscreenElement)await document.exitFullscreen();else if(root.current?.requestFullscreen)await root.current.requestFullscreen();else setFullscreenError(true);}catch{setFullscreenError(true);}}
 return <AppShell title={t("workspace.excon.intelligence")}><div className={`excon-optimized ${workStyles.presentation}`}>
 <section className={`intel-presentation ${workStyles.presentationSurface}`} ref={root}>
 <header className="intel-present-top"><div className="wall-title"><CyrisWordmark/><div><h1>{t('wall.title')}</h1><p>{value?.event.name??'CzechCybertron / CYLAB'}{value?' · '+t('status.'+value.event.status.toLowerCase()):''}</p></div></div><div className="intel-actions"><button type="button" onClick={()=>void toggle()}>{full?t('wall.exitFullscreen'):t('wall.fullscreen')}</button><Link href={'/events/'+eventId+'/excon/intelligence'}>{t('action.back')}</Link></div></header>
 {fullscreenError&&<p role="status">{t('wall.fullscreenError')}</p>}
 <p className="wall-freshness" data-fresh={Boolean(value)} role="status">{error?t('wall.unavailable'):stale?t('wall.waiting'):t('wall.current')}</p>
 <div className="wall-summary"><div><h2>DEFCON</h2><strong>{value?.defcon.level??(value?t('wall.notSet'):'—')}</strong><small>{t('wall.defconHint')}</small></div><div><h2>{t('wall.phase')}</h2><strong>{value?value.phases.completed+' / '+value.phases.total:'—'}</strong>{value&&value.phases.total>0&&<progress aria-label={t('wall.completed')} max={value.phases.total} value={value.phases.completed}/> }<small>{value?(value.activePhase?.title??t('wall.noPhase')):'—'}</small></div><div><h2>{t('wall.memberships')}</h2><strong>{number(value?.participation.activeUsers)} <span>/ {number(value?.participation.activeTeams)}</span></strong><small>{t('wall.membershipHint')}</small></div><div><h2>NVIDIA DGX Spark</h2><strong className="wall-provider">{providerStatus}</strong><small>{t('wall.provider')}</small></div></div>
 <div className="wall-details"><section><h2>{t('wall.aiOperations')}</h2><table className="wall-table"><tbody>{cards.map(([label,v,note])=><tr key={label}><th scope="row">{label}<small>{note}</small></th><td>{v}</td></tr>)}</tbody></table></section>
 <section><h2>{t('wall.byOperation')}</h2>
 <div className="intel-present-bars">{operations.map(o=><div key={o.operation}><p>{o.operation} · {number(o.count)}</p><progress max={max} value={o.count} aria-label={o.operation}/></div>)}</div>
 {!operations.length&&<p>{t('wall.noRecords')}</p>}</section></div>
 <footer className="intel-present-footer"><span>{t('wall.private')}</span><span>{value?formatTime(value.asOf):'—'}</span></footer>
 </section></div></AppShell>;
}
