import assert from 'node:assert/strict';
import test from 'node:test';
import type { NotificationItem } from '@cyris/contracts';
import type { ConfigService } from '../../config/config.service.js';
import type { MailService } from '../../mail/mail.service.js';
import { EmailNotificationProvider } from './email-notification.provider.js';

const notification: NotificationItem = {
  id: '00000000-0000-4000-8000-000000000001',
  userId: '00000000-0000-4000-8000-000000000002',
  createdAt: '2026-01-01T10:00:00.000Z',
  type: 'TASK_UPDATED',
  templateKey: 'task.updated',
  severity: 'URGENT',
  templateParams: { title: 'restricted-case-title', taskNumber: 'private-reference' },
  actionUrl: '/events/private-event/tasks/private-task',
};

test('relayed email notices contain only a localized sign-in reminder', async () => {
  const dispatched: Array<{ to: string; subject: string; text: string }> = [];
  const mailService = {
    notificationDeliveryEnabled: true,
    sendMail: async (message: typeof dispatched[number]) => { dispatched.push(message); return true; },
  } as MailService;
  const config = { values: { SMTP_MODE: 'smtps', PUBLIC_WEB_URL: 'https://cyris.example.invalid' } } as ConfigService;
  const provider = new EmailNotificationProvider(mailService, config);
  assert.equal(await provider.deliver(notification, { userEmail: 'fixture@example.invalid', userLocale: 'cs' }), true);
  assert.deepEqual(dispatched, [{
    to: 'fixture@example.invalid',
    subject: 'CYRIS',
    text: 'Přihlaste se do systému CYRIS a zobrazte si oznámení.\n\nhttps://cyris.example.invalid',
  }]);
});

test('disabled notifications do not dispatch mail through a configured relay', async () => {
  const mailService = {
    notificationDeliveryEnabled: false,
    sendMail: async () => { throw new Error('Unexpected send'); },
  } as unknown as MailService;
  const provider = new EmailNotificationProvider(mailService, {} as ConfigService);
  assert.equal(await provider.deliver(notification, { userEmail: 'fixture@example.invalid' }), false);
});
