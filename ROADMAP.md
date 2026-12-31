# Roadmap

Each step ends in a working, testable state. Don't start a step until the previous one meets its "done when".

## 1. Foundation (done)
Monorepo (pnpm + turbo), `apps/api`, `apps/web`, `packages/shared`, Docker Postgres, Prisma, Zod-validated env, lint/typecheck/test scripts, design tokens and base UI kit (Gursha Jobs style, runtime brand color), app shell with sidebar.
**Done when:** `docker compose up -d db && pnpm dev` runs both apps; UI kit page renders with the theme color.

## 2. Auth and security core (done)
Users, argon2id passwords, password policy and lockout, TOTP MFA with recovery codes, cookie sessions with rotating refresh tokens, CSRF, Helmet/CSP, rate limiting, hash-chained audit log, session list and revoke.
**Done when:** login/logout/MFA/lockout/refresh-reuse work and are covered by tests; every auth event is in the audit log.

## 3. Roles and dynamic permissions (done)
Permission catalog, roles CRUD, role assignment, protected Owner role, default-deny global guard, permission-aware UI (nav, buttons, routes), users management page, seed.
**Done when:** a new role created in the UI limits a user immediately, on both API and UI; a route without a permission fails startup.

## 4. Catalog and inventory (done)
Categories, products (SKU, cost, price, tax), suppliers, stock receiving, adjustments and write-offs with reasons, stock movement history, low-stock alerts, inventory valuation.
**Done when:** on-hand always equals the sum of movements; no direct stock edits possible.

## 5. Memberships, passes and check-in (done)
Membership plans (single/group, duration), members, group owner + members, renew/freeze/cancel, expiring list, day pass products (spa, gym day), member QR cards, front-desk check-in validating membership/pass.
**Done when:** check-in correctly accepts/rejects active, expired, frozen, and used passes.

## 6. Point of sale and finance (done)
POS cart mixing products, memberships, and passes; discounts by permission; split payments (cash, telebirr, CBE Birr, bank, card with reference); receipts (print/PDF); cash drawer sessions with variance; voids/refunds with reason and second approval; expenses; day close lock.
**Done when:** a full day (open drawer, sell, refund, close drawer, close day) reconciles to the santim; locked days reject posting.

## 7. Fiscal receipts
`FiscalProvider` interface, fiscal queue with retries, credit notes for refunds, failure dashboard, SantimPay (or accredited provider) adapter once their API is confirmed.
- [x] Queue, retries, credit notes, cancellations, failure screen, IRN/QR on the receipt, tested against a simulator (`FISCAL_PROVIDER=simulator`)
- [x] Without an API connection (`FISCAL_PROVIDER=manual`): staff link each sale to its SantimPay invoice; past members and paper invoices imported from Excel
- [ ] SantimPay adapter, only if SantimPay allows it (needs their test server, our own key and example replies)
- [x] The rest of what the SantimPay POS offers, against the simulator: company buyers with TIN, credit sales and later payment, debit notes, withholding receipts, excise and HS codes, promotions and coupons, X/Z reports, an RRN that arrives late
- [ ] Not built, decide with SantimPay: opening and closing their POS shift, device registration, syncing coupons and items to their side, SMS and email

**Done when:** every sale and refund has a fiscal status, and the sandbox provider issues receipts with IRN/QR printed.

## 8. Analytics and reports (done)
Dashboard KPIs; revenue by period, category, payment method, staff; top products and margin; membership active/new/churn/expiring; check-in heatmap; VAT and daily sales reports; Excel/PDF export.
**Done when:** report totals match the ledger for any date range.

## 9. Settings and admin tools (done)
Theme color picker with contrast check, business info and TIN, VAT rate, receipt footer, security policy (password, session timeouts, MFA), audit log viewer and export, backup/restore scripts.
**Done when:** changing the theme recolors the app live; a backup restores to a fresh database.

## 10. Hardening and launch (built; on-site install pending)
Security review (OWASP ASVS checklist), dependency audit, end-to-end tests of the main flows, production Docker images, reverse proxy with TLS, least-privilege DB user, log rotation, monitoring, security document for INSA, user guide, go-live data seeding.
**Done when:** a clean server is deployed from the docs alone, and the INSA checklist has evidence for every item.
