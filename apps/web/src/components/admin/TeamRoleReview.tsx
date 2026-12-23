'use client';
import {useEffect,useState,useRef} from 'react';
import {usePreferences} from '@/contexts/PreferencesContext';
import {apiClient} from '@/lib/api-client';
import type {TeamRoleReviewItem} from '@cyris/contracts';
export function TeamRoleReview({eventId,onApplied}:{eventId:string;onApplied:()=>void}){
 const {t}=usePreferences();
 const mutationLock=useRef(false);
 const [selected,setSelected]=useState<Record<string,string[]>>({}),[notice,setNotice]=useState(''),[assigning,setAssigning]=useState('');
 const [rows,setRows]=useState<TeamRoleReviewItem[]>([]),[loading,setLoading]=useState(true),[saving,setSaving]=useState(false),[error,setError]=useState(''),[revision,setRevision]=useState(0);
 useEffect(()=>{let active=true;setRows([]);setSelected({});setError('');setLoading(true);
  void apiClient.getTeamRoleReview(eventId).then(r=>{if(!active)return;if(r.ok&&r.data)setRows(r.data);else setError(r.error||'HTTP');}).catch(e=>{if(active)setError(String(e));}).finally(()=>{if(active)setLoading(false);});
  return()=>{active=false;};
 },[eventId,revision]);
 async function initialize(){if(mutationLock.current||saving||assigning||loading||error)return;mutationLock.current=true;setSaving(true);setError('');try{
   const r=await apiClient.initializeTeamTemplates(eventId);if(!r.ok)throw Error(r.error||'HTTP');setRevision(v=>v+1);onApplied();
 }catch(e){setError(e instanceof Error?e.message:String(e));}finally{mutationLock.current=false;setSaving(false);}}
 async function assign(row:TeamRoleReviewItem){
   const key=row.unitId+':'+row.roleSlug,ids=selected[key]??[];
   if(mutationLock.current||assigning||saving||loading||!(row.assignable??row.primary)||!row.rolePresent||row.missing.length||row.additional.length||!ids.length)return;
   mutationLock.current=true;setAssigning(key);setError('');setNotice('');
   try{
     const r=await apiClient.assignTeamOperatorProfile(eventId,{unitId:row.unitId,roleSlug:row.roleSlug,membershipIds:ids});
     if(!r.ok||!r.data)throw Error(r.error||'HTTP');
     setNotice(t('roles.assigned')+': '+r.data.created+' · '+t('roles.alreadyAssigned')+': '+r.data.alreadyAssigned);
     setRevision(v=>v+1);onApplied();
   }catch(e){setError(e instanceof Error?e.message:String(e));}
   finally{mutationLock.current=false;setAssigning('');}
 }
  const sortedRows = [...rows].sort((a, b) => {
    const aDiff = !a.rolePresent || a.missing.length > 0 || a.additional.length > 0 ? 0 : 1;
    const bDiff = !b.rolePresent || b.missing.length > 0 || b.additional.length > 0 ? 0 : 1;
    if (aDiff !== bDiff) return aDiff - bDiff;
    return a.unitName.localeCompare(b.unitName) || a.roleName.localeCompare(b.roleName);
  });
  return <section className="card" style={{padding:16,display:'grid',gap:12}}>
   <div style={{display:'flex',gap:12,justifyContent:'space-between',flexWrap:'wrap',alignItems:'center'}}>
     <h2 style={{fontSize:16}}>{t('roles.review')}</h2>
     <div style={{display:'flex',gap:8,flexWrap:'wrap'}}>
       <button className="btn btn-secondary" disabled={loading||saving||!!assigning} onClick={()=>setRevision(v=>v+1)}>{t('action.refresh')}</button>
       <button className="btn btn-primary" disabled={loading||saving||!!assigning||!!error||!rows.some(r=>!r.rolePresent)} onClick={initialize}>{saving?t('roles.adding'):t('roles.addTemplates')}</button>
     </div>
   </div>
   <p style={{fontSize:13,color:'var(--text-secondary)'}}>{t('roles.reviewHelp')}</p>
   {notice&&<p role="status">{notice}</p>}
   {loading?<p role="status">{t('roles.reviewLoading')}</p>:error?<p role="alert">{error}</p>:!rows.length?<p>{t('roles.noTeam')}</p>:
    <div style={{overflowX:'auto'}}><table style={{width:'100%',minWidth:660,textAlign:'left',fontSize:13,borderCollapse:'collapse'}}>
     <thead><tr>{[t('roles.teamProfile'),t('roles.template'),t('roles.unitAssignments'),t('roles.differences')].map(t=><th key={t} style={{padding:8}}>{t}</th>)}</tr></thead>
     <tbody>{sortedRows.map(row=><tr key={row.unitId+':'+row.roleSlug} data-unit-id={row.unitId} data-role-slug={row.roleSlug} style={{borderTop:'1px solid var(--border-default)'}}>
       <td style={{padding:8}}><strong>{row.unitName}</strong><div>{row.roleName}</div></td>
       <td style={{padding:8}}>{row.rolePresent?t('roles.present'):t('roles.missing')}</td>
       <td style={{padding:8}}>{row.unitBoundCount} / {row.memberCount}
         {(row.assignable??row.primary)&&row.rolePresent&&!row.missing.length&&!row.additional.length&&row.eligibleMembers.length>0&&<details style={{marginTop:8}}>
           <summary>{t('roles.assignProfile')}</summary>
           <fieldset disabled={!!assigning||saving} style={{border:0,padding:0,margin:'8px 0',display:'grid',gap:6,maxHeight:210,overflow:'auto'}}>
             <legend>{t('roles.selectMembers')}</legend>
             {row.eligibleMembers.map(m=>{
               const key=row.unitId+':'+row.roleSlug,ids=selected[key]??[],checked=ids.includes(m.membershipId);
               return <label key={m.membershipId} style={{display:'flex',gap:6,alignItems:'center'}}>
                 <input type="checkbox" checked={checked} disabled={!checked&&ids.length>=100} onChange={e=>{const value=e.target.checked;setSelected(old=>{const before=old[key]??[];return {...old,[key]:value?[...before,m.membershipId]:before.filter(id=>id!==m.membershipId)};});}}/>{m.displayName}
               </label>;
             })}
           </fieldset>
           <button type="button" className="btn btn-primary" disabled={!!assigning||saving||!(selected[row.unitId+':'+row.roleSlug]?.length)} onClick={()=>void assign(row)}>
             {t('roles.assignSelected')} ({selected[row.unitId+':'+row.roleSlug]?.length??0})
           </button>
         </details>}
       </td>
       <td style={{padding:8}}>{row.missing.length||row.additional.length?<details><summary>{t('roles.missing')} {row.missing.length} · {t('roles.additional')} {row.additional.length}</summary>
         {row.missing.map(g=><div key={'missing:'+g}>− {g}</div>)}{row.additional.map(g=><div key={'extra:'+g}>+ {g}</div>)}
       </details>:t('roles.matches')}</td>
     </tr>)}</tbody>
    </table></div>}
 </section>;
}
