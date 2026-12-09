# Restaurant (OGF) and the OGF sales push

A business of type **Restaurant (OGF)** is a restaurant (tables, kitchen tickets, modifiers, split bills, service charge, reports) that also sends its sales to
One Galle Face's POS interface (POS-02, "Transaction With Item", spec v2.4 / v2.5 and the New OGF Tenant Briefing v1.8).

## Where it lives
- **Address:** `ogf.ceylonrylabs.io` (the same POS app and business login). Signing in on any other address moves an OGF business here, and an OGF business is
  moved off any other address, without a second sign-in (`pos-react/src/domain/posRoute.js`).
- **Business type:** set in the admin portal (Account management > account > Business type, or when creating an account). Businesses cannot choose it.
- **Settings page:** Settings > System Options > **Sales push (OGF only)**. Only an OGF business sees it.
- **Code:** `netlify/lib/ogf-sales.js` (sale to receipt record), `netlify/lib/ogf-push.js` (sending, state, rejections), `netlify/functions/ogf-push.js` (what the
  settings page calls), `netlify/functions/ogf-push-scheduled.js` (every 15 minutes; a business is sent when its interval, default 60 minutes, is due).

## Setting a business up
1. Admin portal: create the account (or change an existing account) with the type **Restaurant (OGF)**.
2. The business signs in at `https://ogf.ceylonrylabs.io`.
3. Settings > System Options > Sales push: property code, test server address, then **Add register** for each register OGF set up (POS interface code, client ID,
   client secret, and the location or device it belongs to). The secret is stored on the server only and is never shown again.
4. **Test connection**, then make a test sale, wait for it to sync, and **Preview what is sent** to check the record, then **Send now**.
5. Switch **Send sales to One Galle Face** on. Set **First day to send** to the opening date.
6. After OGF's UAT, switch the server to **Live**. At go-live OGF runs one full test on the live system; every test transaction must then be **voided** in the POS,
   and the push sends the matching Void records.

## What is sent
One record per completed sale, with its items. Our prices are before tax, so: **TotalSalesAmtB4Tax** = items - discount + service charge, **TotalSalesAmtAfterTax**
= the total paid, **SalesTaxRate** = the effective rate (tax / amount before tax), **ServiceChargeAmt**, **PaymentAmt** = the total, **PaymentMethod** (split payments
comma separated, in OGF's names), dates and times in Sri Lanka time. A **void** and each **refund** is its own record with the same receipt number, positive
amounts, and is sent in a later batch than the receipt. Held orders, cancelled orders and anything dated in the future are not sent. Each batch has its own
batch number; failed rows are retried, rows the mall keeps refusing are held for a person (Status > Send them again), and an outage never counts against a receipt.

## Things the documents leave open (to confirm with OGF)
The page offers a setting for each, with the default that follows the written spec.
1. **ItemAmt:** the spec's example adds up to the amount *before* tax; the sample file's items add up to the amount *after* tax. (Item amounts: before / after tax.)
2. **Discount field name:** the spec says `ItemDiscoumtAmt`, the sample file `ItemDiscountAmt`. By default both are sent.
3. **NoOfItems:** total quantity or number of lines (the sample file shows 4 with 2 item rows).
4. **SalesTaxRate:** one rate per receipt; several taxes, or tax not charged on the service charge, give an effective rate that is not a round number.
5. **Return and Exchange:** a partial refund is sent as Refund (or Return). Exchange is not supported.
6. **Field lengths:** PaymentMethod (16) and POSInterfaceCode (16) are shorter than OGF's own examples ("CASH, CREDIT CARD", "CCB1-PS-23-00000039"); nothing is cut.
7. **Void record:** sent with the same receipt number as the sale, as in the briefing's sample data.
8. **Rejected rows:** `DefectiveRowNos` is read as 1-based row numbers. If a partial answer does not say which rows failed, the batch is held rather than risk a receipt counted twice.
9. **Server addresses, property code, logins, a test server, lease dates, fixed IP address needed?** None of these are in the documents.
10. **Reward app:** not built; the Reward API specification has not been received.

## OGF's Postman guide (what it adds)
`docs/ogf-postman/` has a Postman collection for OGF's UAT test (login, sales, void, refund, return, exchange, and four negative tests) and how to run it.
- The old guide's UAT server is `https://uat2-pos.imonitor.center` (screenshots `uat-pos...`; OGF has since given a newer one, below): login `POST /connect/token`, import
  `POST /api/possale/importpossaleswithitems`, OAuth 2.0 client credentials with the credentials in the body, then a Bearer token. The POS already does exactly this
  and its default paths are these. The client ID and secret come from OGF's information sheet.
- Their working example body uses `"SalesType": "SALES"` (capitals) and both spellings of the discount field in one body, so the server probably accepts both. The POS
  sends both spellings and `Sales`.
- The token in the guide lasts 3000 seconds (the spec says 3600); the POS asks for a new token for every batch.

## UAT address and BREWLAB's details (from OGF)
- **UAT:** `https://d3dsrywsljg161.cloudfront.net` (login `/connect/token`, import `/api/possale/importpossaleswithitems`). Use this for testing. The production
  server is `https://mims.imonitor.center`: the settings page refuses it while the server is set to Test. The same client ID and secret work on both, so the secret is as
  sensitive as a production one: it is only typed into the register's Client secret box (kept on the server), never into files or messages.
- BREWLAB: mall code CCB1, unit L3-K03A/K03B, lease 15/08/2026 to 14/08/2027 (set **First day to send** and **Last day to send** to these), submission every
  15 minutes (set **Send every** to 15 minutes).
- Checked against the real UAT server with a dummy login: the paths exist, the import answers 401 without a valid token, and a **wrong login to the token endpoint
  is answered with HTTP 200 and null token fields** (not an error status). The sender treats that as "login refused".

## What the real UAT server answered (BREWLAB, 9 Dec 2026)
- Requests 2 to 9, the void (5b), refund (6b), return and exchange were all imported with `Sales`, `Void`, `Refund`, `Return`, `Exchange` as the type. No errors.
- The reply is camelCase (`returnStatus`, `recordsImported`, `errorDetails`, `defectiveRowNos: 0`), not the spec's PascalCase. The sender reads both.
- **A bad date or property code refuses the whole batch** with `returnStatus: Failed`, zero records, and `Invalid ReceiptDate on Item Index 0.` (zero based). The sender now fails only that named receipt and sends the others in the next batch.
- **Not enforced by OGF:** a duplicate receipt in one batch (N1) and a negative amount (N4) were both accepted. The sender never produces either, so nothing changes, but do not rely on OGF to catch them.
- Test sales are now in UAT and must be voided before go-live.

## Limits
- The push runs on Netlify from the synced cloud copy, so a sale is sent after it has synced (a few seconds online, later after an offline period).
- It only calls public `https` server names, never an address on a private network.
- Not yet tried against OGF's real test server.
