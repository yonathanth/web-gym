# Web Gym staff guide

Open the gym system at the address on the front-desk PC's favorites (for example `https://192.168.1.10`). Sign in with your own account. Never share it or use someone else's: everything you do is recorded under your name.

What you see depends on your role. If a page says "You don't have access to this page", ask the owner or manager.

## Signing in

- **First time:** sign in with the temporary password you were given, then choose your own (12+ characters, mixing at least three of lowercase, uppercase, numbers and symbols, and not containing your name).
- **Two-step sign-in:** if the owner has turned it on for your role (or you choose to use it), scan the QR code with an authenticator app on your phone (Google Authenticator, Microsoft Authenticator or Authy) and enter the 6-digit code. Write the recovery codes on paper and keep them safe; each works once if you lose your phone.
- **Locked out after wrong passwords:** wait the time shown, or ask an admin to unlock you.
- **Leaving the desk:** sign out from the menu at the top right. The system also signs you out after 30 minutes without activity.

## Front desk

### Start of shift

1. Open **Point of sale**.
2. Click **Open drawer** and enter the cash in the drawer (the float).

### Selling

1. Search or scan products, click day passes, or pick a pending membership. A sale can mix all three.
2. Add the member if there is one (optional for retail and passes).
3. Click **Charge**, choose how they paid, then **Complete sale**.
   - Pick the method: cash, telebirr, CBE Birr, bank or card. If they pay part one way and part another, use **Split payment**. The amounts must add up to the total exactly; a sale can't be recorded part-paid unless it is sold on credit (see below).
   - For non-cash payments you can type the transaction number from their phone or slip. It's optional, but it makes it easy to match the payment against the statement later.
4. Print or open the receipt if they want one. Day pass codes are on the receipt.

Discounts need permission and a reason. Promotions apply by themselves; if the customer has a coupon, type the code in the cart and click **Apply**. One promotion or coupon applies per sale.

### Linking the invoice

Every sale is linked to its official invoice: a page of the paper invoice book, or a SantimPay invoice.

**Paper invoice:** on the "Sale complete" screen choose **Paper invoice**, type the page number (FS No.) and click **Link invoice**. A page that is already used is refused. If one page was written for several people, turn on **This page covers more than one sale**.

**SantimPay:** this system and SantimPay don't talk to each other, so the sale is made in both.

1. Finish the sale here, then make the same sale in SantimPay.
2. On the "Sale complete" screen choose **SantimPay** and type the **Doc.No** from the SantimPay receipt. If you have a barcode scanner, also scan the receipt's QR code; it adds a link to the official invoice.
3. Click **Link invoice**. The system refuses an invoice that is already used, and a different total when you paste the receipt text.

In a hurry? Click **New sale** and link it later from **Sales**. Refunds, voids and extra charges need their own document, linked the same way on the sale's page. Managers see everything still missing under **Finance, Invoices**, and only they can correct a wrong link.

### Selling to a company

1. In the cart, choose **Company** and pick it by name or TIN. A manager adds new companies under **Companies**.
2. If the company keeps back withholding tax, turn on **Company withholds tax** when charging and check the rate. The payments must then add up to the rest.
3. To be paid later, choose **Pay later** and the due date (needs permission, and a member or company on the sale). Memberships in the sale start right away.

When the money arrives, open the sale and click **Take payment**. Part payments are fine. **Finance, Owed to us** lists everyone who still owes.

### Charging more afterwards

If an item was priced too low, open the sale and click **Charge more**. This makes a debit note; the original sale never changes.

The **Sales** page shows your own sales from today, so you can reprint a receipt. Managers and accountants see every sale.

### Memberships

1. **Members:** add the person (name and phone at least). The membership window opens by itself.
2. On the member's page, add a membership on a plan (and the other people for a group plan). It waits as "Waiting for payment".
3. Sell it at the **Point of sale**. It becomes active when paid. If paid after the planned start date, it starts today. A membership sold on credit becomes active at once.

### Check-in

Only if the owner has turned it on in **Settings, Features**. Open **Check-in** and scan the member's card or day pass code, or search by name or number. The screen says whether they may enter and why not (expired, frozen, wrong area, pass used up).

### Refunds and voids

1. Open the sale in **Sales**.
2. Use **Refund** for some or all items, or **Void** to cancel a sale made today.
3. Give a reason.

Above the approval limit, a manager types their own email and password on your screen to approve. If the customer still owes money on the sale, the refund first reduces what they owe. A sale with later payments, extra charges or withheld tax can't be voided; refund it instead. Refunded products can go back into stock; refunded memberships and unused passes are cancelled.

### End of shift

1. In **Point of sale**, click **Close drawer**.
2. Count every note and coin and enter the total.
3. The system shows whether the drawer is balanced, over or short. You may not see the expected amount before you count; that's deliberate.
4. Click **Z report** to print the totals for the shift.

## Managers

- **Finance, Cash drawers:** see every drawer; put cash in or take it out (bank deposits, change), and force-close a drawer someone forgot, with a reason. Print an **X report** while a drawer is open or a **Z report** once it is closed.
- **Promotions:** set discounts by percentage or amount, with dates, a minimum spend, an optional coupon code and a limit on uses.
- **Finance, Expenses:** record expenses. Mistakes are fixed with a reversal, not by editing.
- **Finance, Days:** at the end of the day, after every drawer is closed, open the day and click **Close day**. A closed day is locked for good: nothing more can be sold, refunded or spent on it, so check the figures first.
- **Inventory:** receive stock from suppliers, adjust for damage or loss (with a reason), and run stock counts.

## Owner and accountant

- **Dashboard:** today's sales, the month so far, members, low stock and warnings. A red "Backups need attention" box means the backup drive needs checking; see the deployment guide.
- **Analytics:** pick a date range. Reports cover:
  - sales trends;
  - categories, payment methods and staff;
  - daily sales;
  - VAT by rate;
  - product margins;
  - memberships (new, renewals, churn, expiring soon, with phone numbers to call);
  - check-in busy times.

  **Excel** downloads the report; **Print / PDF** prints it or saves it as a PDF.
- **Past members:** **Members, Import** reads the old Excel or CSV list. Match the columns and plans, say how the dates are written (Ethiopian dates work too), check the result, then import. People get their real registration dates, and their payments appear on their page and under **Finance, Past payments**, with or without an invoice number. Past payments count as income on the day they were paid in the dashboard, **Analytics** and the daily report, always shown separately from sales. They are not part of VAT, cash drawers, day closing or staff and product figures. Don't import a payment that was also rung up in this system, or it counts twice. If the dates turn out wrong, remove the import and do it again; that works until one of its members has a new sale, membership or visit.
- **Users and roles:** create one account per person, choose their role, and disable accounts the day someone leaves. Managers can create and edit Front desk and Accountant accounts and reset their passwords; only the owner can disable accounts or manage managers.
- **Settings:** business details and TIN for receipts, theme color, default VAT for new items, the refund approval limit, the security policy, and which features are on (check-in at the door is off until you need it).
- **Audit log:** who did what and when. Run **Verify integrity** weekly; it confirms nobody has altered the log.

## Good habits

- Close drawers and the day every day.
- Never write passwords on the desk or share accounts.
- Keep the USB backup drive plugged in overnight, and take it off-site once a week as agreed with the owner.
- Receipts from this system are not tax receipts. The customer's tax receipt is the one SantimPay prints.
- If the gym later connects to a fiscal provider directly, **Finance, Invoices** shows every invoice, payment receipt, credit note, debit note, withholding receipt and cancellation. Selling never waits for the internet; waiting receipts are sent when it returns. **Refused** means the provider said no: fix the cause, then **Send again**. **Check needed** means the reply was lost: look the sale up in the provider's system first, then either **Enter IRN** or **Send again**.
