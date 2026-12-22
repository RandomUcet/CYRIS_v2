'use client';

import React, { useRef, useState } from 'react';
import { ToggleLeft, ToggleRight } from 'lucide-react';
import { usePreferences } from '@/contexts/PreferencesContext';
import styles from './BinarySwitch.module.css';

export type BinarySwitchVariant = 'enabled' | 'onOff' | 'pause';

export interface BinarySwitchProps {
  checked: boolean;
  onToggle: (nextChecked: boolean) => void | Promise<void>;
  /** Accessible stable name describing what setting this switch controls. */
  label: string;
  variant?: BinarySwitchVariant;
  onLabel?: string;
  offLabel?: string;
  busy?: boolean;
  disabled?: boolean;
  error?: string | null;
  confirmMessage?: string;
  className?: string;
  id?: string;
}

const LABELS: Record<'cs' | 'en' | 'de' | 'pl', Record<BinarySwitchVariant, { on: string; off: string }>> = {
  cs: {
    enabled: { on: 'Povoleno', off: 'Zakázáno' },
    onOff: { on: 'Zapnuto', off: 'Vypnuto' },
    pause: { on: 'Pozastaveno', off: 'Bez pauzy' },
  },
  en: {
    enabled: { on: 'Enabled', off: 'Disabled' },
    onOff: { on: 'On', off: 'Off' },
    pause: { on: 'Paused', off: 'Active' },
  },
  de: {
    enabled: { on: 'Aktiviert', off: 'Deaktiviert' },
    onOff: { on: 'Ein', off: 'Aus' },
    pause: { on: 'Pausiert', off: 'Aktiv' },
  },
  pl: {
    enabled: { on: 'Włączone', off: 'Wyłączone' },
    onOff: { on: 'Włączone', off: 'Wyłączone' },
    pause: { on: 'Wstrzymane', off: 'Aktywne' },
  },
};

const SAVING_LABEL = {
  cs: 'Ukládám…',
  en: 'Saving…',
  de: 'Speichern…',
  pl: 'Zapisywanie…',
} as const;

/**
 * Unified immediate binary switch modeled on the LDAP identity toggle:
 * lucide ToggleRight/ToggleLeft (18px), green border/text when active, muted gray when off.
 * Locks synchronously against double-clicks and always renders server-owned `checked` state.
 */
export function BinarySwitch({
  checked,
  onToggle,
  label,
  variant = 'enabled',
  onLabel,
  offLabel,
  busy = false,
  disabled = false,
  error = null,
  confirmMessage,
  className = '',
  id,
}: BinarySwitchProps) {
  const { locale } = usePreferences();
  const loc = locale === 'cs' || locale === 'de' || locale === 'pl' ? locale : 'en';
  const preset = LABELS[loc][variant];
  const activeText = onLabel ?? preset.on;
  const inactiveText = offLabel ?? preset.off;
  const inFlight = useRef(false);
  const [localBusy, setLocalBusy] = useState(false);

  const isBusy = busy || localBusy;
  const isDisabled = disabled || isBusy;

  const handleClick = async () => {
    if (isDisabled || inFlight.current) return;
    if (confirmMessage && typeof window !== 'undefined' && !window.confirm(confirmMessage)) {
      return;
    }
    inFlight.current = true;
    setLocalBusy(true);
    try {
      await onToggle(!checked);
    } finally {
      inFlight.current = false;
      setLocalBusy(false);
    }
  };

  const stateText = isBusy ? SAVING_LABEL[loc] : checked ? activeText : inactiveText;

  return (
    <span className={`${styles.wrap} ${className}`}>
      <button
        id={id}
        type="button"
        role="switch"
        aria-checked={checked}
        aria-label={label}
        aria-busy={isBusy || undefined}
        disabled={isDisabled}
        onClick={() => void handleClick()}
        className={`${styles.switch} ${checked ? styles.on : styles.off}`}
      >
        {checked ? (
          <ToggleRight size={18} aria-hidden="true" className={styles.icon} />
        ) : (
          <ToggleLeft size={18} aria-hidden="true" className={styles.icon} />
        )}
        <span className={styles.text}>{stateText}</span>
      </button>
      {error && (
        <span role="alert" className={styles.error}>
          {error}
        </span>
      )}
    </span>
  );
}
