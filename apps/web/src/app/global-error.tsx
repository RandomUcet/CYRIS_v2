'use client';

import { useEffect } from 'react';

export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error('CYRIS global layout error:', error);
  }, [error]);

  return (
    <html lang="en">
      <body
        style={{
          margin: 0,
          minHeight: '100vh',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          padding: '24px',
          background: '#f5f6f7',
          color: '#171a1f',
          fontFamily: "-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif",
        }}
      >
        <main
          role="alert"
          style={{
            width: '100%',
            maxWidth: '460px',
            background: '#ffffff',
            border: '1px solid #d9dee5',
            borderTop: '2px solid #ef4444',
            borderRadius: '4px',
            padding: '20px',
            display: 'flex',
            flexDirection: 'column',
            gap: '12px',
          }}
        >
          <h1 style={{ margin: 0, fontSize: '15px', fontWeight: 600 }}>
            CYRIS workspace error
          </h1>
          <p style={{ margin: 0, fontSize: '13px', color: '#4f5966', lineHeight: 1.5 }}>
            A critical rendering error occurred. Reload the application to restore your session.
          </p>
          {error.digest && (
            <div style={{ fontSize: '11px', fontFamily: 'monospace', color: '#667085' }}>
              REF: {error.digest}
            </div>
          )}
          <div style={{ display: 'flex', gap: '8px', paddingTop: '4px' }}>
            <button
              type="button"
              onClick={reset}
              style={{
                padding: '6px 12px',
                fontSize: '12px',
                fontWeight: 500,
                background: '#2f6f9f',
                color: '#ffffff',
                border: '1px solid #245878',
                borderRadius: '4px',
                cursor: 'pointer',
              }}
            >
              Retry
            </button>
            <a
              href="/"
              style={{
                padding: '6px 12px',
                fontSize: '12px',
                fontWeight: 500,
                background: '#f0f2f4',
                color: '#171a1f',
                border: '1px solid #d9dee5',
                borderRadius: '4px',
                textDecoration: 'none',
              }}
            >
              Return home
            </a>
          </div>
        </main>
      </body>
    </html>
  );
}
