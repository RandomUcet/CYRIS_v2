'use client';
import {useEffect,useRef,useState} from 'react';
import type {LocalTestAccount,LocalTestAccountCreated} from '@cyris/contracts';
import {apiClient} from '@/lib/api-client';
import {usePreferences} from '@/contexts/PreferencesContext';
import {resolveAdminLocale,type AdminLocale} from '@/app/admin/units/admin-units-copy';
type Choice={id:string;name:string};
const COPY:Record<AdminLocale,{
  heading:string;subtitle:string;unavailable:string;createFailed:string;disableFailed:string;
  credentialsTitle:string;expiresAt:string;hideCredentials:string;testerName:string;
  exerciseRole:string;team:string;lifetimeHours:string;createBtn:string;createdHeading:string;
  loading:string;empty:string;disableBtn:string;confirmDisable:string;confirmYes:string;cancel:string;
}>={
  cs:{
    heading:'Individuální testovací účty',
    subtitle:'Lokální přihlášení, samostatné heslo a časově omezený přístup. Vybraná role určuje skutečná oprávnění.',
    unavailable:'Testovací účty nejsou dostupné.',
    createFailed:'Účet se nepodařilo vytvořit.',
    disableFailed:'Zablokování selhalo.',
    credentialsTitle:'Přihlašovací údaje – zobrazí se pouze nyní',
    expiresAt:'Platnost do',
    hideCredentials:'Údaje předány, skrýt',
    testerName:'Jméno testera',
    exerciseRole:'Role v cvičení',
    team:'Tým',
    lifetimeHours:'Platnost (hodiny)',
    createBtn:'Vytvořit lokální účet',
    createdHeading:'Vytvořené účty',
    loading:'Načítám…',
    empty:'Žádné testovací účty.',
    disableBtn:'Zablokovat',
    confirmDisable:'Zablokovat testovací účet?',
    confirmYes:'Potvrdit zablokování',
    cancel:'Zrušit',
  },
  en:{
    heading:'Individual test accounts',
    subtitle:'Local login, individual password and expiring access. Selected role determines actual permissions.',
    unavailable:'Test accounts unavailable.',
    createFailed:'Account creation failed.',
    disableFailed:'Disable failed.',
    credentialsTitle:'Credentials – shown only now',
    expiresAt:'Expires at',
    hideCredentials:'Credentials saved, hide',
    testerName:'Tester name',
    exerciseRole:'Exercise role',
    team:'Team',
    lifetimeHours:'Lifetime (hours)',
    createBtn:'Create local account',
    createdHeading:'Created accounts',
    loading:'Loading…',
    empty:'No test accounts.',
    disableBtn:'Disable',
    confirmDisable:'Disable this test account?',
    confirmYes:'Confirm disable',
    cancel:'Cancel',
  },
  de:{
    heading:'Individuelle Testkonten',
    subtitle:'Lokale Anmeldung, eigenes Passwort und zeitlich begrenzter Zugang. Die gewählte Rolle bestimmt die Rechte.',
    unavailable:'Testkonten nicht verfügbar.',
    createFailed:'Konto konnte nicht erstellt werden.',
    disableFailed:'Deaktivierung fehlgeschlagen.',
    credentialsTitle:'Anmeldedaten – werden nur jetzt angezeigt',
    expiresAt:'Gültig bis',
    hideCredentials:'Daten gespeichert, ausblenden',
    testerName:'Name des Testers',
    exerciseRole:'Übungsrolle',
    team:'Team',
    lifetimeHours:'Laufzeit (Stunden)',
    createBtn:'Lokales Konto erstellen',
    createdHeading:'Erstellte Konten',
    loading:'Wird geladen…',
    empty:'Keine Testkonten.',
    disableBtn:'Deaktivieren',
    confirmDisable:'Dieses Testkonto deaktivieren?',
    confirmYes:'Deaktivierung bestätigen',
    cancel:'Abbrechen',
  },
  pl:{
    heading:'Indywidualne konta testowe',
    subtitle:'Logowanie lokalne, osobne hasło i dostęp ograniczony czasowo. Wybrana rola określa rzeczywiste uprawnienia.',
    unavailable:'Konta testowe są niedostępne.',
    createFailed:'Nie udało się utworzyć konta.',
    disableFailed:'Wyłączenie nie powiodło się.',
    credentialsTitle:'Dane logowania – widoczne tylko teraz',
    expiresAt:'Ważne do',
    hideCredentials:'Dane zapisane, ukryj',
    testerName:'Nazwa testera',
    exerciseRole:'Rola w ćwiczeniu',
    team:'Zespół',
    lifetimeHours:'Ważność (godziny)',
    createBtn:'Utwórz konto lokalne',
    createdHeading:'Utworzone konta',
    loading:'Ładowanie…',
    empty:'Brak kont testowych.',
    disableBtn:'Wyłącz',
    confirmDisable:'Czy na pewno wyłączyć to konto testowe?',
    confirmYes:'Potwierdź wyłączenie',
    cancel:'Anuluj',
  },
};
export function LocalTestAccounts({eventId,eventName,onChanged}:{eventId:string;eventName:string;onChanged:()=>void}){
 const {locale}=usePreferences();
 const copy=COPY[resolveAdminLocale(locale)];
 const [rows,setRows]=useState<LocalTestAccount[]>([]),[roles,setRoles]=useState<Choice[]>([]),[units,setUnits]=useState<Choice[]>([]);
 const [name,setName]=useState(''),[roleId,setRoleId]=useState(''),[unitId,setUnitId]=useState(''),[hours,setHours]=useState(24);
 const [created,setCreated]=useState<LocalTestAccountCreated|null>(null),[busy,setBusy]=useState(false),[loading,setLoading]=useState(true),[error,setError]=useState(''),[reload,setReload]=useState(0),[pendingDisableId,setPendingDisableId]=useState<string|null>(null);
 const alive=useRef(true),lock=useRef(false);
 useEffect(()=>{alive.current=true;return()=>{alive.current=false;};},[]);
 useEffect(()=>{
  const controller=new AbortController();setLoading(true);setError('');
  void (async()=>{try{
   const [r,u,a]=await Promise.all([apiClient.getRoles(eventId,controller.signal),apiClient.getUnits(eventId),apiClient.listLocalTestAccounts(eventId,controller.signal)]);
   if(controller.signal.aborted)return;
   if(!r.ok||!u.ok||!a.ok||!r.data||!u.data||!a.data)throw Error('Unable to load test accounts');
   setRoles(r.data.filter(v=>v.eventId===eventId).map(v=>({id:v.id,name:v.name})));
   setUnits(u.data.filter(v=>!v.archivedAt).map(v=>({id:v.id,name:v.name})));setRows(a.data);
  }catch{if(!controller.signal.aborted){setRows([]);setRoles([]);setUnits([]);setCreated(null);setError(copy.unavailable);}}finally{if(!controller.signal.aborted)setLoading(false);}})();
  return()=>controller.abort();
 },[eventId,reload,copy.unavailable]);
 async function create(){if(lock.current||loading||!name.trim()||!roleId||!unitId||created)return;lock.current=true;setBusy(true);setError('');
  try{const r=await apiClient.createLocalTestAccount(eventId,{displayName:name,roleId,unitId,validHours:hours});if(!alive.current)return;if(r.ok&&r.data){setCreated(r.data);setName('');setReload(v=>v+1);onChanged();}else setError(r.error||copy.createFailed);}
  catch{if(alive.current)setError(copy.createFailed);}finally{lock.current=false;if(alive.current)setBusy(false);}
 }
 async function disable(row:LocalTestAccount){if(lock.current)return;lock.current=true;setBusy(true);setError('');
  try{const r=await apiClient.disableLocalTestAccount(eventId,row.id);if(!alive.current)return;if(r.ok){if(created?.id===row.id)setCreated(null);setPendingDisableId(null);setReload(v=>v+1);onChanged();}else setError(r.error||copy.disableFailed);}
  catch{if(alive.current)setError(copy.disableFailed);}finally{lock.current=false;if(alive.current)setBusy(false);}
 }
 return <section className="preview-access"><h2>{copy.heading}</h2><p>{eventName} · {copy.subtitle}</p>
 {error&&<p role="alert">{error}</p>}
 {created?<div role="status"><strong>{copy.credentialsTitle}</strong><p>{created.email}</p><p><code style={{overflowWrap:'anywhere'}}>{created.password}</code></p><p>{copy.expiresAt}: {new Date(created.expiresAt).toLocaleString()}</p><button type="button" onClick={()=>setCreated(null)}>{copy.hideCredentials}</button></div>:<form onSubmit={e=>{e.preventDefault();void create();}} style={{display:'grid',gap:10,maxWidth:640}}>
 <label>{copy.testerName}<input required minLength={3} maxLength={100} value={name} disabled={busy||loading} onChange={e=>setName(e.target.value)}/></label>
 <label>{copy.exerciseRole}<select required value={roleId} disabled={busy||loading} onChange={e=>setRoleId(e.target.value)}><option value="">—</option>{roles.map(r=><option key={r.id} value={r.id}>{r.name}</option>)}</select></label>
 <label>{copy.team}<select required value={unitId} disabled={busy||loading} onChange={e=>setUnitId(e.target.value)}><option value="">—</option>{units.map(r=><option key={r.id} value={r.id}>{r.name}</option>)}</select></label>
 <label>{copy.lifetimeHours}<input required type="number" min={1} max={168} value={hours} disabled={busy||loading} onChange={e=>setHours(Number(e.target.value))}/></label>
 <button className="btn btn-primary" type="submit" disabled={busy||loading||!roleId||!unitId||name.trim().length<3}>{copy.createBtn}</button>
 </form>}
 <h3>{copy.createdHeading}</h3>
 {loading?<p role="status">{copy.loading}</p>:!rows.length?<p>{copy.empty}</p>:<ul style={{listStyle:'none',padding:0}}>{rows.map(row=><li key={row.id} style={{padding:'10px 0',borderBottom:'1px solid var(--border-subtle)'}}><strong>{row.displayName}</strong><div style={{overflowWrap:'anywhere'}}>{row.email} · {row.status} · {new Date(row.expiresAt).toLocaleString()}</div>{row.status==='ACTIVE'&&(pendingDisableId===row.id?<div style={{display:'flex',gap:8,alignItems:'center',marginTop:6}}><span>{copy.confirmDisable}</span><button type="button" className="btn btn-secondary" disabled={busy} onClick={()=>void disable(row)}>{copy.confirmYes}</button><button type="button" className="btn btn-ghost" disabled={busy} onClick={()=>setPendingDisableId(null)}>{copy.cancel}</button></div>:<button type="button" className="btn btn-secondary" disabled={busy} onClick={()=>setPendingDisableId(row.id)}>{copy.disableBtn}</button>)}</li>)}</ul>}
 </section>;
}
