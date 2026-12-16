'use client';

import React from 'react';
import {usePreferences} from '@/contexts/PreferencesContext';

export interface TabItem {
  id: string;
  label: string;
  count?: number;
  icon?: React.ReactNode;
}

export interface RecordTabsProps {
  tabs: TabItem[];
  activeTab: string;
  onChange: (tabId: string) => void;
  rightSlot?: React.ReactNode;
  ariaLabel?: string;
}

const SECTION_LABELS = { cs: 'Části záznamu', en: 'Record sections', de: 'Datensatzabschnitte', pl: 'Sekcje rekordu' } as const;

export function RecordTabs({ tabs, activeTab, onChange, rightSlot, ariaLabel }: RecordTabsProps) {
  const {locale}=usePreferences();
  return (
    <div className="record-tabs-shell"
      style={{
        display: 'flex',
        justifyContent: 'space-between',
        alignItems: 'center',
        background: 'var(--color-bg-panel)',
        borderBottom: '1px solid var(--color-border-subtle)',
        padding: '0 12px',
      }}
    >
      <div className="record-tabs" role="group" aria-label={ariaLabel ?? SECTION_LABELS[locale] ?? SECTION_LABELS.en} style={{ padding: 0, borderBottom: 'none' }}>
        {tabs.map((tab) => (
          <button
            key={tab.id}
            type="button"
            aria-pressed={activeTab===tab.id}
            className={`record-tab-btn ${activeTab === tab.id ? 'active' : ''}`}
            onClick={() => onChange(tab.id)}
            style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}
          >
            {tab.icon&&<span className="record-tab-icon" aria-hidden="true">{tab.icon}</span>}
            {tab.label}
            {tab.count != null && (
              <span
                style={{
                  marginLeft: '4px',
                  padding: '1px 5px',
                  borderRadius: '10px',
                  fontSize: '10px',
                  background: activeTab === tab.id ? 'var(--accent-subtle)' : 'var(--color-bg-surface)',
                  color: activeTab === tab.id ? 'var(--color-accent-ops)' : 'var(--color-text-dim)',
                }}
              >
                {tab.count}
              </span>
            )}
          </button>
        ))}
      </div>

      {rightSlot && <div style={{ minWidth: 0, maxWidth: '100%', display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: '6px' }}>{rightSlot}</div>}
    </div>
  );
}
