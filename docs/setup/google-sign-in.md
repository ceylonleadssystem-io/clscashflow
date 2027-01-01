# Continue with Google on our own server

Without the two settings below there is no Google button. Netlify and Appwrite are not affected by them.

1. Open https://console.cloud.google.com and choose (or make) the project for Ceylonry Labs.
2. **Google Auth Platform > Branding**: app name, support e-mail, and `ceylonrylabs.io` as authorised domain.
3. **Audience**: External, then **Publish app**. While it is "Testing", only listed test users can sign in. Only name and e-mail address are asked for, which needs no review of the permissions by Google.
4. **Clients > Create client > Web application**. Under **Authorised redirect URIs** add, exactly:
   * `https://staging.ceylonrylabs.io/.netlify/functions/account`
   * `https://ceylonrylabs.io/.netlify/functions/account`

   Add one more for every other address that shows the CashFlow sign-in page. "Authorised JavaScript origins" stays empty.
5. On the server, put the client ID and the client secret in `/etc/ceylonry/functions.env` (never in the repository or a chat):

       sudo nano /etc/ceylonry/functions.env
       GOOGLE_SIGNIN_CLIENT_ID=...
       GOOGLE_SIGNIN_CLIENT_SECRET=...

   These are not `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET`, which belong to the Google Drive connection.
6. `sudo systemctl restart ceylonry-functions`. The button shows on the sign-in page and on team invitations.

## Who gets in

* A Google account that was used before opens the same account again, also when its e-mail address has changed.
* An unknown address gets a new account, as with signing up.
* An address that already has an account **with a password** is refused: sign-up does not check addresses, so the password may be somebody else's. Customers who used both on Appwrite must be moved with their Google identity (`accounts.google`: `subject` is the identity's `providerUid`), then both keep working.
* The administrator's address is refused.
