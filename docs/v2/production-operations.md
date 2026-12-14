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

Keep one instance and one data store. Configure each approved hostname in the TLS gateway and preserve the original request URI and browser Origin through any external proxy. Authenticate the upstream TLS peer against the site's CA; do not disable certificate checks or replace browser Origin.

```dotenv
PUBLIC_WEB_URL=https://cyris.internal
CYRIS_ALLOWED_ORIGINS=https://cyris.example.org
```

The canonical URL is always included. Additional origins are optional and comma-separated; use exact serialized HTTPS origins (no trailing slash, paths, credentials, queries or wildcard) in production. An omitted or empty setting preserves the existing single-origin behavior. This is a deployment setting, not a way to relax session, resource or browser security. With multiple approved origins, explicit cross-origin Fetch Metadata and browser writes without Origin/Referer evidence are rejected. Sessions remain hostname-specific. OIDC callbacks and outbound notification links remain canonical; choose the canonical URL based on deployment requirements and do not assume alternate-host OIDC sign-in is supported by this change.

After an approved upgrade including the new API image and Compose mapping, verify both HTTPS hosts using isolated accounts: login/logout, an authorized mutation and upload, correct static assets, denial of unapproved browser origins, internal operation without internet, and rollback. Restrict external staging to approved testers and synthetic records until these checks and site TLS review pass.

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
