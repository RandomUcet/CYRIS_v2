type RequestHeaders = Readonly<Record<string, string | string[] | undefined>>;

/**
 * Browser write-origin boundary. Never derive trust from Host or forwarded headers.
 * Headerless non-browser integrations remain supported; browser requests with
 * cross-site/same-site metadata and no verified origin are rejected.
 * Authentication and resource authorization still apply independently.
 */
export function permitsWriteOrigin(method: string, headers: RequestHeaders, trustedOrigin: string): boolean {
  if (['GET', 'HEAD', 'OPTIONS'].includes(method.toUpperCase())) return true;
  const origin = headers.origin;
  const site = headers['sec-fetch-site'];
  const referer = headers.referer;
  if (Array.isArray(origin) || Array.isArray(site) || Array.isArray(referer)) return false;
  if (origin !== undefined) return origin === trustedOrigin;
  if (referer !== undefined) {
    try {
      const url = new URL(referer);
      return !url.username && !url.password && url.origin === trustedOrigin;
    } catch { return false; }
  }
  if (site !== undefined) return site === 'same-origin';
  return true; // CLI/service requests without browser-origin signals.
}
