import styles from './Brand.module.css';

export function CyrisWordmark({ compact = false }: { compact?: boolean }) {
  return (
    <svg className={`cyris-signature ${styles.signature}${compact?' compact':''}`} viewBox={compact ? '0 0 38 32' : '0 0 126 32'} role="img" aria-label="CYRIS">
      <use href="/brand/cyris.svg?v=4#signal" className={styles.signal} />
      {!compact && <use href="/brand/cyris.svg?v=4#letters" fill="currentColor" />}
    </svg>
  );
}

export function CylabLogo({ dark = false }: { dark?: boolean }) {
  return (
    <img
      className="cylab-wordmark"
      src={dark ? '/brand/cylab-dark.svg' : '/brand/cylab.svg'}
      width={dark ? 68 : 94}
      height={dark ? 23 : 32}
      alt="CYLAB"
    />
  );
}
