---
title: User Guide
product: Shalops Gym Management
version: 0.1.0
docversion: 1.0
date: 18 December 2026
---

# 1. About this guide

Shalops Gym Management is the gym's staff system for sales, memberships, stock, cash and reports. This guide explains how each kind of staff member uses it. What you see depends on your role: if a page says "You don't have access to this page", ask the owner or a manager.

| Role | Typical person | Chapters |
|---|---|---|
| Front desk | Counter staff | 2, 3, 4, 5 |
| Manager | Shift or gym manager | 2–8 |
| Accountant | Bookkeeper | 2, 6, 7 |
| Owner | Business owner | All |

# 2. Getting started

## 2.1 Opening the system

On a front-desk PC, open Chrome or Edge and go to the address in the favourites (for example `https://192.168.1.10`). The padlock in the address bar must be closed; if the browser warns that the connection is not private, stop and tell the owner.

## 2.2 Signing in

1. Enter your email and password and click **Sign in**.
2. **First time:** you were given a temporary password. You will be asked to choose your own: at least 12 characters, at least three of lowercase, uppercase, numbers and symbols, and not containing your name or email.
3. **Two-step sign-in:** if it is on for your account, open your authenticator app (Google Authenticator, Microsoft Authenticator or Authy) and enter the 6-digit code. If you lost your phone, use one of your recovery codes.

## 2.3 Locked out

After several wrong passwords the account locks for 15 minutes (longer if it happens again). Wait, or ask an administrator to unlock it.

## 2.4 Account and security

Open the menu at the top right and choose **Account & security** to:

- change your password;
- turn on two-step sign-in: scan the QR code with your authenticator app, enter the code, and write down the 10 recovery codes on paper;
- see where you are signed in and sign out other sessions.

## 2.5 Signing out

Always sign out from the menu when you leave the desk. The system also signs you out after 30 minutes without activity and after 12 hours in total.

## 2.6 The dashboard

The first page shows what matters for your role:

- **Everyone who sells:** your drawer (open or closed), your sales today, quick actions (New sale, Add member, Take membership payment), your recent sales and memberships waiting for payment.
- **Members:** active memberships, memberships waiting for payment, and renewals due this week with phone numbers.
- **Managers and owners:** today's and this month's sales, the last 14 days, payments by method, low stock, open drawers and days not yet closed.
- **Owners:** a red "Backups need attention" box if backups are late.

# 3. Point of sale

## 3.1 Start of shift: open your drawer

1. Open **Point of sale**.
2. Click **Open drawer** and enter the cash already in the till (the float).

You cannot sell until your drawer is open.

## 3.2 Making a sale

1. Add items:
   - **Products:** search or scan the barcode and click the product.
   - **Day passes:** click the pass type.
   - **Memberships:** open the **Memberships** tab and pick a membership that is waiting for payment.

   One sale can mix all three.
2. Add the member if there is one (needed for memberships).
3. Click **Charge**.
4. Choose how they paid: cash, telebirr, CBE Birr, bank transfer or card. For non-cash payments you can type the transaction number from the SMS, slip or card receipt (optional).
5. If they pay part one way and part another, click **Split payment**. The amounts must add up to the total exactly; the system will not record a part-paid sale.
6. Click **Complete sale**, then **Receipt** to print it.

Discounts can only be given by staff with discount permission, and need a reason.

## 3.3 Your sales

**Sales** shows your own sales from today, so you can reopen and reprint a receipt. Managers and accountants see every sale from any day.

## 3.4 Refunds and voids (managers)

1. Open the sale in **Sales**.
2. **Refund** returns some or all items; **Void** cancels a whole sale made today.
3. Give a reason. Choose whether returned products go back into stock.
4. Above the approval limit (default ETB 1,000), another person with approval rights types their own email and password (and code) on your screen.

Refunded memberships are cancelled; unused day passes are cancelled; used passes cannot be refunded.

## 3.5 End of shift: close your drawer

1. In **Point of sale**, click **Close drawer**.
2. Count every note and coin and enter the total.
3. The system shows whether the drawer is balanced, over or short.

Front-desk staff do not see the expected amount before counting; that is deliberate.

# 4. Members and memberships

## 4.1 Registering a member

1. Open **Members** and click **Add member** (or use **Add member** on the dashboard).
2. Enter at least the name and phone number. Other details (gender, date of birth, emergency contact, notes) are optional.

Each member gets a member number and a card code.

## 4.2 Selling a membership

1. On the member's page click **New membership**, pick the plan and start date. For a group plan, add the other people.
2. The membership shows **Waiting for payment**.
3. Take the payment at the **Point of sale** (Memberships tab). It becomes active when paid. If paid after the planned start date, it starts today.

## 4.3 Freezing and cancelling

On the membership card, **Freeze** pauses it for a number of days (up to the plan's limit) and moves the end date out. **Cancel** needs a reason.

## 4.4 Membership plans and day passes (managers)

- **Memberships → Plans:** create plans with duration, price, VAT, areas (gym, spa), single or group seats and maximum freeze days. Changing a plan never changes memberships already sold.
- **Day passes:** create pass types with area, validity and number of entries.

## 4.5 Check-in (when turned on)

Check-in at the door is off unless the owner turns it on in **Settings → Features**. When on, open **Check-in**, scan the member card or day pass code, or search by name or number. The screen says whether the person may enter and why not.

# 5. Inventory

| Task | Where | Who |
|---|---|---|
| See products and stock levels | Inventory → Products | Everyone with catalog access |
| Add or edit products, categories, suppliers | Inventory | Managers |
| Receive a delivery | Inventory → Receive stock | Managers |
| Adjust for damage or loss (with reason) | Product page → Adjust | Managers |
| Count stock | Inventory → Stock count | Managers |
| See costs, stock value and history | Inventory | Managers, accountants, owner |

Products are archived, never deleted. Stock cannot go below zero.

# 6. Finance

## 6.1 Cash drawers (managers)

**Finance → Cash drawers** lists every drawer. Managers can put cash in or take it out (for example a bank deposit) and force-close a drawer someone forgot, with a reason.

## 6.2 Expenses

**Finance → Expenses → Record expense:** date, category, description, amount, who was paid and how. For a cash expense taken from your open till, tick **Paid from my cash drawer**; it lowers the cash expected in your drawer. Mistakes are fixed with **Reverse** (with a reason of at least 5 characters), which adds a negative entry. Expenses are never edited or deleted.

## 6.3 Closing the day

**Finance → Business days** lists days with activity. Past days with activity that are still open show **Needs closing**. To close a day:

1. Make sure every drawer for that day is closed.
2. Open the day, check the figures (sales, refunds, payments by method, expenses, drawers).
3. Click **Close day**.

A closed day is locked for good: nothing more can be sold, refunded or spent on it.

# 7. Analytics and reports

**Analytics** (managers, accountants, owner): pick a date range, then:

- **Overview:** sales trend, categories, payment methods, staff.
- **Daily sales**, **VAT** by rate, **Products** (margins), **Memberships** (new, renewals, churn, expiring soon with phone numbers), **Check-ins** (when turned on).

**Excel** downloads a report; **Print / PDF** prints it or saves a PDF. Every download is recorded in the audit log.

# 8. Administration

## 8.1 Users

**Users** lists staff accounts.

- **Create:** name, email, role(s). The system shows a one-time temporary password to hand to the person.
- **Edit:** name, phone, roles.
- **Actions:** reset password, reset two-step sign-in, unlock, sign out everywhere, disable or enable.

Managers can create and edit Front desk and Accountant accounts and reset their passwords. Only the owner can manage managers and owners, and only the owner can disable or re-enable accounts. Accounts are never deleted; disable an account the day someone leaves.

## 8.2 Roles (owner)

**Roles** shows each role's permissions, grouped (Dashboard, Sales, Cash drawer, Members, Catalog, Inventory, Finance, Analytics and reports, Administration). The owner can create roles and change permissions. The Owner role cannot be changed.

## 8.3 Settings (owner)

| Tab | Contents |
|---|---|
| Business and receipt | Business name, legal name, TIN, VAT number, address, phone, email; receipt footer and whether the TIN is printed |
| Theme | The highlight colour, with a contrast check |
| VAT and approvals | Default VAT for new items; the refund and void approval limit |
| Security policy | Minimum password length, idle and maximum session time, lockout threshold, two-step sign-in for admins or for everyone |
| Features | Check-in at the door on or off |

## 8.4 Audit log (owner)

**Audit log** shows who did what and when, with filters and Excel export. Run **Verify integrity** weekly; it confirms that no entry has been changed or removed.

# 9. Good practice

- Never share accounts or write passwords on the desk.
- Close drawers and the day every day.
- Keep the backup USB drive plugged in overnight and take it off-site weekly as agreed with the owner.
- Receipts are not fiscal receipts until the fiscal integration is live; follow the gym's current fiscal procedure.
