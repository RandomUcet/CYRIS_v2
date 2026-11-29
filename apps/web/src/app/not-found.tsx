import Link from 'next/link';

export default function NotFound() {
  return (
    <main
      style={{
        minHeight: '100vh',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: '24px',
        background: 'var(--bg-canvas)',
        color: 'var(--text-primary)',
      }}
    >
      <section
        style={{
          width: '100%',
          maxWidth: '440px',
          background: 'var(--bg-panel)',
          border: '1px solid var(--border-default)',
          borderRadius: 'var(--radius-sm)',
          padding: '20px',
          display: 'flex',
          flexDirection: 'column',
          gap: '10px',
        }}
      >
        <div
          style={{
            fontFamily: 'var(--font-mono)',
            fontSize: '11px',
            fontWeight: 600,
            color: 'var(--text-muted)',
            letterSpacing: '0.06em',
          }}
        >
          HTTP 404
        </div>
        <h1 style={{ margin: 0, fontSize: '15px', fontWeight: 600 }}>Page not found</h1>
        <p style={{ margin: 0, fontSize: '13px', color: 'var(--text-secondary)', lineHeight: 1.5 }}>
          The requested CYRIS route does not exist or is no longer available.
        </p>
        <div style={{ paddingTop: '4px' }}>
          <Link href="/" className="btn btn-primary">
            Return to CYRIS
          </Link>
        </div>
      </section>
    </main>
  );
}
