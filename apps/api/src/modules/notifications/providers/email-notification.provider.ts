import { Injectable } from '@nestjs/common';
import { MailService, type SmtpDeliveryResult } from '../../mail/mail.service.js';
import { ConfigService } from '../../config/config.service.js';
import type { NotificationItem, SupportedLocale } from '@cyris/contracts';
import type { INotificationProvider, NotificationContext } from './notification-provider.interface.js';

const signInMessage: Record<SupportedLocale, string> = {
  cs: 'Přihlaste se do systému CYRIS a zobrazte si oznámení.',
  en: 'Please sign in to CYRIS to review your notifications.',
  de: 'Melden Sie sich bei CYRIS an, um Ihre Benachrichtigungen zu lesen.',
  pl: 'Zaloguj się do CYRIS, aby sprawdzić powiadomienia.',
};

@Injectable()
export class EmailNotificationProvider implements INotificationProvider {
  readonly channel = 'EMAIL' as const;

  // Domains that must NEVER leak detailed parameters into plaintext emails
  private readonly sensitiveTypes = new Set([
    'SCENARIO_INJECT_READY',
    'SCENARIO_BRIEFING',
    'MEDICAL_ASSIGNMENT',
    'MEDICAL_UPDATE',
    'EVALUATION_ATTENTION',
    'EVALUATION_SCORE',
    'RESTRICTED_EVIDENCE',
    'COURT_RESTRICTED',
  ]);

  constructor(
    private readonly mailService: MailService,
    private readonly configService: ConfigService
  ) {}

  private signInNotice(to: string, preferredLocale: string | undefined) {
    const locale = preferredLocale as SupportedLocale | undefined;
    const message = locale && Object.hasOwn(signInMessage, locale) ? signInMessage[locale] : signInMessage.en;
    const publicBaseUrl = this.configService.values.PUBLIC_WEB_URL || 'http://localhost:3000';
    return { to, subject: 'CYRIS', text: `${message}\n\n${publicBaseUrl}` };
  }

  deliverQueued(to: string, locale: string): Promise<SmtpDeliveryResult> {
    return this.mailService.sendNotification(this.signInNotice(to, locale));
  }

  async deliver(notification: NotificationItem, context?: NotificationContext): Promise<boolean> {
    if (!context?.userEmail || !this.mailService.notificationDeliveryEnabled) {
      return false;
    }

    const config = this.configService.values;
    const publicBaseUrl = config.PUBLIC_WEB_URL || 'http://localhost:3000';
    if (config.SMTP_MODE !== 'capture') {
      // Relayed notifications carry no operational data, identifiers, or resource links.
      return this.mailService.sendMail(this.signInNotice(context.userEmail, context.userLocale));
    }

    const actionLink = notification.actionUrl
      ? `${publicBaseUrl}${notification.actionUrl.startsWith('/') ? '' : '/'}${notification.actionUrl}`
      : publicBaseUrl;

    const isSensitive = this.sensitiveTypes.has(notification.type);

    // Safe subject & text compilation
    let subject = `[CYRIS] Operational Alert: ${notification.type.replace(/_/g, ' ')}`;
    let textBody: string;

    if (isSensitive) {
      // Redacted generic operational summary - no medical vitals, scenario secrets, or evaluator scores
      subject = `[CYRIS] Confidential Operational Notice`;
      textBody = `A restricted operational item requires your attention in CYRIS.\n\n` +
        `Due to exercise operational security policy, confidential details are not transmitted over email.\n\n` +
        `Please sign in securely to review the item:\n${actionLink}\n\n` +
        `CYRIS Exercise Control Platform`;
    } else {
      const details = notification.templateParams?.title || notification.templateParams?.taskNumber || '';
      textBody = `CYRIS Operational Notification:\n\n` +
        `Type: ${notification.type}\n` +
        `Severity: ${notification.severity}\n` +
        (details ? `Summary: ${details}\n` : '') +
        `\nView in CYRIS:\n${actionLink}\n\n` +
        `CYRIS Exercise Control Platform`;
    }

    return this.mailService.sendMail({
      to: context.userEmail,
      subject,
      text: textBody,
    });
  }
}
