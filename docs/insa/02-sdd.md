---
title: System and Architecture Design Document
product: Shalops Gym Management
version: 0.1.0
docversion: 1.0
date: 18 December 2026
---

# 1. Introduction

This document describes the structure of Shalops Gym Management 0.1.0: its components, how they interact, where data flows and where the trust boundaries are. It is intended for the security assessors and complements the Software Requirements Specification (SRS) and the Technical Specifications.

# 2. Architecture overview

The system is a three-tier web application installed on one Windows server inside the gym. Nothing is published to the internet.

```
GYM LOCAL NETWORK                SERVER (one Windows machine)

Front-desk PC or tablet          Caddy reverse proxy, port 443 (TLS, local CA)
(Chrome / Edge)  -- HTTPS 443 -->  |
                                   +-- /api/*  --> API server (NestJS)   127.0.0.1:4000
                                   |                  |
                                   +-- other   --> Web server (Next.js)  127.0.0.1:3000
                                                      |  (server-side calls to the API)
                                                      v
                                   API server --> PostgreSQL 16          127.0.0.1:5432

                                   Nightly task: encrypted backup --> C:\WebGym\data\backups
                                                                  --> USB backup drive
```

| Component | Technology | Runs as | Listens on |
|---|---|---|---|
| Reverse proxy | Caddy 2 | Windows service, LocalService account | 0.0.0.0:443 (Private firewall profile only) |
| Web server | Next.js 16, React 19 (server-rendered pages) | Windows service, LocalService | 127.0.0.1:3000 |
| API server | NestJS 12 on Node.js 22, Prisma 7 | Windows service, LocalService | 127.0.0.1:4000 |
| Database | PostgreSQL 16 | Windows service | 127.0.0.1:5432 |
| Backup task | Node.js script, `pg_dump` | Scheduled task | none |
| Health check | PowerShell script, every 5 minutes | Scheduled task | none |

# 3. Software structure

The source is one repository (pnpm workspace) with three packages:

| Package | Responsibility |
|---|---|
| `apps/api` | REST API: authentication, authorization, business rules, database access, audit log, exports. |
| `apps/web` | User interface: pages, forms, charts; sets the Content Security Policy per request. |
| `packages/shared` | Code used by both: input schemas (Zod), permission catalog, money and VAT arithmetic, date helpers, password policy. Sharing the schemas guarantees the browser and the server validate input the same way. |

## 3.1 API modules

| Module | Responsibility |
|---|---|
| auth | Sign-in, two-step verification, sessions, password changes, CSRF, route access audit. |
| users, roles | Staff accounts, roles, permission assignment with escalation checks. |
| settings | Business, receipt, money, theme, security and feature settings (cached 5 s). |
| audit | Hash-chained audit log, search, export and integrity verification. |
| catalog | Product categories, products, suppliers, membership plans, day pass types. |
| inventory | Stock ledger, receipts, adjustments, counts. |
| members | Members, memberships, freezes, group seats, day passes, check-in. |
| sales | Point of sale catalog, sales, refunds, voids, receipts. |
| cash | Drawers, cash movements, reconciliation. |
| finance | Expenses, business days, day close, posting locks. |
| analytics | Dashboard, reports, Excel exports. |
| health | Liveness and database status. |

## 3.2 Request pipeline

Every API request passes the same chain:

1. Body size limit (100 KB) and JSON parsing.
2. Security headers (`Content-Security-Policy: default-src 'none'`, HSTS, `nosniff`, frame denial, no-store caching).
3. Request context: request id, client IP (from `X-Forwarded-For` only when the connection comes from loopback), user agent.
4. Rate limiting per client.
5. Authentication guard: reads the access-token cookie, loads the session, user, roles and permissions from the database.
6. Session restrictions: a user who must change their password or set up two-step sign-in can only reach the routes needed to do so.
7. Permission check declared on the route (`RequirePermission`, `RequireAnyPermission`, `Authenticated` or `Public`).
8. CSRF guard on every non-GET request: header token must match the cookie and `Origin` must equal the configured web origin.
9. Feature guard where relevant (for example check-in).
10. Input validation with the shared Zod schema.
11. Business logic inside a database transaction; audit entries are written in the same transaction.
12. Errors are mapped to a generic message, a code and the request id.

# 4. Data flows

## 4.1 Sign-in

```
Browser ── POST /api/auth/login {email, password} ──▶ API
API: rate limit → load user → Argon2id verify (dummy hash if unknown) → lockout check
   ├─ two-step enabled → short-lived challenge cookie → POST /api/auth/mfa/verify {code}
   └─ success → new session (random 256-bit tokens, stored hashed)
API ──▶ Browser: Set-Cookie access token (15 min), refresh token (rotating), CSRF token
Every step is written to the audit log (success, failure, lockout).
```

## 4.2 Sale

```
Browser (POS) ── POST /api/sales {clientRef, lines, payments} ──▶ API
API, one transaction:
  posting lock for today (shared) → check day is open → cashier's open drawer
  → price the cart with the shared pricing code → payments must equal the total
  → stock ledger (lock products, write movements) → activate memberships → issue pass codes
  → insert sale, lines, payments → audit entry
API ──▶ Browser: sale detail → receipt page
```

## 4.3 Refund above the approval limit

```
Cashier's screen collects the approver's email + password (+ TOTP)
API verifies the approver as a different active user with sales.approve,
counts failures toward the approver's lockout, then posts the refund
with negative payments and an audit entry naming both people.
```

## 4.4 Day close

```
Manager ── POST /api/finance/days/:date/close ──▶ API
API: exclusive posting lock → every drawer for the date closed? → snapshot totals
     → insert business_days row → audit entry.
Afterwards a database trigger rejects new finance rows for that date.
```

## 4.5 Backup

```
Scheduled task (nightly) → pg_dump (owner account) → AES-256-GCM encrypt → SHA-256 checksum
→ C:\WebGym\data\backups (30 days) → copy to USB drive marked WEBGYM-BACKUP.txt (60 kept)
→ status.json read by the API for dashboard warnings; failures go to the Windows event log.
```

# 5. Trust boundaries

| # | Boundary | Crossing | Controls |
|---|---|---|---|
| TB1 | Staff browser ↔ server | HTTPS on the LAN | TLS 1.2+, HSTS, `__Host-` Secure HttpOnly SameSite=Strict cookies, CSRF token and Origin check, CSP with per-request nonce, rate limits. |
| TB2 | Caddy ↔ web and API | Loopback HTTP | Services bound to 127.0.0.1; Caddy overwrites `X-Forwarded-For`; API trusts it only from loopback. |
| TB3 | Web server ↔ API | Loopback HTTP | Server-side calls forward the user's cookies; the API applies the same authorization. |
| TB4 | API ↔ database | Loopback TCP | Least-privilege database account (no DDL, no UPDATE/DELETE on ledger and audit tables), parameterised queries. |
| TB5 | Authenticated user ↔ privileged functions | Inside the API | Permission per route, escalation checks, second-person approval, optional mandatory two-step sign-in for admins. |
| TB6 | Server ↔ backup media | File copy | Encryption before writing, checksum, key kept off the server. |
| TB7 | Administrator ↔ server OS | Windows sign-in | Separate admin account, BitLocker, services under LocalService, secrets file ACL-restricted. |

# 6. Attack surface

| Surface | Exposure | Notes |
|---|---|---|
| HTTPS port 443 | Gym LAN | The only network listener. Serves the web pages and `/api/*`. |
| Public API routes | Unauthenticated | `/api/health`, `/api/auth/csrf`, `/api/auth/login`, `/api/auth/mfa/verify`, `/api/auth/refresh`, `/api/auth/logout`, `/api/settings/public` (business name and theme colour only). All rate limited. |
| Authenticated API | Signed-in staff | 112 further routes, each with a declared permission. Listed in the technical specifications. |
| Excel exports | Signed-in staff with export permissions | Generated server-side, text written as inline strings, audited, rate limited. |
| File uploads | None | The application accepts no file uploads. |
| Outbound connections | None | The application makes no calls to external services. |

# 7. Data design

PostgreSQL holds all data. The main entity groups:

| Group | Tables |
|---|---|
| Identity and access | `users`, `password_history`, `recovery_codes`, `mfa_challenges`, `sessions`, `roles`, `role_permissions`, `user_roles` |
| Configuration and audit | `settings`, `audit_log` |
| Catalog and stock | `product_categories`, `suppliers`, `products`, `stock_receipts`, `stock_movements` |
| Members | `members`, `membership_plans`, `memberships`, `membership_members`, `membership_freezes`, `pass_products`, `day_passes`, `check_ins` |
| Finance | `cash_sessions`, `sales`, `sale_lines`, `refunds`, `refund_lines`, `payments`, `cash_movements`, `expenses`, `business_days` |

Integrity rules enforced in the database, not only in code:

- append-only triggers on finance tables, stock movements, stock receipts, check-ins and the audit log;
- a trigger that rejects finance rows dated on a closed business day;
- a trigger that forbids changes to a closed drawer;
- CHECK constraints for non-negative stock and day-pass entry limits;
- partial unique indexes: one open drawer per user, one active seat per person per membership.

# 8. Deployment design

| Item | Design |
|---|---|
| Folders | `C:\WebGym\app` (code), `C:\WebGym\bin` (Caddy, WinSW), `C:\WebGym\data` (backups, certificates), `C:\WebGym\logs` |
| Secrets | Generated by the installer into `.env`, readable by administrators and the service account only |
| Database accounts | `webgym` (owner: migrations, backups) and `webgym_app` (application, least privilege) |
| Certificates | Caddy local certificate authority; each front-desk PC trusts the root once |
| Updates | `update.ps1`: backup, build alongside the running version, short stop, migrate, start |
| Monitoring | Health-check task restarts stopped services; backup status shown on the owner's dashboard |

# 9. Design decisions relevant to security

| Decision | Reason |
|---|---|
| Opaque session tokens instead of JWT | Sessions can be revoked immediately; nothing sensitive is held client-side. |
| Permissions loaded on every request | Role changes and account disabling take effect at once. |
| Shared validation schemas | The server never trusts the browser's checks but applies the same rules. |
| Append-only finance with reversing entries | Fraud and mistakes leave a trail; history cannot be rewritten by the application. |
| No outbound internet access | Removes data-exfiltration and supply-chain paths at runtime. |
| LAN-only deployment | Removes the internet-facing attack surface. |
