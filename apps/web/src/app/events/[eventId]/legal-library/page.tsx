'use client';
import {useEffect,useRef,useState} from 'react';
import {useParams} from 'next/navigation';
import Link from 'next/link';
import {AppShell} from '@/components/layout/AppShell';
import {useAuth} from '@/contexts/AuthContext';
import {usePreferences} from '@/contexts/PreferencesContext';
import {apiClient} from '@/lib/api-client';
import type {LegalSourceInput,LegalSearchResult,LegalResearchResult} from '@cyris/contracts';

export default function LegalLibraryPage(){
 const {eventId}=useParams<{eventId:string}>(),{currentUser,viewAs,hasPermission,loading}=useAuth();
 const canManage=hasPermission('scenario.manage',eventId);
 if(loading)return <AppShell title="Legal Intelligence"><p role="status">…</p></AppShell>;
 if(viewAs||!(canManage||hasPermission('court.read',eventId)||hasPermission('court.request.read',eventId)))return <AppShell title="Legal Intelligence"><p role="alert">Přístup není povolen / Access denied</p></AppShell>;
 return <Workspace key={JSON.stringify([eventId,currentUser?.user.id,canManage])} eventId={eventId} canManage={canManage}/>;
}
function Workspace({eventId,canManage}:{eventId:string;canManage:boolean}){
 const {locale}=usePreferences(),cs=locale==='cs',tr=(c:string,e:string)=>cs?c:e;
 const tr4=(c:string,e:string,d:string,p:string)=>cs?c:locale==='de'?d:locale==='pl'?p:e;
 const coverageLabel=(date:string)=>tr4(`Ověřené pokrytí oficiálního korpusu je omezeno na ${date}.`,`Verified official corpus coverage is limited to ${date}.`,`Der geprüfte Datenbestand des amtlichen Korpus ist auf den ${date} begrenzt.`,`Zweryfikowany zakres oficjalnego korpusu obejmuje wyłącznie dzień ${date}.`);
 const [date,setDate]=useState(''),[query,setQuery]=useState(''),[results,setResults]=useState<LegalSearchResult|null>(null),[selected,setSelected]=useState<string[]>([]);
 const [autoSources,setAutoSources]=useState(true);
 const [loading,setLoading]=useState(false),[error,setError]=useState(''),[question,setQuestion]=useState(''),[answer,setAnswer]=useState<LegalResearchResult|null>(null),[busy,setBusy]=useState(false),[aiError,setAiError]=useState('');
 const request=useRef<AbortController|null>(null),alive=useRef(true),lock=useRef(false);
 useEffect(()=>{alive.current=true;return()=>{alive.current=false;request.current?.abort();};},[]);
 function reset(){request.current?.abort();setResults(null);setSelected([]);setAnswer(null);setError('');setAiError('');setLoading(false);}
 async function search(){
  if(!date||busy)return;request.current?.abort();const controller=new AbortController();request.current=controller;
  setLoading(true);setError('');setResults(null);setSelected([]);setAnswer(null);
  try{const r=await apiClient.searchLegalLibrary(eventId,query,date,controller.signal);if(controller.signal.aborted)return;
   if(r.ok&&r.data?.asOf===date&&r.data.items.every(s=>s.eventId===eventId))setResults(r.data);
   else setError(r.error||tr('Vyhledávání selhalo','Search failed'));
  }catch{if(!controller.signal.aborted)setError(tr('Vyhledávání selhalo','Search failed'));}
  finally{if(!controller.signal.aborted)setLoading(false);}
 }
 async function research(){
  if(lock.current||!date||(!autoSources&&(!results||!selected.length))||question.trim().length<10)return;
  const asOf=autoSources?date:results!.asOf;
  lock.current=true;setBusy(true);setAnswer(null);setAiError('');
  try{const r=await apiClient.researchLegalLibrary(eventId,{question,asOf,sourceIds:autoSources?[]:selected,autoSources,locale:cs?'cs':'en'});if(!alive.current)return;
   if(r.ok&&r.data?.asOf===asOf&&r.data.sources.every(s=>s.origin==='OFFICIAL_GLOBAL_CORPUS'?(autoSources&&s.eventId===null&&Boolean(s.snapshotId)):(s.origin==='EXERCISE_CURATED_OVERRIDE'&&s.eventId===eventId&&s.snapshotId===null&&(autoSources||selected.includes(s.id)))))setAnswer(r.data);
   else if(r.errorDetails)setAiError(coverageLabel(r.errorDetails.officialScopeDate)+' '+tr4('K požadovanému dni nebyly nalezeny odpovídající podklady operace.','No matching operation excerpts were found for the requested date.','Für den angefragten Stichtag wurden keine passenden Einsatzunterlagen gefunden.','Na żądany dzień nie znaleziono pasujących materiałów operacji.'));
   else setAiError(r.error||tr('Právní analýza selhala','Legal research failed'));
  }catch{if(alive.current)setAiError(tr('Právní analýza selhala','Legal research failed'));}
  finally{lock.current=false;if(alive.current)setBusy(false);}
 }
 const officialScopeDate=answer?.retrieval?.officialScopeDate??results?.officialScopeDate;
 return <AppShell title="Legal Intelligence"><main className="excon-optimized mx-auto max-w-[1440px] p-4 md:p-8"><div className="intel-shell">
 <header><h1>Legal Intelligence</h1><p className="intel-muted">{tr('Právní rešerše · NVIDIA DGX Spark','Legal research · NVIDIA DGX Spark')}</p><div className="intel-actions"><Link href={'/events/'+eventId+'/court'}>{tr('Soudní agenda','Court workspace')}</Link><a href="https://e-sbirka.gov.cz/" target="_blank" rel="noreferrer">e-Sbírka ↗</a></div></header>
 <section className="intel-card"><p>{tr('Automatická rešerše využívá místní oficiální korpus a podklady operace. Korpus nemusí obsahovat všechny předpisy. Přesné znění ověřte v e-Sbírce.','Automatic research uses the local official corpus and operation excerpts. The corpus may not contain every applicable statute. Verify exact wording in e-Sbírka.')}</p></section>
 {officialScopeDate&&<p role="status" className="intel-muted">{coverageLabel(officialScopeDate)}</p>}
 <div className="legal-library-grid">
 <section className="intel-card"><h2>{tr('Vyhledávání ustanovení','Find provisions')}</h2>
 <form className="intel-form" onSubmit={e=>{e.preventDefault();void search();}}>
 <label>{tr('Rozhodné datum právního znění','Relevant legal date')}<input required type="date" min="1900-01-01" value={date} disabled={busy} onChange={e=>{reset();setDate(e.target.value);}}/></label>
 <label>{tr('Číslo předpisu, paragraf nebo výraz','Act number, provision or keyword')}<input type="search" maxLength={160} value={query} disabled={busy} onChange={e=>{reset();setQuery(e.target.value);}} placeholder="40/2009"/></label>
 <button type="submit" className="btn btn-primary" disabled={!date||busy||loading}>{loading?tr('Hledám…','Searching…'):tr('Vyhledat','Search')}</button></form>
 {error&&<p role="alert">{error}</p>}
 {results&&<><p className="intel-muted">{results.items.length} {tr('výsledků','results')} · {results.asOf} · {tr('Vybráno','Selected')}: {selected.length}/5</p>
 {results.hasMore&&<p>{tr('Další výsledky existují. Upřesněte dotaz.','More results exist. Refine the query.')}</p>}
 {!results.items.length&&<p>{tr('Žádný odpovídající vložený podklad. Neznamená to, že ustanovení neexistuje.','No matching curated source. This does not mean the provision does not exist.')}</p>}
 {results.items.map(s=><article key={s.id} className="legal-source-row"><label><input type="checkbox" checked={selected.includes(s.id)} disabled={busy||(!selected.includes(s.id)&&selected.length>=5)} onChange={e=>{setSelected(old=>e.target.checked?[...old,s.id]:old.filter(id=>id!==s.id));setAnswer(null);}}/><strong>{s.act} Sb. · {s.provision} · {s.heading}</strong></label><small>{s.effectiveFrom} – {s.effectiveTo??tr('bez uvedeného konce','no end supplied')} {tr('(konec výlučně)','(end exclusive)')}</small><details><summary>{tr('Znění a původ','Text and provenance')}</summary><p className="legal-source-text">{s.text}</p><a href={s.sourceUrl} target="_blank" rel="noreferrer">{tr('Ověřit oficiální zdroj','Check official source')}</a><p className="intel-muted">SHA-256: {s.sha256}</p></details></article>)}</>}
 </section>
 <section className="intel-card"><h2>{tr('AI právní rešerše','AI legal research')}</h2><p className="intel-muted">{tr('Spark pracuje s automaticky dohledanými nebo ručně vybranými podklady a vaším dotazem. Nevidí soukromý blueprint ani spisy. Nezadávejte skutečné osobní údaje.','Spark uses automatically retrieved or manually selected excerpts and your question. It cannot see the private blueprint or case files. Do not enter real personal data.')}</p>
 <form className="intel-form" onSubmit={e=>{e.preventDefault();void research();}}><label><input type="checkbox" checked={autoSources} disabled={busy} onChange={e=>{setAutoSources(e.target.checked);setAnswer(null);}}/>{tr('Automaticky vyhledat relevantní ustanovení','Automatically retrieve relevant provisions')}</label><label>{tr('Právní otázka a skutkové okolnosti','Legal question and facts')}<textarea value={question} minLength={10} maxLength={3000} required disabled={busy} onChange={e=>{setQuestion(e.target.value);setAnswer(null);}} placeholder={tr('Jaké znaky musí být prokázány a co ještě potřebujeme zjistit?','Which elements must be established and what facts remain missing?')}/></label>
 <button type="submit" className="btn btn-primary" disabled={busy||!date||(!autoSources&&(!results||!selected.length))||question.trim().length<10}>{busy?tr('Spark analyzuje…','Spark is analyzing…'):autoSources?tr('Vyhledat a analyzovat','Retrieve and analyze'):tr('Analyzovat vybrané podklady','Analyze selected sources')}</button></form>
 {aiError&&<p role="alert">{aiError}</p>}
 {answer&&<div><p className="intel-muted">{answer.model} · {answer.asOf} · {(answer.durationMs/1000).toFixed(1)} s</p>{answer.retrieval&&<p className="intel-muted">{answer.retrieval.snapshotId?(answer.retrieval.engine==='TYPESENSE'?tr('Vyhledávání v indexu · ověřeno v databázi','Index search · verified in database'):tr('Vyhledávání přímo v databázi','Direct database search')):tr('Oficiální korpus zatím není k dispozici','Official corpus is not yet available')}{answer.retrieval.degraded&&answer.retrieval.snapshotId?' · '+tr('Náhradní režim vyhledávání','Fallback search mode'):''}</p>}<h3>{tr('Návrh analýzy – k ověření','Draft analysis – verify')}</h3>{answer.points.map((p,i)=><article key={i} className="legal-source-row"><p>{p.analysis}</p>{p.sourceIds.map((id,j)=>{const s=answer.sources.find(x=>x.id===id);return s?<details key={id+j}><summary>{s.act} Sb. · {s.provision} · {s.origin==='OFFICIAL_GLOBAL_CORPUS'?tr('Oficiální korpus','Official corpus'):tr('Podklad operace','Operation excerpt')}</summary><p className="intel-muted">{s.effectiveFrom} – {s.effectiveTo??tr('bez uvedeného konce','no end supplied')}</p><p className="legal-source-text">{s.text}</p><a href={s.sourceUrl} target="_blank" rel="noreferrer">e-Sbírka ↗</a></details>:null;})}</article>)}<h3>{tr('Chybějící skutečnosti','Missing facts')}</h3><ul>{answer.missingFacts.map((x,i)=><li key={i}>{x}</li>)}</ul><h3>{tr('Omezení rešerše','Research limitations')}</h3><ul>{answer.limitations.map((x,i)=><li key={i}>{x}</li>)}</ul></div>}
 </section></div>
 {canManage&&<><BulkImport eventId={eventId} cs={cs} disabled={busy} onSaved={()=>reset()}/><SourceEditor eventId={eventId} cs={cs} disabled={busy} onSaved={()=>reset()}/></>}
 </div></main></AppShell>;
}
function SourceEditor({eventId,cs,disabled,onSaved}:{eventId:string;cs:boolean;disabled:boolean;onSaved:()=>void}){
 const tr=(c:string,e:string)=>cs?c:e;
 const empty={act:'',provision:'',heading:'',text:'',effectiveFrom:'',effectiveTo:'',sourceUrl:''};
 const [form,setForm]=useState(empty),[checked,setChecked]=useState(false),[busy,setBusy]=useState(false),[status,setStatus]=useState('');
 const lock=useRef(false),alive=useRef(true);
 useEffect(()=>{alive.current=true;return()=>{alive.current=false;};},[]);
 function change(k:keyof typeof empty,v:string){setForm(f=>({...f,[k]:v}));setChecked(false);}
 async function save(){if(lock.current||disabled||!checked)return;lock.current=true;setBusy(true);setStatus('');
  const input:LegalSourceInput={...form,effectiveTo:form.effectiveTo||null,confirmedSource:true};
  try{const r=await apiClient.addLegalSource(eventId,input);if(!alive.current)return;if(r.ok&&r.data?.eventId===eventId){setForm(empty);setChecked(false);setStatus(tr('Podklad uložen. Spusťte vyhledávání znovu.','Source saved. Run search again.'));onSaved();}else setStatus(r.error||tr('Uložení selhalo','Save failed'));}
  catch{if(alive.current)setStatus(tr('Uložení selhalo','Save failed'));}finally{lock.current=false;if(alive.current)setBusy(false);}
 }
 return <section className="intel-card"><details><summary>{tr('Správa knihovny · vložit ověřený podklad','Library administration · add checked excerpt')}</summary><p className="intel-muted">{tr('Vložte přesné znění a odkaz na jeho časovou verzi. Konec účinnosti je první den, kdy znění již neplatí. Překryvy verzí nejsou povoleny; automatická aktualizace zatím není k dispozici.','Enter the exact wording and version URL. The end date is the first day the wording is no longer effective. Overlapping versions are rejected; automatic synchronization is not available yet.')}</p>
 <form className="intel-form" onSubmit={e=>{e.preventDefault();void save();}}><div className="intel-blueprint-fields"><label>{tr('Číslo předpisu','Act number')}<input required pattern="[0-9]{1,5}/[0-9]{4}" value={form.act} disabled={busy||disabled} onChange={e=>change('act',e.target.value)}/></label><label>{tr('Ustanovení','Provision')}<input required maxLength={100} value={form.provision} disabled={busy||disabled} onChange={e=>change('provision',e.target.value)}/></label><label>{tr('Účinnost od','Effective from')}<input required type="date" value={form.effectiveFrom} disabled={busy||disabled} onChange={e=>change('effectiveFrom',e.target.value)}/></label><label>{tr('Konec účinnosti (výlučně)','Effective to (exclusive)')}<input type="date" value={form.effectiveTo} disabled={busy||disabled} onChange={e=>change('effectiveTo',e.target.value)}/></label></div>
 <label>{tr('Nadpis','Heading')}<input required maxLength={250} value={form.heading} disabled={busy||disabled} onChange={e=>change('heading',e.target.value)}/></label><label>{tr('Přesné znění','Exact wording')}<textarea required minLength={20} maxLength={12000} value={form.text} disabled={busy||disabled} onChange={e=>change('text',e.target.value)}/></label><label>{tr('Oficiální URL','Official URL')}<input required type="url" maxLength={1000} value={form.sourceUrl} disabled={busy||disabled} onChange={e=>change('sourceUrl',e.target.value)} placeholder="https://e-sbirka.gov.cz/…"/></label><label className="intel-check"><input type="checkbox" required checked={checked} disabled={busy||disabled} onChange={e=>setChecked(e.target.checked)}/>{tr('Ověřil jsem znění, datum účinnosti a zdroj v e-Sbírce.','I checked the wording, effective date and source in e-Sbírka.')}</label><button type="submit" className="btn btn-primary" disabled={busy||disabled||!checked}>{tr('Uložit podklad','Save source')}</button>{status&&<p role="status">{status}</p>}</form></details></section>;
}

function BulkImport({eventId,cs,disabled,onSaved}:{eventId:string;cs:boolean;disabled:boolean;onSaved:()=>void}){
 const tr=(c:string,e:string)=>cs?c:e;
 const [sources,setSources]=useState<LegalSourceInput[]>([]),[busy,setBusy]=useState(false),[checked,setChecked]=useState(false),[status,setStatus]=useState(''),[progress,setProgress]=useState(0);
 const alive=useRef(true),lock=useRef(false);
 useEffect(()=>{alive.current=true;return()=>{alive.current=false;};},[]);
 async function pick(file:File|undefined){
  setSources([]);setChecked(false);setProgress(0);setStatus('');
  if(!file)return;
  try{
   if(file.size>20*1024*1024)throw Error(tr('Soubor je příliš velký (20 MB).','File exceeds 20 MB.'));
   const parsed:unknown=JSON.parse(await file.text());
   if(!alive.current)return;
   if(!Array.isArray(parsed)||!parsed.length||parsed.length>10000||!parsed.every(x=>x&&typeof x==='object'&&typeof x.text==='string'&&x.text.length<=12000))throw Error(tr('Očekáváno normalizované JSON pole právních ustanovení.','Expected a normalized JSON array of provisions.'));
   setSources(parsed as LegalSourceInput[]);
  }catch(cause){if(alive.current)setStatus(cause instanceof Error?cause.message:'Invalid file');}
 }
 async function run(){
  if(disabled||lock.current||!checked||!sources.length)return;
  lock.current=true;setBusy(true);setStatus('');setProgress(0);
  let inserted=0,unchanged=0,processed=0;
  try{
   while(processed<sources.length&&alive.current){
    const batch:LegalSourceInput[]=[];let size=0;
    for(const source of sources.slice(processed,processed+100)){
     if(batch.length&&size+source.text.length>350000)break;
     batch.push({...source,confirmedSource:true});size+=source.text.length;
    }
    const result=await apiClient.importLegalSources(eventId,batch);
    if(!alive.current)return;
    if(!result.ok||!result.data)throw Error(result.error||tr('Import selhal','Import failed'));
    inserted+=result.data.inserted;unchanged+=result.data.unchanged;processed+=batch.length;setProgress(processed);
   }
   if(alive.current){setStatus(tr('Vloženo','Inserted')+': '+inserted+' · '+tr('Beze změny','Unchanged')+': '+unchanged);onSaved();}
  }catch(cause){if(alive.current){setStatus(tr('Zpracováno','Processed')+': '+processed+'/'+sources.length+' · '+(cause instanceof Error?cause.message:'Import failed'));onSaved();}}
  finally{lock.current=false;if(alive.current)setBusy(false);}
 }
 return <section className="intel-card"><details><summary>{tr('Hromadný import právních podkladů','Bulk legal source import')}</summary>
  <p>{tr('Nahrajte normalizovaný JSON soubor. Import nenahrazuje ověření původu ani účinnosti. Již uložené shodné verze se nepřidávají znovu.','Upload a normalized JSON file. Import does not replace source and effective-date verification. Identical versions are not duplicated.')}</p>
  <label>{tr('Datová sada','Dataset')}<input type="file" accept=".json,application/json" disabled={busy||disabled} onChange={e=>void pick(e.target.files?.[0])}/></label>
  {sources.length>0&&<><p>{progress}/{sources.length}</p><label><input type="checkbox" checked={checked} disabled={busy||disabled} onChange={e=>setChecked(e.target.checked)}/>{tr('Potvrzuji kontrolu zdroje a časového znění celé dávky.','I confirm source and version verification for the entire batch.')}</label><button className="btn btn-primary" type="button" disabled={busy||disabled||!checked} onClick={()=>void run()}>{tr('Importovat dávku','Import batch')}</button></>}
  {status&&<p role="status">{status}</p>}
 </details></section>;
}
