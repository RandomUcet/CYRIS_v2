'use client';
import { useEffect, useMemo, useState, useRef } from 'react';
import Link from 'next/link';
import { useParams, useSearchParams } from 'next/navigation';
import { myWorkDetailReturnHref, myWorkReturnLabel } from '@/lib/my-work-location';
import { AppShell } from '@/components/layout/AppShell';
import { apiClient } from '@/lib/api-client';
import { usePreferences } from '@/contexts/PreferencesContext';
import { useAuth } from '@/contexts/AuthContext';
import { CourtRequestsPanel } from '@/components/court/CourtRequestsPanel';
import styles from './queue.module.css';
import { ArrowLeft, ArrowUpRight, FileText, RefreshCw, Plus } from 'lucide-react';
import { ResourcePicker } from '@/components/common/ResourcePicker';
import { legalRequestLabel, legalAttachmentType } from '@/lib/legal-request-labels';
import { legalRequestQueue,legalRequestCounts,requestOverdue } from '@/lib/legal-request-queue';
import type { CourtRequestItem, CourtCaseListItemDto } from '@cyris/contracts';
import { RequestDeliveryHistory, type InboxRequest } from '@/components/court/RequestDeliveryHistory';

const emptyCopy = {
  cs: { newRequest: 'Nová žádost', close: 'Zavřít formulář', filtered: 'Žádné odpovídající žádosti', adjust: 'Zkuste zrušit filtry nebo upravit hledání.', clear: 'Vymazat filtry', empty: 'Zatím žádné žádosti', createHint: 'Novou žádost můžete založit odsud. Nejprve vyberte otevřený soudní spis.', readHint: 'Tady se zobrazí žádosti, ke kterým máte přístup.' },
  en: { newRequest: 'New request', close: 'Close form', filtered: 'No matching requests', adjust: 'Clear the filters or change your search.', clear: 'Clear filters', empty: 'No requests yet', createHint: 'Start a new request here by selecting an open judicial case.', readHint: 'Requests you can access will appear here.' },
  de: { newRequest: 'Neue Anfrage', close: 'Formular schließen', filtered: 'Keine passenden Anfragen', adjust: 'Setzen Sie die Filter zurück oder ändern Sie die Suche.', clear: 'Filter zurücksetzen', empty: 'Noch keine Anfragen', createHint: 'Wählen Sie hier eine offene Gerichtsakte aus, um eine Anfrage zu erstellen.', readHint: 'Anfragen, auf die Sie Zugriff haben, erscheinen hier.' },
  pl: { newRequest: 'Nowy wniosek', close: 'Zamknij formularz', filtered: 'Brak pasujących wniosków', adjust: 'Wyczyść filtry lub zmień wyszukiwanie.', clear: 'Wyczyść filtry', empty: 'Nie ma jeszcze wniosków', createHint: 'Aby złożyć wniosek, wybierz tutaj otwartą sprawę sądową.', readHint: 'Tutaj pojawią się wnioski, do których masz dostęp.' },
} as const;

const casePickerCopy = {
  cs: { more: 'Načíst další spisy', nextHint: 'Zatím nebyl načten žádný otevřený soudní spis. Načtěte další spisy.', retry: 'Zkusit znovu', error: 'Spisy se nepodařilo načíst.', searchLabel: 'Vyhledat spis', searchPlaceholder: 'Číslo nebo název spisu', search: 'Hledat spisy', clearSearch: 'Zrušit hledání spisů', noMatches: 'Žádný dostupný otevřený soudní spis neodpovídá hledání.' },
  en: { more: 'Load more cases', nextHint: 'No open judicial case has loaded yet. Load more cases.', retry: 'Try again', error: 'Unable to load cases.', searchLabel: 'Find a judicial case', searchPlaceholder: 'Case number or title', search: 'Search cases', clearSearch: 'Clear case search', noMatches: 'No accessible open judicial case matches the search.' },
  de: { more: 'Weitere Akten laden', nextHint: 'Bisher wurde keine offene Gerichtsakte geladen. Laden Sie weitere Akten.', retry: 'Erneut versuchen', error: 'Die Akten konnten nicht geladen werden.', searchLabel: 'Gerichtsakte suchen', searchPlaceholder: 'Aktenzeichen oder Titel', search: 'Akten suchen', clearSearch: 'Aktensuche zurücksetzen', noMatches: 'Keine zugängliche offene Gerichtsakte entspricht der Suche.' },
  pl: { more: 'Wczytaj więcej spraw', nextHint: 'Nie wczytano jeszcze żadnej otwartej sprawy. Wczytaj więcej spraw.', retry: 'Spróbuj ponownie', error: 'Nie udało się wczytać spraw.', searchLabel: 'Znajdź sprawę sądową', searchPlaceholder: 'Sygnatura lub tytuł sprawy', search: 'Szukaj spraw', clearSearch: 'Wyczyść wyszukiwanie spraw', noMatches: 'Żadna dostępna otwarta sprawa nie odpowiada wyszukiwaniu.' },
} as const;
const inboxLoadCopy = {
  cs: { unavailable: 'Žádosti se nepodařilo načíst.', denied: 'Přístup k žádostem není povolen.', retry: 'Zkusit znovu', loading: 'Načítám žádosti…' },
  en: { unavailable: 'Unable to load requests.', denied: 'Request access denied.', retry: 'Try again', loading: 'Loading requests…' },
  de: { unavailable: 'Die Anfragen konnten nicht geladen werden.', denied: 'Zugriff auf Anfragen verweigert.', retry: 'Erneut versuchen', loading: 'Anfragen werden geladen…' },
  pl: { unavailable: 'Nie udało się wczytać wniosków.', denied: 'Brak dostępu do wniosków.', retry: 'Spróbuj ponownie', loading: 'Wczytywanie wniosków…' },
} as const;
const replyRevisionCopy = {
  cs: { changed: 'Žádost se mezitím změnila. Rozpracovaná odpověď zůstala. Zkontrolujte aktuální stav a historii před odesláním.', confirm: 'Pokračovat s aktuální verzí' },
  en: { changed: 'This request changed while you were writing. Your draft is still here. Review the current status and history before sending.', confirm: 'Continue with the current version' },
  de: { changed: 'Die Anfrage wurde inzwischen geändert. Ihr Entwurf bleibt erhalten. Prüfen Sie vor dem Senden den aktuellen Status und Verlauf.', confirm: 'Mit der aktuellen Version fortfahren' },
  pl: { changed: 'Wniosek zmienił się w trakcie pisania. Szkic został zachowany. Przed wysłaniem sprawdź stan i historię wniosku.', confirm: 'Kontynuuj z aktualną wersją' },
} as const;
const CASE_PAGE_SIZE = 20;
const legalInboxLocale = (locale: string) => locale === 'cs' || locale === 'de' || locale === 'pl' ? locale : 'en';
const legalInboxTranslator = (locale: ReturnType<typeof legalInboxLocale>) =>
  (c: string, e: string, d: string, p: string) => locale === 'cs' ? c : locale === 'de' ? d : locale === 'pl' ? p : e;

export default function LegalRequestInboxPage() {
  const params=useParams(),eventId=params.eventId as string;
  const {currentUser,viewAs}=useAuth();
  const scope = JSON.stringify([eventId, currentUser?.user.id, viewAs?.id,
    currentUser?.memberships.find(membership => membership.eventId === eventId),
    currentUser?.platformPermissions]);
  return <LegalRequestInbox key={scope} eventId={eventId}/>;
}
function LegalRequestInbox({eventId}:{eventId:string}) {
  const {locale,formatTime,formatDate}=usePreferences();
  const {hasPermission,viewAs,loading:authLoading}=useAuth();
  const mayRead=hasPermission('court.request.read',eventId);
  const mayCreate=!viewAs&&mayRead&&hasPermission('court.request.create',eventId)&&hasPermission('court.read',eventId);
  const [composer,setComposer]=useState(false),[caseId,setCaseId]=useState(''),[cases,setCases]=useState<CourtCaseListItemDto[]|null>(null);
  const [caseError,setCaseError]=useState(false),[caseLoading,setCaseLoading]=useState(false);
  const [casePage,setCasePage]=useState(1),[hasMoreCases,setHasMoreCases]=useState(false);
  const [caseRetry,setCaseRetry]=useState(0);
  const [caseSearchInput,setCaseSearchInput]=useState(''),[caseSearch,setCaseSearch]=useState('');
  const composeRegion = useRef<HTMLElement>(null);
  const composeToggle = useRef<HTMLButtonElement>(null);
  const emptyComposeToggle = useRef<HTMLButtonElement>(null);
  const composerOrigin = useRef<'header' | 'empty' | null>(null);
  const searchField = useRef<HTMLInputElement>(null);
  const openComposer = (origin: 'header' | 'empty') => {
    composerOrigin.current = origin;
    setCaseId(''); setCaseSearchInput(''); setCaseSearch('');
    setCases(null); setCasePage(1); setHasMoreCases(false);
    setCaseError(false); setCaseLoading(true); setComposer(true);
  };
  const searchCases = (value: string) => {
    if (caseId || caseLoading) return;
    const q = value.trim();
    setCaseSearchInput(q);
    if (q === caseSearch) return;
    setCases(null); setCasePage(1); setHasMoreCases(false);
    setCaseError(false); setCaseLoading(true); setCaseSearch(q);
  };
  const closeComposer = () => { setComposer(false); setCaseId(''); };
  useEffect(() => {
    if (!mayCreate) { composerOrigin.current = null; return; }
    if (composer) {
      composeRegion.current?.focus();
    } else if (composerOrigin.current) {
      const opener = composerOrigin.current === 'empty' ? emptyComposeToggle.current : composeToggle.current;
      composerOrigin.current = null;
      (opener ?? composeToggle.current)?.focus();
    }
  }, [composer, mayCreate]);
  useEffect(() => {
    if (!composer || !mayCreate) return;
    let active = true;
    setCaseLoading(true);
    setCaseError(false);
    void apiClient.listCourtCases(eventId, { page: casePage, limit: CASE_PAGE_SIZE, q: caseSearch }).then(result => {
      if (!active) return;
      if (!result.ok || !result.data || result.data.page !== casePage) throw new Error('Unable to load case page');
      const { items, total, page, limit } = result.data;
      const open = items.filter(row => row.eventId === eventId && row.status !== 'CLOSED');
      setCases(previous => Array.from(new Map([...(casePage === 1 ? [] : previous ?? []), ...open].map(row => [row.id, row])).values()));
      setHasMoreCases(items.length > 0 && page * limit < total);
    }).catch(() => {
      if (active) setCaseError(true);
    }).finally(() => {
      if (active) setCaseLoading(false);
    });
    return () => { active = false; };
  }, [composer, mayCreate, eventId, casePage, caseRetry, caseSearch]);
  const display=(value:string)=>legalRequestLabel(locale,value);
  const search = useSearchParams();
  const workReturnHref = myWorkDetailReturnHref(eventId, search);
  const target = search.get('request')?.toLowerCase() ?? null;
  const requestId = target && /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/.test(target) ? target : undefined;
  const [selectedId, setSelectedId] = useState('');
  const focusedTarget = useRef<string | null>(null);
  const [draftIds, setDraftIds] = useState<string[]>([]);
  const queue = useRef<HTMLDivElement>(null);
  const detail = useRef<HTMLElement>(null);
  const [requests,setRequests]=useState<InboxRequest[]>([]);
  const [loading,setLoading]=useState(true),[error,setError]=useState<'unavailable' | 'denied' | null>(null);
  const [moreFilters,setMoreFilters] = useState(false);
  const [status,setStatus]=useState('ALL'),[query,setQuery]=useState('');
  const [refresh,setRefresh]=useState(0);
  const reload = () => { setLoading(true); setRefresh(value => value + 1); };
  const [kind,setKind]=useState('ALL'),[deadline,setDeadline]=useState('ALL');
  useEffect(() => {
    setSelectedId('');
    setStatus('ALL'); setKind('ALL'); setDeadline('ALL'); setQuery('');
    focusedTarget.current = null;
  }, [target]);
  const [now,setNow]=useState(()=>Date.now());
  useEffect(()=>{const timer=window.setInterval(()=>setNow(Date.now()),60000);return()=>window.clearInterval(timer);},[]);
  useEffect(()=>{
    if(authLoading||!mayRead)return;
    let active=true;
    const controller=new AbortController();
    const fail = (status?: number) => {
      if (!active || controller.signal.aborted) return;
      const denied = status === 401 || status === 403 || status === 404;
      setError(denied ? 'denied' : 'unavailable');
      if (denied) { setDraftIds([]); setSelectedId(''); setRequests([]); setComposer(false); setCaseId(''); setCases(null); }
    };
    setLoading(true);
    void apiClient.listLegalRequests(eventId, controller.signal, requestId).then(res=>{
      if (!active || controller.signal.aborted) return;
      if (!res.ok || !Array.isArray(res.data)) { fail(res.status); return; }
      const rows = res.data.filter(row => row?.eventId === eventId);
      setRequests(rows);
      setDraftIds(ids => ids.filter(id => rows.some(row => row.id === id && row.canRespond)));
      setError(null);
      setNow(Date.now());
    }).catch(() => fail()).finally(()=>{if(active)setLoading(false)});
    return ()=>{active=false;controller.abort();};
  },[eventId,refresh,authLoading,mayRead,requestId]);
  const visible=useMemo(()=>legalRequestQueue(requests,{status,kind,query,deadline},now) as InboxRequest[],[requests,status,kind,query,deadline,now]);
  const counts=legalRequestCounts(requests,now);
  const copyLocale = legalInboxLocale(locale);
  const tr4 = legalInboxTranslator(copyLocale);
  const copy = emptyCopy[copyLocale];
  const picker = casePickerCopy[copyLocale];
  const loadCopy = inboxLoadCopy[copyLocale];
  const canEdit = !loading && !error;
  const hasSavedRows = requests.length > 0 && error !== 'denied';
  const hasFilters = status !== 'ALL' || kind !== 'ALL' || deadline !== 'ALL' || query.length > 0;
  // A stale or inaccessible link must not open the first unrelated reply form.
  const followLink = target !== null && !selectedId && !hasFilters;
  const req = followLink
    ? visible.find(row => row.id === requestId)
    : visible.find(row => row.id === selectedId) ?? visible[0];
  useEffect(() => {
    if (!followLink || !canEdit || !requestId || req?.id !== requestId || focusedTarget.current === requestId) return;
    focusedTarget.current = requestId;
    queue.current?.querySelector('[aria-current="true"]')?.scrollIntoView({ block: 'nearest' });
    detail.current?.focus();
  }, [followLink, canEdit, requestId, req?.id]);
  const returnToQueue = () => queue.current?.querySelector<HTMLButtonElement>('[aria-current="true"]')?.focus();
  const draftLabel = tr4('Koncept','Draft','Entwurf','Szkic');
  const newTab = tr4('Nová karta','New tab','Neuer Tab','Nowa karta');
  const cachedNotice = tr4(
    'Zobrazuji naposledy načtené žádosti. Odpovědi půjdou odeslat po obnovení.',
    'Showing the last loaded requests. You can submit replies after refreshing.',
    'Zuletzt geladene Anfragen werden angezeigt. Antworten sind nach der Aktualisierung möglich.',
    'Widoczne są ostatnio wczytane wnioski. Odpowiedź można wysłać po odświeżeniu.',
  );
  const scopeSupportsOverdue = (value: string) => ['ALL', 'PENDING', 'OPEN', 'IN_PROGRESS'].includes(value);
  const selectStatus = (value: string) => {
    setStatus(value);
    if (!scopeSupportsOverdue(value)) setDeadline('ALL');
  };
  const selectDeadline = (value: string) => {
    if (value === 'OVERDUE' && !scopeSupportsOverdue(status)) setStatus('PENDING');
    setDeadline(value);
  };
  const overdueLabel = tr4('Po termínu','Overdue','Überfällig','Po terminie');
  const shortcuts = [
    { key: 'ALL', count: counts.total, label: display('ALL') },
    { key: 'PENDING', count: counts.pending, label: display('PENDING') },
    { key: 'OVERDUE', count: counts.overdue, label: overdueLabel },
    { key: 'FULFILLED', count: counts.fulfilled, label: display('FULFILLED') },
  ];
  const clearFilters = () => {
    setStatus('ALL'); setKind('ALL'); setDeadline('ALL'); setQuery('');
    searchField.current?.focus();
  };
  if(authLoading)return <AppShell><p role="status">{tr4('Načítám…','Loading…','Wird geladen…','Ładowanie…')}</p></AppShell>;
  if(!mayRead)return <AppShell><p role="alert">{tr4('Přístup k žádostem není povolen.','Request access denied.','Zugriff auf Anfragen verweigert.','Brak dostępu do wniosków.')}</p></AppShell>;
  return <AppShell title={tr4('Žádosti o důkazy a posudky','Evidence and expert requests','Beweis- und Gutachtenanfragen','Wnioski o dowody i opinie')} breadcrumbs={[{label:tr4('Operativa','Operations','Betrieb','Operacje'),href:'/events/'+eventId+'/overview'},
    {label:tr4('Právní spolupráce','Legal collaboration','Rechtliche Zusammenarbeit','Współpraca prawna')}]}>
    <div className="legal-inbox-workspace">
      <header style={{display:'flex',gap:12,alignItems:'center',flexWrap:'wrap',justifyContent:'space-between'}}>
        <div>
          <h2 style={{display:'flex',gap:9,alignItems:'center',fontSize:16}}><FileText size={22}/>
            {tr4('Žádosti státního zástupce a soudu','Prosecution and court requests','Anfragen von Staatsanwaltschaft und Gericht','Wnioski prokuratury i sądu')}</h2>
        </div>
        <div className="legal-inbox-actions">
          {workReturnHref && <Link className="btn btn-secondary" href={workReturnHref}>
            <ArrowLeft size={14} aria-hidden="true"/>{myWorkReturnLabel[copyLocale]}
          </Link>}
          {!viewAs&&mayRead&&error!=='denied'&&<Link className="btn btn-secondary" href={'/events/'+eventId+'/legal-library'}>{tr4('Právní rešerše','Legal research','Rechtsrecherche','Kwerenda prawna')}</Link>}
        {mayCreate&&error!=='denied'&&<button ref={composeToggle} type="button" className="btn btn-primary" aria-expanded={composer} aria-controls={composer ? 'legal-request-composer' : undefined} disabled={!composer && !canEdit} onClick={composer ? closeComposer : () => openComposer('header')}><Plus size={15} aria-hidden="true"/>{composer ? copy.close : copy.newRequest}</button>}
        <button type="button" className="btn btn-secondary" disabled={loading}
          onClick={reload}><RefreshCw size={15}/> {tr4('Obnovit','Refresh','Aktualisieren','Odśwież')}</button></div>
      </header>
      {mayCreate&&error!=='denied'&&composer&&<section ref={composeRegion} id="legal-request-composer" tabIndex={-1} className="legal-inbox-composer" aria-label={copy.newRequest} inert={!canEdit}>
        <form className="legal-inbox-actions" role="search" aria-label={picker.searchLabel} style={{ marginBottom: 12 }}
          onSubmit={e=>{ e.preventDefault(); searchCases(caseSearchInput); }}>
          <input type="search" className="field-input" aria-label={picker.searchLabel} placeholder={picker.searchPlaceholder}
            style={{ flex: '1 1 220px', minWidth: 0, maxWidth: 400 }} value={caseSearchInput} maxLength={120}
            disabled={Boolean(caseId)} onChange={e=>setCaseSearchInput(e.target.value)} />
          <button type="submit" className="btn btn-secondary" disabled={Boolean(caseId) || caseLoading || caseSearchInput.trim()===caseSearch}>{picker.search}</button>
          {caseSearch && !caseId && <button type="button" className="btn btn-secondary" disabled={caseLoading} onClick={()=>searchCases('')}>{picker.clearSearch}</button>}
        </form>
        <label><span id="legal-request-case-label">{tr4('Soudní spis','Judicial case','Gerichtsakte','Sprawa sądowa')}</span><select aria-labelledby="legal-request-case-label" className="field-input" value={caseId} onChange={e=>setCaseId(e.target.value)} disabled={!cases?.length}><option value="">{tr4('Vyberte spis','Select a case','Akte auswählen','Wybierz sprawę')}</option>{cases?.map(row=><option key={row.id} value={row.id}>{row.courtCaseNumber} · {row.title}</option>)}</select></label>
        {caseError && <p role="alert">{picker.error} <button type="button" className="btn btn-secondary" onClick={() => { setCaseLoading(true); setCaseRetry(v => v + 1); }}>{picker.retry}</button></p>}
        {caseLoading && <p role="status">{tr4('Načítám spisy…','Loading cases…','Akten werden geladen…','Ładowanie spraw…')}</p>}
        {cases?.length===0 && !caseLoading && !caseError && (
          hasMoreCases ? <p>{picker.nextHint}</p>
            : <p>{caseSearch ? picker.noMatches : tr4('Nemáte dostupný otevřený soudní spis.','No accessible open judicial case.','Keine zugängliche offene Gerichtsakte.','Brak dostępnej otwartej sprawy sądowej.')} <Link href={'/events/'+eventId+'/court'}>{tr4('Otevřít soudní agendu','Open court workspace','Gerichtsbereich öffnen','Otwórz moduł sądowy')}</Link></p>
        )}
        {hasMoreCases && !caseError && <button type="button" className="btn btn-secondary" disabled={caseLoading} onClick={() => { setCaseLoading(true); setCasePage(v => v + 1); }}>{picker.more}</button>}
        {caseId&&cases?.some(row=>row.id===caseId)&&<CourtRequestsPanel key={caseId} eventId={eventId} courtCaseId={caseId} composeOnly onChanged={reload}/>}
      </section>}
      <div style={{display: composer && !error ? 'none' : 'contents'}}>
      <div className="legal-inbox-shortcuts"  role="group" aria-label={tr4('Rychlé filtry','Quick filters','Schnellfilter','Szybkie filtry')}>
        {shortcuts.map(({label,count,key})=><button type="button" key={key} className="btn btn-secondary"
          aria-pressed={key==='OVERDUE' ? deadline==='OVERDUE' && (status==='ALL'||status==='PENDING') : status===key&&deadline==='ALL'}
          onClick={()=>{setStatus(key==='OVERDUE'?'PENDING':key);setDeadline(key==='OVERDUE'?'OVERDUE':'ALL');}}>
          {label}{!loading&&!error ? ' · '+count : ''}
        </button>)}
      </div>
      <div className="legal-inbox-actions">
        <label className="legal-inbox-search" style={{display:"grid",gap:4,flex:"1 1 16rem",minWidth:0}}>
          {tr4('Hledat','Search','Suchen','Szukaj')}
          <input ref={searchField} className="field-input" value={query} type="search" onChange={e=>setQuery(e.target.value)}
            placeholder={tr4('Předmět nebo typ žádosti…','Request subject or type…','Betreff oder Art der Anfrage…','Temat lub rodzaj wniosku…')}/>
        </label>
        <button type="button" className="btn btn-secondary" aria-expanded={moreFilters} aria-controls="legal-extra-filters"
          onClick={() => setMoreFilters(v => !v)}>
          {tr4('Další filtry','More filters','Weitere Filter','Więcej filtrów')}
          {!moreFilters && [status !== 'ALL', kind !== 'ALL', deadline !== 'ALL'].some(Boolean) &&
            ' · ' + [status, kind, deadline].filter(v => v !== 'ALL').map(v => v === 'OVERDUE' ? overdueLabel : display(v)).join(' · ')}
        </button>
        {hasFilters && visible.length > 0 && <button type="button" className="btn btn-secondary" onClick={clearFilters}>{copy.clear}</button>}
      </div>
      <div id="legal-extra-filters" hidden={!moreFilters}>
        <div className="legal-inbox-filters">
        <label>
          <span id="legal-filter-status">{tr4('Stav','Status','Status','Status')}</span>
          <select aria-labelledby="legal-filter-status" className="field-input" value={status} onChange={e=>selectStatus(e.target.value)}>
            {['ALL','PENDING','OPEN','IN_PROGRESS','FULFILLED','DECLINED','CANCELLED'].map(value=>
              <option key={value} value={value}>{display(value)}</option>)}
          </select>
        </label>
        <label><span id="legal-filter-kind">{tr4('Typ podkladu','Material type','Unterlagenart','Rodzaj materiału')}</span><select aria-labelledby="legal-filter-kind" className="field-input" value={kind} onChange={e=>setKind(e.target.value)}>{['ALL','EVIDENCE','DOCUMENT','FORENSIC_REPORT','LAB_REPORT','MEDICAL_REPORT','EXPERT_OPINION','OTHER'].map(value=><option key={value} value={value}>{display(value)}</option>)}</select></label>
        <label><span id="legal-filter-deadline">{tr4('Termín','Deadline','Frist','Termin')}</span><select aria-labelledby="legal-filter-deadline" className="field-input" value={deadline} onChange={e=>selectDeadline(e.target.value)}><option value="ALL">{display('ALL')}</option><option value="OVERDUE">{overdueLabel}</option></select></label>
        </div>
      </div>
      {!loading&&!error&&<p role="status">{visible.length} / {counts.total} {tr4('žádostí','requests','Anfragen','wniosków')}</p>}
      {!loading&&error&&<div role="alert" className="legal-inbox-empty"><strong>{loadCopy[error]}</strong>{error==='unavailable'&&<>{hasSavedRows&&<p>{cachedNotice}</p>}<button type="button" className="btn btn-secondary" onClick={reload}>{loadCopy.retry}</button></>}</div>}
      {loading&&<p role="status">{loadCopy.loading}</p>}
      {canEdit && followLink && !req && <p role="alert">{tr4(
        'Odkazovaná žádost není dostupná.', 'The linked request is unavailable.',
        'Die verlinkte Anfrage ist nicht verfügbar.', 'Wskazany wniosek jest niedostępny.',
      )}</p>}
      {canEdit&&visible.length===0&&!followLink
        ?<div className="legal-inbox-empty"><FileText size={28} aria-hidden="true"/>
          <strong>{counts.total > 0 ? copy.filtered : copy.empty}</strong>
          <p>{counts.total > 0 ? copy.adjust : mayCreate ? copy.createHint : copy.readHint}</p>
          {hasFilters && <button type="button" className="btn btn-secondary" onClick={clearFilters}>{copy.clear}</button>}
          {counts.total === 0 && mayCreate && !composer && <button type="button" className="btn btn-primary" ref={emptyComposeToggle} onClick={() => openComposer('empty')}>{copy.newRequest}</button>}
        </div>
        :null}
      {hasSavedRows && <div className={styles.split} hidden={visible.length === 0}>
        <div ref={queue} className={styles.queue} role="group"
          aria-label={tr4('Seznam žádostí','Request list','Anfrageliste','Lista wniosków')}>
          {visible.map((row,index) => <article key={row.id} className="legal-inbox-request">
            <button type="button" className={styles.row} aria-current={row.id === req?.id}
              aria-controls="legal-request-detail"
              onClick={() => {
                setSelectedId(row.id);
                detail.current?.focus();
                detail.current?.scrollIntoView({block:'nearest'});
              }}
              onKeyDown={e => {
                const next = e.key === 'ArrowDown' ? index + 1 : e.key === 'ArrowUp' ? index - 1 :
                  e.key === 'Home' ? 0 : e.key === 'End' ? visible.length - 1 : null;
                if (next === null || e.altKey || e.ctrlKey || e.metaKey) return;
                e.preventDefault();
                const target = visible[next];
                if (!target) return;
                setSelectedId(target.id);
                queue.current?.querySelectorAll('button')[next]?.focus();
              }}>
              <span className={styles.meta}>
                <span>{display(row.kind)}</span>
                {draftIds.includes(row.id) && <b>{draftLabel}</b>}
              </span>
              <strong>{row.subject}</strong>
              <span className={styles.meta}>
                <span>{display(row.status)}</span>
                {row.dueAt && <span className={requestOverdue(row,now) ? styles.late : undefined}>
                  {requestOverdue(row,now) && overdueLabel+' · '}{formatDate(row.dueAt)}
                </span>}
              </span>
            </button>
          </article>)}
        </div>
        <section ref={detail} id="legal-request-detail" className={styles.detail} tabIndex={-1}
          aria-labelledby={req ? 'legal-request-title' : undefined} onKeyDown={e => {
            if (e.key === 'Escape' && e.currentTarget === e.target) returnToQueue();
          }}>
          {req && <div className={styles.record} key={req.id}>
            <div className={styles.tools}>
              <button type="button" className="btn btn-secondary btn-sm" onClick={returnToQueue}>
                <ArrowLeft size={14} aria-hidden="true"/>{tr4('Zpět na seznam','Back to list','Zurück zur Liste','Wróć do listy')}
              </button>
              {canEdit && req.canOpenCase!==false && req.courtCaseId && <Link className="btn btn-secondary btn-sm"
                target={viewAs ? undefined : '_blank'} rel="noopener noreferrer" title={viewAs ? undefined : newTab}
                href={'/events/'+eventId+'/court/'+req.courtCaseId+'?'+new URLSearchParams({tab:'requests',request:req.id}).toString()}>
                {tr4('Otevřít žádost v soudním spisu','Open in judicial case','In der Gerichtsakte öffnen','Otwórz w sprawie sądowej')}
                {!viewAs && <ArrowUpRight size={14} aria-hidden="true"/>}
              </Link>}
            </div>
            <h3 id="legal-request-title">{display(req.kind)} · {req.subject}</h3>
            <div className={styles.meta}>
              <strong>{display(req.status)}</strong>
              <span>{formatTime(req.createdAt)}</span>
              <span>{tr4('Revize','Revision','Version','Wersja')} {req.revision} · {tr4('Vyjádření','Replies','Antworten','Odpowiedzi')}: {req.history.length}</span>
            </div>
            {req.dueAt && <p className={requestOverdue(req,now) ? styles.late : undefined}>{tr4('Termín','Due','Frist','Termin')}: {formatTime(req.dueAt)}{requestOverdue(req,now)?' · '+overdueLabel:''}</p>}
            <p style={{whiteSpace:'pre-wrap'}}>{req.details}</p>
            <RequestDeliveryHistory eventId={eventId} request={req}/>
          </div>}
          {/* Only the active reply and in-memory drafts stay mounted, including across empty filters. */}
          {!viewAs && requests.filter(row => row.canRespond && (row.id === req?.id || draftIds.includes(row.id))).map(row =>
            <div key={row.id} hidden={row.id !== req?.id}>
              <AssignedReply eventId={eventId} request={row} stale={!canEdit}
                onStart={() => setDraftIds(ids => ids.includes(row.id) ? ids : [...ids,row.id])}
                onClear={() => setDraftIds(ids => ids.filter(id => id !== row.id))}
                onSaved={reload}/>
            </div>
          )}
        </section>
      </div>}
      </div>
    </div>
  </AppShell>;
}

function AssignedReply({eventId,request,onStart,onClear,onSaved,stale}:{eventId:string;request:CourtRequestItem;onStart:()=>void;onClear:()=>void;onSaved:()=>void;stale:boolean}){
 const {locale}=usePreferences(),{hasPermission,viewAs}=useAuth();
 const copyLocale=legalInboxLocale(locale),tr4=legalInboxTranslator(copyLocale);
 const [open,setOpen]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState(''),[response,setResponse]=useState(''),[linkedId,setLinkedId]=useState(''),[status,setStatus]=useState<'IN_PROGRESS'|'FULFILLED'|'DECLINED'>('FULFILLED');
 const [reviewedRevision,setReviewedRevision]=useState<number|null>(null);
 const revisionChanged=reviewedRevision!==null&&reviewedRevision!==request.revision;
 const revisionCopy=replyRevisionCopy[copyLocale];
 const replyField=useRef<HTMLTextAreaElement>(null);
 const lock=useRef(false),alive=useRef(true);
 useEffect(()=>{alive.current=true;return()=>{alive.current=false;};},[]);
 const allowed=!viewAs&&request.canRespond&&request.eventId===eventId&&hasPermission('court.request.respond',eventId)&&hasPermission('court.request.read',eventId);
 if(!allowed)return null;
 async function save(){
  if(!allowed||stale||revisionChanged||reviewedRevision===null||lock.current||response.trim().length<5)return;
  lock.current=true;setBusy(true);setError('');
  try{
   const result=await apiClient.replyAssignedLegalRequest(eventId,request.id,{expectedRevision:reviewedRevision,status,response:response.trim(),linkedResourceId:linkedId||undefined});
   if(!alive.current)return;
   if(!result.ok||result.data?.id!==request.id||result.data.eventId!==eventId)throw Error(result.error||tr4('Odpověď se nepodařilo uložit.','Unable to save response.','Die Antwort konnte nicht gespeichert werden.','Nie udało się zapisać odpowiedzi.'));
   setOpen(false);setResponse('');setLinkedId('');setReviewedRevision(null);setStatus('FULFILLED');onClear();onSaved();
  }catch(cause){if(alive.current)setError(cause instanceof Error?cause.message:tr4('Odpověď se nepodařilo uložit.','Unable to save response.','Die Antwort konnte nicht gespeichert werden.','Nie udało się zapisać odpowiedzi.'));}
  finally{lock.current=false;if(alive.current)setBusy(false);}
 }
 if(!open)return <button type="button" className="btn btn-primary" style={{justifySelf:'start'}} disabled={stale} onClick={()=>{setReviewedRevision(previous=>previous??request.revision);setOpen(true);onStart();}}>{tr4('Vyřídit žádost','Respond to request','Auf Anfrage antworten','Odpowiedz na wniosek')}</button>;
 return <form className="legal-inbox-composer" onSubmit={e=>{e.preventDefault();void save();}}>
  {revisionChanged&&<div>
    <p role="alert">{revisionCopy.changed}</p>
    <button type="button" className="btn btn-secondary" disabled={busy||stale} onClick={()=>{
      setReviewedRevision(request.revision);
      setError('');
      replyField.current?.focus();
    }}>{revisionCopy.confirm}</button>
  </div>}
  <label>{tr4('Stav odpovědi','Response status','Antwortstatus','Status odpowiedzi')}<select className="field-input" value={status} disabled={busy||stale} onChange={e=>setStatus(e.target.value as typeof status)}>{(['IN_PROGRESS','FULFILLED','DECLINED'] as const).map(s=><option key={s} value={s}>{legalRequestLabel(locale,s)}</option>)}</select></label>
  <label style={{maxWidth:'none'}}>{tr4('Odpověď / závěr','Response / conclusion','Antwort / Ergebnis','Odpowiedź / wnioski')}<textarea ref={replyField} aria-label={tr4('Odpověď / závěr','Response / conclusion','Antwort / Ergebnis','Odpowiedź / wnioski')} className="field-input" value={response} required minLength={5} maxLength={8000} rows={4} disabled={busy||stale} onChange={e=>setResponse(e.target.value)}/></label>
  <ResourcePicker eventId={eventId} value={linkedId} onChange={setLinkedId} courtRequestKind={request.kind} types={legalAttachmentType(request.kind)??'document,evidence,lab_analysis,forensic_analysis,medical_encounter'} label={tr4('Přiložit dostupný podklad','Attach accessible record','Verfügbare Unterlage anhängen','Dołącz dostępny materiał')} disabled={busy||stale}/>
  {error&&<p role="alert">{error}</p>}
  <div className="legal-inbox-actions"><button className="btn btn-primary" disabled={busy||stale||revisionChanged||response.trim().length<5}>{tr4('Odeslat odpověď','Submit response','Antwort senden','Wyślij odpowiedź')}</button><button type="button" className="btn btn-secondary" disabled={busy} onClick={()=>{setOpen(false);if(!response&&!linkedId){setReviewedRevision(null);onClear();}}}>{tr4('Zrušit','Cancel','Abbrechen','Anuluj')}</button></div>
 </form>;
}
