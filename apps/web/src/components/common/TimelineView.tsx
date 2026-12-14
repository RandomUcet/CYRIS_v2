'use client';

import React, { useState } from 'react';
import { ChevronRight, ChevronDown, HelpCircle } from 'lucide-react';
import type { ActivityEventItem } from '@cyris/contracts';
import { EmptyState } from './StateViews';
import { usePreferences } from '@/contexts/PreferencesContext';

interface TimelineViewProps {
  items: ActivityEventItem[];
  emptyTitle?: string;
  emptyDescription?: string;
  onExplainActivity?: (item: ActivityEventItem) => void;
}

export function TimelineView({
  items,
  emptyTitle,
  emptyDescription,
  onExplainActivity,
}: TimelineViewProps) {
  const { locale, timezone } = usePreferences();
  const tr = (csText: string, enText: string, deText: string, plText: string) =>
    locale === 'cs' ? csText : locale === 'de' ? deText : locale === 'pl' ? plText : enText;
  const [expandedIds, setExpandedIds] = useState<Record<string, boolean>>({});

  const toggleExpand = (id: string) => {
    setExpandedIds((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  if (!items || items.length === 0) {
    return (
      <EmptyState
        title={emptyTitle || tr('Žádné události v časové ose', 'No timeline events recorded', 'Keine Zeitleistenereignisse', 'Brak zdarzeń na osi czasu')}
        description={emptyDescription || tr('V tomto kontextu zatím nebyly zaznamenány žádné aktivity.', 'No operational activities have been logged for this scope yet.', 'In diesem Bereich wurden noch keine Aktivitäten protokolliert.', 'W tym zakresie nie zarejestrowano jeszcze żadnych działań.')}
      />
    );
  }

  return (
    <div className="timeline-container" style={{ padding: '16px 20px', position: 'relative' }}>
      <div className="timeline-spine" />

      {items.map((item) => {
        const isExpanded = Boolean(expandedIds[item.id]);
        const dateObj = new Date(item.occurredAt);
        let timeStr = '—';
        let dateStr = '—';
        try {
          timeStr = new Intl.DateTimeFormat(locale, { timeZone: timezone, hour: '2-digit', minute: '2-digit', hour12: false }).format(dateObj);
          dateStr = new Intl.DateTimeFormat(locale, { timeZone: timezone, month: 'short', day: 'numeric' }).format(dateObj);
        } catch {
          timeStr = dateObj.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
          dateStr = dateObj.toLocaleDateString([], { month: 'short', day: 'numeric' });
        }

        let nodeClass = '';
        if (item.activityType.includes('danger') || item.activityType.includes('rejected')) nodeClass = 'danger';
        else if (item.activityType.includes('transferred') || item.activityType.includes('status')) nodeClass = 'warning';
        else if (item.activityType.includes('completed') || item.activityType.includes('approved')) nodeClass = 'success';
        else if (item.visibility === 'RESTRICTED') nodeClass = 'restricted';

        return (
          <div key={item.id} className="timeline-entry">
            <div className="timeline-timestamp" title={dateObj.toISOString()}>
              <div style={{ fontWeight: 600, color: 'var(--text-primary)' }}>{timeStr}</div>
              <div style={{ fontSize: '10px' }}>{dateStr}</div>
            </div>

            <div className={`timeline-node ${nodeClass}`} />

            <div className="timeline-content">
              <div
                className="timeline-header"
                onClick={() => toggleExpand(item.id)}
                style={{ cursor: 'pointer', userSelect: 'none' }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                  <span style={{ color: 'var(--text-muted)', display: 'flex', alignItems: 'center' }}>
                    {isExpanded ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
                  </span>
                  <span className="timeline-title">{item.title}</span>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <span className="timeline-type">{item.activityType}</span>
                  {item.visibility !== 'EVENT' && (
                    <span
                      style={{
                        fontSize: '9px',
                        fontWeight: 600,
                        padding: '1px 4px',
                        borderRadius: '2px',
                        background: 'var(--status-restricted-bg)',
                        color: 'var(--status-restricted)',
                      }}
                    >
                      {item.visibility}
                    </span>
                  )}
                </div>
              </div>

              {item.summary && <div className="timeline-body">{item.summary}</div>}

              {item.reason && !isExpanded && (
                <div style={{ fontSize: '11px', color: 'var(--text-muted)', fontStyle: 'italic' }}>
                  {tr('Důvod', 'Reason', 'Begründung', 'Powód')}: {item.reason}
                </div>
              )}

              {isExpanded && (
                <div className="timeline-details">
                  {item.reason && (
                    <div>
                      <strong style={{ color: 'var(--text-secondary)' }}>{tr('Důvod', 'Reason', 'Begründung', 'Powód')}:</strong> {item.reason}
                    </div>
                  )}

                  {item.relatedResourceIds && item.relatedResourceIds.length > 0 && (
                    <div>
                      <strong style={{ color: 'var(--text-secondary)' }}>{tr('Navázané záznamy', 'Related records', 'Verknüpfte Datensätze', 'Powiązane rekordy')}:</strong>{' '}
                      <span>{item.relatedResourceIds.length}</span>
                    </div>
                  )}

                  {item.source && (
                    <div>
                      <strong style={{ color: 'var(--text-secondary)' }}>{tr('Zdroj', 'Source', 'Quelle', 'Źródło')}:</strong> {item.source}
                    </div>
                  )}

                  {onExplainActivity && (
                    <div style={{ marginTop: '6px', paddingTop: '6px', borderTop: '1px solid var(--border-subtle)', display: 'flex', justifyContent: 'flex-end' }}>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onExplainActivity(item);
                        }}
                        className="btn btn-secondary"
                        style={{ fontSize: '11px', padding: '2px 8px', display: 'inline-flex', alignItems: 'center', gap: '4px' }}
                      >
                        <HelpCircle size={11} style={{ color: 'var(--accent-active)' }} />
                        {tr('Vysvětlit souvislost', 'Explain causation', 'Ursache erklären', 'Wyjaśnij powiązanie')}
                      </button>
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
}
