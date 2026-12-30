# Google Drive for vehicle photos (Automobile)

Once set up, the business owner presses **Connect Google Drive** on the Vehicles page. Photos added after that are saved
in full quality in their Drive, in `CeylonryLabs Vehicle Photos/<registration>/`.

## One-time setup (Google Cloud console)

1. Create (or pick) a project and enable the **Google Drive API**.
2. **Google Auth Platform**: user type *External*, add the scope `https://www.googleapis.com/auth/drive.file`, then
   **publish the app** ("In production"). While it stays in *Testing*, Google ends the connection after 7 days.
3. **Clients > Create client > Web application**. Authorised redirect URIs, exactly, including the trailing slash
   where shown:
   - `https://automobile.ceylonrylabs.io/`
   - `https://ceylonrylabs.io/Automobile`
4. In Netlify > Environment variables add `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET`, then redeploy.

The owner's refresh token is stored encrypted with a key derived from the client secret: changing the secret means
connecting Drive again.
