import { Injectable, Logger, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';
import { NotificationsService } from './notifications.service.js';
import { NotificationEmailOutboxService } from './notification-email-outbox.service.js';
import { EmailNotificationProvider } from './providers/email-notification.provider.js';

@Injectable()
export class NotificationEmailDrainService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(NotificationEmailDrainService.name);
  private timer?: ReturnType<typeof setInterval>;
  private busy = false;
  private stopped = false;

  constructor(
    private readonly outbox: NotificationEmailOutboxService,
    private readonly notifications: NotificationsService,
    private readonly provider: EmailNotificationProvider,
  ) {}

  onModuleInit(): void {
    // Disabled instances still resolve abandoned leases and expire undelivered jobs.
    this.timer = setInterval(() => { void this.drain(); }, this.outbox.enabled ? 1_000 : 60_000);
    this.timer.unref();
  }

  onModuleDestroy(): void {
    this.stopped = true;
    clearInterval(this.timer);
  }

  async drain(): Promise<void> {
    if (this.busy || this.stopped) return;
    this.busy = true;
    try {
      for (let count = 0; count < 4 && !this.stopped; count++) {
        const claim = await this.outbox.claim();
        if (!claim) return;
        const target = await this.notifications.approvedEmail(claim.payload);
        if (!target) {
          await this.outbox.skip(claim);
          continue;
        }
        if (this.stopped || !await this.outbox.startSend(claim)) continue;
        // If this process stops after the fence, no other instance can transmit
        // this job unless we committed proof the relay refused our attempt.
        const result = await this.provider.deliverQueued(target.address, target.locale);
        await this.outbox.finish(claim, result);
      }
    } catch {
      this.logger.warn('Notification mail processing interrupted. Pending lease recovery will reconcile the attempt.');
    } finally {
      this.busy = false;
    }
  }
}
