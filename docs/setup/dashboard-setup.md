# Business dashboard (dashboard.ceylonrylabs.io)

The POS app in dashboard mode (any host starting with `dashboard.`): business email and password only, no staff PIN (the owner user is signed in
automatically). Sections: Reports, Menu Admin, Billing & Payments, Manage Account, Market and Help Center (the last two say "coming soon").

## One-time setup
1. Netlify: add `dashboard.ceylonrylabs.io` as a domain alias of the site; DNS: a CNAME for `dashboard` to the Netlify site (same as `pos`).
2. Appwrite: add `dashboard.ceylonrylabs.io` as a Web platform in the project, otherwise sign-in fails with "Failed to fetch".
3. Card payment of invoices uses the OnePay app from `onepay-setup.md` (`ONEPAY_APP_TOKEN`, `ONEPAY_HASH_SALT`). OnePay must also enable
   "authorizations" (one-off card payments) for the app; until then Pay by card answers with an error and bank transfer is the way to pay.

## How invoice payment works
Pay by card creates a OnePay authorization for the invoice amount (the amount comes from the stored invoice). When OnePay reports the card
held, `onepay-webhook` collects it; when it reports it collected, the invoice becomes Paid and the account's next payment date moves on one period.

## Billing rules (netlify/lib/billing-cycle.js)
- **Monthly accounts** are billed on the 10th. The first bill covers the days from the start date (the end of the trial, or the date paid through) to the next
  10th: package x days / 30, rounded to the nearest whole number (24 Dec to 10 Jan = 17 days: LKR 5,500 x 17 / 30 = 3,117). Starting on the 10th is a full month.
- **Yearly accounts** are billed on their start date every year.
- An invoice is created **5 days before it is due** (daily run `billing-scheduled` about 7:30 Sri Lanka time, and whenever the customer opens Billing & Payments).
  Warnings show in the POS banner from then. **5 days after the due date** the POS deactivates until the invoice is paid.
- Paying (card, or an administrator marking it paid or confirming a bank transfer) moves the paid-through date to the end of the invoice's period.
- Accounts on active card auto-renew are not invoiced (OnePay bills them). Test and disabled accounts are never invoiced.
- Prices follow the business's plan, a fixed-amount exception, the extras line and the invoice tax set in the admin portal. Enterprise is quoted, not auto-billed.
- **Admin portal** (account > Invoices): the same invoices; create custom bills, mark paid, void, **Give relief** (more days before the lock) or **Waive**
  an unpaid invoice (its period is treated as paid). Access tab: disable or re-enable the POS at any time.
- **Phone number for card payments:** OnePay requires one for one-off card payments. It is asked once on the first invoice payment, saved on the account (`posBillingPhone`) and used every time after.
- **Auto pay** (Billing & Payments > Auto pay): the customer saves a card on OnePay's page once (setup checkout). The daily run then charges every due invoice to it (`POST /v4/payments`,
  on the 10th, or the start date for a first part-month bill). `payment.succeeded` marks the invoice paid, `payment.failed` lets the next daily run try again. Needs the OnePay app to
  receive `payment.succeeded` and `payment.failed` webhooks. Not yet tested against a real OnePay account.
- **Testing switch:** invoice billing (the rules above, the POS warnings and lock, auto pay) is off for every account. An administrator switches it on per account in the admin portal under
  account > Invoices > "Automatic invoice billing (testing)" (`posInvoiceBilling`). Off, the account is billed as before and the Auto pay section is hidden.
