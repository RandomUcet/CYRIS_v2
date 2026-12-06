# SMTP maintenance acceptance

The screenshots show the Maintenance console on `/admin/health` in Chromium. The baseline uses the v2.6.0 web interface at `56a8746`. The updated run uses the LIVE-02 SMTP change at `1c3b413` with the same isolated API and synthetic fixtures for the comparison. The API used migrated PostgreSQL, a separate Redis database, and a loopback SMTP capture restricted to the configured test mailbox. The captures show only the console panel.

| View | Baseline | Updated |
| --- | --- | --- |
| Czech desktop, 1440 × 1000 | [Maintenance console](smtp-before-desktop-cs.png) | [Verified connection](smtp-desktop-cs.png) |
| Czech mobile, 390 × 844 | [Maintenance console](smtp-before-mobile-cs.png) | [Verified connection](smtp-mobile-cs.png) |
| English desktop, 1440 × 1000 | | [Test message accepted](smtp-test-accepted.png) |

As a platform administrator, the browser verified the SMTP connection in Czech, English, German and Polish. The capture received one fixed diagnostic message for the configured `operator@example.invalid` mailbox. A second attempt in the same rate-limit window returned HTTP 429. The anonymous request returned 401, the ordinary user returned 403, and a request that supplied its own recipient returned 400. PostgreSQL recorded the authorized connection and test-send attempts.

## Reproduce

1. Start a disposable CYRIS stack, apply migrations, and use synthetic platform-admin and ordinary-user accounts. Set `SMTP_MODE=capture`, `SMTP_NOTIFICATIONS_ENABLED=false`, and `SMTP_TEST_RECIPIENT=operator@example.invalid`. Bind the capture to loopback or use the local Mailpit service.
2. Open **System health → Maintenance console** as the administrator. Select **Verify SMTP connection** and confirm the result in CS, EN, DE and PL. Use 1440 × 1000 and 390 × 844 viewports for the desktop and mobile captures.
3. Select **Send test email**, confirm relay acceptance in the console, and check the capture for one fixed message to the configured mailbox. Repeat within a minute and confirm that the capture still has one message.
4. Send `{"action":"SMTP_TEST_SEND"}` to `POST /api/admin/maintenance/check` using an anonymous context and then the ordinary-user session. Confirm 401 and 403. As the administrator, add a `to` field to the same body and confirm 400. Inspect the authorized attempts in the platform audit.

The browser test used capture mode. The transport tests separately verify authenticated STARTTLS and SMTPS, certificate rejection, rejected credentials and refusal to downgrade:

```sh
pnpm build:packages
NODE_ENV=test TSX_TSCONFIG_PATH="$PWD/tsconfig.tests.json" \
  node --import tsx --test apps/api/src/modules/mail/mail.service.test.ts \
  apps/api/src/modules/health/maintenance.controller.test.ts \
  apps/api/src/modules/notifications/providers/email-notification.provider.test.ts \
  packages/config/src/smtp-config.test.ts
```

Production relay trust, sender authorization and final delivery to an approved mailbox remain operator acceptance.
