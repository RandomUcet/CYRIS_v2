import { Injectable, Logger, OnApplicationShutdown } from '@nestjs/common';
import { SmtpMailboxSchema } from '@cyris/config';
import type { DependencyHealth, SmtpDiagnostic } from '@cyris/contracts';
import { createTransport, type Mail } from 'nodemailer';
import type { SMTPSentMessageInfo, SMTPTransportOptions } from 'nodemailer/lib/smtp-transport';
import { ConfigService } from '../config/config.service.js';

const READINESS_WAIT_MS = 1_500;
const DIAGNOSTIC_CACHE_MS = 30_000;
type SmtpFailure = NonNullable<SmtpDiagnostic['reason']>;
type OutgoingMail = { to: string; subject: string; text: string };
export type SmtpSendOptions = { signal?: AbortSignal };
export type SmtpDeliveryResult = { outcome: 'accepted' | 'failed' | 'retry' | 'unknown'; reason?: SmtpFailure };

function isAbortError(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const e = error as { name?: string; code?: string };
  return e.name === 'AbortError' || e.code === 'ABORT_ERR' || e.code === 'EABORT';
}

function classifyFailure(error: unknown): SmtpFailure {
  if (!(error instanceof Error)) return 'unavailable';
  const { code, command, responseCode } = error as Error & { code?: string; command?: string; responseCode?: number };
  if (code === 'ETIMEDOUT') return 'timeout';
  if (code === 'EAUTH' || code === 'ENOAUTH' || responseCode === 535) return 'authentication';
  if (code === 'ETLS' || command === 'STARTTLS' || code?.startsWith('ERR_TLS_') ||
      code?.includes('CERT') || code?.includes('SELF_SIGNED') || code?.startsWith('UNABLE_TO_VERIFY_')) return 'tls';
  // Nodemailer reports TLS socket errors as ESOCKET, replacing Node's certificate error code.
  if (code === 'ESOCKET' && /certificate|ssl routines|tls alert/i.test(error.message)) return 'tls';
  if (code === 'EDNS') return 'dns';
  if (code === 'EENVELOPE' || code === 'EMESSAGE' || (responseCode && responseCode >= 400)) return 'rejected';
  if (code === 'ECONNECTION' || code === 'ESOCKET') return 'connection';
  return 'unavailable';
}

function deliveryFailure(error: unknown, signal?: AbortSignal): SmtpDeliveryResult {
  if (signal?.aborted || isAbortError(error)) {
    return { outcome: 'unknown', reason: 'connection' };
  }
  const reason = classifyFailure(error);
  if (!(error instanceof Error)) return { outcome: 'unknown', reason };
  const { code, syscall, command, responseCode } = error as Error & {
    code?: string; syscall?: string; command?: string; responseCode?: number;
  };
  // Nodemailer also marks socket failures after DATA as CONN. Retry only when
  // the socket never connected or the relay explicitly declined this message.
  if (code === 'EDNS' || syscall === 'connect' || command === 'GREETING') return { outcome: 'retry', reason };
  if (command && ['MAIL FROM', 'RCPT TO', 'DATA'].includes(command) && responseCode && responseCode >= 400) {
    return { outcome: responseCode < 500 ? 'retry' : 'failed', reason };
  }
  if (code === 'EAUTH' || code === 'ENOAUTH' || command === 'STARTTLS') return { outcome: 'failed', reason };
  return { outcome: 'unknown', reason };
}

@Injectable()
export class MailService implements OnApplicationShutdown {
  private readonly logger = new Logger(MailService.name);
  private readonly transporter?: Mail<SMTPSentMessageInfo, SMTPTransportOptions>;
  private lastProbe?: { result: SmtpDiagnostic; completedAt: number };
  private pendingProbe?: Promise<SmtpDiagnostic>;

  constructor(private readonly configService: ConfigService) {
    const config = this.configService.values;
    if (config.SMTP_MODE === 'disabled') return;

    const auth = config.SMTP_USER && config.SMTP_PASSWORD
      ? { user: config.SMTP_USER, pass: config.SMTP_PASSWORD }
      : undefined;
    this.transporter = createTransport({
      host: config.SMTP_HOST,
      port: config.SMTP_PORT,
      secure: config.SMTP_MODE === 'smtps',
      requireTLS: config.SMTP_MODE === 'starttls',
      ignoreTLS: config.SMTP_MODE === 'capture',
      tls: { minVersion: 'TLSv1.2', rejectUnauthorized: true },
      auth,
      forceAuth: Boolean(auth),
      logger: false,
      disableFileAccess: true,
      disableUrlAccess: true,
      dnsTimeout: 2_500,
      connectionTimeout: 3_000,
      greetingTimeout: 3_000,
      socketTimeout: 5_000,
    });
  }

  get notificationDeliveryEnabled(): boolean {
    return this.configService.values.SMTP_NOTIFICATIONS_ENABLED;
  }

  summary(): Pick<SmtpDiagnostic, 'mode' | 'notificationsEnabled' | 'testRecipientConfigured'> {
    const config = this.configService.values;
    return {
      mode: config.SMTP_MODE,
      notificationsEnabled: config.SMTP_NOTIFICATIONS_ENABLED,
      testRecipientConfigured: Boolean(config.SMTP_TEST_RECIPIENT),
    };
  }

  private async inspect(
    success: 'connected' | 'accepted',
    action: () => Promise<unknown>,
  ): Promise<SmtpDiagnostic> {
    const start = Date.now();
    try {
      await action();
      return { ...this.summary(), status: success, latencyMs: Date.now() - start };
    } catch (error) {
      const reason = classifyFailure(error);
      this.logger.warn(`SMTP ${success === 'connected' ? 'verification' : 'delivery'} failed (${reason})`);
      return { ...this.summary(), status: 'failed', reason, latencyMs: Date.now() - start };
    }
  }

  async verifyConnection(): Promise<SmtpDiagnostic> {
    const transport = this.transporter;
    if (!transport) return { ...this.summary(), status: 'disabled' };
    if (this.lastProbe && Date.now() - this.lastProbe.completedAt < DIAGNOSTIC_CACHE_MS) return this.lastProbe.result;

    this.pendingProbe ??= this.inspect('connected', () => transport.verify()).then((result) => {
      this.lastProbe = { result, completedAt: Date.now() };
      return result;
    }).finally(() => { this.pendingProbe = undefined; });
    return this.pendingProbe;
  }

  async sendMail(mail: OutgoingMail): Promise<boolean> {
    return (await this.sendNotification(mail)).outcome === 'accepted';
  }

  async sendNotification(mail: OutgoingMail): Promise<SmtpDeliveryResult> {
    if (!this.notificationDeliveryEnabled || !this.transporter) return { outcome: 'failed', reason: 'unavailable' };
    if (!SmtpMailboxSchema.safeParse(mail.to).success) return { outcome: 'failed', reason: 'rejected' };
    try {
      await this.dispatch(mail);
      return { outcome: 'accepted' };
    } catch (error) {
      const result = deliveryFailure(error);
      this.logger.warn(`SMTP notification ${result.outcome} (${result.reason})`);
      return result;
    }
  }

  onApplicationShutdown(): void {
    this.transporter?.close();
  }

  /** Authorized outbound communication dispatch (gated by caller permission, rate limit & redaction). */
  async sendAuthorizedCommunication(
    mail: OutgoingMail,
    options?: SmtpSendOptions,
  ): Promise<SmtpDeliveryResult> {
    if (!this.transporter) return { outcome: 'failed', reason: 'unavailable' };
    if (!SmtpMailboxSchema.safeParse(mail.to).success) return { outcome: 'failed', reason: 'rejected' };
    if (options?.signal?.aborted) return { outcome: 'unknown', reason: 'connection' };
    try {
      await this.dispatch(mail, options?.signal);
      return { outcome: 'accepted' };
    } catch (error) {
      const result = deliveryFailure(error, options?.signal);
      this.logger.warn(`SMTP authorized communication ${result.outcome} (${result.reason})`);
      return result;
    }
  }

  async sendTestMessage(): Promise<SmtpDiagnostic> {
    if (!this.transporter) return { ...this.summary(), status: 'disabled' };
    const to = this.configService.values.SMTP_TEST_RECIPIENT;
    if (!to) return { ...this.summary(), status: 'failed', reason: 'test_recipient_missing' };
    return this.inspect('accepted', () => this.dispatch({
      to,
      subject: 'CYRIS SMTP delivery test',
      text: 'This message verifies the configured CYRIS SMTP relay. It contains no operational data.',
    }));
  }

  private async dispatch(mail: OutgoingMail, signal?: AbortSignal): Promise<void> {
    const config = this.configService.values;
    if (!this.transporter || !config.SMTP_FROM) throw new Error('SMTP transport disabled');
    if (!SmtpMailboxSchema.safeParse(mail.to).success) {
      throw Object.assign(new Error('Invalid SMTP recipient'), { code: 'EENVELOPE' });
    }

    const result = await this.transporter.sendMail({
      ...mail,
      to: { name: '', address: mail.to },
      from: { name: config.SMTP_FROM_NAME, address: config.SMTP_FROM },
      ...(signal ? { signal } : {}),
    });
    if (!result.accepted.length) throw Object.assign(new Error('SMTP message rejected'), { code: 'EENVELOPE' });
  }

  async checkHealth(): Promise<DependencyHealth | undefined> {
    if (!this.transporter) return undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const result = await Promise.race([
        this.verifyConnection(),
        new Promise<undefined>((resolve) => { timer = setTimeout(() => resolve(undefined), READINESS_WAIT_MS); }),
      ]);
      return result?.status === 'connected'
        ? { status: 'up', latencyMs: result.latencyMs }
        : { status: 'down', error: 'Mail transport unavailable' };
    } finally {
      clearTimeout(timer);
    }
  }
}
