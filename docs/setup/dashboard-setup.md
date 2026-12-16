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
