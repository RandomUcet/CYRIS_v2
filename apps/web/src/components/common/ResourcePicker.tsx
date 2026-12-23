'use client';

import React, { useEffect, useId, useRef, useState } from 'react';
import { Search, X } from 'lucide-react';
import { apiClient } from '@/lib/api-client';
import { useAuth } from '@/contexts/AuthContext';
import { usePreferences } from '@/contexts/PreferencesContext';
import type { SearchResultItem,RegistryPickerTypes,RegistryPickerResult } from '@cyris/contracts';

const canonicalTypes:Record<string,RegistryPickerTypes>={person:'persons',organisation:'organisations','person,organisation':'persons,organisations',device:'devices',location:'locations',vehicle:'vehicles',weapon:'weapons',licence:'licences'};
function canonicalItem(item:RegistryPickerResult):SearchResultItem{
 return {id:item.id,canonicalId:item.id,type:item.entityType.slice(0,-1),title:item.label,subtitle:item.identifier??undefined,eventId:item.eventId,highlights:[],tags:[]};
}
interface ResourcePickerProps {
  eventId?: string;
  value: string;
  onChange: (value: string) => void;
  label: string;
  placeholder?: string;
  types?: string;
  courtRequestKind?: string;
  required?: boolean;
  disabled?: boolean;
}

export function ResourcePicker(props:ResourcePickerProps){
  const {currentUser,viewAs}=useAuth();
  return <PickerWorkspace key={[currentUser?.user.id??'',viewAs?.id??'',props.eventId??'',props.types??'',props.courtRequestKind??''].join(':')} {...props}/>;
}
function PickerWorkspace({
  eventId,
  value,
  onChange,
  label,
  placeholder,
  types,
  courtRequestKind,
  required,
  disabled,
}: ResourcePickerProps) {
  const { t } = usePreferences();
  const fieldId = useId();
  const listId = fieldId + '-options';
  const inputRef = useRef<HTMLInputElement>(null);
  const clearRef = useRef<HTMLButtonElement>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const restoreFocus = useRef(false);
  const [open, setOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);
  const registryTypes=types?canonicalTypes[types]:undefined;
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<SearchResultItem[]>([]);
  const [selected, setSelected] = useState<SearchResultItem | null>(null);
  const [loading, setLoading] = useState(false);
  const [resolving,setResolving]=useState(false);
  const [resolveError,setResolveError]=useState(false);
  const [resultQuery,setResultQuery]=useState('');
  const [searchFailure, setSearchFailure] = useState<{ query: string; message: string; retryable: boolean } | null>(null);
  const [searchAttempt, setSearchAttempt] = useState(0);
  const currentSearchFailure = !disabled && searchFailure?.query === query.trim() ? searchFailure : null;

  useEffect(()=>{
    setResolveError(false);
    if(!value){setSelected(null);setResolving(false);return;}
    if(selected?.canonicalId===value){setResolving(false);return;}
    setSelected(null);setResolving(true);
    const controller=new AbortController();
    const timer=window.setTimeout(async()=>{
      try{
        if(eventId && types === 'person'){
          const response=await apiClient.getPerson(eventId, value, controller.signal);
          if(controller.signal.aborted)return;
          if(!response.ok||!response.data){setResolveError(true);return;}
          const person=response.data;
          setSelected({id:value,canonicalId:value,type:'person',
            title:String(person.displayName||person.name||'Selected person'),subtitle:person.identifier||undefined,eventId,highlights:[],tags:[]});
        }else if(eventId&&registryTypes){
          const response=await apiClient.resolveRegistryPicker(eventId,value,controller.signal);
          if(controller.signal.aborted)return;
          const item=response.ok?response.data:undefined;
          if(item&&item.id===value&&item.eventId===eventId&&registryTypes.split(',').includes(item.entityType))setSelected(canonicalItem(item));else setResolveError(true);
        }else if(eventId && courtRequestKind){
          const response=await apiClient.listLinkableCourtResources(eventId, courtRequestKind, undefined, controller.signal);
          if(controller.signal.aborted)return;
          const match=response.ok?response.data?.find(item=>item.id===value):undefined;
          if(match){
            setSelected({
              id:match.id,canonicalId:match.id,type:match.type,
              title:`${match.identifier} · ${match.title}${match.revisionNumber?` (v${match.revisionNumber})`:''}`,
              subtitle:match.identifier,eventId,highlights:[],tags:[],
            });
          }else setResolveError(true);
        }else{
          const response=await apiClient.search(value,{eventId,types,limit:5,signal:controller.signal});
          if(controller.signal.aborted)return;
          const match=response.ok?response.data?.results.find(item=>item.canonicalId===value&&(!eventId||item.eventId===eventId)&&(!types||types.split(',').includes(item.type))):undefined;
          if(match)setSelected(match);else setResolveError(true);
        }
      }catch{if(!controller.signal.aborted)setResolveError(true);}
      finally{if(!controller.signal.aborted)setResolving(false);}
    },120);
    return()=>{controller.abort();window.clearTimeout(timer);};
  },[eventId,types,value,selected?.canonicalId]);

  const courtBrowseOpen = Boolean(courtRequestKind && open);
  useEffect(()=>{
    setResults([]);setResultQuery('');setSearchFailure(null);
    if(disabled||value||(!courtRequestKind && query.trim().length<2)){setLoading(false);return;}
    if(courtRequestKind && !courtBrowseOpen && query.trim().length<2){setLoading(false);return;}
    setLoading(true);
    const controller=new AbortController();
    const searchQuery = query.trim();
    const failSearch = (message?: string, status?: number) => {
      setSearchFailure({
        query: searchQuery,
        message: message || t('picker.searchError'),
        retryable: !status || status === 408 || status === 429 || status >= 500,
      });
    };
    const timer=window.setTimeout(async()=>{
      try{
        if(eventId && courtRequestKind){
          const response=await apiClient.listLinkableCourtResources(eventId, courtRequestKind, searchQuery || undefined, controller.signal);
          if(controller.signal.aborted)return;
          setResults(
            response.ok && response.data
              ? response.data.map(item=>({
                  id:item.id,canonicalId:item.id,type:item.type,
                  title:`${item.identifier} · ${item.title}${item.revisionNumber?` (v${item.revisionNumber})`:''}`,
                  subtitle:item.type.replace('_',' '),
                  eventId,highlights:[],tags:[],
                }))
              : [],
          );
          if(!response.ok)failSearch(response.error,response.status);
        }else if(eventId && registryTypes){
          const response=await apiClient.searchRegistryRecords(eventId, query.trim(), controller.signal,registryTypes);
          if(controller.signal.aborted)return;
          setResults(response.ok&&response.data?response.data.filter(item=>item.eventId===eventId&&registryTypes.split(',').includes(item.entityType)).map(canonicalItem):[]);
          if(!response.ok)failSearch(response.error,response.status);
        }else{
          const response=await apiClient.search(query.trim(),{eventId,types,limit:8,signal:controller.signal});
          if(controller.signal.aborted)return;
          setResults(response.ok?(response.data?.results??[]).filter(item=>(!eventId||item.eventId===eventId)&&(!types||types.split(',').includes(item.type))):[]);
          if(!response.ok)failSearch(response.error,response.status);
        }
        setResultQuery(query.trim());
      }catch{if(!controller.signal.aborted)failSearch();}
      finally{if(!controller.signal.aborted)setLoading(false);}
    },courtRequestKind && !searchQuery ? 40 : 220);
    return()=>{controller.abort();window.clearTimeout(timer);};
  },[eventId,query,types,courtRequestKind,courtBrowseOpen,value,disabled,t,searchAttempt]);

  const visibleResults=resultQuery===query.trim()?results:[];
  const visibleSelection=selected?.canonicalId===value?selected:null;

  const expanded = open && !disabled && !value && visibleResults.length > 0;
  const activeOption = expanded && activeIndex >= 0 && activeIndex < visibleResults.length ? activeIndex : -1;
  const selectionId = fieldId + '-selection';

  useEffect(() => {
    inputRef.current?.setCustomValidity(required && !value ? t('picker.mustSelect') : '');
    if (restoreFocus.current) {
      (value ? clearRef.current : inputRef.current)?.focus();
      restoreFocus.current = false;
    }
  }, [required, value, t]);

  useEffect(() => {
    if (activeOption < 0) return;
    const option = listRef.current?.children[activeOption];
    option?.scrollIntoView({ block: 'nearest' });
  }, [activeOption]);

  const close = () => {
    setOpen(false);
    setActiveIndex(-1);
  };
  const choose = (item: SearchResultItem) => {
    if (!expanded || !visibleResults.some(row => row.canonicalId === item.canonicalId)) return;
    close();
    restoreFocus.current = true;
    setSelected(item);
    setQuery('');
    setResults([]);
    onChange(item.canonicalId);
  };

  function handleKeyDown(event: React.KeyboardEvent<HTMLInputElement>) {
    if (event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229) return;
    if (event.key === 'Escape' && open && query.trim().length >= 2) {
      event.preventDefault();
      event.stopPropagation();
      close();
    } else if ((event.key === 'ArrowDown' || event.key === 'ArrowUp') && visibleResults.length) {
      event.preventDefault();
      setOpen(true);
      if (event.key === 'ArrowDown') {
        setActiveIndex(index => Math.min(index + 1, visibleResults.length - 1));
      } else {
        setActiveIndex(index => index < 0 ? visibleResults.length - 1 : Math.max(index - 1, 0));
      }
    } else if (event.key === 'Enter' && query.trim()) {
      // A typed query is not a selection and must not submit the parent form.
      event.preventDefault();
      if (activeOption >= 0) choose(visibleResults[activeOption]!);
      else setOpen(true);
    }
  }

  const labelText = <>{label}{required && <span aria-hidden="true"> *</span>}</>;
  return (
    <div className="resource-picker">
      {value ? (
        <div role="group" aria-labelledby={fieldId}>
          <span id={fieldId} className="field-label">{labelText}</span>
          <div className="resource-picker__selection">
            <span id={selectionId}>
              <strong>{visibleSelection?.title ?? t(resolving ? 'picker.resolving' : 'picker.selected')}</strong>
              {visibleSelection?.subtitle && ' · ' + visibleSelection.subtitle}
            </span>
            {!disabled && (
              <button ref={clearRef} type="button" className="btn btn-ghost btn-sm"
                aria-label={t('picker.clear') + ' ' + label} aria-describedby={selectionId}
                onClick={() => { restoreFocus.current = true; setSelected(null); onChange(''); }}>
                <X size={14} aria-hidden="true" />
              </button>
            )}
          </div>
          {resolveError && !visibleSelection && <p role="alert" className="resource-picker__error">{t('picker.resolveError')}</p>}
        </div>
      ) : (
        <>
          <label htmlFor={fieldId} className="field-label">{labelText}</label>
          <div className="resource-picker__search">
            <Search size={14} aria-hidden="true" />
            <input
              id={fieldId} ref={inputRef} className="field-input" role="combobox"
              aria-autocomplete="list" aria-expanded={expanded}
              aria-controls={expanded ? listId : undefined}
              aria-activedescendant={activeOption >= 0 ? listId + '-' + activeOption : undefined}
              value={query} required={required} disabled={disabled} autoComplete="off"
              placeholder={placeholder ?? t('picker.searchHint')}
              onChange={event => { setQuery(event.target.value); setActiveIndex(-1); setOpen(true); }}
              onFocus={() => setOpen(true)} onBlur={close} onKeyDown={handleKeyDown}
            />
          </div>
          {currentSearchFailure && (
            <div className="resource-picker__error">
              <p role="alert">{currentSearchFailure.message}</p>
              {currentSearchFailure.retryable && (
                <button type="button" className="btn btn-secondary btn-sm" onClick={() => {
                  setSearchFailure(null);
                  setLoading(true);
                  setOpen(true);
                  inputRef.current?.focus();
                  setSearchAttempt(attempt => attempt + 1);
                }}>{t('state.retry')}</button>
              )}
            </div>
          )}
          {open && !currentSearchFailure && (
            <div role="status" className="resource-picker__status">
              {loading ? t('picker.searching') : (courtRequestKind || query.trim().length >= 2) && resultQuery === query.trim() && !visibleResults.length
                ? t('picker.noResults') : ''}
            </div>
          )}
          {expanded && (
            <ul id={listId} ref={listRef} className="resource-picker__options" role="listbox" aria-label={label}>
              {visibleResults.map((item, index) => (
                <li key={item.canonicalId} id={listId + '-' + index} role="option" aria-selected={index === activeOption}
                  onMouseDown={event => event.preventDefault()} onClick={() => choose(item)}>
                  <strong>{item.title}</strong>
                  <span>{item.subtitle || item.type}</span>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </div>
  );
}
