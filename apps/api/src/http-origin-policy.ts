type RequestHeaders = Readonly<Record<string, string | string[] | undefined>>;

/**
 * Browser write-origin boundary. Never derive trust from Host or forwarded headers.
 * Headerless non-browser integrations remain supported; browser requests with
 * cross-site/same-site metadata and no verified origin are rejected.
 * Authentication and resource authorization still apply independently.
 */
export function permitsWriteOrigin(method: string, headers: RequestHeaders, trustedOrigin: string | readonly string[]): boolean {
  if (['GET', 'HEAD', 'OPTIONS'].includes(method.toUpperCase())) return true;
  const origin = headers.origin;
  const site = headers['sec-fetch-site'];
  const referer = headers.referer;
  if (Array.isArray(origin) || Array.isArray(site) || Array.isArray(referer)) return false;
  const origins = typeof trustedOrigin === 'string' ? [trustedOrigin] : trustedOrigin;
  const multi = origins.length > 1;
  // Multiple approved hosts are still separate browser origins. Reject explicit
  // cross-origin Fetch Metadata; do not make a secondary host a CSRF exception.
  if (multi && site !== undefined && site !== 'same-origin') return false;
  if (origin !== undefined) {
    if (!origins.includes(origin)) return false;
    if (multi && referer !== undefined) {
      try {
        const url = new URL(referer);
        return !url.username && !url.password && url.origin === origin;
      } catch { return false; }
    }
    return true;
  }
  if (referer !== undefined) {
    try {
      const url = new URL(referer);
      return !url.username && !url.password && origins.includes(url.origin);
    } catch { return false; }
  }
  if (site !== undefined) return !multi && site === 'same-origin';
  return true; // CLI/service requests without browser-origin signals.
}
