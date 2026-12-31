# Security documentation

Prepared for the INSA web application security assessment. It describes what the system is, what data it holds, how it is protected, and where each control can be verified in the code and tests. Requirement numbers refer to OWASP ASVS 4.0.3, Level 2.

## 1. System overview

Shalops Gym Management is the gym's internal staff system: point of sale (retail items, memberships, day passes), member records and check-in, inventory, cash drawers, expenses, day close, reports, users and roles. Members have no access; only staff accounts exist.

**Deployment.** One Windows machine on the gym's local network. Nothing is published to the internet.

```
 Front-desk PCs (browser) ──HTTPS 443──▶ Caddy ──┬─ /api/* ─▶ API (NestJS)  127.0.0.1:4000 ─┐
                                                 └─ other ──▶ Web (Next.js) 127.0.0.1:3000   ├─▶ PostgreSQL 127.0.0.1:5432
                                                              (server-side calls to the API) ─┘
```

- Only port 443 is reachable from the network, and only on the Private firewall profile. The API, the web server and the database listen on the loopback interface only.
- TLS certificates come from Caddy's local certificate authority, trusted on each front-desk PC by an administrator.
- The browser talks only to its own origin. Caddy routes `/api` straight to the API and sets `X-Forwarded-For` from the real connection; the API trusts that header only from loopback.
- When installed with Docker ([deployment-docker.md](deployment-docker.md)), the parts run in containers on a private Docker network instead of on loopback, and only Caddy publishes a port (443). The API trusts `X-Forwarded-For` only from private network addresses, which only Caddy and the web server can reach it from. Docker Desktop hides the address of each PC, so sessions and the audit log show the same address for everyone; the user, browser and time are still recorded. The general request limit is therefore shared by the whole gym (2,000 per minute); the sign-in limit stays at 10 per minute.

**Technology.** Node.js 22, NestJS 12, Next.js 16, React 19, PostgreSQL 16, Prisma 7. All dependency versions are pinned exactly (`pnpm-lock.yaml`).

## 2. Data held

| Data | Where | Sensitivity | Protection beyond access control |
|---|---|---|---|
| Staff accounts: name, email, phone, password hash, TOTP secret, recovery codes | `users`, `recovery_codes` | High | Argon2id hashes; TOTP secret AES-256-GCM encrypted; recovery codes SHA-256 hashed |
| Sessions | `sessions` | High | Only SHA-256 hashes of tokens are stored |
| Members: name, phone, gender, date of birth, emergency contact, visits | `members`, `check_ins` | Personal | Export needs a separate permission and is audited |
| Sales, payments (method and reference number, no card data), refunds, cash, expenses | finance tables | Financial | Append-only (database triggers plus permissions) |
| Audit log | `audit_log` | Integrity-critical | Hash-chained, append-only, secrets stripped |
| Backups | `C:\WebGym\data\backups`, USB drive | All of the above | AES-256-GCM encrypted, checksummed |

No card numbers, CVVs or mobile-money credentials are collected. Payments by telebirr, CBE Birr, bank or card are recorded with the reference number only.

## 3. Controls by ASVS chapter

Each row gives the control and where to verify it. "Test" refers to `apps/api/test/*.test.ts` (API integration tests against a real PostgreSQL database) or `e2e/tests/main.spec.ts` (browser tests against a production build behind HTTPS, with the restricted database user).

### V1 Architecture

| ASVS | Control | Evidence |
|---|---|---|
| 1.4.1, 1.4.4 | Access control is enforced only on the server. Every route must declare its access rule or the API refuses to start. | `auth/route-audit.ts` and `auth/auth.guard.ts`; `rbac.test.ts` |
| 1.5.x | All input validated with Zod schemas shared by client and server | `packages/shared/src/*.ts`, `common/zod.pipe.ts` |
| 1.14.x | Components separated and bound to loopback; the database user cannot change the schema | section 1; `scripts/db-roles.mjs` |

### V2 Authentication

| ASVS | Control | Evidence |
|---|---|---|
| 2.1.1, 2.1.2 | Password at least 12 characters (an admin can raise it to 32), at most 128 | `packages/shared/src/password.ts`; Settings, Security policy |
| 2.1.7 | Rejects common and personal passwords (name or email parts) | `password.ts`; `auth.test.ts`, `settings.test.ts` |
| 2.1.9 | No forced periodic change; history blocks reuse of the last 5 | `security/password.service.ts` |
| 2.2.1 | Lockout after 5 failures (an admin can lower it to 3): 15 minutes, doubling, up to 24 hours | `security/policy.ts`; `security.test.ts`, `settings.test.ts` |
| 2.2.1 | Rate limits: 300 requests/min per client, 10/min on sign-in, MFA and password endpoints | `app.module.ts`, `common/throttler.guard.ts`; `auth.test.ts`, `platform.test.ts` |
| 2.4.1 | Argon2id with OWASP parameters | `security/password.service.ts` |
| 2.5.x | No self-service recovery; an admin issues a one-time temporary password that must be changed at first sign-in | `users/users.service.ts`; e2e "front desk" test |
| 2.7, 2.8 | TOTP (RFC 6238) two-step sign-in, replay-protected, with 10 single-use recovery codes. Any user can turn it on. The security policy can make it mandatory for anyone who can manage users, roles, settings or the audit log, or for all staff. | `security/totp.ts`, `auth/auth.service.ts`; `security.test.ts`, `settings.test.ts`, e2e |
| 2.2.3 | Unknown emails take the same time as wrong passwords (a dummy hash is checked) | `password.service.ts` |

### V3 Session management

| ASVS | Control | Evidence |
|---|---|---|
| 3.2.x | Random 256-bit opaque tokens; only hashes stored; no JWT | `auth/session.service.ts`, `security/crypto.service.ts` |
| 3.3.1 | Sign-out revokes the session on the server | `auth.test.ts` |
| 3.3.2 | Idle timeout 30 minutes and absolute limit 12 hours (an admin can shorten both); the access token lives 15 minutes and the refresh token rotates | `session.service.ts`; `auth.test.ts` |
| 3.3.4 | Users can see and end their other sessions; password changes and admin resets revoke sessions | Account page; `auth.test.ts` |
| 3.4.x | Cookies `__Host-` prefixed, Secure, HttpOnly (except the CSRF cookie), SameSite=Strict, path / | `auth/cookies.ts` |
| 3.5.x | Reusing an old refresh token revokes the session and is audited | `session.service.ts`; `auth.test.ts` |

### V4 Access control

| ASVS | Control | Evidence |
|---|---|---|
| 4.1.1, 4.1.3 | Deny by default; permissions are checked on every request from the database (changes apply immediately) | `auth/auth.guard.ts`; `rbac.test.ts` |
| 4.1.2 | Roles are data; permissions are a fixed catalog; the Owner role can't be changed or deleted, and the last owner can't be removed | `packages/shared/src/permissions.ts`, `roles/*`; `rbac.test.ts` |
| 4.2.1 | No privilege escalation: people can only grant or manage what they hold themselves. Non-owners cannot manage anyone who can manage users, cannot assign roles that can, and cannot disable accounts; only owners manage owners. | `roles/escalation.ts`, `users/users.service.ts`; `rbac.test.ts`, `managers.test.ts` |
| 4.2.1 | Data scoping: without "view all sales" a user sees only their own sales from today; product costs are withheld without "view stock" | `sales/sales.service.ts`, `catalog/catalog.controller.ts`; `finance.test.ts` |
| 4.3.1 | With "Require two-step sign-in for admins" on, admin functions need MFA-enrolled sessions; users without it are restricted to the enrolment routes | `MFA_REQUIRED_PERMISSIONS`, `auth/session.service.ts`; `auth.test.ts`, `rbac.test.ts`, `managers.test.ts` |
| 4.2.2 | CSRF: double-submit token and an Origin check on every state-changing request | `auth/csrf.guard.ts`; `auth.test.ts` |
| — | Separation of duties: refunds and voids above a set amount need a second person to approve with their own password (and MFA) | `sales/sales.service.ts`; `finance.test.ts` |

### V5 Validation, sanitization and encoding

| ASVS | Control | Evidence |
|---|---|---|
| 5.1.x | Every body, query and parameter is validated by Zod at the API boundary; request bodies are limited to 100 KB | `bootstrap.ts`, `common/zod.pipe.ts` |
| 5.3.x | React escapes output; no `dangerouslySetInnerHTML`; Excel exports write text as inline strings, never formulas | `common/xlsx.ts` |
| 5.3.4 | Prisma parameterises queries; raw SQL uses tagged templates (parameters, never string building) | `analytics/analytics.service.ts` and others |

### V7 Errors and logging

| ASVS | Control | Evidence |
|---|---|---|
| 7.1.x | Logs redact cookies, authorization headers, passwords and tokens | `common/logger.ts` |
| 7.2.x | All sign-ins, failures, lockouts, permission and setting changes, sales, refunds, voids, cash, stock, exports and settings are in the audit log with actor, IP, user agent and request id | `audit/audit.service.ts`; Audit log page |
| 7.3.x | The audit log is hash-chained; a trigger rejects UPDATE, DELETE and TRUNCATE, and the app database user has no UPDATE or DELETE on it. "Verify integrity" walks the chain. | migration `20261215080000_auth_rbac_audit`; `scripts/db-roles.mjs`; `security.test.ts` |
| 7.4.1 | Errors return a generic message and a request id, never stack traces or SQL | `common/all-exceptions.filter.ts` |
| 7.1.4 | Times stored in UTC; business dates in Africa/Addis_Ababa | `packages/shared/src/dates.ts` |

### V8 Data protection

| ASVS | Control | Evidence |
|---|---|---|
| 8.1.1 | API responses carry `Cache-Control: no-store` | `bootstrap.ts` |
| 8.2.x | No sensitive data in URLs; tokens live in HttpOnly cookies | — |
| 8.3.4 | Personal-data export needs its own permission and is audited | `analytics/exports.service.ts`; `analytics.test.ts` |
| 8.3.x | Backups are AES-256-GCM encrypted and authenticated before anything is restored; the key is kept off the server | `scripts/backup.mjs`, `scripts/restore.mjs` |
| — | Financial records are append-only: triggers block updates and deletes, closed days reject new postings, and the app database user lacks UPDATE and DELETE on these tables | migration `20261215170000_sales_finance`; `finance.test.ts`; e2e |

### V9 Communications

| ASVS | Control | Evidence |
|---|---|---|
| 9.1.x | HTTPS only (TLS 1.2+ via Caddy); HSTS one year; `Secure` cookies | `deploy/windows/Caddyfile`, `bootstrap.ts`, `next.config.ts` |
| 9.2.x | Internal traffic stays on loopback on the same machine | section 1 |

### V10, V12 Malicious code and files

| ASVS | Control | Evidence |
|---|---|---|
| 10.3.2 | Dependencies pinned; `pnpm audit` clean at release; vulnerable transitive packages pinned to fixed versions | `package.json`, `pnpm-workspace.yaml` (overrides) |
| 12.x | No file uploads | — |

### V13 API

| ASVS | Control | Evidence |
|---|---|---|
| 13.1.x | Strict CORS (only the app's own origin), allowed methods and headers listed | `bootstrap.ts` |
| 13.2.x | JSON only, schema-validated; idempotency key on sales prevents double charging | `sales/sales.service.ts` |

### V14 Configuration

| ASVS | Control | Evidence |
|---|---|---|
| 14.1.x | Reproducible build from the lockfile; install and update scripts | `deploy/windows/*.ps1` |
| 14.2.x | `pnpm audit` in the release checklist | section 5 |
| 14.3.x | Production refuses weak or placeholder secrets and plain HTTP origins at startup; the UI kit and developer pages return 404 | `config/env.ts`; `proxy.ts` |
| 14.4.x | Headers: CSP with per-request nonce (web) and `default-src 'none'` (API), `X-Frame-Options: DENY`, `nosniff`, `Referrer-Policy`, `Permissions-Policy`, HSTS; `X-Powered-By` and `Server` removed | `proxy.ts`, `next.config.ts`, `bootstrap.ts`, `Caddyfile`; `platform.test.ts` |
| 14.5.x | Services run as LocalService, not SYSTEM; secrets file readable only by administrators and the service account | `deploy/windows/install.ps1` |

## 4. Database least privilege

`scripts/db-roles.mjs` creates the app user (`webgym_app`), used by the API:

- can SELECT, INSERT, UPDATE and DELETE ordinary tables;
- can only INSERT into ledger and audit tables (`sales`, `sale_lines`, `refunds`, `refund_lines`, `payments`, `cash_movements`, `expenses`, `business_days`, `stock_movements`, `stock_receipts`, `check_ins`, `audit_log`), and cannot delete drawers;
- cannot create, alter or drop tables, disable triggers, or read the migration history.

Migrations and backups use the separate owner account (`webgym`). Verified by connecting as the app user and attempting each forbidden action, and by the end-to-end tests, which run the whole system as that user.

## 5. Release checklist (evidence for each release)

1. `pnpm audit`: no known vulnerabilities.
2. `pnpm typecheck`, `pnpm lint`, `pnpm test` (API and shared), `pnpm e2e` (browser, production build, HTTPS, restricted database user).
3. Backup and verified restore into a fresh database (`pnpm db:restore <file> --verify`).
4. On the server: `Get-NetTCPConnection -State Listen` shows only 443 on non-loopback addresses.

## 6. Operating procedures

- **Accounts.** One account per person. Disable (never delete) accounts the day someone leaves; this ends their sessions. Review users and roles every quarter.
- **Audit review.** Weekly, the owner checks the audit log for failed sign-ins, lockouts, voids, refunds, force-closed drawers and exports, and runs "Verify integrity".
- **Backups.** Nightly, encrypted, copied to a USB drive that rotates off-site weekly. A restore test every month. The backup key is stored offline by the owner.
- **Updates.** Windows updates automatic; application updates via `update.ps1`, outside opening hours, after a backup.
- **Incident response.**
  1. Disable the affected accounts.
  2. Revoke their sessions (Users page).
  3. Export the audit log.
  4. Run "Verify integrity".
  5. Preserve `C:\WebGym\logs`.
  6. Restore from the last good backup into a new database if data was damaged.
  7. Report to the owner and, where required, to INSA.

## 7. Known limitations and residual risks

| Item | Status |
|---|---|
| Two-step sign-in default | Off by default so a new installation can be set up without a phone. Recommended: turn on "Require two-step sign-in for admins" in Settings, Security policy, before going live. |
| Payment references | Optional for non-cash payments to keep the front desk fast; reconciliation against telebirr and bank statements then relies on amount and time when a reference is missing. |
| Fiscal receipts | Issued by staff in the accredited provider's own system (SantimPay). Each sale here is linked by hand to its invoice number; the two systems exchange no data. Receipts here are marked "NOT A FISCAL RECEIPT". |
| Breached-password check | Uses a built-in list of common and local passwords, not a full breach corpus (no internet lookups by design). |
| Local certificate authority | Suitable for a closed LAN; each PC trusts it manually. The root key is stored on the server under `C:\WebGym\data\caddy`, readable by administrators only. |
| Single server | No high availability. Recovery is by restore from the nightly backup; the maximum data loss is one day, less if backups are run more often. |
| Physical security | The server must be in a locked room or cabinet, with BitLocker on. |
