# CYRIS v2 — Production Operations, Hardening & Disaster Recovery Runbook

> **Reference**: Phase 2 / Step 5 — Internationalization, Notifications, Enterprise Identity and Production Acceptance.

---

## 1. Single-Server Deployment Architecture

CYRIS v2 is engineered for robust, single-server operations on modern Linux distributions (Ubuntu 22.04 LTS, Debian 12, or AlmaLinux 9) without requiring complex container orchestrators (Kubernetes).

```
                      INTERNET / INTRANET
                               │ (Port 80 / 443)
                               ▼
┌─────────────────────────────────────────────────────────────┐
│                 Reverse Proxy (Caddy or Nginx)              │
│       TLS Termination, Security Headers, Static Routing     │
└──────────────┬───────────────────────────────┬──────────────┘
               │                               │
    /api/*, /health/*, /auth/*                 │ (All other traffic)
               │                               │
               ▼                               ▼
┌─────────────────────────────┐ ┌─────────────────────────────┐
│      Fastify API Backend    │ │      Next.js Web Frontend   │
│         Port: 4000          │ │         Port: 3000          │
└──────────────┬──────────────┘ └─────────────────────────────┘
               │
   ┌───────────┼───────────┬───────────┐
   ▼           ▼           ▼           ▼
┌────────┐ ┌────────┐ ┌─────────┐ ┌─────────┐
│Postgres│ │ Redis  │ │Typesense│ │  MinIO  │
│ (5432) │ │ (6379) │ │ (8108)  │ │ (9000)  │
└────────┘ └────────┘ └─────────┘ └─────────┘
```

---

## 2. Reverse Proxy Configurations

### Option A: Caddy (Recommended for Automatic HTTPS)
Create `/etc/caddy/Caddyfile`:

```caddy
cyris.cybertron.internal {
    # Reverse proxy backend API endpoints
    handle /api/* {
        reverse_proxy localhost:4000
    }
    handle /health/* {
        reverse_proxy localhost:4000
    }
    handle /auth/* {
        reverse_proxy localhost:4000
    }

    # Reverse proxy frontend web application
    handle {
        reverse_proxy localhost:3000
    }

    # Production Security Headers
    header {
        X-Content-Type-Options "nosniff"
        X-Frame-Options "DENY"
        Referrer-Policy "strict-origin-when-cross-origin"
        Content-Security-Policy "default-src 'self'; script-src 'self' 'unsafe-inline' 'unsafe-eval'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; connect-src 'self' http: https: ws: wss:; frame-ancestors 'none';"
        Strict-Transport-Security "max-age=31536000; includeSubDomains; preload"
        -Server
    }
}
```

### Option B: Nginx
Create `/etc/nginx/sites-available/cyris.conf`:

```nginx
server {
    listen 80;
    server_name cyris.cybertron.internal;
    return 301 https://$host$request_uri;
}

server {
    listen 443 ssl http2;
    server_name cyris.cybertron.internal;

    ssl_certificate /etc/ssl/certs/cyris.crt;
    ssl_certificate_key /etc/ssl/private/cyris.key;
    ssl_protocols TLSv1.2 TLSv1.3;

    # Security Headers
    add_header X-Content-Type-Options "nosniff" always;
    add_header X-Frame-Options "DENY" always;
    add_header Referrer-Policy "strict-origin-when-cross-origin" always;
    add_header Strict-Transport-Security "max-age=31536000; includeSubDomains" always;

    # Fastify API Proxy
    location ~ ^/(api|health|auth)/ {
        proxy_pass http://127.0.0.1:4000;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto https;
    }

    # Next.js Web Proxy
    location / {
        proxy_pass http://127.0.0.1:3000;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto https;
    }
}
```

---

## 3. Environment Variable Validation & Fail-Fast Policy

The application backend implements startup validation. If any critical configuration is missing, the service terminates immediately with an explicit error code:

- `DATABASE_URL`: PostgreSQL connection string with credentials.
- `REDIS_URL`: Redis queue and session backend.
- `TYPESENSE_API_KEY` & `TYPESENSE_HOST`: Search cluster configuration.
- `S3_ENDPOINT`, `S3_ACCESS_KEY`, `S3_SECRET_KEY`: Evidence object store credentials.
- `CYRIS_MASTER_KEY`: 256-bit AES cryptographic root key (32 bytes base64-encoded).
- `PUBLIC_WEB_URL`: Canonical public origin used for safe deep links and OAuth redirects.

### Internal and external hostnames (multi-origin configuration)

Keep one CYRIS instance and one PostgreSQL/Redis/Typesense/MinIO data store serving both the internal laboratory hostname (`https://cyris.cylab.local`) and the external public-beta hostname (`https://cyris.cylab.tech`). Configure each approved hostname in the TLS gateway and preserve the original request URI, `Host` (or explicit SNI/vhost routing), `Origin`, `Referer`, and `Sec-Fetch-Site` through any external reverse proxy. Never rewrite `Origin` headers at the proxy or relax certificate validation (`tls_insecure_skip_verify` must remain disabled).

```dotenv
PUBLIC_WEB_URL=https://cyris.cylab.local
CYRIS_ALLOWED_ORIGINS=https://cyris.cylab.tech
```

**Authenticated TLS between external proxy and CYRIS origin:**
- Terminate public TLS (`https://cyris.cylab.tech`) at the edge reverse proxy using its public CA certificate, and open an **authenticated HTTPS upstream connection** to the internal CYRIS Caddy/gateway.
- Pin the internal CYRIS CA certificate (`/var/lib/cyris/caddy` root CA or institutional PKI CA) on the edge proxy (and prefer mutual TLS where supported) so upstream traffic cannot be intercepted or redirected.
- Internal LAN access (`https://cyris.cylab.local`) must connect directly to the internal CYRIS gateway without traversing public DNS or depending on external internet availability.

**Configuration rules & security boundaries:**
- The canonical `PUBLIC_WEB_URL` is always trusted automatically. `CYRIS_ALLOWED_ORIGINS` is optional, accepts up to 16 comma-separated exact serialized HTTPS origins (no trailing slash, path, query, fragment, credentials, default `:443` port, or `*` wildcard). An omitted or empty setting preserves exact single-origin behavior.
- Sessions (`cyris_session`, `HttpOnly; SameSite=Lax; Secure` in production) remain **hostname-specific** (host-only cookies, no `Domain=` attribute). Signing in or out on `cyris.cylab.tech` does not authenticate or revoke a separate session on `cyris.cylab.local`.
- With multiple approved origins configured, browser write requests (`POST`/`PUT`/`PATCH`/`DELETE`) with `Sec-Fetch-Site: cross-site`, `same-site`, or `none`, contradictory `Origin`/`Referer`, or missing origin evidence when `Sec-Fetch-Site` is present are rejected (`403 Request origin is not allowed`).
- **LDAP & OIDC compatibility:** Local accounts and configured LDAP directories work independently on both approved hostnames (because `/api/auth/login` and `/api/auth/ldap` are same-origin browser POSTs on each host). **OIDC limitation:** OIDC callback URLs (`/api/auth/oidc/:providerId/callback`) and outbound notification links remain anchored to canonical `PUBLIC_WEB_URL` (`cyris.cylab.local`); alternate-host OIDC sign-in from `cyris.cylab.tech` is not supported until explicitly verified with multi-callback provider configuration.

**Deployment upgrade, verification, and rollback (`#366` / `#367`):**
1. Backup first: `sudo cyrisctl backup`, verify `/etc/cyris/cyris.env` sets `PUBLIC_WEB_URL` and optional `CYRIS_ALLOWED_ORIGINS`, and run `sudo cyrisctl config check`.
2. Update operator CLI first if upgrading from an older release: `sudo cyrisctl self-update`.
3. Refresh Compose mapping (`api.environment.CYRIS_ALLOWED_ORIGINS`) and pull target images: `sudo cyrisctl update --version <target-version> --refresh-compose` (note exact printed stopped-writer snapshot path).
4. Verify `sudo cyrisctl status` (confirm `Web Origins` lists both origins), then validate with isolated synthetic accounts on **both** `https://cyris.cylab.local` and `https://cyris.cylab.tech`:
   - Static CSS/JS assets load with valid TLS (`SEC-UX-01`),
   - Local and LDAP login + logout work independently on each hostname without cross-host session leakage,
   - Authenticated mutation (e.g., task creation) and multipart document upload succeed on each hostname,
   - Unapproved `Origin` / `Sec-Fetch-Site: cross-site` write requests fail closed (`403`),
   - Internal `cyris.cylab.local` access works while public WAN/external proxy is disconnected.
5. **Rollback:** If verification fails, restore the stopped-writer snapshot and start services explicitly: `sudo cyrisctl restore "$BACKUP_PATH" && sudo cyrisctl start`. Keep public staging restricted to approved testers and synthetic data until both hosts pass deployment verification.

*Note: CYRIS never silently generates transient production secrets on startup.*

---

## 4. Health & Readiness Telemetry

Readiness is monitored at `GET /health/ready`:

```json
{
  "status": "ready",
  "checks": {
    "database": { "status": "up", "latencyMs": 2 },
    "redis": { "status": "up", "latencyMs": 1 },
    "search": { "status": "up", "latencyMs": 3 },
    "storage": { "status": "up", "latencyMs": 5 },
    "worker": { "status": "up" },
    "mail": { "status": "up", "configured": true }
  },
  "optionalIntegrations": {
    "ldap": { "configured": 1, "status": "operational" },
    "oidc": { "configured": 1, "status": "operational" }
  }
}
```

**Resilience Invariant**: Unreachable or misconfigured optional integrations (e.g. secondary LDAP directory or third-party AI provider) do **not** mark core `/health/ready` as unhealthy.

---

## 5. Backup & Recovery Tooling

The supported installed-server mechanism is `cyrisctl`. Its encrypted archives contain deployment configuration and service snapshots; protect the archive and the backup key separately. Keep the original integration master key protected. Do not upload archives or keys to GitHub or external chat services.

```bash
sudo cyrisctl backups
sudo cyrisctl backup verify
```

A fresh `sudo cyrisctl backup` requires a maintenance window because snapshot creation stops running writers. Verification checks archive integrity and inventory, not independent recovery success. The retired development scripts now exit nonzero without performing backup or verification; historic plaintext mirrors must not be treated as complete or verified.

## 6. Disaster Recovery

Follow the current [administrator handbook](../prirucka-spravce.md) and `cyrisctl` help for the installed version. Rehearse on an isolated compatible host; restoration replaces target data. Confirm separate protected archive/key custody, validate restored records, objects and services, then record operator acceptance. Never rehearse a restore against a live exercise. Do not substitute an unverified legacy mirror for the supported archive.

---

## 7. Production Logging Hygiene

CYRIS implements strict redaction rules on all backend and worker loggers:
- **Redacted Parameters**: `password`, `bindPassword`, `clientSecret`, `token`, `session`, `cookie`, `CYRIS_MASTER_KEY`, `authorization`.
- **Confidentiality Rules**:
  - Medical patient vitals and triage notes are never printed to operational logs.
  - Scenario controller inject release triggers and secrets are excluded from logs.
  - All log entries preserve `requestId` and `userId` for audit traceability without leaking sensitive business payloads.
