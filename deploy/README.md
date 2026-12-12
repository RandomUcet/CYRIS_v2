# CYRIS v2 — Production Deployment & Operations Guide

[Provoz serveru, vydání z GitHubu, zálohy a obnova](Provoz.md).


Production-grade deployment and operations layer for **Ubuntu Server 24.04 LTS (x86_64 / aarch64)**.

Pro první nasazení z Macu použijte [český návod pro samostatnou VM v CYLAB](Prvni-server.md). Stažený balíček obsahuje průvodce i zdrojový kód. Níže uvedený postup používá obrazy z registru.

---

## 1. Operator Experience on Fresh Ubuntu Server 24.04 LTS

On a clean Ubuntu Server 24.04 LTS host with standard packages:

```bash
# 1. On a fresh host, unpack cyris-ubuntu.tar.gz from the selected GitHub Release
mkdir cyris-release && tar -C cyris-release -xzf cyris-ubuntu.tar.gz
cd cyris-release

# 2. Install and authorize this server to read the private release and packages
sudo ./deploy/install.sh && sudo cyrisctl github login

# 3. Deploy and start CYRIS production stack
sudo cyrisctl deploy

# 4. Verify complete system health and isolated functional probe
sudo cyrisctl doctor --full

# 5. Bootstrap initial Platform Administrator
sudo cyrisctl admin create
```

**Zero manual interventions required:**
- No host `pnpm` or `node` required.
- No manual database shell operations.
- No hand-written Docker Compose commands.
- No manual drizzle migration commands.
- No local development `.env` dependencies.

---

## 2. Linux Production Filesystem Layout

CYRIS follows standard Linux production conventions and does **not** run from a development checkout:

| Path | Purpose | Permissions |
| :--- | :--- | :--- |
| `/opt/cyris` | Installed release runtime definition, release manifest, and `cyrisctl` binary | `0755` (`root:root`) |
| `/etc/cyris` | Production configuration secrets (`cyris.env`) | `0700` / file `0600` (`root:root`) |
| `/var/lib/cyris` | Persistent runtime data (`postgres`, `redis`, `typesense`, `minio`) | `0700` (`root:root`) |
| `/var/backups/cyris`| Verified disaster recovery backups and diagnostics archives | `0700` (`root:root`) |

---

## 3. Operational Command Surface: `cyrisctl`

The supported system management utility is `/usr/local/bin/cyrisctl`:

### System Lifecycle & Status
```bash
sudo cyrisctl deploy          # Pull images, run migrations, initialize search, start all services
sudo cyrisctl status          # Show live status table (Host, Postgres, Redis, Typesense, MinIO, API, Worker, Web)
sudo cyrisctl start           # Start all CYRIS containers
sudo cyrisctl stop            # Stop all CYRIS containers
sudo cyrisctl restart         # Restart all CYRIS containers
sudo cyrisctl logs            # Follow all service logs
sudo cyrisctl logs api        # Follow API server logs
sudo cyrisctl logs worker     # Follow background worker logs
```

### Verification & Health Checking
```bash
sudo cyrisctl doctor          # Fast sanity diagnostics
sudo cyrisctl doctor --full   # Comprehensive deep verification (Host, Infra, Application, Probes, Security)
sudo cyrisctl config check    # Verify /etc/cyris/cyris.env completeness and security
```

### Optional SMTP relay

Production starts with SMTP disabled. Existing installations with only `SMTP_HOST` and `SMTP_PORT` also need an explicit mode, the relay's hostname, and its permitted sender address. For an existing installation, use the matching release Compose definition that includes the SMTP settings (`cyrisctl update --refresh-compose` during the approved upgrade).

Set these variables in the root-owned `/etc/cyris/cyris.env` (`0600`). Use `starttls` for required STARTTLS or `smtps` for TLS from connection start. In Compose, set `SMTP_PORT` to the relay's port, typically 587 for STARTTLS or 465 for SMTPS. Compose retains `localhost:25` for published-image upgrade and rollback compatibility when the relay address is unset. The hostname must match its certificate. For a private CA, mount its PEM under `/etc/cyris/api-ca` and set `CYRIS_API_EXTRA_CA_CERTS` to its path under `/run/cyris-ca` inside the API container.

```dotenv
SMTP_MODE=starttls
SMTP_HOST=smtp.example.org
SMTP_PORT=587
SMTP_FROM=cyris@example.org
SMTP_FROM_NAME='CYRIS System'
SMTP_NOTIFICATIONS_ENABLED=false
SMTP_TEST_RECIPIENT=approved-operator-mailbox@example.org
```

For relay authentication, set both `SMTP_USER` and `SMTP_PASSWORD` in the same protected file. Leave both empty for an encrypted relay that authorizes CYRIS by its source network. Credential changes require recreating the API service to load the updated environment. Use the same Compose project and environment file as `cyrisctl`.

In CYRIS administration, open **System health → Maintenance console**. **Verify SMTP connection** checks the protocol, certificate trust and configured credentials without submitting a message. **Send test email** sends a fixed message to `SMTP_TEST_RECIPIENT` only. It reports relay acceptance. Confirm receipt in the approved mailbox. These actions are audited and may only be used as a platform administrator. Test sends are limited to one per minute per installation. The public readiness endpoint exposes only generic status for an enabled relay, and the optional relay cannot make core readiness fail.

Leave `SMTP_NOTIFICATIONS_ENABLED=false` while verifying the relay. Enable it only once the organization approves sending sign-in reminders to user accounts with email notifications enabled. These relay notifications contain the CYRIS sign-in address and no operational record data. During development, use Mailpit with `SMTP_MODE=capture` and an isolated address such as `operator@example.invalid`.

In **System health → Maintenance console**, **Email queue status** shows aggregate results for notifications queued in the last 24 hours. An accepted message has a positive SMTP reply. A failed message exhausted retries or was explicitly refused. A skipped message failed the current recipient eligibility check. An unknown result means the relay may already have accepted the message. CYRIS leaves those results alone. Confirm acceptance in the relay's own records before sending a replacement.

CYRIS checks the account, membership, email preference, unchanged address and supported record authorization again before dispatch. Proven temporary rejections receive at most three attempts with backoff. Queued notifications expire after 24 hours. The queue applies to the existing notice producers that use the notification service. Other in-app records and the administrator's direct relay test do not enter the queue.

An SMTP relay and the CYRIS database have separate recovery histories. During `cyrisctl restore`, queued and in-progress mail from the restored database becomes **Acceptance unknown** before the API can resume delivery. If using a different database recovery tool, keep notification mail disabled until the restored queue has been quarantined. Confirm any historical acceptance against the relay's records.

### Database & Migrations
```bash
sudo cyrisctl db status       # View applied vs pending database migrations
sudo cyrisctl db migrate      # Execute pending database migrations safely
sudo cyrisctl admin create    # Bootstrap or create Platform Administrator accounts
```

### Disaster Recovery & Backups
```bash
sudo cyrisctl backup                  # Create encrypted cold snapshot (brief service downtime)
sudo cyrisctl backup verify <file>    # Verify archive integrity, checksum, and contents
sudo cyrisctl backups                 # List all snapshots with timestamps, size, and status
sudo cyrisctl restore <file>          # Restore database and storage from a verified backup
sudo cyrisctl diagnostics             # Collect host information and container status
```

### Updates & Versioning
```bash
sudo cyrisctl versions                # Display installed version and available GitHub releases
sudo cyrisctl update                  # Upgrade to latest release with mandatory pre-update backup
sudo cyrisctl update --version v2.0.1  # Upgrade or pin to a specific release version
sudo cyrisctl self-update             # Update only the CLI to the latest stable release
```

For a staged rollout, first check whether `cyrisctl self-update --help` lists
`--version`. If it does, `sudo cyrisctl self-update --version vX.Y.Z` installs
the verifiable CLI asset from that exact published stable release. It does
not update the CYRIS application, containers, or database. Without
`--version`, the command still selects the latest stable release.


---

## 4. Production Security Architecture

1. **Network Isolation**:
   PostgreSQL (`5432`), Redis (`6379`), Typesense (`8108`), and MinIO internal API (`9000`) are isolated within internal Docker bridge networks (`cyris-internal`). They are **never** exposed to the public internet.

2. **Web Reverse Proxy**:
   CYRIS Web (`cyris-web`) proxies client-side requests internally to `cyris-api`. External clients only connect to port `3000` (or reverse proxy port `80`/`443`).

3. **Credential Rejection**:
   `cyrisctl config check` and `cyrisctl doctor --full` strictly reject default development credentials (e.g., `AdminPassword123!`, `cyris_dev_secret_change_in_prod`).

4. **Envelope Cryptography**:
   All integration credentials and session secrets use AES-256 envelope encryption governed by `CYRIS_MASTER_KEY` in `/etc/cyris/cyris.env`.

5. **AI Integration**:
   Optional external AI infrastructure (e.g. DGX Spark at `10.15.69.2`) is treated as non-blocking. If the CYLAB VPN is disabled, CYRIS reports a `WARNING` in `doctor` rather than failing core platform operations.
