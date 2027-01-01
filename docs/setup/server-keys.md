# The live keys our own server needs

What to collect before moving day, where to find it and what stops without it. Only names are written here. **Never put a value in this file, in the repository, in an e-mail or in a chat.**

The live keys reach real customers, payments and shops. Until moving day they stay in a file that nothing reads, so the test site cannot use them.

## 1. Collect the keys

Most values are in Netlify: **the project > Project configuration > Environment variables**. Open a name there to see its value.

- **The name is not in Netlify:** that feature is not in use, or uses its normal setting. Leave it out.
- **Netlify hides the value** (it was saved as a secret): use the "Where else" column. For `CEYLO_KEY_SECRET` and `GOOGLE_CLIENT_SECRET`, read the next part first.

### Copy these two exactly

They also lock data that is already stored. With a new value that data cannot be opened any more.

| Name | What it is for | If it is lost |
|---|---|---|
| `CEYLO_KEY_SECRET` | Locks the AI keys of the businesses and the Shopify connections | Every business enters its AI key again, and every Shopify shop is connected again |
| `GOOGLE_CLIENT_SECRET` | Google Drive for vehicle photos; also locks the saved connections | Every business that uses Drive connects it again |

`CEYLO_KEY_SECRET` exists nowhere else. If Netlify does not show it, do not make a new one yet: plan the re-connecting first.

### Payments, shops, AI and photos

| Name | What it is for | Where else to find it | Without it |
|---|---|---|---|
| `ONEPAY_APP_TOKEN` | Card payments for POS subscriptions, also the automatic ones | OnePay merchant portal > the **live** app | No card payments |
| `ONEPAY_HASH_SALT` | Proves that a payment message really comes from OnePay | The same place | No card payments; paid invoices are not marked as paid |
| `SHOPIFY_CLIENT_ID`, `SHOPIFY_CLIENT_SECRET` | The Shopify app all shops share | Shopify Dev Dashboard > the app > Settings > Credentials | Shops cannot be connected |
| `SHOPIFY_CUSTOM_APPS` | Shops with an app of their own, as one line of JSON | The same page of that shop's app ([how it is written](../integrations/shopify-setup-guide.md)) | Those shops stop working |
| `ANTHROPIC_API_KEY` | Ceylo's AI answers for businesses without a key of their own | console.anthropic.com > API keys. An old key is not shown again: make a new one | Those businesses get no AI answers |
| `GOOGLE_CLIENT_ID` | Google Drive for vehicle photos. **Not** the same as Google sign-in | Google Cloud console > Clients | Photos cannot be saved to Drive |

### Support, e-mail and CashFlow

| Name | What it is for | Where else to find it | Without it |
|---|---|---|---|
| `SUPPORT_TURN_URLS`, `SUPPORT_TURN_SECRET` | Live support when a direct connection is not possible | The settings of the relay server ([guide](../support-live-session.md)) | Live support works only with direct connections |
| `EMAILJS_PRIVATE_KEY` | E-mails sent through EmailJS. The older name `EMAILJS_ACCESS_TOKEN` also works | EmailJS > Account > API keys | Those e-mails may be refused |
| `EMAILJS_SERVICE_ID`, `EMAILJS_TEMPLATE_ID`, `EMAILJS_PUBLIC_KEY` | Only if they are in Netlify | EmailJS | The normal ones are used |
| `ADMIN_PASSWORD_SHA256` | The password of the CashFlow administrator page, stored as a code | Made from the password, see part 2 | The new password does not work |
| `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET` | CashFlow payments by Stripe. Only if they are still used | Stripe > Developers > API keys, and > Webhooks | Stripe payments are not marked as paid |

### Addresses with a normal value

Only needed if they are in Netlify.

| Name | Normal value |
|---|---|
| `SMTP_FROM` | The e-mail account that sends. Write only the address |
| `SMTP_REPLY_TO` | The same account |
| `SUPPORT_TO`, `STORY_SUBMISSION_TO`, `BUSINESS_OWNER_EMAIL` | `hello@ceylonrylabs.io` |
| `POS_SMTP_FROM`, `POS_INTERNAL_SMTP_FROM` | The senders of the POS welcome e-mails |
| `ADMIN_EMAIL` | The Ceylonry administrator account |
| `SHOPIFY_API_VERSION` | `2026-01` |
| `EXTRA_ALLOWED_ORIGINS` | Empty |

## 2. Put them on the server

Sign in to the server first. Everything below is typed **there**.

Make the file. Do this once: a second time empties it.

```
sudo install -m 600 /dev/null /etc/ceylonry/live-keys.env
```

Open it:

```
sudo nano /etc/ceylonry/live-keys.env
```

Write one key per line: the name, `=`, the value, without spaces around the `=`. If a value contains spaces, quotes, `#` or `\`, put single quotes around it:

```
PUBLIC_SITE_URL=https://ceylonrylabs.io
ONEPAY_APP_TOKEN=the value
SHOPIFY_CUSTOM_APPS='{"my-shop.myshopify.com": {"id": "the id", "secret": "the secret"}}'
```

Save with Ctrl+O and Enter, close with Ctrl+X.

For `ADMIN_PASSWORD_SHA256`, this asks for the password without showing it and prints the code to copy:

```
read -rsp 'Password: ' P; echo; printf %s "$P" | sha256sum | cut -d' ' -f1; unset P
```

Check what is in the file. This shows names and lengths, never a value:

```
sudo awk -F= '/^[A-Z]/{print $1, length($0)-length($1)-1}' /etc/ceylonry/live-keys.env
```

## 3. Already on the server

Nothing to collect: `DATABASE_URL`, `POS_ADMIN_TOKEN_SECRET`, `GOOGLE_SIGNIN_CLIENT_ID`, `GOOGLE_SIGNIN_CLIENT_SECRET`, `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASS`.

`POS_ADMIN_TOKEN_SECRET` may differ from the one in Netlify: administrators only have to sign in once more.

## 4. Do not copy

- **Every name that starts with `APPWRITE_`.** Our server has its own database. The key for copying the data has a file of its own ([moving the data](../migration/moving-the-data.md)).
- **`URL`, `DEPLOY_URL`, `DEPLOY_PRIME_URL`, `CONTEXT`, `NETLIFY_DEV`.** They belong to Netlify.
- **`SCHEDULED_JOBS`.** Switched on last, after the jobs on Netlify are off. With both on, a card could be charged twice.

These come over with the customer data, not as keys: the AI keys of the businesses, the Shopify connections, the Drive connections and the access to the malls.

## 5. Moving day

After the final copy of the data, add the keys to the file the website reads, then restart:

```
sudo sh -c 'echo >> /etc/ceylonry/functions.env; cat /etc/ceylonry/live-keys.env >> /etc/ceylonry/functions.env'
```

```
sudo systemctl restart ceylonry-functions
```

If a name is in the file twice, the last one counts, so the final `PUBLIC_SITE_URL` replaces the test address.

The addresses saved at OnePay, Shopify, Google and Stripe stay correct as long as the website keeps its address. Compare them once:

| Where | Address |
|---|---|
| OnePay, callback URL | `https://ceylonrylabs.io/.netlify/functions/onepay-webhook` |
| Shopify, App URL | `https://ceylonrylabs.io/shopify/launch` |
| Shopify, redirection URL | `https://ceylonrylabs.io/.netlify/functions/shopify-oauth` |
| Google Drive, redirect URIs | `https://automobile.ceylonrylabs.io/` and `https://ceylonrylabs.io/Automobile` |
| Google sign-in | See [its guide](google-sign-in.md) |
| Stripe, webhook | `https://ceylonrylabs.io/.netlify/functions/stripe-webhook` |

The addresses keep `/.netlify/functions/` on our own server. Nothing of Netlify is used there.

Then test one of each: a card payment, a Shopify order, an AI answer, a photo saved to Drive and an e-mail.

When everything works, remove the extra file:

```
sudo rm /etc/ceylonry/live-keys.env
```
