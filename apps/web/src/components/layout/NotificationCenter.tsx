'use client';

import React, {useCallback,useEffect,useId,useRef,useState} from 'react';
import {Bell,Check,CheckCheck,ExternalLink,RefreshCw,X} from 'lucide-react';
import {useAuth} from '@/contexts/AuthContext';
import {useEvent} from '@/contexts/EventContext';
import {usePreferences} from '@/contexts/PreferencesContext';
import {apiClient} from '@/lib/api-client';
import {NotificationListResponseSchema,type NotificationItem,type NotificationListResponse} from '@cyris/contracts';
import styles from './NotificationCenter.module.css';
import {safeNotificationHref,notificationDetail,selectNotificationItems} from '@/lib/notification-navigation';
import type {NotificationView} from '@/lib/notification-navigation';

const emptyNotifications:NotificationListResponse={unreadCount:0,newItems:[],earlierItems:[]};

export function NotificationCenter(){
  const {t,formatTime}=usePreferences();
  const {selectedEvent}=useEvent();
  const {viewAs,user}=useAuth();
  // Never display cached receipts after a user, exercise or preview switch.
  const scopeKey=[user?.user.id??'',selectedEvent?.id??'',viewAs?.id??''].join(':');
  const scopeRef=useRef(scopeKey);
  scopeRef.current=scopeKey;
  const hostRef=useRef<HTMLDivElement>(null);
  const triggerRef=useRef<HTMLButtonElement>(null);
  const searchRef=useRef<HTMLInputElement>(null);
  const requestRef=useRef(0);
  const activeRef=useRef(false);
  const flightRef=useRef<{scope:string;promise:Promise<void>}|null>(null);
  const mutationRef=useRef<object|null>(null);
  const currentEventRef=useRef(selectedEvent?.id);
  currentEventRef.current=selectedEvent?.id;
  const titleId=useId();
  const panelId=useId();
  const [open,setOpen]=useState(false);
  const [data,setData]=useState<NotificationListResponse>(emptyNotifications);
  const [dataScope,setDataScope]=useState(scopeKey);
  const [loading,setLoading]=useState(true);
  const [loadError,setLoadError]=useState<'unavailable' | 'denied' | null>(null);
  const [actionError,setActionError]=useState(false);
  const [pending,setPending]=useState<string|null>(null);
  const [view,setView]=useState<NotificationView>('ALL');
  const [query,setQuery]=useState('');

  const reload=useCallback(async(fresh=false):Promise<void>=>{
    if(!activeRef.current||scopeRef.current!==scopeKey)return;
    const existing=flightRef.current;
    if(existing?.scope===scopeKey){
      await existing.promise;
      if(!fresh||!activeRef.current||scopeRef.current!==scopeKey)return;
      const newer=flightRef.current;
      if(newer?.scope===scopeKey&&newer!==existing)return newer.promise;
    }
    const eventId=selectedEvent?.id;
    const request=++requestRef.current;
    const run=async()=>{
    try{
      const res=await apiClient.getNotifications(eventId);
      if(request!==requestRef.current || currentEventRef.current!==eventId || scopeRef.current!==scopeKey)return;
      if(res.status===401 || res.status===403 || res.status===404){
        setData(emptyNotifications);
        setLoadError('denied');
        setActionError(false);
        return;
      }
      const parsed=NotificationListResponseSchema.safeParse(res.data);
      if(!res.ok || !parsed.success)throw new Error('Unverified notification response');
      setData(parsed.data);
      setDataScope(scopeKey);
      setLoadError(null);
    }catch{
      if(request===requestRef.current && currentEventRef.current===eventId && scopeRef.current===scopeKey){
        setLoadError(previous=>previous==='denied'?'denied':'unavailable');
      }
    }finally{
      if(request===requestRef.current && currentEventRef.current===eventId && scopeRef.current===scopeKey)setLoading(false);
    }
    };
    const flight={scope:scopeKey,promise:run()};
    flightRef.current=flight;
    try{await flight.promise;}finally{if(flightRef.current===flight)flightRef.current=null;}
  },[selectedEvent?.id,scopeKey]);

  useEffect(()=>{
    activeRef.current=true;
    mutationRef.current=null;
    setData(emptyNotifications);
    setDataScope(scopeKey);
    setLoading(true);
    setLoadError(null);
    setActionError(false);
    setPending(null);
    setView('ALL');setQuery('');
    void reload();
    const timer=window.setInterval(()=>{if(!document.hidden)void reload();},15000);
    const onVisibility=()=>{if(!document.hidden)void reload();};
    document.addEventListener('visibilitychange',onVisibility);
    return()=>{activeRef.current=false;requestRef.current++;flightRef.current=null;mutationRef.current=null;window.clearInterval(timer);document.removeEventListener('visibilitychange',onVisibility);};
  },[reload]);

  useEffect(()=>{
    if(!open)return;
    searchRef.current?.focus();
    function onPointerDown(event:PointerEvent){
      if(hostRef.current && !hostRef.current.contains(event.target as Node))setOpen(false);
    }
    function onKeyDown(event:KeyboardEvent){
      if(event.key==='Escape'){setOpen(false);triggerRef.current?.focus();}
    }
    document.addEventListener('pointerdown',onPointerDown);
    document.addEventListener('keydown',onKeyDown);
    return()=>{
      document.removeEventListener('pointerdown',onPointerDown);
      document.removeEventListener('keydown',onKeyDown);
    };
  },[open]);

  const isReadOnly=Boolean(viewAs);
  const busy=pending!==null;
  const actionsUnavailable=busy||loading||Boolean(loadError);

  async function mutate(key:string,request:()=>Promise<{ok:boolean;error?:string}>){
    if(actionsUnavailable||mutationRef.current||isReadOnly||!activeRef.current||scopeRef.current!==scopeKey)return;
    const token={};mutationRef.current=token;
    const current=()=>activeRef.current&&scopeRef.current===scopeKey&&mutationRef.current===token;
    setPending(key);setActionError(false);
    try{
      const result=await request();
      if(!result.ok)throw new Error(result.error||'Notification update failed');
      if(current())await reload(true);
    }catch{
      if(current())setActionError(true);
    }finally{
      if(current()){mutationRef.current=null;setPending(null);}
    }
  }

  function itemTitle(item:NotificationItem):string {
    const p=item.templateParams||{};
    const ref=p.taskNumber==null?'TASK':String(p.taskNumber);
    switch(item.templateKey){
      case 'platform.health.degraded':return (typeof p.service==='string'?p.service+' · ':'')+'CYRIS — '+t('notification.platformHealth');
      case 'task.assigned':return t('notification.taskAssigned',{taskNumber:ref});
      case 'briefing.new':return t('notification.briefingNew');
      case 'briefing.requiresAcknowledgement':return t('notification.briefingAck');
      case 'evidence.custody.receipt':return t('notification.receiptRequired');
      case 'evidence.custody.resolved':return p.status==='ACCEPTED'?t('notification.receiptConfirmed'):p.status==='CANCELLED'?t('notification.dispatchCancelled'):t('notification.unknownStatus');
      case 'evidence.transfer':return t('notification.evidenceTransfer');
      case 'lab.ready':return t('notification.labReady');
      case 'forensics.assigned':return String(p.analysisNumber??'FOR')+' · '+t('notification.forensicAssigned');
      case 'forensics.request.status':{
        const status=p.status;
        const label=status==='ACCEPTED'?t('notification.forensicStatus.ACCEPTED'):status==='IN_PROGRESS'?t('notification.forensicStatus.IN_PROGRESS'):status==='COMPLETED'?t('notification.forensicStatus.COMPLETED'):status==='APPROVED'?t('notification.forensicStatus.APPROVED'):status==='REJECTED'?t('notification.forensicStatus.REJECTED'):status==='CANCELLED'?t('notification.forensicStatus.CANCELLED'):status==='REQUESTED'?t('notification.forensicStatus.REQUESTED'):t('notification.unknownStatus');
        return String(p.analysisNumber??'FOR')+' · '+label;
      }
      case 'lab.request.status':{
        const status=p.status;
        const label=status==='ACCEPTED'?t('notification.labStatus.ACCEPTED'):status==='IN_PROGRESS'?t('notification.labStatus.IN_PROGRESS'):status==='COMPLETED'?t('notification.labStatus.COMPLETED'):status==='APPROVED'?t('notification.labStatus.APPROVED'):status==='REJECTED'?t('notification.labStatus.REJECTED'):status==='CANCELLED'?t('notification.labStatus.CANCELLED'):status==='REQUESTED'?t('notification.labStatus.REQUESTED'):t('notification.unknownStatus');
        return String(p.analysisNumber??'—')+' · '+label;
      }
      case 'lab.assigned':return String(p.analysisNumber??'LAB')+' · '+t('notification.labAssigned');
      case 'medical.handoff':
      case 'medical.assignment':return t('notification.medicalAssign');
      case 'court.request.created':return t('notification.courtRequestCreated');
      case 'court.request.responded':return t('notification.courtRequestResponded');
      case 'command.defcon':return 'DEFCON '+String(p.level??'?');
      case 'exercise.broadcast':return typeof p.title==='string'?p.title:t('notification.title');
      default:return t('notification.unknown');
    }
  }

  function renderItem(item:NotificationItem,isNew:boolean){
    const p=item.templateParams||{};
    const detailText=notificationDetail(item);
    const kind=item.templateKey==='exercise.broadcast'&&typeof p.kind==='string' ? p.kind : '';
    const kindKey=kind==='URGENT'?'notification.broadcastUrgent'
      :kind==='INSTRUCTION'?'notification.broadcastInstruction'
      :kind==='UPDATE'?'notification.broadcastUpdate'
      :kind==='INFO'?'notification.broadcastInfo':null;
    const href=safeNotificationHref(item.actionUrl);
    return <li key={item.id} className={isNew?styles.unreadItem:styles.item}>
      <div className={styles.itemTop}>
        <div className={styles.itemMeta}>
          <span className={styles.severity} data-severity={item.severity} aria-hidden="true"/>
          <span>{item.severity==='URGENT'?t('notification.severity.URGENT'):item.severity==='ACTION'?t('notification.severity.ACTION'):t('notification.severity.INFO')}</span>
          <time dateTime={item.createdAt}>{formatTime(item.createdAt)}</time>
          {kindKey&&<span className={styles.itemKind}>{t(kindKey)}</span>}
        </div>
        {!isReadOnly&&<div className={styles.itemActions}>
          {isNew&&<button type="button" aria-label={t('action.markRead')}
            title={t('action.markRead')} disabled={actionsUnavailable}
            onClick={()=>void mutate(item.id,()=>apiClient.markNotificationRead(item.id))}>
            <Check size={15}/></button>}
          <button type="button" aria-label={t('action.dismiss')} title={t('action.dismiss')}
            disabled={actionsUnavailable} onClick={()=>void mutate(item.id,()=>apiClient.dismissNotification(item.id))}>
            <X size={15}/></button>
        </div>}
      </div>
      <p className={styles.itemTitle}>{itemTitle(item)}</p>
      {detailText&&<p className={styles.itemDetail}>{detailText}</p>}
      {href&&<a href={href} className={styles.actionLink} onClick={()=>setOpen(false)}>
        {t('action.open')} <ExternalLink size={12}/>
      </a>}
    </li>;
  }

  const visibleData=dataScope===scopeKey?data:emptyNotifications;
  const shownNew=selectNotificationItems(visibleData.newItems,view,query,itemTitle);
  const shownEarlier=selectNotificationItems(visibleData.earlierItems,view,query,itemTitle);
  const hasItems=visibleData.newItems.length>0||visibleData.earlierItems.length>0;
  const noMatches=shownNew.length===0&&shownEarlier.length===0;

  return <div className={styles.host} ref={hostRef}>
    <button ref={triggerRef} type="button" className={styles.trigger}
      aria-label={t('notification.openCenter')} title={t('notification.openCenter')}
      aria-expanded={open} aria-haspopup="dialog" aria-controls={open?panelId:undefined}
      onClick={()=>setOpen(v=>!v)}>
      <Bell size={16} aria-hidden="true"/>
      {visibleData.unreadCount>0&&!loadError&&<span className={styles.counter} aria-label={String(visibleData.unreadCount)}>
        {visibleData.unreadCount>99?'99+':visibleData.unreadCount}
      </span>}
    </button>
    {open&&<section id={panelId} className={styles.panel} role="dialog" aria-modal="false" aria-labelledby={titleId}>
      <header className={styles.header}>
        <h2 id={titleId}>{t('notification.title')}</h2>
        <div className={styles.headerActions}>
          {visibleData.unreadCount>0&&!isReadOnly&&view==='ALL'&&!query.trim()&&<button type="button" className={styles.markAll}
            disabled={actionsUnavailable} onClick={()=>void mutate('all',()=>apiClient.markAllNotificationsRead(selectedEvent?.id))}>
            <CheckCheck size={15} aria-hidden="true"/>
            <span>{t('action.markAllRead')}</span>
          </button>}
          <button type="button" className={styles.iconButton} aria-label={t('action.refresh')}
            title={t('action.refresh')} disabled={loading||busy} onClick={()=>void reload()}>
            <RefreshCw size={15}/>
          </button>
          <button type="button" className={styles.iconButton} aria-label={t('notification.closeCenter')}
            title={t('notification.closeCenter')} onClick={()=>{setOpen(false);triggerRef.current?.focus();}}>
            <X size={16}/>
          </button>
        </div>
      </header>
      {loadError&&<div role="alert" className={styles.error}>
        {t(loadError==='denied'?'notification.accessUnavailable':'notification.loadError')}
        <button type="button" onClick={()=>void reload()}>{t('state.retry')}</button>
      </div>}
      {actionError&&<div role="alert" className={styles.error}>
        {t('notification.actionError')}
        <button type="button" onClick={()=>setActionError(false)} aria-label={t('action.dismiss')}>
          <X size={14}/>
        </button>
      </div>}
      <div className={styles.filters}>
        <p className={styles.scope}>{selectedEvent?t('notification.scopeExercise',{name:selectedEvent.name}):t('notification.scopeAll')}</p>
        <div className={styles.filterButtons} role="group" aria-label={t('notification.filters')}>
          {([
            ['ALL','notification.filterAll'],['UNREAD','notification.filterUnread'],
            ['ATTENTION','notification.filterAttention'],
          ] as const).map(([key,label])=><button key={key} type="button"
            className={styles.filterButton} aria-pressed={view===key}
            data-active={view===key} onClick={()=>setView(key)}>
            {t(label)}{key==='UNREAD'&&!loadError&&visibleData.unreadCount>0?' ('+visibleData.unreadCount+')':''}
          </button>)}
        </div>
        <input ref={searchRef} type="search" className={styles.search} value={query}
          onChange={event=>setQuery(event.target.value)}
          aria-label={t('notification.search')} placeholder={t('notification.search')}/>
        <p className={styles.scope}>{t('notification.recent')}</p>
      </div>
      <div className={styles.body} aria-busy={loading}>
        {loading&&!hasItems
          ?<p className={styles.empty}>{t('state.loading')}</p>
          :!hasItems
            ?loadError==='denied'?null:<p className={styles.empty}>{loadError?t('notification.unavailable'):t('notification.empty')}</p>
            :noMatches
              ?<div className={styles.empty}>
                <p role="status">{loadError?t('notification.cachedNoMatches'):t('notification.noMatches')}</p>
                <button type="button" className={styles.filterButton} onClick={()=>{
                  setView('ALL');setQuery('');searchRef.current?.focus();
                }}>{t('notification.clearFilters')}</button>
              </div>
            :<>
              {shownNew.length>0&&<section aria-label={t('notification.new')}>
                <h3 className={styles.sectionTitle}>{t('notification.new')} ({shownNew.length})</h3>
                <ul className={styles.list}>{shownNew.map(item=>renderItem(item,true))}</ul>
              </section>}
              {shownEarlier.length>0&&<section aria-label={t('notification.earlier')}>
                <h3 className={styles.sectionTitle}>{t('notification.earlier')}</h3>
                <ul className={styles.list}>{shownEarlier.map(item=>renderItem(item,false))}</ul>
              </section>}
            </>}
      </div>
    </section>}
  </div>;
}
