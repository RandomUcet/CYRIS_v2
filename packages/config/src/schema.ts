import { z } from 'zod';

const emptyToUndefined = (value: unknown) => value === '' ? undefined : value;
const smtpMode = z.enum(['disabled', 'capture', 'starttls', 'smtps']);
export const SmtpMailboxSchema = z.string().email().max(254);
const optionalSmtpAddress = z.preprocess(emptyToUndefined, SmtpMailboxSchema.optional());
const captureHosts = new Set(['localhost', '127.0.0.1', '::1', 'mailpit']);

export function isLocalOrPrivateSparkEndpoint(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return false;
    if (parsed.username || parsed.password || parsed.search || parsed.hash) return false;
    const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
    if (!host) return false;
    if (host === 'localhost' || host === '127.0.0.1' || host === '::1') return true;
    const ipv4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(host);
    if (ipv4) {
      const octets = ipv4.slice(1).map(Number);
      if (octets.some((n) => n < 0 || n > 255)) return false;
      const [a, b] = octets as [number, number, number, number];
      return a === 10 || a === 127 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168);
    }
    if (host.endsWith('.local') || host.endsWith('.internal') || host.endsWith('.lan')) return true;
    // Allow single-label Docker / internal service hostnames (never public FQDNs).
    return /^[a-z0-9-]+$/i.test(host);
  } catch {
    return false;
  }
}

export const EnvSchema = z.object({
  NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
  PORT: z.coerce.number().default(4000),

  // PostgreSQL
  DATABASE_URL: z.string().url().min(1, 'DATABASE_URL is required'),
  POSTGRES_DB: z.string().min(1, 'POSTGRES_DB is required').default('cyris'),
  POSTGRES_USER: z.string().min(1, 'POSTGRES_USER is required').default('cyris'),
  POSTGRES_PASSWORD: z.string().min(1, 'POSTGRES_PASSWORD is required'),

  // Redis
  REDIS_URL: z.string().url().min(1, 'REDIS_URL is required').default('redis://localhost:6379'),

  CYRIS_AI_MAX_CONCURRENT: z.coerce.number().int().min(1).max(16).default(2),
  CYRIS_AI_MAX_WAIT_MS: z.coerce.number().int().min(0).max(15000).default(8000),
  CYRIS_AI_MAX_PENDING: z.coerce.number().int().min(1).max(64).default(16),

  // Isolated shared Spark admission broker for CYLAB Discord (strictly background priority, disabled by default)
  CYRIS_CYLAB_SPARK_ENABLED: z.preprocess(emptyToUndefined, z.enum(['true', 'false']).default('false')),
  CYRIS_CYLAB_SPARK_TOKEN: z.preprocess(emptyToUndefined, z.string().min(24).max(512).optional()),
  CYRIS_CYLAB_SPARK_MAINTENANCE: z.preprocess(emptyToUndefined, z.enum(['true', 'false']).default('false')),
  CYRIS_CYLAB_SPARK_CHAT_URL: z.preprocess(emptyToUndefined, z.string().url().default('http://10.15.69.2:8000/v1')),
  CYRIS_CYLAB_SPARK_EMBEDDING_URL: z.preprocess(emptyToUndefined, z.string().url().default('http://10.15.69.2:8001/v1')),
  CYRIS_CYLAB_SPARK_CHAT_MODEL: z.preprocess(emptyToUndefined, z.string().trim().min(1).max(160).default('nvidia/Qwen3.8-27B-NVFP4')),
  CYRIS_CYLAB_SPARK_EMBEDDING_MODEL: z.preprocess(emptyToUndefined, z.string().trim().min(1).max(160).default('Qwen/Qwen3-Embedding-8B')),
  CYRIS_CYLAB_SPARK_MAX_TOKENS: z.coerce.number().int().min(64).max(1024).default(600),
  CYRIS_CYLAB_SPARK_TIMEOUT_MS: z.coerce.number().int().min(3000).max(60000).default(25000),

  // Typesense
  TYPESENSE_HOST: z.string().min(1, 'TYPESENSE_HOST is required').default('localhost'),
  TYPESENSE_PORT: z.coerce.number().default(8108),
  TYPESENSE_API_KEY: z.string().min(1, 'TYPESENSE_API_KEY is required'),

  // MinIO / S3 Object Storage
  S3_ENDPOINT: z.string().url().min(1, 'S3_ENDPOINT is required').default('http://localhost:9000'),
  S3_REGION: z.string().min(1, 'S3_REGION is required').default('us-east-1'),
  S3_BUCKET: z.string().min(1, 'S3_BUCKET is required').default('cyris-storage'),
  S3_AUDIT_BUCKET: z.string().min(1, 'S3_AUDIT_BUCKET is required').default('cyris-audit'),
  S3_ACCESS_KEY: z.string().min(1, 'S3_ACCESS_KEY is required'),
  S3_SECRET_KEY: z.string().min(1, 'S3_SECRET_KEY is required'),

  // SMTP is disabled by default in production. Capture can only use local Mailpit.
  SMTP_MODE: z.preprocess(emptyToUndefined, smtpMode.optional()),
  SMTP_HOST: z.preprocess(emptyToUndefined, z.string().max(253).regex(/^[a-z0-9.:-]+$/i).optional()),
  SMTP_PORT: z.preprocess(emptyToUndefined, z.coerce.number().int().min(1).max(65535).optional()),
  SMTP_USER: z.preprocess(emptyToUndefined, z.string().max(512).optional()),
  SMTP_PASSWORD: z.preprocess(emptyToUndefined, z.string().max(4096).optional()),
  SMTP_FROM: optionalSmtpAddress,
  SMTP_FROM_NAME: z.preprocess(emptyToUndefined, z.string().trim().min(1).max(120).regex(/^[^\r\n]+$/).default('CYRIS System')),
  SMTP_NOTIFICATIONS_ENABLED: z.preprocess(emptyToUndefined, z.enum(['true', 'false']).optional()),
  SMTP_TEST_RECIPIENT: optionalSmtpAddress,

  // CYRIS Security
  CYRIS_MASTER_KEY: z
    .string()
    .min(32, 'CYRIS_MASTER_KEY must be at least 32 characters long for cryptographic envelope encryption'),

  // Public Web App URL
  PUBLIC_WEB_URL: z.string().default('http://localhost:3000'),
}).transform((config) => {
  const mode = config.SMTP_MODE ?? (config.NODE_ENV === 'production' ? 'disabled' : 'capture');
  return {
    ...config,
    SMTP_MODE: mode,
    SMTP_HOST: config.SMTP_HOST ?? (mode === 'capture' ? 'localhost' : undefined),
    SMTP_PORT: config.SMTP_PORT ?? { disabled: undefined, capture: 1025, starttls: 587, smtps: 465 }[mode],
    SMTP_FROM: config.SMTP_FROM ?? (mode === 'capture' ? 'no-reply@cyris.local' : undefined),
    SMTP_NOTIFICATIONS_ENABLED: (config.SMTP_NOTIFICATIONS_ENABLED ?? String(mode === 'capture')) === 'true',
    CYRIS_CYLAB_SPARK_ENABLED: config.CYRIS_CYLAB_SPARK_ENABLED === 'true',
    CYRIS_CYLAB_SPARK_MAINTENANCE: config.CYRIS_CYLAB_SPARK_MAINTENANCE === 'true',
  };
}).superRefine((config, ctx) => {
  const issue = (key: string, message: string) => ctx.addIssue({ code: 'custom', path: [key], message });
  const { SMTP_MODE: mode, SMTP_HOST: host, SMTP_USER: user, SMTP_PASSWORD: password } = config;

  if (mode === 'capture') {
    if (config.NODE_ENV === 'production') issue('SMTP_MODE', 'Capture is only available outside production');
    if (!host || !captureHosts.has(host.toLowerCase())) issue('SMTP_HOST', 'Capture requires localhost or the local mailpit container');
    if (user || password) issue('SMTP_USER', 'Capture cannot use SMTP credentials');
  }
  if (mode === 'smtps' || mode === 'starttls') {
    if (!host) issue('SMTP_HOST', 'A relay host is required for encrypted SMTP');
    if (!config.SMTP_FROM) issue('SMTP_FROM', 'A sender address is required for encrypted SMTP');
    if (Boolean(user) !== Boolean(password)) issue('SMTP_USER', 'Set both SMTP_USER and SMTP_PASSWORD, or leave both empty');
  }
  if (mode === 'disabled' && config.SMTP_NOTIFICATIONS_ENABLED) {
    issue('SMTP_NOTIFICATIONS_ENABLED', 'Select a transport before enabling mail notifications');
  }
  if (config.CYRIS_CYLAB_SPARK_ENABLED) {
    if (!config.CYRIS_CYLAB_SPARK_TOKEN) {
      issue('CYRIS_CYLAB_SPARK_TOKEN', 'An independent service token (min 24 chars) is required when CYRIS_CYLAB_SPARK_ENABLED=true');
    } else if (config.CYRIS_CYLAB_SPARK_TOKEN === config.CYRIS_MASTER_KEY) {
      issue('CYRIS_CYLAB_SPARK_TOKEN', 'CYRIS_CYLAB_SPARK_TOKEN must not reuse CYRIS_MASTER_KEY');
    }
    if (!isLocalOrPrivateSparkEndpoint(config.CYRIS_CYLAB_SPARK_CHAT_URL)) {
      issue('CYRIS_CYLAB_SPARK_CHAT_URL', 'CYLAB Spark chat endpoint must target a private/local DGX Spark address (no cloud fallback)');
    }
    if (!isLocalOrPrivateSparkEndpoint(config.CYRIS_CYLAB_SPARK_EMBEDDING_URL)) {
      issue('CYRIS_CYLAB_SPARK_EMBEDDING_URL', 'CYLAB Spark embedding endpoint must target a private/local DGX Spark address (no cloud fallback)');
    }
  }
});

export type EnvConfig = z.infer<typeof EnvSchema>;
