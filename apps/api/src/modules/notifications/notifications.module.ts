import { Module, Global } from '@nestjs/common';
import { NotificationsService } from './notifications.service.js';
import { NotificationsController } from './notifications.controller.js';
import { ExerciseBroadcastController } from './exercise-broadcast.controller.js';
import { ExerciseBroadcastService } from './exercise-broadcast.service.js';
import { ExerciseBroadcastPlansService } from './exercise-broadcast-plans.service.js';
import { InAppNotificationProvider } from './providers/in-app-notification.provider.js';
import { EmailNotificationProvider } from './providers/email-notification.provider.js';
import { DatabaseModule } from '../database/database.module.js';
import { MailModule } from '../mail/mail.module.js';
import { ConfigModule } from '../config/config.module.js';
import { PreferencesModule } from '../preferences/preferences.module.js';
import { NotificationEmailOutboxService } from './notification-email-outbox.service.js';
import { NotificationEmailDrainService } from './notification-email-drain.service.js';

@Global()
@Module({
  imports: [DatabaseModule, MailModule, ConfigModule, PreferencesModule],
  controllers: [NotificationsController, ExerciseBroadcastController],
  providers: [
    NotificationsService,
    ExerciseBroadcastService,
    ExerciseBroadcastPlansService,
    InAppNotificationProvider,
    EmailNotificationProvider,
    NotificationEmailOutboxService,
    NotificationEmailDrainService,
  ],
  exports: [NotificationsService, EmailNotificationProvider, NotificationEmailOutboxService],
})
export class NotificationsModule {}
