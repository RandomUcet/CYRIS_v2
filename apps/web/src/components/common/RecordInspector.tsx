'use client';

import React, { useEffect, useState } from 'react';
import { X, Copy, Check } from 'lucide-react';
import { usePreferences } from '@/contexts/PreferencesContext';

export interface InspectorRow {
  label: string;
  value: any;
  copyable?: boolean;
}

export interface RecordInspectorProps {
  title: string;
  isOpen: boolean;
  onClose: () => void;
  rows?: InspectorRow[];
  actions?: React.ReactNode;
  children?: React.ReactNode;
  width?: string;
}

const INSPECTOR_COPY = {
  cs: { close: 'Zavřít inspektor', copy: 'Kopírovat do schránky', copied: 'Zkopírováno' },
  en: { close: 'Close inspector', copy: 'Copy to clipboard', copied: 'Copied' },
  de: { close: 'Inspektor schließen', copy: 'In Zwischenablage kopieren', copied: 'Kopiert' },
  pl: { close: 'Zamknij inspektor', copy: 'Kopiuj do schowka', copied: 'Skopiowano' },
} as const;

export function RecordInspector({
  title,
  isOpen,
  onClose,
  rows,
  actions,
  children,
  width = 'var(--inspector-width, 320px)',
}: RecordInspectorProps) {
  const { locale } = usePreferences();
  const copy = INSPECTOR_COPY[locale] ?? INSPECTOR_COPY.en;
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const handleCopy = (key: string, text: string) => {
    void navigator.clipboard?.writeText(text);
    setCopiedKey(key);
    setTimeout(() => setCopiedKey(null), 2000);
  };

  return (
    <>
      <div
        className="inspector-backdrop"
        onClick={onClose}
        aria-hidden="true"
        style={{
          display: 'none',
          position: 'fixed',
          inset: 0,
          background: 'rgba(0, 0, 0, 0.55)',
          zIndex: 40,
        }}
      />

      <aside
        role="complementary"
        aria-label={title}
        className="record-inspector-pane"
        style={{
          width,
          background: 'var(--bg-panel, var(--bg-surface))',
          borderLeft: '1px solid var(--border-subtle)',
          display: 'flex',
          flexDirection: 'column',
          height: '100%',
          flexShrink: 0,
          zIndex: 45,
        }}
      >
        <div
          style={{
            padding: '12px 16px',
            borderBottom: '1px solid var(--border-subtle)',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            background: 'var(--bg-surface)',
          }}
        >
          <span style={{ fontWeight: 600, fontSize: '13px', color: 'var(--text-primary)' }}>{title}</span>
          <button
            type="button"
            onClick={onClose}
            className="btn btn-ghost"
            style={{ padding: '4px', height: 'auto', minWidth: 'auto', color: 'var(--text-secondary)' }}
            aria-label={copy.close}
          >
            <X size={15} />
          </button>
        </div>

        <div style={{ flex: 1, overflowY: 'auto', padding: '16px' }}>
          {rows && rows.length > 0 && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '10px', marginBottom: '16px' }}>
              {rows.map((r, i) => (
                <div
                  key={i}
                  style={{
                    padding: '8px 10px',
                    background: 'var(--bg-surface)',
                    border: '1px solid var(--border-subtle)',
                    borderRadius: 'var(--radius-sm)',
                  }}
                >
                  <div
                    style={{
                      fontSize: '10px',
                      textTransform: 'uppercase',
                      color: 'var(--text-muted, var(--text-secondary))',
                      fontWeight: 600,
                      letterSpacing: '0.04em',
                      marginBottom: '4px',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                    }}
                  >
                    <span>{r.label}</span>
                    {r.copyable && typeof r.value === 'string' && (
                      <button
                        type="button"
                        onClick={() => handleCopy(r.label, r.value)}
                        style={{
                          background: 'none',
                          border: 'none',
                          color: copiedKey === r.label ? 'var(--status-success, #047857)' : 'var(--text-secondary)',
                          cursor: 'pointer',
                          padding: '0 2px',
                        }}
                        title={copiedKey === r.label ? copy.copied : copy.copy}
                        aria-label={copiedKey === r.label ? copy.copied : copy.copy}
                      >
                        {copiedKey === r.label ? <Check size={11} /> : <Copy size={11} />}
                      </button>
                    )}
                  </div>
                  <div style={{ fontSize: '12px', color: 'var(--text-primary)', wordBreak: 'break-word' }}>
                    {r.value}
                  </div>
                </div>
              ))}
            </div>
          )}

          {actions && (
            <div style={{ borderTop: rows ? '1px solid var(--border-subtle)' : 'none', paddingTop: rows ? '14px' : '0' }}>
              {actions}
            </div>
          )}

          {children}
        </div>
      </aside>

      <style jsx global>{`
        @media (max-width: 1024px) {
          .inspector-backdrop {
            display: block !important;
            z-index: 70 !important;
          }
          .record-inspector-pane {
            position: fixed !important;
            right: 0 !important;
            top: 0 !important;
            bottom: 0 !important;
            height: 100vh !important;
            height: 100dvh !important;
            max-width: 100vw !important;
            z-index: 75 !important;
            box-shadow: -8px 0 24px rgba(0, 0, 0, 0.35);
          }
        }
      `}</style>
    </>
  );
}
