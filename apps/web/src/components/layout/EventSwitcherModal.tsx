'use client';

import React from 'react';
import { useRouter, usePathname } from 'next/navigation';
import { usePreferences } from '@/contexts/PreferencesContext';
import { useEvent } from '@/contexts/EventContext';
import { useDialogAccessibility } from '@/hooks/useDialogAccessibility';
import { Calendar, Check, X } from 'lucide-react';
import { StatusBadge } from '../common/Badges';

interface EventSwitcherModalProps {
  isOpen: boolean;
  onClose: () => void;
}

const SWITCHER_COPY = {
  cs: { title: 'Vybrat operaci', subtitle: 'Vyberte operaci, ve které chcete pracovat.', close: 'Zavřít' },
  en: { title: 'Select an operation', subtitle: 'Choose the operation you want to work in.', close: 'Close' },
  de: { title: 'Einsatz auswählen', subtitle: 'Wählen Sie den Einsatz, in dem Sie arbeiten möchten.', close: 'Schließen' },
  pl: { title: 'Wybierz operację', subtitle: 'Wybierz operację, w której chcesz pracować.', close: 'Zamknij' },
} as const;

export function EventSwitcherModal({ isOpen, onClose }: EventSwitcherModalProps) {
  const router = useRouter();
  const { locale } = usePreferences();
  const copy = SWITCHER_COPY[locale] ?? SWITCHER_COPY.en;
  const pathname = usePathname();
  const { events, selectedEventId, selectEvent } = useEvent();

  useDialogAccessibility(isOpen, onClose);

  const handleSelect = (evId: string) => {
    selectEvent(evId);
    onClose();
    if (pathname.startsWith('/events/')) {
      const parts = pathname.split('/');
      if (parts.length >= 4) {
        parts[2] = evId;
        router.push(parts.join('/'));
      } else {
        router.push(`/events/${evId}/overview`);
      }
    }
  };

  if (!isOpen) return null;

  return (
    <div
      className="modal-backdrop"
      style={{
        position: 'fixed',
        inset: 0,
        background: 'rgba(0, 0, 0, 0.72)',
        zIndex: 90,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
      }}
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="event-switcher-dialog-title"
        tabIndex={-1}
        style={{
          width: '460px',
          maxWidth: '92vw',
          background: 'var(--bg-panel)',
          border: '1px solid var(--border-strong)',
          borderRadius: 'var(--radius-md)',
          padding: '16px',
          boxShadow: '0 20px 50px rgba(0, 0, 0, 0.55)',
        }}
        onClick={(e) => e.stopPropagation()}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '12px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <Calendar size={16} aria-hidden="true" style={{ color: 'var(--accent-active)' }} />
            <h2 id="event-switcher-dialog-title" style={{ margin: 0, fontWeight: 600, fontSize: '14px' }}>
              {copy.title}
            </h2>
          </div>
          <button type="button" onClick={onClose} aria-label={copy.close} className="btn-ghost" style={{ padding: '4px' }}>
            <X size={16} />
          </button>
        </div>

        <p style={{ fontSize: '12px', color: 'var(--text-secondary)', marginBottom: '12px' }}>
          {copy.subtitle}
        </p>

        <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', maxHeight: '300px', overflowY: 'auto' }}>
          {events.map((ev) => {
            const isSelected = ev.id === selectedEventId;
            return (
              <button
                key={ev.id}
                type="button"
                aria-current={isSelected ? 'true' : undefined}
                onClick={() => handleSelect(ev.id)}
                style={{
                  textAlign: 'left',
                  width: '100%',
                  padding: '10px 14px',
                  borderRadius: 'var(--radius-sm)',
                  border: isSelected ? '1px solid var(--accent-active)' : '1px solid var(--border-default)',
                  background: isSelected ? 'var(--bg-active)' : 'var(--bg-surface)',
                  cursor: 'pointer',
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  transition: 'background-color 0.15s ease',
                }}
              >
                <div>
                  <div style={{ fontWeight: 600, fontSize: '13px', color: isSelected ? 'var(--text-primary)' : 'var(--text-secondary)' }}>
                    {ev.name}
                  </div>
                  <div style={{ fontSize: '11px', color: 'var(--text-muted)' }}>
                    <code>/{ev.slug}</code>
                  </div>
                </div>

                <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                  <StatusBadge status={ev.status} />
                  {isSelected && <Check size={16} aria-hidden="true" style={{ color: 'var(--accent-active)' }} />}
                </div>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}
