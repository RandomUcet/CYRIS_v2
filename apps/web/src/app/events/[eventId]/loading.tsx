export default function EventLoading() {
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
      <span>Loading operational workspace…</span>
    </main>
  );
}
