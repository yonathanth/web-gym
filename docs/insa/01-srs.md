---
title: Software Requirements Specification
product: Shalops Gym Management
version: 0.1.0
docversion: 1.0
date: 18 December 2026
---

# 1. Introduction

## 1.1 Purpose

This document specifies the requirements of **Shalops Gym Management**, version 0.1.0, a staff-only web application for running a gym's front desk and back office. It is submitted to the Information Network Security Administration (INSA) together with the system design, technical specifications, user guide and security documentation, to support the security assessment of the application.

## 1.2 Scope

The system covers:

- point of sale for retail products, memberships and day passes, with cash drawers;
- members and memberships (single and group), freezes and renewals;
- day passes and optional check-in at the door;
- inventory: products, suppliers, stock receipts, adjustments and stock counts;
- finance: expenses, cash drawer reconciliation and daily close;
- analytics and reports with Excel and PDF export;
- staff accounts, roles and permissions, security policy and an audit log.

Members do not use the system. There is no member portal, no online payment gateway and no public website. The system runs on one server inside the gym's local network and is not exposed to the internet.

## 1.3 Definitions

| Term | Meaning |
|---|---|
| Business date | The calendar date in the Africa/Addis_Ababa time zone. All finance is grouped by business date. |
| Drawer | A cash session of one staff member: opened with a float, closed with a counted amount. |
| Day close | Locking a business date after reconciliation. Nothing more can be posted to a closed date. |
| Santim | 1/100 of an Ethiopian Birr (ETB). All amounts are stored as integer santim. |
| Permission | A single right such as `sales.refund`. Roles are sets of permissions. |
| Owner | The built-in role with every permission. |
| TOTP | Time-based one-time password (RFC 6238) used for two-step sign-in. |

## 1.4 References

- OWASP Application Security Verification Standard (ASVS) 4.0.3, Level 2.
- Shalops Gym Management: System and Architecture Design Document (SDD).
- Shalops Gym Management: Technical Specifications (TDD / LLD).
- Shalops Gym Management: User Guide.
- Shalops Gym Management: Security Documentation.

# 2. Overall description

## 2.1 Product perspective

A self-contained system made of a browser front end, an API server and a PostgreSQL database, installed on a Windows machine at the gym. Front-desk PCs reach it over HTTPS on the local network. The business name, logo text, theme colour, VAT default and security policy are settings, so the same software serves any single-location gym. The deployment this release was built for shows the business name "Elevate".

## 2.2 Users and roles

Roles are data: an owner can create roles and choose their permissions. Four roles are provided:

| Role | Purpose | Main rights |
|---|---|---|
| Owner | Business owner | Everything, including users, roles, settings, audit log and member data export. Cannot be edited or deleted. |
| Manager | Runs daily operations | Sales including discounts, refunds, voids and approvals; all drawers; members; catalog; stock; expenses; day close; analytics and reports; creates and edits Front desk and Accountant accounts. |
| Front desk | Counter staff | Sells; opens and closes their own drawer; registers members; sees their own sales from today only; sees products and stock levels but not costs. |
| Accountant | Reviews money | Views all sales, drawers and finance; records expenses; analytics and reports; stock values. Cannot sell. |

The full permission catalog (32 permissions in 9 groups) is listed in the technical specifications.

## 2.3 Operating environment

- Server: Windows 10/11 Pro or Windows Server 2019+, 8 GB RAM, 50 GB disk, BitLocker on.
- Software: Node.js 22, PostgreSQL 16, Caddy (HTTPS reverse proxy), WinSW (services).
- Clients: current Chrome or Edge on front-desk PCs and tablets.
- Network: gym LAN only; port 443 on the Private firewall profile.

## 2.4 Constraints and assumptions

- Single location, Gregorian calendar, English interface, currency ETB.
- Non-cash payments (telebirr, CBE Birr, bank transfer, card) are recorded manually; the reference number is optional.
- Fiscal receipts will be issued through an accredited provider once its API is available; until then receipts are marked "NOT A FISCAL RECEIPT".

# 3. Functional requirements

Each requirement has an identifier for traceability. "Must" marks mandatory behaviour.

## 3.1 Authentication and accounts (AUTH)

| ID | Requirement |
|---|---|
| AUTH-01 | Staff must sign in with email and password. There is no self-registration. |
| AUTH-02 | Passwords must be at least 12 characters (an owner can raise this up to 32), use at least three character classes, not be on the common-password list and not contain the user's name or email. The last 5 passwords cannot be reused. |
| AUTH-03 | Accounts created by an administrator get a one-time temporary password that must be changed at first sign-in. |
| AUTH-04 | After 5 consecutive failures (configurable down to 3) the account locks for 15 minutes, doubling on each further lockout up to 24 hours. An administrator can unlock it. |
| AUTH-05 | Users can turn on TOTP two-step sign-in and receive 10 single-use recovery codes. The security policy can require it for administrators or for everyone. |
| AUTH-06 | Sessions expire after 30 minutes idle and 12 hours in total (both can be shortened). Users can see and end their sessions. Changing a password ends the other sessions. |
| AUTH-07 | Accounts are never deleted, only disabled. Disabling ends all sessions. Only an owner can disable or re-enable accounts. |

## 3.2 Access control (RBAC)

| ID | Requirement |
|---|---|
| RBAC-01 | Every API route must declare its access rule; the server refuses to start otherwise. |
| RBAC-02 | Permissions are read from the database on every request, so changes apply immediately. |
| RBAC-03 | Nobody except an owner can grant a permission they do not hold, assign a role with such a permission, or manage a user who holds one. |
| RBAC-04 | Only owners manage owners. The last active owner cannot be disabled or demoted. |
| RBAC-05 | Non-owners can only manage users who cannot manage users themselves. |

## 3.3 Point of sale (POS)

| ID | Requirement |
|---|---|
| POS-01 | A cart can mix products, day passes and memberships awaiting payment. |
| POS-02 | A sale needs an open drawer belonging to the cashier. |
| POS-03 | Payments must equal the sale total exactly; a sale can be split across up to 5 payment methods. Part-paid sales cannot be recorded. |
| POS-04 | Discounts need the discount permission and a reason. Each line stores its own price, VAT, discount and total at the time of sale. |
| POS-05 | Each sale carries a client-generated identifier so a retried request never records the sale twice. |
| POS-06 | Selling a membership activates it; if paid after the planned start, it starts today. Selling day passes issues unique pass codes. |
| POS-07 | Receipts show business details, lines, VAT, payments and day pass codes (when check-in is on). |

## 3.4 Refunds and voids (REF)

| ID | Requirement |
|---|---|
| REF-01 | Refunds and voids need their own permissions and a reason. Sales are never edited; corrections are reversing records. |
| REF-02 | Above the approval limit (default ETB 1,000) a different user with approval rights must confirm with their own password (and TOTP if enrolled). |
| REF-03 | Partial refunds add up exactly to the original amounts. Refunded products can be restocked at their sold cost; refunded memberships are cancelled; refunded passes must be unused. |
| REF-04 | Voids are allowed only on the day of the sale and reverse the whole sale. |

## 3.5 Cash drawers and day close (FIN)

| ID | Requirement |
|---|---|
| FIN-01 | Each user has at most one open drawer. Expected cash = float + cash sales − cash refunds + pay-ins − pay-outs − drawer expenses. |
| FIN-02 | Staff without the drawer-view permission count blind: the expected amount is hidden until they enter their count. |
| FIN-03 | Closing stores expected, counted and variance; a closed drawer cannot be changed. Managers can force-close with a reason. |
| FIN-04 | Expenses are append-only; mistakes are reversed with a negative entry. A cash expense can be paid from the user's open drawer. |
| FIN-05 | A business day can be closed only when every drawer opened on or before it is closed. A closed day rejects new sales, refunds, payments, cash movements, expenses and drawers, and is never reopened. |
| FIN-06 | For any day, the sum of payments equals sales minus refunds. |

## 3.6 Members and memberships (MEM)

| ID | Requirement |
|---|---|
| MEM-01 | Staff register members with at least name and phone. Members get a number and a replaceable card token. |
| MEM-02 | Plans define single or group seats, duration, price, VAT, access areas (gym, spa) and maximum freeze days. Editing a plan never changes memberships already sold. |
| MEM-03 | Memberships are created awaiting payment and become active only through a sale. |
| MEM-04 | Memberships can be frozen (pushing the end date out) and cancelled with a reason. |
| MEM-05 | Exporting member personal data needs its own permission and is audited. |

## 3.7 Check-in (CHK, optional feature)

| ID | Requirement |
|---|---|
| CHK-01 | Check-in is a feature switch, off by default. When off, the server rejects every check-in route. |
| CHK-02 | When on, staff scan a member card, member number or day pass code; every attempt, allowed or denied, is recorded with a reason. |

## 3.8 Inventory (INV)

| ID | Requirement |
|---|---|
| INV-01 | Products have SKU, barcode, category, unit, price, VAT and reorder level. Products are archived, never deleted. |
| INV-02 | Stock changes only through receipts, sales, refunds, adjustments (with reason) and counts. Each change writes a stock movement. Stock cannot go negative. |
| INV-03 | Costing is weighted average. Cost and stock value are visible only to users with the stock-view permission. |

## 3.9 Analytics and reports (REP)

| ID | Requirement |
|---|---|
| REP-01 | The dashboard shows each section only to users with its permission. |
| REP-02 | Reports cover sales trends, categories, payment methods, staff, daily sales, VAT by rate, product margins, memberships and (when enabled) check-ins, for ranges up to 1,100 days. Breakdowns add up to the totals. |
| REP-03 | Reports export to Excel (text never written as formulas) and print to PDF. Every export is audited and rate limited. |

## 3.10 Settings and audit (ADM)

| ID | Requirement |
|---|---|
| ADM-01 | Settings cover business details and TIN, receipt text, theme colour, default VAT, approval limit, security policy and feature switches. Every change is audited with before and after values. |
| ADM-02 | The security policy can only be made stricter than the defaults. |
| ADM-03 | The audit log records sign-ins, failures, lockouts, account and role changes, settings, sales, refunds, voids, cash, stock, exports and more, with actor, IP address, user agent and request id. It is hash-chained and append-only, and can be verified from the interface. |

# 4. Non-functional requirements

## 4.1 Security (SEC)

| ID | Requirement |
|---|---|
| SEC-01 | All traffic between browsers and the server uses HTTPS (TLS 1.2+). HSTS is sent. |
| SEC-02 | Only port 443 is reachable on the network; the API, web server and database listen on loopback only. |
| SEC-03 | Passwords are hashed with Argon2id; TOTP secrets are encrypted with AES-256-GCM; session tokens and recovery codes are stored only as SHA-256 hashes. |
| SEC-04 | Every state-changing request is protected against CSRF (double-submit token and Origin check). |
| SEC-05 | All input is validated against schemas at the API boundary; request bodies are limited to 100 KB. |
| SEC-06 | Errors never reveal stack traces or SQL. Logs redact cookies, authorization headers, passwords and tokens. |
| SEC-07 | Rate limits: 300 requests per minute per client; 10 per minute on sign-in, two-step verification and password endpoints. |
| SEC-08 | The application's database account cannot change the schema and cannot update or delete ledger and audit tables. |
| SEC-09 | Backups are encrypted (AES-256-GCM) and checksummed, with an off-site USB copy. |
| SEC-10 | In production the server refuses to start with weak or placeholder secrets or a non-HTTPS origin. |

## 4.2 Reliability and data integrity

- Finance tables are append-only, enforced by database triggers and database permissions.
- Money is stored as integers; no floating-point arithmetic is used for amounts.
- Services restart automatically; a health check restarts any stopped service within 5 minutes.
- Maximum data loss on server failure is one day (nightly backup); restores go into a new database and are verified.

## 4.3 Performance and capacity

- Designed for one gym: up to 10 concurrent staff sessions and several hundred sales per day.
- Target: pages respond within 1 second on the specified hardware under that load.

## 4.4 Usability

- Desktop-first layout that also works on tablets at the front desk.
- Labels and messages in plain English; destructive actions ask for confirmation.

## 4.5 Maintainability

- TypeScript in strict mode across client, server and shared code; dependency versions pinned.
- Automated tests: 90 API integration tests against a real PostgreSQL database, 30 unit tests and browser tests against a production build.

# 5. Out of scope

- Member-facing access, online payments, payroll, SMS and email notifications.
- Multiple branches.
- Fiscal receipt issuance (planned through an accredited provider).
