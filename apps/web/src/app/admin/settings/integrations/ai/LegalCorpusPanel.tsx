'use client';
import {useCallback,useEffect,useRef,useState} from 'react';
import {BookOpen,RefreshCw} from 'lucide-react';
import type {LegalCorpusAdminStatus,LegalCorpusControl,LegalCorpusFailureCode} from '@cyris/contracts';
import {usePreferences} from '@/contexts/PreferencesContext';
import {apiClient} from '@/lib/api-client';
import styles from './providers.module.css';

export function LegalCorpusPanel(){
 const {locale,formatTime:time}=usePreferences();
 const tr=(cs:string,en:string,de:string,pl:string)=>locale==='cs'?cs:locale==='de'?de:locale==='pl'?pl:en;
 const [data,setData]=useState<LegalCorpusAdminStatus|null>(null);
 const [statusProblem,setStatusProblem]=useState<'stale'|'unavailable'|null>(null);
 const failed=statusProblem!==null;
 const [busy,setBusy]=useState(false);
 const [saving,setSaving]=useState(false);
 const [actionError,setActionError]=useState(false);
 const [bootstrapError,setBootstrapError]=useState(false);
 const [scopeDate,setScopeDate]=useState<string|null>(null);
 const [reason,setReason]=useState('');
 const alive=useRef(false),lock=useRef(false),sequence=useRef(0);

 const refresh=useCallback(async()=>{
  if(lock.current)return;
  lock.current=true;
  const request=++sequence.current;
  setBusy(true);
  try{
   const result=await apiClient.getLegalCorpusStatus();
   if(!alive.current||request!==sequence.current)return;
   if(result.ok&&result.data){setData(result.data);setStatusProblem(null);}
   else if([401,403,404].includes(result.status??0)){setData(null);setStatusProblem('unavailable');}
   else setStatusProblem('stale');
  }catch{if(alive.current&&request===sequence.current)setStatusProblem('stale');}
  finally{if(request===sequence.current){lock.current=false;if(alive.current)setBusy(false);}}
 },[]);
 useEffect(()=>{
  alive.current=true;
  void refresh();
  const tick=()=>{if(!document.hidden)void refresh();};
  const timer=window.setInterval(tick,30000);
  document.addEventListener('visibilitychange',tick);
  return()=>{alive.current=false;sequence.current++;lock.current=false;window.clearInterval(timer);document.removeEventListener('visibilitychange',tick);};
 },[refresh]);

 async function control(){
  if(!data||failed||lock.current||(!data.sync.paused&&reason.trim().length<3))return;
  const input:LegalCorpusControl=data.sync.paused?{action:'RESUME',expectedPaused:true}:{action:'PAUSE',expectedPaused:false,reason:reason.trim()};
  const request=++sequence.current;
  lock.current=true;setSaving(true);setActionError(false);
  try{
   const result=await apiClient.controlLegalCorpus(input);
   if(!alive.current||request!==sequence.current)return;
   if(!result.ok)throw Error();
   setReason('');
  }catch{if(alive.current&&request===sequence.current)setActionError(true);}
  finally{
   if(alive.current&&request===sequence.current){
    lock.current=false;setSaving(false);setStatusProblem('stale');void refresh();
   }
  }
 }

 const bootstrapDate=scopeDate??data?.job?.scopeDate??'';
 async function bootstrap(){
  if(!data||data.snapshot||failed||lock.current||!bootstrapDate)return;
  const request=++sequence.current;
  lock.current=true;setSaving(true);setBootstrapError(false);
  try{
   const result=await apiClient.queueLegalCorpusBootstrap({scopeDate:bootstrapDate});
   if(!alive.current||request!==sequence.current)return;
   if(!result.ok)throw Error();
   setScopeDate(null);
  }catch{if(alive.current&&request===sequence.current)setBootstrapError(true);}
  finally{
   if(alive.current&&request===sequence.current){
    lock.current=false;setSaving(false);setStatusProblem('stale');void refresh();
   }
  }
 }

 const number=(value:number|undefined)=>value===undefined?'—':new Intl.NumberFormat(locale).format(value);
 const jobStatus=(value:string)=>({
  RUNNING:tr('Probíhá','Running','Läuft','W toku'),
  PAUSED:tr('Pozastaveno','Paused','Pausiert','Wstrzymano'),
  COMPLETED:tr('Dokončeno','Completed','Abgeschlossen','Zakończono'),
  PROMOTED:tr('Dokončeno','Completed','Abgeschlossen','Zakończono'),
  UNCHANGED:tr('Beze změny','Unchanged','Unverändert','Bez zmian'),
  PARTIAL_FAILED:tr('Částečná chyba','Partial failure','Teilfehler','Częściowy błąd'),
  FAILED:tr('Chyba','Failed','Fehler','Błąd'),
  SOURCE_UNAVAILABLE:tr('Zdroj nedostupný','Source unavailable','Quelle nicht verfügbar','Źródło niedostępne'),
  PENDING:tr('Čeká','Pending','Ausstehend','Oczekuje'),
 } as Record<string,string>)[value]??tr('Jiný stav','Other state','Anderer Status','Inny stan');
 const failureCopy:Record<LegalCorpusFailureCode,string>={
  SOURCE_LIMIT:tr('Podklady překročily bezpečný limit importu.','Source data exceeded the safe import limit.','Die Quelldaten überschritten die sichere Importgrenze.','Dane źródłowe przekroczyły bezpieczny limit importu.'),
  SOURCE_UNAVAILABLE:tr('Oficiální zdroj nebyl dostupný.','The official source was unavailable.','Die amtliche Quelle war nicht erreichbar.','Oficjalne źródło było niedostępne.'),
  SOURCE_RESPONSE:tr('Odpověď oficiálního zdroje neprošla kontrolou.','The official source response failed validation.','Die Antwort der amtlichen Quelle hat die Prüfung nicht bestanden.','Odpowiedź oficjalnego źródła nie przeszła weryfikacji.'),
  PROCESSING_FAILED:tr('Zpracování předpisu selhalo.','Processing the act failed.','Die Verarbeitung des Rechtsakts ist fehlgeschlagen.','Przetwarzanie aktu nie powiodło się.'),
 };
 const disabled=busy||saving||failed||!data;
 const datedJobPending=Boolean(data?.job?.scopeDate&&['PENDING','RUNNING','PAUSED'].includes(data.job.status));
 return <section className={styles.card} aria-labelledby="legal-corpus-admin-heading">
  <header className={styles.header}>
   <div className={styles.title}><BookOpen size={19} aria-hidden="true"/><h2 id="legal-corpus-admin-heading">{tr('Česká legislativa','Czech legislation','Tschechische Gesetzgebung','Czeskie prawodawstwo')}</h2></div>
   <button type="button" className="btn btn-secondary" disabled={busy||saving} onClick={()=>void refresh()}><RefreshCw size={15} aria-hidden="true"/>{tr('Obnovit stav','Refresh status','Status aktualisieren','Odśwież stan')}</button>
  </header>
  <p className={styles.help}>{tr('Sdílený korpus pro všechny operace. Synchronizace nevyžaduje Spark.','Shared corpus for all operations. Synchronization does not require Spark.','Gemeinsamer Korpus für alle Operationen. Die Synchronisierung benötigt kein Spark.','Wspólny korpus dla wszystkich operacji. Synchronizacja nie wymaga Spark.')}</p>
  {statusProblem==='unavailable'&&<p role="alert" className={styles.error}>{tr('Stav korpusu není dostupný.','Corpus status is unavailable.','Der Korpusstatus ist nicht verfügbar.','Stan korpusu jest niedostępny.')}</p>}
  {statusProblem==='stale'&&<p role="alert" className={styles.error}>{tr('Stav nelze ověřit. Údaje mohou být zastaralé; změny jsou blokovány.','Status unavailable. Data may be stale; controls are disabled.','Status nicht verfügbar. Daten können veraltet sein; Änderungen sind gesperrt.','Nie można zweryfikować stanu. Dane mogą być nieaktualne; zmiany są zablokowane.')}</p>}
  {!data&&!failed&&<p role="status">{tr('Načítání stavu…','Loading status…','Status wird geladen…','Wczytywanie stanu…')}</p>}
  {data&&<>
   <dl className={styles.corpusMetrics}>
    <div><dt>{tr('Předpisy','Acts','Rechtsakte','Akty prawne')}</dt><dd>{number(data.snapshot?.acts)}</dd></div>
    <div><dt>{tr('Ustanovení','Provisions','Bestimmungen','Przepisy')}</dt><dd>{number(data.snapshot?.provisions)}</dd></div>
    <div><dt>{tr('Verze','Versions','Versionen','Wersje')}</dt><dd>{number(data.snapshot?.versions)}</dd></div>
    <div><dt>{tr('Vyhledávání','Search','Suche','Wyszukiwanie')}</dt><dd>{!data.snapshot?tr('Bez dat','No data','Keine Daten','Brak danych'):data.index.inSync?'Typesense':'PostgreSQL'}</dd></div>
   </dl>
   <div className={styles.corpusDetails}>
    <div><strong>{tr('Aktivní znění','Active snapshot','Aktiver Datenstand','Aktywny stan danych')}</strong><span>{data.snapshot?time(data.snapshot.activatedAt):tr('Dosud nenačteno','Not imported yet','Noch nicht importiert','Jeszcze nie zaimportowano')}</span></div>
    {data.snapshot?.scopeDate&&<div><strong>{tr('Ověřené pokrytí','Verified coverage','Geprüfte Abdeckung','Zweryfikowany zakres')}</strong><span>{tr('Pouze k datu','Only on','Nur am','Tylko na dzień')} <time dateTime={data.snapshot.scopeDate}>{data.snapshot.scopeDate}</time></span></div>}
    <div><strong>{tr('Poslední úspěšná synchronizace','Last successful sync','Letzte erfolgreiche Synchronisierung','Ostatnia udana synchronizacja')}</strong><span>{time(data.sync.lastSuccessAt)}</span></div>
    <div><strong>{tr('Poslední pokus o synchronizaci','Last sync attempt','Letzter Synchronisierungsversuch','Ostatnia próba synchronizacji')}</strong><span>{time(data.sync.lastAttemptAt)}</span></div>
    <div><strong>{tr('Synchronizace','Synchronization','Synchronisierung','Synchronizacja')}</strong><span>{data.sync.paused?tr('Pozastavení vyžádáno','Pause requested','Pause angefordert','Zażądano wstrzymania'):data.sync.active?tr('Aktivní worker','Worker active','Worker aktiv','Worker aktywny'):tr('Bez aktivní úlohy','No active job','Kein aktiver Auftrag','Brak aktywnego zadania')}</span></div>
    <div><strong>{tr('Index','Index','Index','Indeks')}</strong><span>{data.index.inSync?tr('Synchronizován','In sync','Synchronisiert','Zsynchronizowany'):tr('Náhradní režim / nepřipraven','Fallback / not ready','Ersatzmodus / nicht bereit','Tryb zastępczy / niegotowy')}</span></div>
   </div>
   {data.catalog&&<div className={styles.corpusJob}><strong>{tr('Automatický katalog e-Sbírky','Automatic e-Sbírka catalog','Automatischer e-Sbírka-Katalog','Automatyczny katalog e-Sbírka')}</strong>
    {data.catalog.supportedActs!==null&&<p className={styles.help}>{tr('Rozpoznané předpisy s odkazem na znění','Discovered acts with text references','Erkannte Rechtsakte mit Textverweisen','Rozpoznane akty z odnośnikami do tekstu')}: {number(data.catalog.supportedActs)}</p>}
    <p className={styles.help}>{data.catalog.state==='CAPACITY_LIMIT'?tr('Dosažen dočasný kapacitní limit importu. Korpus není úplný.','Temporary import capacity limit reached. Corpus is incomplete.','Vorläufige Importgrenze erreicht. Korpus ist unvollständig.','Osiągnięto tymczasowy limit importu. Korpus jest niepełny.'):data.catalog.state==='SOURCE_UNAVAILABLE'?(data.sync.paused
     ?tr('Katalog je nedostupný. Další automatický pokus počká na obnovení synchronizace.','Catalog unavailable. The next automatic attempt waits for synchronization to resume.','Katalog nicht verfügbar. Der nächste automatische Versuch wartet auf die Wiederaufnahme der Synchronisierung.','Katalog niedostępny. Kolejna automatyczna próba poczeka na wznowienie synchronizacji.')
     :tr('Katalog nedostupný; automatický import bude opakován.','Catalog unavailable; automatic import will retry.','Katalog nicht verfügbar; automatischer Import wird wiederholt.','Katalog niedostępny; import zostanie ponowiony.')):data.catalog.state==='CATALOG_COVERED'?tr('Rozpoznané položky pokryty; úplnost všech dokumentů není ověřena.','Recognized entries covered; completeness of all documents is unverified.','Erkannte Einträge abgedeckt; Vollständigkeit aller Dokumente ungeprüft.','Rozpoznane pozycje uwzględnione; kompletność dokumentów niezweryfikowana.'):tr('Korpus se postupně rozšiřuje automaticky.','Corpus expands automatically in stages.','Korpus wird automatisch schrittweise erweitert.','Korpus jest automatycznie stopniowo rozszerzany.')}</p>
   </div>}
   {data.job&&<div className={styles.corpusJob}><div className={styles.header}><strong>{tr('Poslední import','Latest import','Letzter Import','Ostatni import')} · {jobStatus(data.job.status)}</strong><span>{number(data.job.completedActs)} / {number(data.job.totalActs)}</span></div>
    {data.job.totalActs>0&&<progress aria-label={tr('Průběh importu','Import progress','Importfortschritt','Postęp importu')} max={data.job.totalActs} value={Math.min(data.job.totalActs,data.job.completedActs)}/>}
    <p className={styles.help}>{tr('Připravená ustanovení','Staged provisions','Vorbereitete Bestimmungen','Przygotowane przepisy')}: {number(data.job.stagedProvisions)} · {time(data.job.updatedAt)}</p>
    {data.job.scopeDate&&<p className={styles.help}>{tr('Rozhodné datum','Legal date','Stichtag','Data stanu prawnego')} <time dateTime={data.job.scopeDate}>{data.job.scopeDate}</time></p>}
    {data.job.failure&&<>
     <p role="status" className={styles.error}><strong>{data.job.failure.act}</strong> · {failureCopy[data.job.failure.code]}</p>
     <p className={styles.help}>{tr('Reference importu','Import reference','Importreferenz','Identyfikator importu')} <code>{data.job.failure.reference}</code></p>
    </>}
   </div>}
   {!data.job?.failure&&(data.sync.hasError||data.job?.hasError)&&<p role="status" className={styles.error}>{tr('Synchronizace zaznamenala problém. Poslední aktivní data zůstávají dostupná, pokud existují.','Synchronization reported a problem. The last active data remains available if present.','Die Synchronisierung meldete ein Problem. Letzte aktive Daten bleiben verfügbar, sofern vorhanden.','Synchronizacja zgłosiła problem. Ostatnie aktywne dane pozostają dostępne, jeśli istnieją.')}</p>}
   {!data.snapshot&&<div className={styles.corpusJob}>
    <p className={styles.help}>{tr('První import načte 11 základních předpisů platných ke zvolenému dni.','The initial import loads 11 core statutes effective on the selected date.','Der erste Import lädt elf am gewählten Stichtag gültige Rechtsakte.','Pierwszy import pobiera 11 podstawowych aktów obowiązujących w wybranym dniu.')}</p>
    <form className={styles.corpusControl} onSubmit={e=>{e.preventDefault();void bootstrap();}}>
     <label>{tr('Datum prvního importu','Initial import date','Stichtag des Erstimports','Data pierwszego importu')}<input type="date" min="1900-01-01" required value={bootstrapDate} disabled={disabled||datedJobPending||data.sync.active} onChange={event=>setScopeDate(event.target.value)}/></label>
     <button type="submit" className="btn btn-secondary" disabled={disabled||datedJobPending||data.sync.active||!bootstrapDate}>{tr('Naplánovat první import','Queue initial import','Erstimport einplanen','Zaplanuj pierwszy import')}</button>
    </form>
    {bootstrapError&&<p role="alert" className={styles.error}>{tr('Import se nepodařilo naplánovat. Ověřte aktuální stav.','The import could not be queued. Check the current status.','Der Import konnte nicht eingeplant werden. Prüfen Sie den aktuellen Status.','Nie udało się zaplanować importu. Sprawdź aktualny stan.')}</p>}
   </div>}
   <form className={styles.corpusControl} onSubmit={e=>{e.preventDefault();void control();}}>
    {!data.sync.paused&&<label>{tr('Důvod pozastavení','Pause reason','Grund für Pause','Powód wstrzymania')}<input value={reason} onChange={e=>setReason(e.target.value)} minLength={3} maxLength={250} required disabled={disabled}/></label>}
    <button type="submit" className="btn btn-secondary" disabled={disabled||(!data.sync.paused&&reason.trim().length<3)}>{data.sync.paused?tr('Povolit synchronizaci','Resume synchronization','Synchronisierung fortsetzen','Wznów synchronizację'):tr('Pozastavit synchronizaci','Pause synchronization','Synchronisierung pausieren','Wstrzymaj synchronizację')}</button>
   </form>
   <p className={styles.help}>{tr('Pozastavení zabrání novým běhům. Probíhající krok může doběhnout; aktivní znění se nesmaže. Obnovení povolí další plánovaný běh, nespouští okamžitý import.','Pausing prevents new runs. An in-flight step may finish; active data is retained. Resuming allows the next scheduled run, not an immediate import.','Die Pause verhindert neue Läufe. Ein laufender Schritt kann enden; aktive Daten bleiben erhalten. Fortsetzen erlaubt den nächsten geplanten Lauf, keinen sofortigen Import.','Wstrzymanie blokuje nowe przebiegi. Trwający krok może się zakończyć; aktywne dane pozostają. Wznowienie pozwala na kolejny zaplanowany przebieg, nie natychmiastowy import.')}</p>
   {actionError&&<p role="alert" className={styles.error}>{tr('Změna nebyla potvrzena. Ověřte aktuální stav před opakováním.','Change not confirmed. Verify current state before retrying.','Änderung nicht bestätigt. Prüfen Sie den aktuellen Status.','Zmiana nie została potwierdzona. Sprawdź aktualny stan przed ponowieniem.')}</p>}
   <p className={styles.help}>{tr('Ověřeno','Checked','Geprüft','Sprawdzono')}: {time(data.checkedAt)}</p>
  </>}
 </section>;
}
