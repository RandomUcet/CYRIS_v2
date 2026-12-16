'use client';

import React, { useState, useMemo } from 'react';
import styles from './DataTable.module.css';
import { ArrowUpDown, ArrowUp, ArrowDown } from 'lucide-react';
import { LoadingState, EmptyState } from './StateViews';
import { usePreferences } from '@/contexts/PreferencesContext';
import { workspaceLabel } from '@/lib/workspace-navigation';
import { reconcileTablePage, isInteractiveTableTarget } from '@/lib/table-interaction';

const PAGINATION_LABELS = {
  cs: { aria: 'Stránkování tabulky', prev: 'Předchozí', next: 'Další' },
  en: { aria: 'Table pagination', prev: 'Previous', next: 'Next' },
  de: { aria: 'Tabellennavigation', prev: 'Zurück', next: 'Weiter' },
  pl: { aria: 'Stronicowanie tabeli', prev: 'Poprzednia', next: 'Następna' },
} as const;

export interface Column<T> {
  key?: string;
  header: string;
  width?: string;
  align?: 'left' | 'center' | 'right';
  sortable?: boolean;
  sortKey?: string;
  render?: (row: T) => React.ReactNode;
  accessor?: (row: T) => React.ReactNode;
}

export interface DataTableProps<T> {
  columns: Column<T>[];
  data: T[];
  keyField?: keyof T | ((row: T) => string);
  keyExtractor?: (row: T) => string;
  onRowClick?: (row: T, trigger: HTMLTableRowElement) => void;
  onRowSelect?: (row: T) => void;
  selectedRowId?: string | null;
  loading?: boolean;
  emptyTitle?: string;
  emptyDescription?: string;
  emptyMessage?: string;
  /** Opt-in client pagination; sorting always applies to the whole dataset. */
  pageSize?:number;
  pageResetKey?:string;
  /** Optional narrow-screen list using the same filtered, sorted and paginated rows. */
  compact?: { label: string; renderRow: (row: T) => React.ReactNode };
}

export function DataTable<T extends Record<string, any>>({
  columns,
  data,
  keyField,
  keyExtractor,
  onRowClick,
  onRowSelect,
  selectedRowId,
  loading = false,
  emptyTitle,
  emptyDescription,
  emptyMessage,pageSize,pageResetKey='',compact,
}: DataTableProps<T>) {
  const { t, locale } = usePreferences();
  const [sortKey, setSortKey] = useState<string | null>(null);
  const [sortDirection, setSortDirection] = useState<'asc' | 'desc'>('asc');
  const [paging,setPaging]=useState({key:'',page:1});
  const pagingKey=JSON.stringify([pageResetKey,sortKey,sortDirection,pageSize]);

  const handleHeaderClick = (col: Column<T>) => {
    const sKey = col.sortKey || col.key;
    const isSortable = col.sortable ?? Boolean(col.sortKey);
    if (!isSortable || !sKey) return;

    if (sortKey === sKey) {
      if (sortDirection === 'asc') {
        setSortDirection('desc');
      } else {
        setSortKey(null);
        setSortDirection('asc');
      }
    } else {
      setSortKey(sKey);
      setSortDirection('asc');
    }
  };

  const sortedData = useMemo(() => {
    if (!sortKey) return data;
    return [...data].sort((a, b) => {
      const valA = a[sortKey];
      const valB = b[sortKey];
      if (valA === valB) return 0;
      if (valA == null) return 1;
      if (valB == null) return -1;
      const res = valA > valB ? 1 : -1;
      return sortDirection === 'asc' ? res : -res;
    });
  }, [data, sortKey, sortDirection]);

  const size=pageSize&&Number.isFinite(pageSize)?Math.max(1,Math.floor(pageSize)):Math.max(1,sortedData.length);
  const pages=Math.max(1,Math.ceil(sortedData.length/size));
  const nextPaging=reconcileTablePage(paging,pagingKey,pages);
  // Persist reset and clamp even if a previous filter is restored later.
  if(nextPaging!==paging)setPaging(nextPaging);
  const page=nextPaging.page;
  const paginationLabels = PAGINATION_LABELS[locale] ?? PAGINATION_LABELS.en;
  const visible=pageSize?sortedData.slice((page-1)*size,page*size):sortedData;
  const getRowId = (row: T): string => {
    if (keyExtractor) {
      return keyExtractor(row);
    }
    if (typeof keyField === 'function') {
      return keyField(row);
    }
    if (keyField) {
      return String(row[keyField]);
    }
    return row.id ? String(row.id) : JSON.stringify(row);
  };

  if (loading) {
    return <LoadingState />;
  }

  if (data.length === 0) {
    return (
      <EmptyState
        title={emptyTitle || t('state.emptyTitle')}
        description={emptyDescription || emptyMessage || t('state.emptyDescription')}
      />
    );
  }

  return (
    <React.Fragment>
    {compact && (
      <ul className={styles.compact} role="list" aria-label={compact.label}>
        {visible.map(row => <li key={getRowId(row)}>{compact.renderRow(row)}</li>)}
      </ul>
    )}
    <div className={compact ? `data-table-container ${styles.full}` : 'data-table-container'}>
      <table className="data-table" role="table">
        <thead role="rowgroup">
          <tr role="row">
            {columns.map((col, idx) => {
              const colKey = col.key || col.sortKey || String(idx);
              const sKey = col.sortKey || col.key;
              const isSortable = col.sortable ?? Boolean(col.sortKey);

              return (
                <th
                  key={colKey} role="columnheader" scope="col" data-column={colKey}
                  style={{
                    width: col.width,
                    textAlign: col.align || 'left',
                    cursor: isSortable ? 'pointer' : 'default',
                    userSelect: 'none',
                  }}
                  aria-sort={isSortable ? (sortKey === sKey ? sortDirection === 'asc' ? 'ascending' : 'descending' : 'none') : undefined}
                  tabIndex={isSortable ? 0 : undefined}
                  onKeyDown={event => {if(isSortable && (event.key==='Enter'||event.key===' ')){event.preventDefault();handleHeaderClick(col);}}}
                  onClick={() => handleHeaderClick(col)}
                >
                  <div style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                    <span>{workspaceLabel(locale, col.header)}</span>
                    {isSortable && (
                      <span style={{ color: sortKey === sKey ? 'var(--color-accent-ops)' : 'var(--color-text-dim)' }}>
                        {sortKey === sKey ? (
                          sortDirection === 'asc' ? <ArrowUp size={12} /> : <ArrowDown size={12} />
                        ) : (
                          <ArrowUpDown size={11} style={{ opacity: 0.5 }} />
                        )}
                      </span>
                    )}
                  </div>
                </th>
              );
            })}
          </tr>
        </thead>
        <tbody role="rowgroup">
          {visible.map((row, rowIndex) => {
            const rowId = getRowId(row);
            const isSelected = selectedRowId === rowId;
            return (
              <tr
                key={rowId} role="row"
                aria-selected={selectedRowId !== undefined ? isSelected : undefined}
                className={`${onRowClick ? 'clickable' : ''} ${isSelected ? 'selected' : ''}`}
                onClick={(event) => { if (onRowClick && !isInteractiveTableTarget(event.target,event.currentTarget)) onRowClick(row, event.currentTarget); }}
                tabIndex={onRowClick || onRowSelect ? 0 : undefined}
                onKeyDown={(e) => {
                  if (e.target !== e.currentTarget) return;
                  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
                    const delta = e.key === 'ArrowDown' ? 1 : -1;
                    const nextIndex = rowIndex + delta;
                    if (nextIndex >= 0 && nextIndex < visible.length) {
                      e.preventDefault();
                      const rows = e.currentTarget.parentElement?.querySelectorAll('tr[tabindex="0"]');
                      const targetTr = rows?.[nextIndex] as HTMLTableRowElement | undefined;
                      targetTr?.focus();
                      onRowSelect?.(visible[nextIndex]);
                    }
                    return;
                  }
                  if (onRowClick && (e.key === 'Enter' || e.key === ' ')) {
                    e.preventDefault();
                    onRowClick(row, e.currentTarget);
                  }
                }}
              >
                {columns.map((col, idx) => {
                  const colKey = col.key || col.sortKey || String(idx);
                  const renderFn = col.accessor || col.render;
                  return (
                    <td key={colKey} role="cell" data-column={colKey} style={{ textAlign: col.align || 'left' }}>
                      {renderFn ? renderFn(row) : (col.key && row[col.key] != null ? String(row[col.key]) : '—')}
                    </td>
                  );
                })}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
    {pageSize&&pages>1&&<nav className="data-table-pagination" aria-label={paginationLabels.aria}>
      <span role="status">{(page-1)*size+1}–{Math.min(page*size,sortedData.length)} / {sortedData.length}</span>
      <button type="button" className="btn btn-secondary" disabled={page===1} onClick={()=>setPaging({key:pagingKey,page:page-1})}>{paginationLabels.prev}</button>
      <span>{page} / {pages}</span>
      <button type="button" className="btn btn-secondary" disabled={page===pages} onClick={()=>setPaging({key:pagingKey,page:page+1})}>{paginationLabels.next}</button>
    </nav>}
    </React.Fragment>
  );
}
