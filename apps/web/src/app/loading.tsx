export default function RootLoading() {
  return (
    <main
      role="status"
      aria-live="polite"
      style={{
        minHeight: '100vh',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        background: 'var(--bg-canvas)',
        color: 'var(--text-muted)',
        fontSize: '13px',
        fontFamily: 'var(--font-sans)',
      }}
    >
      <span>Loading CYRIS…</span>
    </main>
  );
}
