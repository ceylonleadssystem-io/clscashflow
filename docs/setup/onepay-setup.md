# OnePay card payments (subscription billing)

Customers pay the POS plan by card on OnePay's hosted page; OnePay renews the card every period and tells our server, which keeps the
account's billing fields (`posPaid`, `posNextPaymentDue`, ...) up to date, so the paywall and the admin portal work as with bank transfers.

## One-time setup
1. In the OnePay merchant portal create an app (a test app first). Note its **app token** and **hash salt**; set its **callback URL** to
   `https://<site>/.netlify/functions/onepay-webhook`.
2. Netlify environment variables: `ONEPAY_APP_TOKEN`, `ONEPAY_HASH_SALT`. Without them the Billing panel hides the card buttons.
3. Create the plans (prices come from `pos-react/src/config/plans.js`; Enterprise is quoted, not sold by card):
   `ONEPAY_APP_TOKEN=... node scripts/setup-onepay-plans.mjs`
   It creates `pos_<tier>_monthly` and `pos_<tier>_yearly`. A price cannot be edited in OnePay: to change a price, set the old one inactive
   in OnePay and create the new one under the same lookup key (existing subscribers keep their old price).
4. Test with a test app: Settings > Billing > Pay by card, use a test card, then check the account in the admin portal (Live, next payment
   date). OnePay's test clocks (`/v4/test_helpers/test_clocks`) advance a renewal or a decline without waiting.
5. Go live: repeat 1-3 with the live app's token, hash salt and an https callback URL.

## How it behaves
- The price follows the plan the administrator set on the business (never chosen by the browser). Monthly or yearly is the customer's choice.
- Access is granted by the `invoice.paid` event (next due = the invoice's period end), not by the customer coming back from OnePay.
- A declined renewal sets the status to `past_due`; access continues to the due date plus the usual one-day grace. The customer taps
  "Change card or plan" to pay again; the new subscription replaces the old one, which is cancelled.
- "Stop card renewals" cancels at the end of the period; when it ends the account returns to unpaid.
- Each paid invoice is also stored in `subscriptionPayments` (source `onepay`), so the admin revenue figures include card payments.
