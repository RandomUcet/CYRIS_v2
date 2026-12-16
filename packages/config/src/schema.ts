import { z } from 'zod';

const emptyToUndefined = (value: unknown) => value === '' ? undefined : value;
const smtpMode = z.enum(['disabled', 'capture', 'starttls', 'smtps']);
export const SmtpMailboxSchema = z.string().email().max(254);
const optionalSmtpAddress = z.preprocess(emptyToUndefined, SmtpMailboxSchema.optional());
const captureHosts = new Set(['localhost', '127.0.0.1', '::1', 'mailpit']);

/** Explicit additional browser origins; never infer trust from request headers. */
export function trustedWebOrigins(publicWebUrl: string, additional?: string, production = false): string[] {
  const canonical = new URL(publicWebUrl).origin;
  if (additional === undefined || additional === '') return [canonical];
  const entries = additional.split(',').map(value => value.trim());
  if (entries.length > 16) throw new Error('At most 16 explicit web origins are supported');
  const validate = (value: string): string => {
    const url = new URL(value);
    if (value.includes('*') || url.origin !== value || !['https:', 'http:'].includes(url.protocol)
      || (production && url.protocol !== 'https:')) {
      throw new Error('Use exact HTTP(S) origins without paths, credentials, wildcards or query strings; production requires HTTPS');
    }
    return url.origin;
  };
  return [...new Set([validate(canonical), ...entries.map(validate)])];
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
  CYRIS_ALLOWED_ORIGINS: z.preprocess(emptyToUndefined, z.string().max(4096).optional()),
}).transform((config) => {
  const mode = config.SMTP_MODE ?? (config.NODE_ENV === 'production' ? 'disabled' : 'capture');
  return {
    ...config,
    SMTP_MODE: mode,
    SMTP_HOST: config.SMTP_HOST ?? (mode === 'capture' ? 'localhost' : undefined),
    SMTP_PORT: config.SMTP_PORT ?? { disabled: undefined, capture: 1025, starttls: 587, smtps: 465 }[mode],
    SMTP_FROM: config.SMTP_FROM ?? (mode === 'capture' ? 'no-reply@cyris.local' : undefined),
    SMTP_NOTIFICATIONS_ENABLED: (config.SMTP_NOTIFICATIONS_ENABLED ?? String(mode === 'capture')) === 'true',
  };
}).superRefine((config, ctx) => {
  const issue = (key: string, message: string) => ctx.addIssue({ code: 'custom', path: [key], message });
  const { SMTP_MODE: mode, SMTP_HOST: host, SMTP_USER: user, SMTP_PASSWORD: password } = config;
  if (config.CYRIS_ALLOWED_ORIGINS !== undefined) {
    try {
      trustedWebOrigins(config.PUBLIC_WEB_URL, config.CYRIS_ALLOWED_ORIGINS, config.NODE_ENV === 'production');
    } catch {
      issue('CYRIS_ALLOWED_ORIGINS', 'Configure up to 16 exact HTTP(S) origins, without wildcards, credentials, paths or query strings; production requires HTTPS');
    }
  }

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
});

export type EnvConfig = z.infer<typeof EnvSchema>;
