'use client';

import React, { useEffect, useRef, useState } from 'react';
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
  cs: { close: 'Zavřít inspektor', copy: 'Kopírovat do schránky', copied: 'Zkopírováno', failed: 'Kopírování se nezdařilo. Hodnotu lze označit a zkopírovat ručně.' },
  en: { close: 'Close inspector', copy: 'Copy to clipboard', copied: 'Copied', failed: 'Copy failed. Select and copy the value manually.' },
  de: { close: 'Inspektor schließen', copy: 'In Zwischenablage kopieren', copied: 'Kopiert', failed: 'Kopieren fehlgeschlagen. Markieren und kopieren Sie den Wert manuell.' },
  pl: { close: 'Zamknij inspektor', copy: 'Kopiuj do schowka', copied: 'Skopiowano', failed: 'Kopiowanie nie powiodło się. Zaznacz i skopiuj wartość ręcznie.' },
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
  const [feedback, setFeedback] = useState<{ key: number; success: boolean } | null>(null);
  const copyAttempt = useRef(0);
  const feedbackTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => {
    setFeedback(null);
    return () => {
      copyAttempt.current++;
      if (feedbackTimer.current !== null) clearTimeout(feedbackTimer.current);
      feedbackTimer.current = null;
    };
  }, [isOpen, title]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const handleCopy = async (key: number, text: string) => {
    const attempt = ++copyAttempt.current;
    if (feedbackTimer.current !== null) clearTimeout(feedbackTimer.current);
    setFeedback(null);
    try {
      if (!navigator.clipboard?.writeText) throw new Error('Clipboard unavailable');
      await navigator.clipboard.writeText(text);
      if (attempt !== copyAttempt.current) return;
      setFeedback({ key, success: true });
    } catch {
      if (attempt !== copyAttempt.current) return;
      setFeedback({ key, success: false });
      return;
    }
    feedbackTimer.current = setTimeout(() => {
      if (attempt === copyAttempt.current) setFeedback(null);
    }, 2000);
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
          minWidth: 0,
          maxWidth: '100%',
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
            padding: '8px 12px',
            gap: '8px',
            borderBottom: '1px solid var(--border-subtle)',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            background: 'var(--bg-surface)',
          }}
        >
          <span style={{ fontWeight: 600, fontSize: '13px', color: 'var(--text-primary)', overflowWrap: 'anywhere', minWidth: 0 }}>{title}</span>
          <button
            type="button"
            onClick={onClose}
            className="btn btn-ghost"
            style={{ padding: '4px', height: '36px', minWidth: '36px', flexShrink: 0, color: 'var(--text-secondary)' }}
            aria-label={copy.close}
          >
            <X size={15} />
          </button>
        </div>

        <div style={{ flex: 1, minHeight: 0, overflowY: 'auto', padding: '12px' }}>
          {rows && rows.length > 0 && (
            <dl style={{ display: 'flex', flexDirection: 'column', gap: 0, margin: '0 0 12px' }}>
              {rows.map((r, i) => (
                <div
                  key={i}
                  style={{
                    padding: '8px 2px',
                    minWidth: 0,
                    borderBottom: '1px solid var(--border-subtle)',
                  }}
                >
                  <dt
                    style={{
                      fontSize: '11px',
                      color: 'var(--text-muted, var(--text-secondary))',
                      fontWeight: 600,
                      marginBottom: '2px',
                      gap: '6px',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                    }}
                  >
                    <span>{r.label}</span>
                    {r.copyable && typeof r.value === 'string' && (
                      <button
                        type="button"
                        onClick={() => void handleCopy(i, r.value)}
                        style={{
                          background: 'none',
                          border: 'none',
                          color: feedback?.key === i && feedback.success ? 'var(--status-success)' : 'var(--text-secondary)',
                          cursor: 'pointer',
                          padding: '4px',
                          minWidth: '32px',
                          minHeight: '32px',
                          flexShrink: 0,
                        }}
                        title={feedback?.key === i && feedback.success ? copy.copied : copy.copy}
                        aria-label={`${copy.copy}: ${r.label}`}
                      >
                        {feedback?.key === i && feedback.success ? <Check size={14} /> : <Copy size={14} />}
                      </button>
                    )}
                  </dt>
                  <dd style={{ margin: 0, fontSize: '13px', color: 'var(--text-primary)', overflowWrap: 'anywhere', userSelect: 'text' }}>
                    {r.value}
                  </dd>
                  {feedback?.key === i && (
                    <span role={feedback.success ? 'status' : 'alert'} style={{ display: 'block', marginTop: '4px', fontSize: '11px', color: feedback.success ? 'var(--status-success)' : 'var(--status-danger)' }}>
                      {feedback.success ? copy.copied : copy.failed}
                    </span>
                  )}
                </div>
              ))}
            </dl>
          )}

          {actions && (
            <div style={{ paddingTop: rows?.length ? '4px' : '0' }}>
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
