---
title: Technical Specifications (Low-Level Design)
product: Shalops Gym Management
version: 0.1.0
docversion: 1.0
date: 18 December 2026
---

# 1. Introduction

This document gives the implementation-level design of Shalops Gym Management 0.1.0: technologies and versions, code layout, the security mechanisms as implemented, the complete API surface with access rules, the permission catalog, the database design and configuration. It also explains how assessors can build and run their own test environment from the source code, which is included in this package and published at `github.com/yonathanth/web-gym`.

Package contents:

| File | Contents |
|---|---|
| `03-technical-specification.pdf` | This document |
| `source/shalops-gym-management-0.1.0.zip` | Complete source code of version 0.1.0 |
| `database/schema.prisma` | Database schema definition |
| `database/migrations/` | SQL migrations, including triggers and constraints |

# 2. Technology stack

| Layer | Technology | Version |
|---|---|---|
| Runtime | Node.js | 22 LTS |
| Package manager / build | pnpm, turbo | 10, 2 |
| Language | TypeScript (strict) | 6 |
| API framework | NestJS (ESM) | 12 |
| ORM | Prisma with `@prisma/adapter-pg` | 7.10 |
| Database | PostgreSQL | 16 |
| Web framework | Next.js (App Router), React | 16, 19 |
| Styling | Tailwind CSS | 4 |
| Validation | Zod | 4 |
| Password hashing | `@node-rs/argon2` (Argon2id) | pinned |
| Logging | pino | pinned |
| Tests | Vitest, Supertest, Playwright | pinned |
| Reverse proxy | Caddy | 2 |

All dependency versions are pinned exactly in `package.json` files and `pnpm-lock.yaml`. Vulnerable transitive packages are overridden in `pnpm-workspace.yaml`. `pnpm audit` reports no known vulnerabilities for this release.

# 3. Source layout

```
apps/api/            REST API (NestJS)
  prisma/            schema.prisma, migrations, seed.ts
  src/auth/          sign-in, sessions, guards, CSRF, route access audit
  src/security/      password hashing, TOTP, encryption, lockout policy
  src/audit/         hash-chained audit log
  src/users/ roles/  accounts, roles, escalation rules
  src/settings/      settings service and feature guard
  src/catalog/ inventory/ members/ sales/ cash/ finance/ analytics/
  src/common/        exception filter, logger, request context, throttler, xlsx writer
  test/              integration tests (real PostgreSQL)
apps/web/            User interface (Next.js)
  src/proxy.ts       per-request CSP nonce and security headers
  src/app/           pages
  src/components/    UI components
packages/shared/     schemas, permission catalog, money, dates, password policy
scripts/             backup, restore, database roles, backup task
deploy/windows/      Caddyfile, service definitions, install and update scripts
e2e/                 browser tests against a production build
docs/                deployment guide, user guide, security document
```

# 4. Security mechanisms as implemented

## 4.1 Passwords

- Hashing: Argon2id via `@node-rs/argon2` with its defaults (memory 19 MiB, 2 iterations, parallelism 1), matching the OWASP recommendation. `security/password.service.ts`.
- Policy (`packages/shared/src/password.ts`): length 12–128 (minimum configurable up to 32), at least 3 of 4 character classes, not on the built-in common/local password list, must not contain the user's name or email parts. Last 5 hashes kept in `password_history` and checked on change.
- Unknown email: a dummy hash is verified so the response time does not reveal whether the account exists.

## 4.2 Lockout

`security/policy.ts`: every `threshold` consecutive failures (default 5, configurable 3–5) locks the account for 15 minutes × 2^(n−1), capped at 24 hours. Failures from sign-in, two-step codes and approval passwords all count. Administrators can unlock.

## 4.3 Two-step sign-in (TOTP)

- RFC 6238, SHA-1, 6 digits, 30-second step, ±1 step tolerance, replay blocked by storing the last used step (`security/totp.ts`).
- Secret encrypted with AES-256-GCM (12-byte random IV, auth tag) using `DATA_ENCRYPTION_KEY` (`security/crypto.service.ts`).
- 10 single-use recovery codes, stored as SHA-256 hashes.
- Sign-in challenge: 5-minute lifetime, at most 5 attempts.
- Enforcement: the security setting `mfaForAdmins` makes it mandatory for holders of `users.manage`, `roles.manage`, `settings.manage` or `audit.view`; `mfaForAll` makes it mandatory for everyone. Users without it are restricted to the setup routes until enrolled.

## 4.4 Sessions

- Tokens: 32 random bytes (base64url) for access and refresh tokens; only SHA-256 hashes are stored in `sessions`.
- Access token lifetime 15 minutes; refresh token rotates on every use. Reuse of a previous refresh token after a 30-second grace period revokes the session and is audited.
- Idle timeout 30 minutes and absolute lifetime 12 hours by default; both configurable shorter. The absolute limit is computed from session creation, so shortening it applies to open sessions.
- Cookies: `__Host-gym_at`, `__Host-gym_rt`, `__Host-gym_csrf`, `__Host-gym_mfa` in production; Secure, HttpOnly (except the CSRF cookie), SameSite=Strict, Path=/ (`auth/cookies.ts`).

## 4.5 CSRF and CORS

- Double-submit: the CSRF cookie value must be sent in the `X-CSRF-Token` header on every non-GET request, and the `Origin` header must equal `WEB_ORIGIN` (`auth/csrf.guard.ts`).
- CORS allows only `WEB_ORIGIN`, with credentials, listed methods and headers.

## 4.6 Authorization

- Global guards: authentication, session restrictions, permission check (`auth/auth.guard.ts`).
- `auth/route-audit.ts` inspects every controller route at startup and refuses to start if any route lacks an access decorator.
- Permissions are loaded from the database on every request. The Owner role implicitly holds all permissions.
- Escalation rules (`roles/escalation.ts`, `users/users.service.ts`): non-owners can grant, assign or manage only permissions they hold; cannot manage users who hold `users.manage`; cannot assign roles that include it; cannot disable or re-enable accounts; only owners manage owners; the last active owner is protected.
- Data scoping: without `sales.view_all`, sale lists are forced to the caller's own sales from today and other sales return 404; product cost fields are null without `inventory.view`.

## 4.7 Input validation and output encoding

- Every body, query and route parameter is parsed by a Zod schema from `packages/shared` (`common/zod.pipe.ts`). Unknown keys are stripped; strings are trimmed and length-limited.
- Request bodies limited to 100 KB (`bootstrap.ts`).
- Database access through Prisma (parameterised); the few raw queries use tagged templates with bound parameters.
- React escapes all output; no raw HTML rendering is used.
- Excel exports are produced by an in-house writer (`common/xlsx.ts`) that writes text as inline strings, never formulas.

## 4.8 Audit log

- `AuditService.record` writes inside the caller's transaction. Each row stores actor, action, entity, before/after (with secret fields removed by key name), IP, user agent and request id.
- Hash chain: `hash = SHA-256(prevHash | canonical fields)`; writes are serialised with an advisory lock (`audit/audit.service.ts`).
- A database trigger rejects UPDATE, DELETE and TRUNCATE on `audit_log`; the application database account also lacks those privileges. `GET /api/audit/verify` recomputes the chain.

## 4.9 Finance integrity

- Amounts are integer santim. Pricing, discount allocation (largest remainder) and refund shares live in `packages/shared/src/finance.ts` and are used by both the POS preview and the API.
- Sales are idempotent on `clientRef`.
- Postings take a shared advisory lock and day close an exclusive one (`finance/posting.ts`); a trigger rejects postings dated on a closed day.
- Stock changes only through `inventory/stock-ledger.ts`, which locks product rows in id order and writes a movement for every change.
- Concurrency on ledger rows uses `pg_advisory_xact_lock` instead of `SELECT … FOR UPDATE`, because the application account has no UPDATE privilege on those tables.

## 4.10 Security headers

| Header | Web pages | API |
|---|---|---|
| Content-Security-Policy | Per-request nonce, `default-src 'self'`, `frame-ancestors 'none'` (`apps/web/src/proxy.ts`) | `default-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'` |
| Strict-Transport-Security | max-age 1 year (production) | same |
| X-Frame-Options | DENY | DENY |
| X-Content-Type-Options | nosniff | nosniff |
| Referrer-Policy | strict-origin-when-cross-origin | no-referrer |
| Cache-Control | — | no-store |
| X-Powered-By, Server | removed | removed |

## 4.11 Error handling and logging

- `common/all-exceptions.filter.ts` returns `{statusCode, error, message, code, requestId}`; unexpected errors return a generic message.
- pino logs one line per request with request id, method, URL, status and time; cookies, authorization headers, passwords and tokens are redacted (`common/logger.ts`).

## 4.12 Configuration and secrets

Environment variables are validated with Zod at startup (`config/env.ts`). In production the API refuses to start with missing, short or placeholder secrets, or with a non-HTTPS `WEB_ORIGIN`.

| Variable | Purpose |
|---|---|
| `DATABASE_URL` | Application database account (least privilege) |
| `MIGRATION_DATABASE_URL` | Owner account for migrations |
| `DB_APP_USER`, `DB_APP_PASSWORD` | Application account created by `pnpm db:roles` |
| `WEB_ORIGIN` | Exact origin of the web app (CSRF, CORS) |
| `API_HOST`, `API_PORT` | API bind address (127.0.0.1 in production) |
| `DATA_ENCRYPTION_KEY` | 32-byte key for TOTP secret encryption |
| `BACKUP_ENCRYPTION_KEY`, `BACKUP_DIR`, `BACKUP_KEEP_DAYS` | Encrypted backups |
| `SEED_OWNER_EMAIL`, `SEED_OWNER_NAME`, `SEED_OWNER_PASSWORD` | First owner account (seed only) |
| `LOG_LEVEL`, `NODE_ENV` | Logging and mode |

## 4.13 Database privileges

`scripts/db-roles.mjs` creates `webgym_app`: SELECT/INSERT/UPDATE/DELETE on ordinary tables; INSERT and SELECT only on `sales`, `sale_lines`, `refunds`, `refund_lines`, `payments`, `cash_movements`, `expenses`, `business_days`, `stock_movements`, `stock_receipts`, `check_ins` and `audit_log`; no DDL; no access to the migration history.

# 5. API reference

All routes are under `/api`. Requests and responses are JSON (Excel exports return `.xlsx`). "Access" lists the permission required; "signed in" means any authenticated user; "any of" means one of the listed permissions is enough; "also while …" means the route stays reachable during a forced password change or two-step setup; "rate limited" means the stricter per-route limit applies in addition to the global one.

| Method | Path | Access | Controller |
|---|---|---|---|
| GET | `/api/analytics/categories` | analytics.view | `analytics/analytics.controller.ts` |
| GET | `/api/analytics/check-ins` | analytics.view; check-in enabled | `analytics/analytics.controller.ts` |
| GET | `/api/analytics/daily` | analytics.view | `analytics/analytics.controller.ts` |
| GET | `/api/analytics/dashboard` | dashboard.view | `analytics/analytics.controller.ts` |
| GET | `/api/analytics/memberships` | analytics.view | `analytics/analytics.controller.ts` |
| GET | `/api/analytics/products` | analytics.view | `analytics/analytics.controller.ts` |
| GET | `/api/analytics/sales` | analytics.view | `analytics/analytics.controller.ts` |
| GET | `/api/analytics/vat` | analytics.view | `analytics/analytics.controller.ts` |
| GET | `/api/audit` | audit.view | `audit/audit.controller.ts` |
| GET | `/api/audit/export` | audit.view; rate limited | `audit/audit.controller.ts` |
| GET | `/api/audit/verify` | audit.view | `audit/audit.controller.ts` |
| GET | `/api/auth/csrf` | public | `auth/auth.controller.ts` |
| POST | `/api/auth/login` | public; rate limited | `auth/auth.controller.ts` |
| POST | `/api/auth/logout` | public | `auth/auth.controller.ts` |
| GET | `/api/auth/me` | signed in; also while password_change, mfa_setup | `auth/auth.controller.ts` |
| POST | `/api/auth/mfa/disable` | signed in; rate limited | `auth/auth.controller.ts` |
| POST | `/api/auth/mfa/enable` | signed in; also while mfa_setup; rate limited | `auth/auth.controller.ts` |
| GET | `/api/auth/mfa/recovery-codes` | signed in | `auth/auth.controller.ts` |
| POST | `/api/auth/mfa/recovery-codes` | signed in; rate limited | `auth/auth.controller.ts` |
| POST | `/api/auth/mfa/setup` | signed in; also while mfa_setup | `auth/auth.controller.ts` |
| POST | `/api/auth/mfa/verify` | public; rate limited | `auth/auth.controller.ts` |
| POST | `/api/auth/password` | signed in; also while password_change, mfa_setup; rate limited | `auth/auth.controller.ts` |
| POST | `/api/auth/refresh` | public; rate limited | `auth/auth.controller.ts` |
| GET | `/api/auth/sessions` | signed in | `auth/auth.controller.ts` |
| DELETE | `/api/auth/sessions/:id` | signed in | `auth/auth.controller.ts` |
| POST | `/api/auth/sessions/revoke-others` | signed in | `auth/auth.controller.ts` |
| GET | `/api/catalog/categories` | any of catalog.view, inventory.view | `catalog/catalog.controller.ts` |
| POST | `/api/catalog/categories` | catalog.manage | `catalog/catalog.controller.ts` |
| PATCH | `/api/catalog/categories/:id` | catalog.manage | `catalog/catalog.controller.ts` |
| POST | `/api/catalog/categories/:id/archive` | catalog.manage | `catalog/catalog.controller.ts` |
| POST | `/api/catalog/categories/:id/restore` | catalog.manage | `catalog/catalog.controller.ts` |
| GET | `/api/catalog/pass-types` | any of catalog.view, members.view, sales.create, checkin.operate | `members/members.controller.ts` |
| POST | `/api/catalog/pass-types` | catalog.manage | `members/members.controller.ts` |
| PATCH | `/api/catalog/pass-types/:id` | catalog.manage | `members/members.controller.ts` |
| POST | `/api/catalog/pass-types/:id/archive` | catalog.manage | `members/members.controller.ts` |
| POST | `/api/catalog/pass-types/:id/restore` | catalog.manage | `members/members.controller.ts` |
| GET | `/api/catalog/plans` | any of catalog.view, members.view, sales.create | `members/members.controller.ts` |
| POST | `/api/catalog/plans` | catalog.manage | `members/members.controller.ts` |
| PATCH | `/api/catalog/plans/:id` | catalog.manage | `members/members.controller.ts` |
| POST | `/api/catalog/plans/:id/archive` | catalog.manage | `members/members.controller.ts` |
| POST | `/api/catalog/plans/:id/restore` | catalog.manage | `members/members.controller.ts` |
| GET | `/api/catalog/products` | any of catalog.view, inventory.view | `catalog/catalog.controller.ts` |
| POST | `/api/catalog/products` | catalog.manage | `catalog/catalog.controller.ts` |
| GET | `/api/catalog/products/:id` | any of catalog.view, inventory.view | `catalog/catalog.controller.ts` |
| PATCH | `/api/catalog/products/:id` | catalog.manage | `catalog/catalog.controller.ts` |
| POST | `/api/catalog/products/:id/archive` | catalog.manage | `catalog/catalog.controller.ts` |
| POST | `/api/catalog/products/:id/restore` | catalog.manage | `catalog/catalog.controller.ts` |
| GET | `/api/catalog/suppliers` | any of inventory.view, inventory.receive, catalog.view | `catalog/catalog.controller.ts` |
| POST | `/api/catalog/suppliers` | any of catalog.manage, inventory.receive | `catalog/catalog.controller.ts` |
| PATCH | `/api/catalog/suppliers/:id` | any of catalog.manage, inventory.receive | `catalog/catalog.controller.ts` |
| POST | `/api/catalog/suppliers/:id/archive` | catalog.manage | `catalog/catalog.controller.ts` |
| POST | `/api/catalog/suppliers/:id/restore` | catalog.manage | `catalog/catalog.controller.ts` |
| GET | `/api/check-ins` | check-in enabled; any of checkin.operate, members.view | `members/members.controller.ts` |
| POST | `/api/check-ins` | check-in enabled; checkin.operate | `members/members.controller.ts` |
| GET | `/api/check-ins/stats` | check-in enabled; any of checkin.operate, members.view, dashboard.view | `members/members.controller.ts` |
| GET | `/api/day-passes` | any of checkin.operate, members.view, sales.view | `members/members.controller.ts` |
| GET | `/api/drawers` | any of cash.view, cash.manage | `cash/cash.controller.ts` |
| GET | `/api/drawers/:id` | any of cash.operate, cash.view, cash.manage | `cash/cash.controller.ts` |
| POST | `/api/drawers/:id/close` | cash.operate | `cash/cash.controller.ts` |
| POST | `/api/drawers/:id/force-close` | cash.manage | `cash/cash.controller.ts` |
| POST | `/api/drawers/:id/movements` | cash.manage | `cash/cash.controller.ts` |
| GET | `/api/drawers/mine` | any of cash.operate, sales.create | `cash/cash.controller.ts` |
| POST | `/api/drawers/open` | cash.operate | `cash/cash.controller.ts` |
| GET | `/api/expenses` | any of finance.view, expenses.manage | `finance/finance.controller.ts` |
| POST | `/api/expenses` | expenses.manage | `finance/finance.controller.ts` |
| POST | `/api/expenses/:id/reverse` | expenses.manage | `finance/finance.controller.ts` |
| GET | `/api/exports/members` | members.export; rate limited | `analytics/analytics.controller.ts` |
| GET | `/api/exports/reports/:report` | reports.export; rate limited | `analytics/analytics.controller.ts` |
| GET | `/api/finance/days` | finance.view | `finance/finance.controller.ts` |
| GET | `/api/finance/days/:date` | finance.view | `finance/finance.controller.ts` |
| POST | `/api/finance/days/:date/close` | finance.close | `finance/finance.controller.ts` |
| GET | `/api/health` | public | `health/health.controller.ts` |
| POST | `/api/inventory/adjustments` | inventory.adjust | `inventory/inventory.controller.ts` |
| POST | `/api/inventory/counts` | inventory.adjust | `inventory/inventory.controller.ts` |
| GET | `/api/inventory/movements` | inventory.view | `inventory/inventory.controller.ts` |
| GET | `/api/inventory/receipts` | inventory.view | `inventory/inventory.controller.ts` |
| POST | `/api/inventory/receipts` | inventory.receive | `inventory/inventory.controller.ts` |
| GET | `/api/inventory/receipts/:id` | inventory.view | `inventory/inventory.controller.ts` |
| GET | `/api/inventory/summary` | inventory.view | `inventory/inventory.controller.ts` |
| GET | `/api/members` | any of members.view, checkin.operate, sales.create | `members/members.controller.ts` |
| POST | `/api/members` | members.manage | `members/members.controller.ts` |
| GET | `/api/members/:id` | any of members.view, checkin.operate | `members/members.controller.ts` |
| PATCH | `/api/members/:id` | members.manage | `members/members.controller.ts` |
| POST | `/api/members/:id/archive` | members.manage | `members/members.controller.ts` |
| GET | `/api/members/:id/card` | any of members.view, members.manage | `members/members.controller.ts` |
| POST | `/api/members/:id/card/reissue` | members.manage | `members/members.controller.ts` |
| POST | `/api/members/:id/restore` | members.manage | `members/members.controller.ts` |
| GET | `/api/memberships` | any of members.view, sales.create | `members/members.controller.ts` |
| POST | `/api/memberships` | members.manage | `members/members.controller.ts` |
| GET | `/api/memberships/:id` | any of members.view, sales.create | `members/members.controller.ts` |
| POST | `/api/memberships/:id/cancel` | members.manage | `members/members.controller.ts` |
| POST | `/api/memberships/:id/freezes` | members.manage | `members/members.controller.ts` |
| POST | `/api/memberships/:id/freezes/:freezeId/end` | members.manage | `members/members.controller.ts` |
| POST | `/api/memberships/:id/members` | members.manage | `members/members.controller.ts` |
| DELETE | `/api/memberships/:id/members/:memberId` | members.manage | `members/members.controller.ts` |
| GET | `/api/pos/catalog` | sales.create | `sales/sales.controller.ts` |
| GET | `/api/pos/pending-memberships` | sales.create | `sales/sales.controller.ts` |
| GET | `/api/roles` | any of roles.view, users.manage | `roles/roles.controller.ts` |
| POST | `/api/roles` | roles.manage | `roles/roles.controller.ts` |
| DELETE | `/api/roles/:id` | roles.manage | `roles/roles.controller.ts` |
| GET | `/api/roles/:id` | roles.view | `roles/roles.controller.ts` |
| PATCH | `/api/roles/:id` | roles.manage | `roles/roles.controller.ts` |
| GET | `/api/sales` | sales.view | `sales/sales.controller.ts` |
| POST | `/api/sales` | sales.create | `sales/sales.controller.ts` |
| GET | `/api/sales/:id` | any of sales.view, sales.create | `sales/sales.controller.ts` |
| POST | `/api/sales/:id/refund` | sales.refund; rate limited | `sales/sales.controller.ts` |
| POST | `/api/sales/:id/void` | sales.void; rate limited | `sales/sales.controller.ts` |
| GET | `/api/settings` | settings.manage | `settings/settings.controller.ts` |
| PUT | `/api/settings/:section` | settings.manage | `settings/settings.controller.ts` |
| GET | `/api/settings/app` | signed in; also while password_change, mfa_setup | `settings/settings.controller.ts` |
| GET | `/api/settings/public` | public | `settings/settings.controller.ts` |
| GET | `/api/users` | users.view | `users/users.controller.ts` |
| POST | `/api/users` | users.manage | `users/users.controller.ts` |
| GET | `/api/users/:id` | users.view | `users/users.controller.ts` |
| PATCH | `/api/users/:id` | users.manage | `users/users.controller.ts` |
| POST | `/api/users/:id/reset-mfa` | users.manage | `users/users.controller.ts` |
| POST | `/api/users/:id/reset-password` | users.manage | `users/users.controller.ts` |
| POST | `/api/users/:id/revoke-sessions` | users.manage | `users/users.controller.ts` |
| POST | `/api/users/:id/unlock` | users.manage | `users/users.controller.ts` |

# 6. Permission catalog

| Group | Permission | Meaning | Owner | Manager | Front desk | Accountant |
|---|---|---|---|---|---|---|
| Dashboard | `dashboard.view` | View dashboard: See today's summary and key numbers. | ✓ | ✓ | ✓ | ✓ |
| Sales | `sales.view` | View own sales: See their own sales from today and reprint those receipts. | ✓ | ✓ | ✓ | ✓ |
| Sales | `sales.view_all` | View all sales: See every sale from any day and any cashier, with payment details. | ✓ | ✓ |  | ✓ |
| Sales | `sales.create` | Make sales: Use the point of sale to sell items, memberships and passes. | ✓ | ✓ | ✓ |  |
| Sales | `sales.discount` | Give discounts: Apply discounts to sale lines or whole sales. | ✓ | ✓ |  |  |
| Sales | `sales.void` (sensitive) | Void sales: Cancel a sale with a reason. Creates a reversing entry. | ✓ | ✓ |  |  |
| Sales | `sales.refund` (sensitive) | Refund sales: Return money for a sale with a reason. | ✓ | ✓ |  |  |
| Sales | `sales.approve` (sensitive) | Approve voids and refunds: Give second approval for voids and refunds above the limit. | ✓ | ✓ |  |  |
| Cash drawer | `cash.operate` | Open and close own drawer: Start a shift with a float and close it with a count. | ✓ | ✓ | ✓ |  |
| Cash drawer | `cash.view` | View all drawers: See every cash session and its variance. | ✓ | ✓ |  | ✓ |
| Cash drawer | `cash.manage` (sensitive) | Manage drawers: Force-close drawers and record cash movements. | ✓ | ✓ |  |  |
| Members | `members.view` | View members: Search members and see their memberships and visits. | ✓ | ✓ | ✓ |  |
| Members | `members.manage` | Manage members: Add and edit members, freeze and cancel memberships. | ✓ | ✓ | ✓ |  |
| Members | `members.export` (sensitive) | Export member data: Download member personal data. | ✓ |  |  |  |
| Members | `checkin.operate` | Check people in: Validate memberships and day passes at the door. | ✓ | ✓ | ✓ |  |
| Catalog | `catalog.view` | View catalog: See products, membership plans and day passes. | ✓ | ✓ | ✓ |  |
| Catalog | `catalog.manage` | Manage catalog: Create and edit products, plans, passes and prices. | ✓ | ✓ |  |  |
| Inventory | `inventory.view` | View stock: See stock levels and movement history. | ✓ | ✓ |  | ✓ |
| Inventory | `inventory.receive` | Receive stock: Record goods received from suppliers. | ✓ | ✓ |  |  |
| Inventory | `inventory.adjust` (sensitive) | Adjust stock: Correct counts and write off damaged items. | ✓ | ✓ |  |  |
| Finance | `finance.view` | View finance: See revenue, payments, expenses and the ledger. | ✓ | ✓ |  | ✓ |
| Finance | `expenses.manage` | Record expenses: Add and categorize expenses. | ✓ | ✓ |  | ✓ |
| Finance | `finance.close` (sensitive) | Close business day: Lock a day so nothing more can be posted. | ✓ | ✓ |  |  |
| Finance | `fiscal.manage` | Manage fiscal receipts: Retry and review fiscal receipt submissions. | ✓ | ✓ |  | ✓ |
| Analytics and reports | `analytics.view` | View analytics: See charts and trends. | ✓ | ✓ |  | ✓ |
| Analytics and reports | `reports.export` | Export reports: Download reports as Excel or PDF. | ✓ | ✓ |  | ✓ |
| Administration | `users.view` | View users: See staff accounts and their roles. | ✓ | ✓ |  |  |
| Administration | `users.manage` (sensitive) | Manage users: Create users, assign roles, reset passwords and sign-in. | ✓ | ✓ |  |  |
| Administration | `roles.view` | View roles: See roles and their permissions. | ✓ | ✓ |  |  |
| Administration | `roles.manage` (sensitive) | Manage roles: Create roles and change what they can do. | ✓ |  |  |  |
| Administration | `settings.manage` (sensitive) | Manage settings: Change business details, theme, tax and security policy. | ✓ |  |  |  |
| Administration | `audit.view` (sensitive) | View audit log: See who did what and verify the log's integrity. | ✓ |  |  |  |

Two-step sign-in becomes mandatory for holders of `users.manage`, `roles.manage`, `settings.manage` or `audit.view` when the security setting "Require two-step sign-in for admins" is on.

# 7. Database

The schema is defined in `database/schema.prisma` (included) and created by the SQL migrations in `database/migrations/`:

| Migration | Contents |
|---|---|
| `20261215062421_init` | Settings table |
| `20261215080000_auth_rbac_audit` | Users, sessions, roles, audit log, append-only audit trigger |
| `20261215110000_inventory` | Catalog, suppliers, stock receipts and movements, stock triggers and constraints |
| `20261215140000_memberships` | Members, plans, memberships, freezes, day passes, check-ins |
| `20261215170000_sales_finance` | Drawers, sales, refunds, payments, expenses, business days, finance triggers |
| `20261218090000_sales_view_all` | Grants the new "view all sales" permission to existing roles |
| `20261218120000_manager_users` | Grants user management to the Manager role |

# 8. Building and testing

```
pnpm install
pnpm typecheck && pnpm lint
pnpm test        # 90 API integration tests (real PostgreSQL) and 30 unit tests
pnpm e2e         # browser tests: production build behind HTTPS, restricted database account
pnpm audit
```

# 9. Setting up a test environment

Assessors can run the complete system on their own machine.

**Requirements:** Node.js 22, pnpm 10, Docker (for PostgreSQL), Git.

```
git clone https://github.com/yonathanth/web-gym.git
cd web-gym
cp .env.example .env
```

Edit `.env`:

- set `POSTGRES_PASSWORD` and the same password inside `DATABASE_URL` and `MIGRATION_DATABASE_URL`;
- set `DATA_ENCRYPTION_KEY` to 32 random bytes in base64 (`openssl rand -base64 32`);
- set `SEED_OWNER_EMAIL`, `SEED_OWNER_NAME` and `SEED_OWNER_PASSWORD` for the first owner (the password must meet the policy).

Then:

```
pnpm install
pnpm db:up        # PostgreSQL 16 in Docker on 127.0.0.1:5435
pnpm db:deploy    # apply migrations
pnpm db:seed      # settings, the four roles, the first owner
pnpm dev          # web on http://localhost:3000, API on http://localhost:4000
```

**Test accounts.** Sign in as the owner (a new password is required at first sign-in), then in **Users** create one account per role (Manager, Front desk, Accountant); each receives a one-time temporary password.

**Production-like run.** `pnpm e2e` builds the production bundle, creates a separate database, applies the least-privilege account and serves the app over HTTPS on port 3100, which is the configuration closest to the gym installation. The Windows installation procedure is in `docs/deployment-windows.md`.

**Recommended settings for the assessment.** In Settings, Security policy, turn on "Require two-step sign-in for admins" to test the configuration recommended for production.
