'use client';
import {useEffect,useState} from 'react';
import Link from 'next/link';
import type {ScenarioDataBatchResponse} from '@cyris/contracts';
import {apiClient} from '@/lib/api-client';
import {usePreferences} from '@/contexts/PreferencesContext';
import styles from './ExconGenerationJobs.module.css';

export function ExconGenerationJobs({eventId}:{eventId:string}){
 const {t,locale}=usePreferences();
 const [rows,setRows]=useState<ScenarioDataBatchResponse[]|null>(null);
 const [failed,setFailed]=useState(false);
 const [revision,setRevision]=useState(0);
 useEffect(()=>{
   let active=true,pending=false;
   const load=async()=>{
     if(!active||pending||document.hidden)return;
     pending=true;
     try{
       const result=await apiClient.getScenarioDataBatches(eventId);
       if(!active)return;
       if(!result.ok||!result.data){setRows(null);setFailed(true);return;}
       setRows(result.data.filter(row=>row.eventId===eventId&&['QUEUED','RUNNING'].includes(row.generation?.state??'')));
       setFailed(false);
     }catch{if(active){setRows(null);setFailed(true);}}finally{pending=false;}
   };
   void load();
   const timer=window.setInterval(load,30000);
   document.addEventListener('visibilitychange',load);
   return()=>{active=false;window.clearInterval(timer);document.removeEventListener('visibilitychange',load);};
 },[eventId,revision]);
 return <section className={styles.jobs} aria-labelledby="excon-generation-jobs">
   <header><h2 id="excon-generation-jobs">{t('control.jobs')}{rows?' · '+rows.length:''}</h2><div>
     <button type="button" className="btn btn-secondary" onClick={()=>setRevision(n=>n+1)}>{t('control.jobsRefresh')}</button>
     <Link href={'/events/'+eventId+'/scenario-data'}>{t('admin.dashboard.dataPreparation')}</Link>
   </div></header>
   {failed?<p role="alert">{t('control.jobsError')}</p>:rows===null?<p role="status">{t('state.loading')}</p>:rows.length===0?<p>{t('control.jobsEmpty')}</p>:<ul>
     {rows.map(row=>{
       const total=Object.values(row.configuration).reduce((sum,n)=>sum+(typeof n==='number'?n:0),0);
       const done=row.prepared??0;
       return <li key={row.id}><strong>{row.identifier}</strong><span>{row.generation?.state==='QUEUED'?(locale==='cs'?'Ve frontě':'Queued'):(locale==='cs'?'Zpracovává se':'Running')}</span><span>{done.toLocaleString(locale)} / {total.toLocaleString(locale)}</span></li>;
     })}
   </ul>}
 </section>;
}
