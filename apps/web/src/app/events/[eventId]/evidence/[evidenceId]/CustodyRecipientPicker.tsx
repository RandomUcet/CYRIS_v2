'use client';
import {useEffect,useState,useId,useRef} from 'react';
import type {CustodyRecipient} from '@cyris/contracts';
import {apiClient} from '@/lib/api-client';

export function CustodyRecipientPicker({eventId,evidenceId,type,value,disabled,onChange,cs=false}:{eventId:string;evidenceId:string;type:'USER'|'UNIT';value:string;disabled:boolean;onChange:(id:string)=>void;cs?:boolean}){
  const id=useId(),input=useRef<HTMLInputElement>(null);
  const [query,setQuery]=useState(''),[rows,setRows]=useState<CustodyRecipient[]>([]),[selected,setSelected]=useState<CustodyRecipient|null>(null),[error,setError]=useState(''),[loading,setLoading]=useState(false);
  const [active,setActive]=useState(-1);
  const results=useRef<HTMLDivElement>(null);
  const tr=(cz:string,en:string)=>cs?cz:en;
  useEffect(()=>{
    setRows([]);setError('');setActive(-1);
    if(value||disabled||query.trim().length<2){setLoading(false);return;}
    setLoading(true);
    const controller=new AbortController();
    const timer=window.setTimeout(async()=>{
      try{
        const r=await apiClient.searchCustodyRecipients(eventId,evidenceId,type,query.trim(),controller.signal);
        if(controller.signal.aborted)return;
        if(r.ok)setRows(r.data??[]);
        else setError(r.error??(cs?'Vyhledávání není dostupné.':'Search unavailable'));
      }catch{if(!controller.signal.aborted)setError(cs?'Vyhledávání není dostupné.':'Search unavailable');}
      finally{if(!controller.signal.aborted)setLoading(false);}
    },220);
    return()=>{controller.abort();window.clearTimeout(timer);};
  },[eventId,evidenceId,type,query,value,disabled,cs]);
  const choose=(row:CustodyRecipient)=>{if(disabled)return;setSelected(row);onChange(row.id);setActive(-1);};
  return <div>
    <label htmlFor={value?undefined:id}>{type==='USER'?tr('Příjemce – uživatel','Recipient user'):tr('Příjemce – tým','Recipient team')}</label>
    {value?<div><strong>{selected?.id===value?selected.name:tr('Vybraný příjemce','Selected recipient')}</strong>{' '}
      <button type="button" className="btn btn-secondary" disabled={disabled} onClick={()=>{onChange('');setSelected(null);setQuery('');requestAnimationFrame(()=>input.current?.focus());}}>{tr('Změnit','Change')}</button>
    </div>:<>
      <input ref={input} id={id} className="input-field" style={{display:'block',width:'100%'}} value={query} disabled={disabled} maxLength={80}
        onChange={e=>{setRows([]);setActive(-1);setQuery(e.target.value);}} placeholder={tr('Hledat podle jména…','Search by name…')}
        aria-describedby={id+'-status'} onKeyDown={e=>{
          if(disabled||!rows.length)return;
          if(e.key==='ArrowDown'||e.key==='ArrowUp'){
            e.preventDefault();const next=e.key==='ArrowDown'?Math.min(active+1,rows.length-1):Math.max(active-1,0);setActive(next);
            results.current?.children[next]?.scrollIntoView({block:'nearest'});
          }else if(e.key==='Enter'&&active>=0){e.preventDefault();const row=rows[active];if(row)choose(row);}
        }}/>
      <div id={id+'-status'} role="status" aria-live="polite">
        {loading?tr('Vyhledávám…','Searching…'):!error&&query.trim().length>=2&&!rows.length?tr('Žádní odpovídající příjemci','No matching recipients'):rows.length?tr('Nalezeno: ','Results: ')+rows.length:''}
      </div>
      {error&&<p role="alert">{error}</p>}
      <div ref={results} role="group" aria-label={tr('Nalezení příjemci','Matching recipients')} style={{display:'grid',gap:4,maxHeight:180,overflowY:'auto'}}>
        {rows.map((row,index)=><button key={row.id} type="button" className="btn btn-secondary" disabled={disabled} style={active===index?{outline:'2px solid currentColor',outlineOffset:'-2px'}:undefined} onFocus={()=>setActive(index)} onClick={()=>choose(row)}>{row.name}</button>)}
      </div>
    </>}
  </div>;
}
