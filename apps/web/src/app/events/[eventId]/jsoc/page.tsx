'use client';
import {useEffect,useState,useRef} from 'react';
import {useParams} from 'next/navigation';
import {Database,RefreshCw,Search} from 'lucide-react';
import {AppShell} from '@/components/layout/AppShell';
import {LoadingState,EmptyState,ErrorState} from '@/components/common/StateViews';
import {apiClient} from '@/lib/api-client';
import {usePreferences} from '@/contexts/PreferencesContext';
import {useAuth} from '@/contexts/AuthContext';
import type {JsocCategory,JsocSeverity,JsocLog,JsocLogPage,JsocLogQuery} from '@cyris/contracts';
import styles from './jsoc.module.css';
import {formatSimulatedLog} from '@/lib/jsoc-reference';
import {jsocSourceCopy} from './jsoc-source-copy';

const categories:JsocCategory[]=['AUTH','NETWORK','DNS','ENDPOINT','APPLICATION'];
const severities:JsocSeverity[]=['INFO','LOW','MEDIUM','HIGH','CRITICAL'];
export default function JsocTelemetryPage(){
  const {eventId}=useParams<{eventId:string}>();
  const {currentUser,viewAs}=useAuth();
  return <JsocWorkspace key={[eventId,currentUser?.user.id??'',viewAs?.id??''].join(':')} eventId={eventId}/>;
}
function JsocWorkspace({eventId}:{eventId:string}){
  const {t,locale,formatTime}=usePreferences();
  const copy=jsocSourceCopy[locale];
  const {viewAs}=useAuth();
  const [category,setCategory]=useState<JsocCategory|''>('');
  const [severity,setSeverity]=useState<JsocSeverity|''>('');
  const [search,setSearch]=useState('');
  const [submitted,setSubmitted]=useState('');
  const [sourceFilter,setSourceFilter]=useState<Pick<JsocLog,'id'|'source'>|null>(null);
  const [page,setPage]=useState(1);
  const [version,setVersion]=useState(0);
  const [data,setData]=useState<JsocLogPage|null>(null);
  const [loadedEvent,setLoadedEvent]=useState('');
  const [loading,setLoading]=useState(true);
  const [error,setError]=useState<'denied'|'unavailable'|null>(null);
  const [selected,setSelected]=useState<JsocLog|null>(null);
  const [generating,setGenerating]=useState(false);
  const [generateError,setGenerateError]=useState('');
  const [notice,setNotice]=useState('');
  const [count,setCount]=useState(30);
  const [seed,setSeed]=useState(2047);
  const [scenario,setScenario]=useState('');
  const [focusCategory,setFocusCategory]=useState<JsocCategory|''>('');
  const generatingRef=useRef(false);
  const sourceClearRef=useRef<HTMLButtonElement>(null);
  const searchRef=useRef<HTMLInputElement>(null);
  const [showGenerator,setShowGenerator]=useState(false);
  const [copyState,setCopyState]=useState<'idle'|'copied'|'failed'>('idle');
  useEffect(()=>setCopyState('idle'),[selected]);
  useEffect(()=>{if(sourceFilter)sourceClearRef.current?.focus();},[sourceFilter]);
  useEffect(()=>{setCategory('');setSeverity('');setSearch('');setSubmitted('');setSourceFilter(null);setSelected(null);setPage(1);},[eventId]);
  useEffect(()=>{
    let active=true;
    const controller=new AbortController();
    setData(null);setLoadedEvent('');setLoading(true);setError(null);setSelected(null);
    const query:JsocLogQuery={page,limit:25,category:category||undefined,severity:severity||undefined,
      search:submitted||undefined,sourceRecordId:sourceFilter?.id};
    void apiClient.listJsocLogs(eventId,query,controller.signal).then(result=>{
      if(!active)return;
      if(result.ok&&result.data?.simulation===true&&result.data.eventId===eventId){
        const maxPage=Math.max(1,Math.ceil(result.data.total/result.data.limit));
        if(page>maxPage){setPage(maxPage);return;}
        setData(result.data);setLoadedEvent(eventId);
      }
      else setError(result.status===401||result.status===403||result.status===404?'denied':'unavailable');
    }).catch(()=>{if(active)setError('unavailable')})
      .finally(()=>{if(active)setLoading(false)});
    return ()=>{active=false;controller.abort();};
  },[eventId,category,severity,submitted,sourceFilter,page,version]);
  const current=loadedEvent===eventId?data:null;
  const entries=current?.items??[];
  const allowed=Boolean(current?.canGenerate&&!viewAs);
  const labelCategory=(key:JsocCategory)=>t('jsoc.cat.'+key);
  const labelSeverity=(key:JsocSeverity)=>t('jsoc.sev.'+key);
  async function generate(e:React.FormEvent<HTMLFormElement>){
    e.preventDefault();
    if(!allowed||generatingRef.current||generating||!Number.isInteger(seed)||seed < -2147483648||seed > 2147483647||!Number.isInteger(count)||count<10||count>100||scenario.trim().length<3)return;
    if(!window.confirm(t('jsoc.confirm')))return;
    generatingRef.current=true;setGenerating(true);setGenerateError('');setNotice('');
    try{
      const result=await apiClient.generateJsocLogs(eventId,{seed,count,scenario:scenario.trim(),...(focusCategory&&{category:focusCategory})});
      if(!result.ok||!result.data?.simulation)throw new Error(result.error||'Generation failed');
      setNotice(t('jsoc.created',{count:result.data.created}));
      setShowGenerator(false);clear();setVersion(v=>v+1);
    }catch(e){setGenerateError(e instanceof Error?e.message:String(e))}
    finally{generatingRef.current=false;setGenerating(false)}
  }
  function clear(){
    setSearch('');setSubmitted('');setCategory('');setSeverity('');setSourceFilter(null);setPage(1);
  }
  return <AppShell title={t('jsoc.title')}
    breadcrumbs={[{label:t('jsoc.title')}]}
    actions={<button type="button" className="btn btn-secondary" disabled={loading} onClick={()=>setVersion(v=>v+1)}>
      <RefreshCw size={15}/>{t('action.refresh')}
    </button>}>
    <div className={styles.page}>
      <p className={styles.sourceLine}>{t('jsoc.banner')}</p>
      <details className={styles.guideDisclosure}><summary>{t('jsoc.guide')}</summary><section className={styles.guide} aria-label={t('jsoc.guide')}>
        <div><strong>{t('jsoc.what')}</strong><p>{t('jsoc.whatHelp')}</p></div>
        <div><strong>{t('jsoc.participant')}</strong><p>{t('jsoc.participantHelp')}</p></div>
        {allowed&&<div><strong>{t('jsoc.excon')}</strong><p>{t('jsoc.exconHelp')}</p></div>}
      </section></details>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
        <p style={{ margin: 0, fontSize: '12.5px', color: 'var(--text-secondary)' }}>{t('jsoc.intro')}</p>
        {allowed && (
          <button type="button" className="btn btn-primary" aria-expanded={showGenerator} onClick={() => setShowGenerator((v) => !v)}>
            <Database size={15} /> {t('jsoc.generate')}
          </button>
        )}
      </div>
      {allowed&&showGenerator&&<form className={styles.generator} onSubmit={e=>void generate(e)}>
        <h3>{t('jsoc.batch')}</h3>
        <p>{t('jsoc.batchHelp')}</p>
        <div className={styles.generatorFields}>
          <label>{t('jsoc.batchLabel')}
            <input required minLength={3} maxLength={160} value={scenario} onChange={e=>setScenario(e.target.value)}
              placeholder={t('jsoc.batchExample')}/></label>
          <label>{t('jsoc.focus')}<select value={focusCategory} onChange={e=>setFocusCategory(e.target.value as JsocCategory|'')}><option value="">{t('jsoc.mixed')}</option>{categories.map(key=><option key={key} value={key}>{labelCategory(key)}</option>)}</select></label>
          <label>{t('jsoc.recordCount')}<input type="number" min={10} max={100} value={count}
            onChange={e=>setCount(Number(e.target.value))} required/></label>
          <label>{t('jsoc.seed')}<input type="number" min={-2147483648} max={2147483647} step={1}
            value={seed} onChange={e=>setSeed(Number(e.target.value))} required/></label>
        </div>
        {generateError&&<p className={styles.error} role="alert">{generateError}</p>}
        <div className={styles.buttons}>
          <button type="button" className="btn btn-secondary" disabled={generating} onClick={()=>setShowGenerator(false)}>{t('action.cancel')}</button>
          <button type="submit" className="btn btn-primary" disabled={generating||scenario.trim().length<3||!Number.isInteger(count)||count<10||count>100||!Number.isInteger(seed)||seed < -2147483648||seed > 2147483647}>{generating?t('jsoc.generating'):t('jsoc.add')}</button>
        </div>
      </form>}
      {notice&&<p className={styles.notice} role="status">{notice}</p>}
      <form className={styles.filters} onSubmit={e=>{e.preventDefault();setPage(1);setSubmitted(search.trim());}}>
        <label><span>{t('jsoc.category')}</span><select value={category} onChange={e=>{setCategory(e.target.value as JsocCategory|'');setPage(1);}}>
          <option value="">{t('jsoc.allCategories')}</option>
          {categories.map(key=><option key={key} value={key}>{labelCategory(key)}</option>)}
        </select></label>
        <label><span>{t('jsoc.severity')}</span><select value={severity} onChange={e=>{setSeverity(e.target.value as JsocSeverity|'');setPage(1);}}>
          <option value="">{t('jsoc.allSeverities')}</option>
          {severities.map(key=><option key={key} value={key}>{labelSeverity(key)}</option>)}
        </select></label>
        <label className={styles.search}><span>{t('jsoc.search')}</span><div>
          <Search size={15}/><input ref={searchRef} maxLength={100} value={search} onChange={e=>setSearch(e.target.value)}/>
        </div></label>
        <button className="btn btn-secondary" type="submit">{t('docs.apply')}</button>
        <button className="btn btn-ghost" type="button" onClick={clear}>{t('docs.clear')}</button>
      </form>
      {sourceFilter&&error!=='denied'&&<div className={styles.sourceFilter}>
        <p role="status">{copy.filter} <code>{sourceFilter.source}</code></p>
        <button ref={sourceClearRef} className="btn btn-ghost" type="button" onClick={()=>{
          setSourceFilter(null);setPage(1);searchRef.current?.focus();
        }}>{copy.clear}</button>
      </div>}
      {loading?<LoadingState message={t('jsoc.loading')}/>:
        error?<ErrorState message={copy[error]} onRetry={()=>setVersion(v=>v+1)}/>:
        current&&<div className={styles.content}>
          <p className={styles.count}>{t('jsoc.matching')}: <strong>{current.total}</strong> · {t('jsoc.page')} {current.page}</p>
          <div className={styles.split} data-detail={Boolean(selected)}><div className={styles.queue}>
          {entries.length===0?<EmptyState title={t('jsoc.empty')} description={category||severity||submitted||sourceFilter?t('jsoc.noMatch'):allowed?t('jsoc.firstBatch'):t('jsoc.waitBatch')}/>:
            <div className={styles.tableWrap}><table className={styles.table}>
              <thead><tr><th>{t('jsoc.time')}</th><th>{t('jsoc.severity')}</th><th>{t('jsoc.category')}</th><th>{t('jsoc.source')}</th><th>{t('jsoc.event')}</th></tr></thead>
              <tbody>{entries.map(entry=><tr key={entry.id} data-selected={selected?.id===entry.id}>
                <td><time dateTime={entry.observedAt}>{formatTime(entry.observedAt)}</time></td>
                <td><span className={styles.severity} data-severity={entry.severity}>{labelSeverity(entry.severity)}</span></td>
                <td>{labelCategory(entry.category)}</td><td><code>{entry.source}</code></td>
                <td><button type="button" onClick={()=>setSelected(entry)} aria-label={t('jsoc.inspect',{message:entry.message})} aria-pressed={selected?.id===entry.id}>{entry.message}</button></td>
              </tr>)}</tbody>
            </table></div>}
          <nav className={styles.pagination} aria-label={t('jsoc.pagination')}>
            <button className="btn btn-secondary" disabled={page===1||loading} onClick={()=>setPage(n=>Math.max(1,n-1))}>{t('docs.previous')}</button>
            <span>{page} / {Math.max(1,Math.ceil(current.total/current.limit))}</span>
            <button className="btn btn-secondary" disabled={page*current.limit>=current.total||loading} onClick={()=>setPage(n=>n+1)}>{t('docs.next')}</button>
          </nav>
          </div>
          {selected&&entries.some(e=>e.id===selected.id)&&<section className={styles.detail} aria-label={t('jsoc.eventDetail')}>
            <header><h3>{t('jsoc.detail')}</h3><button type="button" onClick={()=>setSelected(null)}>{t('action.close')}</button></header>
            <div className={styles.detailActions}>
              {!sourceFilter&&<button type="button" className="btn btn-secondary" onClick={()=>{
                setSourceFilter({id:selected.id,source:selected.source});setPage(1);
              }}>{copy.pivot}</button>}
              <button type="button" className="btn btn-secondary" onClick={async()=>{try{await navigator.clipboard.writeText(formatSimulatedLog(selected));setCopyState('copied');}catch{setCopyState('failed');}}}>{t('jsoc.copy')}</button>
            </div>
            {copyState!=='idle'&&<p role="status">{copyState==='copied'?t('jsoc.copied'):t('jsoc.copyFailed')}</p>}
            <dl>
              <div><dt>ID</dt><dd><code>{selected.id}</code></dd></div>
              <div><dt>{t('jsoc.scenario')}</dt><dd>{selected.scenario}</dd></div>
              <div><dt>{t('jsoc.source')}</dt><dd><code>{selected.source}</code></dd></div>
              <div><dt>{t('jsoc.sourceIp')}</dt><dd>{selected.sourceAddress??'—'}</dd></div>
              <div><dt>{t('jsoc.destIp')}</dt><dd>{selected.destinationAddress??'—'}</dd></div>
              <div><dt>{t('jsoc.event')}</dt><dd>{selected.message}</dd></div>
              <div><dt>{t('jsoc.eventTime')}</dt><dd><time dateTime={selected.observedAt}>{formatTime(selected.observedAt)}</time></dd></div>
              <div><dt>{t('jsoc.severity')}</dt><dd>{labelSeverity(selected.severity)}</dd></div>
            </dl>
          </section>}
          </div>
        </div>}
    </div>
  </AppShell>;
}
