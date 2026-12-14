'use client';

import { createContext, useCallback, useContext, useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import Link from 'next/link';
import { AlertTriangle, CheckCircle2, CirclePause, Clock } from 'lucide-react';
import { type CurrentOperationalHolds, serviceModuleLabels, type ServiceModule } from '@cyris/contracts';
import { apiClient } from '@/lib/api-client';
import { useAuth } from '@/contexts/AuthContext';
import { usePreferences } from '@/contexts/PreferencesContext';
import { arePayloadsStructurallyEqual, buildScopeKey, startScopedPoller } from '@/lib/runtime-polling';
import styles from './OperationalHoldNotice.module.css';

type HoldRecord = {scope: string; status: CurrentOperationalHolds | null; unavailable: boolean};
const EMPTY_RECORD: HoldRecord = {scope:'', status:null, unavailable:false};
const HostContext = createContext<((node:HTMLDivElement|null)=>void)|null>(null);

const HOLD_CHANNEL = 'cyris-hold-sync';
const HOLD_STORAGE_KEY = 'cyris.hold.ping';

export function broadcastOperationalHoldUpdate(eventId: string) {
  if (typeof window === 'undefined') return;
  try {
    if (typeof BroadcastChannel !== 'undefined') {
      const ch = new BroadcastChannel(HOLD_CHANNEL);
      ch.postMessage({ eventId, ts: Date.now() });
      ch.close();
    }
  } catch {}
  try {
    window.localStorage.setItem(HOLD_STORAGE_KEY, JSON.stringify({ eventId, ts: Date.now() }));
  } catch {}
}

export function OperationalHoldSlot() {
  const register=useContext(HostContext);
  if (!register) return null;
  return <div ref={register} className={styles.slot} data-operational-hold-slot/>;
}

const copy = {
 cs: {checking:'Ověřuji',clear:'Bez pauzy',active:'Provozní pauza',unknown:'Stav neověřen',detail:'Stav provozních pauz',checkingText:'Ověřujeme aktuální stav.',clearText:'Žádná provozní pauza se vás aktuálně netýká.',unknownText:'Stav omezení nelze ověřit. Obnovte spojení nebo kontaktujte podporu.',lastKnown:'Poslední známá omezení',admin:'Dotčení účastníci nemohou zapisovat. Správa zůstává dostupná.',participant:'Zápisy a nahrávání souborů jsou v dotčených funkcích omezené. Čtení zůstává dostupné.',all:'Všechny funkce',until:'Plánovaný konec',manual:'Do odvolání',support:'Kontaktovat podporu',manage:'Řídit dostupnost'},
 en: {checking:'Checking',clear:'No pause',active:'Operational pause',unknown:'Unverified',detail:'Operational pause status',checkingText:'Checking the current status.',clearText:'No operational pause currently applies to you.',unknownText:'Restrictions could not be verified. Reconnect or contact support.',lastKnown:'Last known restrictions',admin:'Writes are blocked for affected participants. Administration remains available.',participant:'Writes and uploads are restricted in affected features. Reading remains available.',all:'All features',until:'Scheduled end',manual:'Until restored',support:'Contact support',manage:'Manage availability'},
 de: {checking:'Prüfung',clear:'Keine Pause',active:'Betriebspause',unknown:'Nicht geprüft',detail:'Status der Betriebspausen',checkingText:'Aktueller Status wird geprüft.',clearText:'Derzeit gilt für Sie keine Betriebspause.',unknownText:'Einschränkungen konnten nicht geprüft werden. Verbindung wiederherstellen oder Support kontaktieren.',lastKnown:'Zuletzt bekannte Einschränkungen',admin:'Schreibzugriffe betroffener Teilnehmer sind gesperrt. Verwaltung bleibt verfügbar.',participant:'Schreiben und Uploads sind in betroffenen Funktionen eingeschränkt. Lesen bleibt möglich.',all:'Alle Funktionen',until:'Geplantes Ende',manual:'Bis zur Aufhebung',support:'Support kontaktieren',manage:'Verfügbarkeit verwalten'},
 pl: {checking:'Sprawdzanie',clear:'Bez przerwy',active:'Przerwa operacyjna',unknown:'Niezweryfikowany',detail:'Stan przerw operacyjnych',checkingText:'Sprawdzanie aktualnego stanu.',clearText:'Obecnie nie dotyczy Cię żadna przerwa operacyjna.',unknownText:'Nie można zweryfikować ograniczeń. Przywróć połączenie lub skontaktuj się ze wsparciem.',lastKnown:'Ostatnie znane ograniczenia',admin:'Zapis dla objętych uczestników jest zablokowany. Administracja pozostaje dostępna.',participant:'Zapis i przesyłanie plików w objętych funkcjach są ograniczone. Odczyt pozostaje dostępny.',all:'Wszystkie funkcje',until:'Planowany koniec',manual:'Do odwołania',support:'Kontakt ze wsparciem',manage:'Zarządzaj dostępnością'},
} as const;
const translatedModules:Record<ServiceModule,readonly [string,string]>={
 tasks:['Aufgaben','Zadania'],cases:['Fälle','Sprawy'],incidents:['Vorfälle','Incydenty'],registry:['Register','Rejestry'],relationships:['Beziehungen','Powiązania'],evidence:['Beweise','Dowody'],documents:['Dokumente','Dokumenty'],lab:['Labor','Laboratorium'],forensics:['Digitale Forensik','Informatyka śledcza'],court:['Gericht','Sąd'],medical:['Medizinische Einsätze','Operacje medyczne'],briefings:['Briefings','Odprawy'],timeline:['Zeitleiste','Oś czasu'],intelligence:['KI-Assistent','Asystent AI'],evaluation:['Auswertung','Ocena'],command:['Führung','Dowodzenie'],scenario:['Szenariosteuerung','Sterowanie scenariuszem'],
};
type HoldState='checking'|'clear'|'active'|'unknown';
function HoldIndicator({eventId,record,inline}:{eventId:string;record:HoldRecord|null;inline:boolean}) {
 const {locale,formatDate,formatTime}=usePreferences();
 const {isPlatformAdmin,viewAs,hasPermission}=useAuth();
 const lang=locale==='cs'||locale==='de'||locale==='pl'?locale:'en';
 const c=copy[lang];
 const holds=record?.status?.holds??[];
 const state:HoldState=record?.unavailable?'unknown':!record?.status?'checking':holds.length?'active':'clear';
 const label=c[state];
 const [open,setOpen]=useState(false);
 const host=useRef<HTMLDivElement>(null),button=useRef<HTMLButtonElement>(null);
 const panelId=useId();
 useEffect(()=>{
   if(!open)return;
   const outside=(e:PointerEvent)=>{if(!host.current?.contains(e.target as Node))setOpen(false);};
   const escape=(e:KeyboardEvent)=>{if(e.key==='Escape'){setOpen(false);button.current?.focus();}};
   document.addEventListener('pointerdown',outside);document.addEventListener('keydown',escape);
   return()=>{document.removeEventListener('pointerdown',outside);document.removeEventListener('keydown',escape);};
 },[open]);
 const Icon=state==='active'?CirclePause:state==='unknown'?AlertTriangle:state==='clear'?CheckCircle2:Clock;
 const moduleLabel=(module:CurrentOperationalHolds['holds'][number]['module'])=>module==='ALL'?c.all:lang==='de'?translatedModules[module][0]:lang==='pl'?translatedModules[module][1]:serviceModuleLabels[module][lang];
 const admin=isPlatformAdmin&&!viewAs;
 // Standalone displays without AppShell keep an out-of-flow warning, not a second toolbar.
 if(!inline&&state!=='active'&&state!=='unknown')return null;
 return <div ref={host} className={inline?styles.inline:styles.floating} data-hold-state={state}>
   <span role="status" aria-live="polite" className={styles.srOnly}>{label}</span>
   <button ref={button} type="button" className={styles.trigger} aria-label={label} title={label}
     aria-expanded={open} aria-controls={open?panelId:undefined} onClick={()=>setOpen(v=>!v)}>
     <Icon size={17} aria-hidden="true"/><span className={styles.label}>{label}</span>
   </button>
   {open&&<section id={panelId} className={styles.panel} aria-label={c.detail}>
     <h2>{c.detail}</h2>
     <p>{state==='unknown'?c.unknownText:state==='checking'?c.checkingText:state==='clear'?c.clearText:admin?c.admin:c.participant}</p>
     {holds.length>0&&<>{state==='unknown'&&<strong>{c.lastKnown}</strong>}
       <ul>{holds.map(hold=><li key={hold.id}>
         <strong>{moduleLabel(hold.module)}</strong><p>{hold.reason}</p>
         <small>{hold.expiresAt?c.until+': '+formatDate(hold.expiresAt)+' · '+formatTime(hold.expiresAt):c.manual}</small>
       </li>)}</ul>
     </>}
     <div className={styles.links}>
       <Link href={'/events/'+eventId+'/support'} onClick={()=>setOpen(false)}>{c.support}</Link>
       {admin&&hasPermission('scenario.manage',eventId)&&<Link href={'/events/'+eventId+'/excon/availability'} onClick={()=>setOpen(false)}>{c.manage}</Link>}
     </div>
   </section>}
 </div>;
}

export function EventOperationalHoldNotice({eventId,children}:{eventId:string;children:ReactNode}) {
 const {currentUser,viewAs}=useAuth();
 const userId=currentUser?.user.id;
 const scopeKey=buildScopeKey(userId,viewAs?.id,eventId);
 const [record,setRecord]=useState<HoldRecord>(EMPTY_RECORD);
 const [host,setHost]=useState<HTMLDivElement|null>(null);
 const register=useCallback((node:HTMLDivElement|null)=>setHost(node),[]);
 useEffect(()=>{
   if(!userId||!eventId){setRecord(EMPTY_RECORD);return;}
   const markUnavailable=()=>setRecord(prev=>{
     const status=prev.scope===scopeKey?prev.status:null;
     return prev.scope===scopeKey&&prev.unavailable?prev:{scope:scopeKey,status,unavailable:true};
   });
   const poller=startScopedPoller({
     intervalMs:15000,focusCooldownMs:3000,customEvents:['cyris:operational-hold-updated'],
     fetcher:async signal=>{
       try{
         const response=await apiClient.getOperationalHoldsCurrent(eventId,signal);
         if(signal.aborted)return false;
         if(!response.ok||response.data?.eventId!==eventId||!Array.isArray(response.data.holds)){markUnavailable();return false;}
         const status=response.data;
         setRecord(prev=>prev.scope===scopeKey&&!prev.unavailable&&arePayloadsStructurallyEqual(prev.status?.holds,status.holds)?prev:{scope:scopeKey,status,unavailable:false});
         return true;
       }catch{if(!signal.aborted)markUnavailable();return false;}
     }
   });
   let channel:BroadcastChannel|null=null;
   const onMessage=(ev:MessageEvent)=>{
     const payload=ev.data as {eventId?:string}|undefined;
     if(payload?.eventId===eventId)void poller.trigger({force:true});
   };
   try{
     if(typeof BroadcastChannel!=='undefined'){
       channel=new BroadcastChannel(HOLD_CHANNEL);
       channel.addEventListener('message',onMessage);
     }
   }catch{}
   const onStorage=(ev:StorageEvent)=>{
     if(ev.key!==HOLD_STORAGE_KEY||!ev.newValue)return;
     try{
       const parsed=JSON.parse(ev.newValue) as {eventId?:string}|null;
       if(parsed?.eventId===eventId)void poller.trigger({force:true});
     }catch{}
   };
   window.addEventListener('storage',onStorage);
   return()=>{
     channel?.removeEventListener('message',onMessage);
     channel?.close();
     window.removeEventListener('storage',onStorage);
     poller.stop();
   };
 },[userId,eventId,scopeKey]);
 const scopedRecord=record.scope===scopeKey?record:null;
 const indicator=userId?<HoldIndicator key={scopeKey} eventId={eventId} record={scopedRecord} inline={Boolean(host)}/>:null;
 return <HostContext.Provider value={register}>
   {children}
   {host?createPortal(indicator,host):indicator}
 </HostContext.Provider>;
}
