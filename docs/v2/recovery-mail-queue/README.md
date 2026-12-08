# SMTP queue status in isolated Chromium

The compiled API and Next.js development app used the isolated `320341c` composition in the [recovery ledger](../product-recovery-ledger.md), including the exact [durable mail implementation](https://github.com/RandomUcet/CYRIS_v2/pull/210) at `ea5f5eb`. PostgreSQL held one synthetic accepted receipt and one synthetic unknown receipt with empty payloads. The relay was disabled for this browser check.

- [Maintenance queue at 1,440 px](email-queue-1440.png)
- [Maintenance queue at 390 px](email-queue-390.png)

The platform administrator selected email queue status from `/admin/health`. The underlying `POST /api/admin/maintenance/check` with `{"action":"SMTP_QUEUE"}` returned `201`, the action, the enabled flag, and seven aggregate counts. Each displayed number agreed with the response. Checking and sending were combined as “In progress”. Controls and results rendered in Czech, English, German and Polish. The 390 px maintenance console fit without horizontal overflow. The same API action returned `401` without a session and `403` for an ordinary participant.

To reproduce, use a disposable loopback installation with relay delivery disabled and the synthetic administrator and participant from `scripts/browser-release-fixture.ts`. Insert one `notification.email` outbox row with status `MAIL_ACCEPTED` and one with status `MAIL_UNKNOWN`, both created within the previous 24 hours, with distinct UUIDs and empty JSON payloads. Open Administration → System health, select the email queue check, and compare the result to the API response. Repeat after changing the administrator’s locale and at 390 px. Verify direct API access with the participant session and without a session. This renders stored status. The SMTP integration suite uses a loopback relay to exercise delivery and retry behavior.
