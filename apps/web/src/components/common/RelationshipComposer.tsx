'use client';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Plus, Link2, Search, ArrowRight } from 'lucide-react';
import type { SearchResultItem } from '@cyris/contracts';
import { apiClient } from '@/lib/api-client';
import { useAuth } from '@/contexts/AuthContext';
import { usePreferences } from '@/contexts/PreferencesContext';
import { entityTypeLabel, getRelationshipsCopy, relationshipTypeLabel } from '@/lib/investigation-copy';
import styles from './RelationshipComposer.module.css';

const RELATION_TYPES = [
  'RELATED_TO',
  'EMPLOYED_BY',
  'OWNS',
  'LOCATED_AT',
  'COMMUNICATED_WITH',
  'ASSOCIATED_WITH',
] as const;

function SearchPicker({
  eventId,
  locale,
  label,
  value,
  onChange,
}: {
  eventId: string;
  locale: string;
  label: string;
  value: SearchResultItem | null;
  onChange: (item: SearchResultItem | null) => void;
}) {
  const copy = getRelationshipsCopy(locale);
  const [query, setQuery] = useState('');
  const [items, setItems] = useState<SearchResultItem[]>([]);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const prevEventIdRef = useRef(eventId);

  useEffect(() => {
    setQuery('');
    setItems([]);
    setError('');
    if (prevEventIdRef.current !== eventId) {
      prevEventIdRef.current = eventId;
      onChange(null);
    }
  }, [eventId, onChange]);

  useEffect(() => {
    // Never offer stale results from a previous search term.
    setItems([]);
    if (value || query.trim().length < 2) {
      setPending(false);
      return;
    }
    let active = true;
    const timer = window.setTimeout(() => {
      setPending(true);
      void apiClient
        .searchRegistryRecords(eventId, query.trim())
        .then((result) => {
          if (!active) return;
          if (result.ok && result.data) {
            // Registry responses contain only records readable in this operation.
            setItems(
              result.data
                .filter((r) => r.eventId === eventId)
                .map((record) => ({
                  id: record.entityType + ':' + record.id,
                  canonicalId: record.id,
                  title: record.label,
                  subtitle: record.identifier ?? undefined,
                  type: record.entityType,
                  eventId,
                  highlights: [],
                  tags: [],
                })),
            );
            setError('');
          } else {
            setItems([]);
            setError(result.error || 'Search unavailable');
          }
        })
        .catch((e) => {
          if (active) {
            setItems([]);
            setError(String(e));
          }
        })
        .finally(() => {
          if (active) setPending(false);
        });
    }, 250);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [query, eventId, value?.canonicalId]);

  return (
    <div className={styles.picker}>
      <label>
        {label}
        <div className={styles.search}>
          <Search size={14} aria-hidden="true" />
          <input
            value={value ? value.title : query}
            onChange={(event) => {
              if (value) onChange(null);
              setQuery(event.target.value);
            }}
            aria-label={label}
            placeholder={copy.searchMinChars}
            maxLength={80}
          />
        </div>
      </label>
      {value ? (
        <div className={styles.chosen}>
          <span>
            <strong>{value.title}</strong>
            <small>
              {entityTypeLabel(locale, value.type)}
              {value.subtitle ? ` · ${value.subtitle}` : ''}
            </small>
          </span>
          <button
            type="button"
            onClick={() => {
              onChange(null);
              setQuery('');
            }}
          >
            {copy.change}
          </button>
        </div>
      ) : (
        <>
          {pending && <small role="status">{copy.searching}</small>}
          {error && (
            <small role="alert" className={styles.error}>
              {error}
            </small>
          )}
          {query.trim().length >= 2 && !pending && items.length === 0 && !error && (
            <small>{copy.noMatches}</small>
          )}
          {items.length > 0 && (
            <div className={styles.suggestions} role="listbox" aria-label={label}>
              {items.map((item) => (
                <button
                  type="button"
                  role="option"
                  aria-selected={false}
                  key={item.id}
                  onClick={() => {
                    onChange(item);
                    setQuery(item.title);
                    setItems([]);
                  }}
                >
                  <span>{item.title}</span>
                  <small>
                    {entityTypeLabel(locale, item.type)}
                    {item.subtitle ? ` · ${item.subtitle}` : ''}
                  </small>
                </button>
              ))}
            </div>
          )}
        </>
      )}
    </div>
  );
}

export function RelationshipComposer({
  eventId,
  onCreated,
  controlledOpen,
  onOpenChange,
  initialSource,
}: {
  eventId: string;
  onCreated: () => void;
  controlledOpen?: boolean;
  onOpenChange?: (open: boolean) => void;
  initialSource?: SearchResultItem | null;
}) {
  const { isPlatformAdmin, hasPermission, viewAs } = useAuth();
  const { locale } = usePreferences();
  const copy = getRelationshipsCopy(locale);

  const [internalOpen, setInternalOpen] = useState(false);
  const isControlled = controlledOpen !== undefined;
  const open = isControlled ? controlledOpen : internalOpen;
  const setOpen = (next: boolean) => {
    if (!isControlled) setInternalOpen(next);
    onOpenChange?.(next);
  };

  const [source, setSource] = useState<SearchResultItem | null>(initialSource ?? null);
  const [target, setTarget] = useState<SearchResultItem | null>(null);
  const [type, setType] = useState<string>('RELATED_TO');
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');

  useEffect(() => {
    if (!isControlled) setInternalOpen(false);
    setSource(initialSource ?? null);
    setTarget(null);
    setType('RELATED_TO');
    setError('');
    setMessage('');
  }, [eventId, isControlled]);

  useEffect(() => {
    if (open && initialSource) {
      setSource(initialSource);
      setError('');
      setMessage('');
    }
  }, [open, initialSource]);

  const canCreate = !viewAs && (isPlatformAdmin || hasPermission('registry.relationship.manage', eventId));

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!canCreate || !source || !target || source.canonicalId === target.canonicalId || pending) return;
    setPending(true);
    setError('');
    setMessage('');
    try {
      const result = await apiClient.createRelationship(source.canonicalId, {
        targetResourceId: target.canonicalId,
        relationshipType: type,
      });
      if (!result.ok) throw new Error(result.error || 'Unable to create link');
      setOpen(false);
      setSource(null);
      setTarget(null);
      setType('RELATED_TO');
      setMessage(copy.createdSuccess);
      onCreated();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setPending(false);
    }
  }

  if (!canCreate) return null;
  if (isControlled && !open && !message) return null;

  return (
    <section className={styles.composer}>
      {!isControlled && (
        <div className={styles.head}>
          <div>
            <strong>
              <Link2 size={15} />
              {copy.composerHeading}
            </strong>
            <p>{copy.composerHint}</p>
          </div>
          <button
            type="button"
            className="btn btn-secondary"
            onClick={() => {
              setOpen(!open);
              setError('');
            }}
            aria-expanded={open}
          >
            <Plus size={14} />
            {open ? copy.closeComposer : copy.newLink}
          </button>
        </div>
      )}
      {message && (
        <p role="status" className={styles.message}>
          {message}
        </p>
      )}
      {open && (
        <form onSubmit={(e) => void submit(e)} className={isControlled ? styles.formFlat : styles.form}>
          <div className={styles.row}>
            <SearchPicker eventId={eventId} locale={locale} label={copy.sourceRecord} value={source} onChange={setSource} />
            <ArrowRight size={18} className={styles.arrow} aria-hidden="true" />
            <SearchPicker eventId={eventId} locale={locale} label={copy.targetRecord} value={target} onChange={setTarget} />
          </div>
          <div className={styles.bottomRow}>
            <label className={styles.type}>
              {copy.relationFilter}
              <select value={type} onChange={(e) => setType(e.target.value)}>
                {RELATION_TYPES.map((value) => (
                  <option key={value} value={value}>
                    {relationshipTypeLabel(locale, value)}
                  </option>
                ))}
              </select>
            </label>
            <div className={styles.actions}>
              <button type="button" className="btn btn-ghost" disabled={pending} onClick={() => setOpen(false)}>
                {copy.cancel}
              </button>
              <button
                type="submit"
                className="btn btn-primary"
                disabled={pending || !source || !target || source.canonicalId === target.canonicalId}
              >
                {pending ? copy.creating : copy.createLink}
              </button>
            </div>
          </div>
          {source && target && source.canonicalId === target.canonicalId && (
            <p role="alert" className={styles.error}>
              {copy.sameRecordError}
            </p>
          )}
          {error && (
            <p role="alert" className={styles.error}>
              {error}
            </p>
          )}
        </form>
      )}
    </section>
  );
}
