import { createHash } from 'node:crypto';
import { gunzipSync } from 'node:zlib';
import { ActNumberSchema, LegalDateSchema } from './types.js';

/**
 * Official Czech government and EU legislative host allowlists.
 * Any outbound request to a host outside its channel allowlist fails closed.
 */
export const OFFICIAL_ESBIRKA_OPENDATA_HOSTS = [
  'opendata.eselpoint.gov.cz',
] as const;

export const OFFICIAL_ESBIRKA_PORTAL_HOSTS = ['e-sbirka.gov.cz'] as const;

export const OFFICIAL_ESBIRKA_REST_HOSTS = ['api.e-sbirka.gov.cz'] as const;

export const OFFICIAL_CZ_JUDIKATURA_HOSTS = [
  'rozhodnuti.justice.cz',
  'nsoud.cz',
  'nssoud.cz',
  'nalus.usoud.cz',
] as const;

export const OFFICIAL_EUR_LEX_HOSTS = [
  'eur-lex.europa.eu',
  'publications.europa.eu',
] as const;

export const DEFAULT_HTTP_TIMEOUT_MS = 15_000;
export const DEFAULT_MAX_RESPONSE_BYTES = 20 * 1024 * 1024; // 20 MiB bounded cap
export const DEFAULT_MAX_DECOMPRESSED_BYTES = 64 * 1024 * 1024; // 64 MiB bounded cap
export const DEFAULT_MAX_DECOMPRESSION_RATIO = 40;
export const DEFAULT_MAX_REDIRECTS = 3;
export const DEFAULT_MAX_RETRIES = 2;

const PRIVATE_OR_LOOPBACK_HOST_PATTERNS: readonly RegExp[] = [
  /^localhost$/i,
  /^127\./,
  /^10\./,
  /^192\.168\./,
  /^169\.254\./,
  /^0\./,
  /^100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\./,
  /^172\.(1[6-9]|2\d|3[0-1])\./,
  /^\[?::\]?$/,
  /^\[?::1\]?$/,
  /^\[?::ffff:/i,
  /^\[?fe80:/i,
  /^\[?fc/i,
  /^\[?fd/i,
];

export class OfficialSourcePolicyError extends Error {
  constructor(
    public readonly code:
      | 'DISALLOWED_PROTOCOL'
      | 'DISALLOWED_HOST'
      | 'DISALLOWED_PORT'
      | 'CREDENTIALS_IN_URL'
      | 'PRIVATE_ADDRESS'
      | 'REDIRECT_LIMIT_EXCEEDED'
      | 'PAYLOAD_TOO_LARGE'
      | 'DECOMPRESSION_LIMIT_EXCEEDED'
      | 'CORRUPTED_GZIP'
      | 'UNEXPECTED_CONTENT_TYPE'
      | 'OUTBOUND_CASE_CONTEXT_FORBIDDEN'
      | 'HTTP_STATUS_ERROR',
    message: string,
  ) {
    super(message);
    this.name = 'OfficialSourcePolicyError';
  }
}

/**
 * Validates that a target URL is strictly HTTPS, has no embedded credentials or non-default port,
 * is not a private/loopback address, and matches the explicit official host allowlist.
 */
export function assertAllowedOfficialUrl(
  rawUrl: string,
  allowedHosts: readonly string[],
): URL {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new OfficialSourcePolicyError(
      'DISALLOWED_HOST',
      `Malformed official source URL: ${rawUrl}`,
    );
  }

  if (parsed.protocol !== 'https:') {
    throw new OfficialSourcePolicyError(
      'DISALLOWED_PROTOCOL',
      `Only HTTPS is permitted for official legal sources; got ${parsed.protocol}`,
    );
  }

  if (parsed.username || parsed.password) {
    throw new OfficialSourcePolicyError(
      'CREDENTIALS_IN_URL',
      'Embedded credentials in official source URL are forbidden',
    );
  }

  if (parsed.port && parsed.port !== '443') {
    throw new OfficialSourcePolicyError(
      'DISALLOWED_PORT',
      `Non-standard HTTPS port ${parsed.port} is forbidden`,
    );
  }

  const host = parsed.hostname.toLowerCase();
  if (PRIVATE_OR_LOOPBACK_HOST_PATTERNS.some((pattern) => pattern.test(host))) {
    throw new OfficialSourcePolicyError(
      'PRIVATE_ADDRESS',
      `Private or loopback host ${host} is forbidden`,
    );
  }

  const normalizedAllowed = new Set(allowedHosts.map((h) => h.toLowerCase()));
  if (!normalizedAllowed.has(host)) {
    throw new OfficialSourcePolicyError(
      'DISALLOWED_HOST',
      `Host ${host} is not in the official allowlist [${[...normalizedAllowed].join(', ')}]`,
    );
  }

  return parsed;
}

/**
 * Enforces the CYRIS zero-egress privacy boundary:
 * External legislative services may ONLY receive canonical statute identifiers,
 * ISO effective dates, or fixed official dataset filenames — NEVER user questions,
 * case facts, suspect identifiers, or exercise text.
 */
export function assertCanonicalActIdentifiers(
  acts: readonly string[],
  versionDates?: readonly string[],
): { readonly acts: readonly string[]; readonly versionDates: readonly string[] } {
  if (acts.length === 0) {
    throw new OfficialSourcePolicyError(
      'OUTBOUND_CASE_CONTEXT_FORBIDDEN',
      'At least one canonical Czech act identifier (e.g. 40/2009) is required',
    );
  }
  if (acts.length > 50) {
    throw new OfficialSourcePolicyError(
      'PAYLOAD_TOO_LARGE',
      `Bounded batch limit exceeded: requested ${acts.length} acts (max 50)`,
    );
  }

  const normalizedActs: string[] = [];
  for (const act of acts) {
    const parsed = ActNumberSchema.safeParse(act);
    if (!parsed.success) {
      throw new OfficialSourcePolicyError(
        'OUTBOUND_CASE_CONTEXT_FORBIDDEN',
        `Rejected non-canonical act identifier "${act.slice(0, 40)}": only canonical Czech statute numbers (number/year) may be sent to external legislative services`,
      );
    }
    normalizedActs.push(parsed.data);
  }

  if ((versionDates?.length ?? 0) > 50) {
    throw new OfficialSourcePolicyError(
      'PAYLOAD_TOO_LARGE',
      `Bounded batch limit exceeded: requested ${versionDates!.length} version dates (max 50)`,
    );
  }

  const normalizedDates: string[] = [];
  for (const date of versionDates ?? []) {
    const parsed = LegalDateSchema.safeParse(date);
    if (!parsed.success) {
      throw new OfficialSourcePolicyError(
        'OUTBOUND_CASE_CONTEXT_FORBIDDEN',
        `Rejected non-canonical version date "${date.slice(0, 32)}"`,
      );
    }
    normalizedDates.push(parsed.data);
  }

  return {
    acts: [...new Set(normalizedActs)],
    versionDates: [...new Set(normalizedDates)],
  };
}

export interface BoundedFetchOptions {
  readonly allowedHosts: readonly string[];
  readonly headers?: Record<string, string>;
  readonly timeoutMs?: number;
  readonly maxBytes?: number;
  readonly maxRedirects?: number;
  readonly maxRetries?: number;
  readonly expectedContentTypes?: readonly string[];
  readonly fetchImpl?: typeof fetch;
  readonly signal?: AbortSignal;
}

export interface BoundedFetchResult {
  readonly finalUrl: string;
  readonly status: number;
  readonly contentType: string;
  readonly lastModified: string | null;
  readonly body: Buffer;
  readonly sha256: string;
  readonly durationMs: number;
}

function isRetryableStatus(status: number): boolean {
  return status === 429 || status === 502 || status === 503 || status === 504;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function readBoundedBody(
  response: Response,
  maxBytes: number,
): Promise<Buffer> {
  const declaredLen = response.headers.get('content-length');
  if (declaredLen !== null) {
    const numeric = Number(declaredLen);
    if (Number.isFinite(numeric) && numeric > maxBytes) {
      await response.body?.cancel().catch(() => undefined);
      throw new OfficialSourcePolicyError(
        'PAYLOAD_TOO_LARGE',
        `Declared Content-Length ${numeric} exceeds max cap ${maxBytes} bytes`,
      );
    }
  }

  if (!response.body) {
    const arr = await response.arrayBuffer();
    if (arr.byteLength > maxBytes) {
      throw new OfficialSourcePolicyError(
        'PAYLOAD_TOO_LARGE',
        `Response size ${arr.byteLength} exceeds max cap ${maxBytes} bytes`,
      );
    }
    return Buffer.from(arr);
  }

  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value) continue;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel().catch(() => undefined);
        throw new OfficialSourcePolicyError(
          'PAYLOAD_TOO_LARGE',
          `Streamed response exceeded max cap ${maxBytes} bytes`,
        );
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }

  return Buffer.concat(chunks, total);
}

/**
 * Fetches an official legislative resource with:
 * - strict HTTPS allowlist on initial URL and every redirect hop,
 * - bounded timeout and bounded streaming byte cap,
 * - bounded exponential retry only for transient upstream failures,
 * - strict content-type enforcement (blocks SPA HTML masquerading as JSON),
 * - SHA-256 checksum of exact received payload bytes.
 */
export async function fetchOfficialResourceBounded(
  url: string,
  options: BoundedFetchOptions,
): Promise<BoundedFetchResult> {
  const fetchImpl = options.fetchImpl ?? globalThis.fetch;
  const timeoutMs = options.timeoutMs ?? DEFAULT_HTTP_TIMEOUT_MS;
  const maxBytes = options.maxBytes ?? DEFAULT_MAX_RESPONSE_BYTES;
  const maxRedirects = options.maxRedirects ?? DEFAULT_MAX_REDIRECTS;
  const maxRetries = options.maxRetries ?? DEFAULT_MAX_RETRIES;

  const startedAt = Date.now();
  let lastError: unknown;

  const initialHost = assertAllowedOfficialUrl(url, options.allowedHosts).hostname.toLowerCase();

  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    options.signal?.throwIfAborted();
    try {
      let currentUrl = assertAllowedOfficialUrl(url, options.allowedHosts).toString();
      let redirects = 0;

      while (true) {
        const currentHost = new URL(currentUrl).hostname.toLowerCase();
        const requestHeaders: Record<string, string> = {
          'User-Agent': 'CYRIS-LegalCorpus-Adapter/1.0 (+CzechCybertron)',
        };
        for (const [k, v] of Object.entries(options.headers ?? {})) {
          const lk = k.toLowerCase();
          if (
            currentHost !== initialHost &&
            (lk === 'authorization' || lk === 'esel-api-access-key' || lk === 'cookie')
          ) {
            continue;
          }
          requestHeaders[k] = v;
        }

        const timeout = AbortSignal.timeout(timeoutMs);
        const response = await fetchImpl(currentUrl, {
          method: 'GET',
          redirect: 'manual',
          headers: requestHeaders,
          signal: options.signal ? AbortSignal.any([options.signal, timeout]) : timeout,
        });

        if (response.status >= 300 && response.status < 400) {
          const location = response.headers.get('location');
          await response.body?.cancel().catch(() => undefined);
          if (!location) {
            throw new OfficialSourcePolicyError(
              'HTTP_STATUS_ERROR',
              `Redirect ${response.status} missing Location header`,
            );
          }
          redirects += 1;
          if (redirects > maxRedirects) {
            throw new OfficialSourcePolicyError(
              'REDIRECT_LIMIT_EXCEEDED',
              `Exceeded maximum redirect hops (${maxRedirects})`,
            );
          }
          const resolved = new URL(location, currentUrl).toString();
          currentUrl = assertAllowedOfficialUrl(
            resolved,
            options.allowedHosts,
          ).toString();
          continue;
        }

        if (isRetryableStatus(response.status) && attempt < maxRetries) {
          await response.body?.cancel().catch(() => undefined);
          const retryAfter = Number(response.headers.get('retry-after') ?? '');
          const backoffMs = Number.isFinite(retryAfter) && retryAfter > 0
            ? Math.min(retryAfter * 1000, 5_000)
            : 250 * 2 ** attempt;
          await sleep(backoffMs);
          break;
        }

        if (!response.ok) {
          await response.body?.cancel().catch(() => undefined);
          throw new OfficialSourcePolicyError(
            'HTTP_STATUS_ERROR',
            `Official source returned HTTP ${response.status} for ${currentUrl}`,
          );
        }

        const contentType = (response.headers.get('content-type') ?? '')
          .split(';')[0]
          .trim()
          .toLowerCase();

        if (
          options.expectedContentTypes &&
          options.expectedContentTypes.length > 0 &&
          !options.expectedContentTypes.some(
            (allowed) => contentType === allowed.toLowerCase(),
          )
        ) {
          await response.body?.cancel().catch(() => undefined);
          throw new OfficialSourcePolicyError(
            'UNEXPECTED_CONTENT_TYPE',
            `Unexpected Content-Type "${contentType || 'none'}" from ${currentUrl}; expected one of [${options.expectedContentTypes.join(', ')}]`,
          );
        }

        const body = await readBoundedBody(response, maxBytes);
        const sha256 = createHash('sha256').update(body).digest('hex');

        return {
          finalUrl: currentUrl,
          status: response.status,
          contentType,
          lastModified: response.headers.get('last-modified'),
          body,
          sha256,
          durationMs: Date.now() - startedAt,
        };
      }
    } catch (error) {
      options.signal?.throwIfAborted();
      if (error instanceof OfficialSourcePolicyError) {
        throw error;
      }
      lastError = error;
      if (attempt < maxRetries) {
        await sleep(250 * 2 ** attempt);
        continue;
      }
      throw error;
    }
  }

  throw lastError instanceof Error
    ? lastError
    : new Error('Failed to fetch official legislative source');
}

/**
 * Safely decompresses a gzip payload with strict output byte and compression-ratio caps
 * to defend against corrupted archives and gzip bombs.
 */
export function gunzipBounded(
  compressed: Buffer,
  options?: {
    readonly maxOutputBytes?: number;
    readonly maxCompressionRatio?: number;
  },
): Buffer {
  const maxOutputBytes =
    options?.maxOutputBytes ?? DEFAULT_MAX_DECOMPRESSED_BYTES;
  const maxRatio =
    options?.maxCompressionRatio ?? DEFAULT_MAX_DECOMPRESSION_RATIO;

  if (compressed.byteLength < 2 || compressed[0] !== 0x1f || compressed[1] !== 0x8b) {
    throw new OfficialSourcePolicyError(
      'CORRUPTED_GZIP',
      'Payload does not start with valid gzip magic bytes (0x1f 0x8b)',
    );
  }

  let output: Buffer;
  try {
    output = gunzipSync(compressed, { maxOutputLength: maxOutputBytes });
  } catch (err) {
    const code = (err as NodeJS.ErrnoException)?.code;
    if (code === 'ERR_BUFFER_TOO_LARGE') {
      throw new OfficialSourcePolicyError(
        'DECOMPRESSION_LIMIT_EXCEEDED',
        `Decompressed gzip exceeded max cap of ${maxOutputBytes} bytes`,
      );
    }
    throw new OfficialSourcePolicyError(
      'CORRUPTED_GZIP',
      `Failed to decompress gzip archive: ${err instanceof Error ? err.message : String(err)}`,
    );
  }

  if (
    compressed.byteLength >= 1024 &&
    output.byteLength / compressed.byteLength > maxRatio
  ) {
    throw new OfficialSourcePolicyError(
      'DECOMPRESSION_LIMIT_EXCEEDED',
      `Suspicious gzip compression ratio ${(output.byteLength / compressed.byteLength).toFixed(1)}x exceeds max ${maxRatio}x`,
    );
  }

  return output;
}
