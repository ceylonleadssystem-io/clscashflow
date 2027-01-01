# Moving the data from Appwrite to our server

`scripts/server/import-from-appwrite.cjs` copies accounts (passwords and Google links included), documents, pictures, administrators and their audit log. It only reads from Appwrite and changes nothing there. Not copied: who is signed in (everybody signs in once more) and the readable copy `pos_readable` (our tables are readable themselves).

All commands are typed **on the server**.

## 1. A key that can only read

Appwrite console > project > **Overview > API keys > Create API key**. Let it expire after a few days. Tick only these scopes: `users.read`, `databases.read`, `collections.read`, `documents.read`, `buckets.read`, `files.read` (newer consoles call the middle two `tables.read` and `rows.read`: tick those too).

Put it in a file of its own, never in `functions.env` and never in the repository or a chat:

```
sudo install -m 600 /dev/null /etc/ceylonry/import.env
sudo nano /etc/ceylonry/import.env
```

```
APPWRITE_API_KEY=the key
DATABASE_URL=socket://functions@/var/run/postgresql?db=ceylonry_trial
```

The second line sends the copy to a separate trial database, not to the one the website uses.

## 2. Look first

Writes nothing. It reads everything and says how much there is and what cannot be read.

```
sudo systemd-run --pty --wait --collect -p User=functions -p StateDirectory=ceylonry-trial -p EnvironmentFile=/etc/ceylonry/functions.env -p EnvironmentFile=/etc/ceylonry/import.env /usr/bin/node /srv/ceylonry/current/server/scripts/server/import-from-appwrite.cjs
```

## 3. Trial

```
sudo -u postgres createdb -O functions ceylonry_trial
```

Then the command of step 2 with ` --apply` at the end. It ends with a report and "No problems.", or names every problem. Run it a second time: it copies only what changed, and its time says how long the moving day will take.

Remove the trial when it is no longer needed. This deletes the copied customer data for good; Appwrite still has the original:

```
sudo -u postgres dropdb ceylonry_trial
sudo rm -r /var/lib/ceylonry-trial
```

## 4. Moving day

1. Use a **new, empty** database that nobody has worked in. What was changed here after it was copied is left alone and reported, so a test database gives a mixture.
2. In `functions.env`, `PUBLIC_SITE_URL` must be the final address: links to pictures are made with it. Start the import with `StateDirectory=ceylonry`, where the website looks for the pictures.
3. Copy once while the old site still works. Then close the old site (see "Closing the old site") and run the same command again: the short run.
4. Go on only when it says "No problems." or every problem is understood.
5. Add the live keys (payments, Shopify, AI): [the keys our server needs](../setup/server-keys.md), part 5.
6. Point the addresses to this server, then switch them on here (how: first lines of `scripts/server/live.caddy`).
7. Set `SCHEDULED_JOBS=on` last (see the plan, phase 10). From then on the import refuses to run, because it would bring back old data.
8. Delete the key in the Appwrite console, and `sudo rm /etc/ceylonry/import.env`.

## Closing the old site

Closed means: nothing can be changed any more, neither by people nor by the timed jobs, and no card is charged. Reading and signing in still work. Every POS device keeps selling and keeps its sales; they are sent once the address leads to the new server. Devices of one business do not see each other's new orders meanwhile, also not a kitchen screen that gets its orders online, so choose an hour when the shops are closed.

1. Appwrite console > **Auth > Security > Users limit**: set it to 1. New accounts are made by the browser directly at Appwrite, so the switch below cannot stop them.
2. Netlify > **Project configuration > Environment variables**: add `SITE_CLOSED` with the value `on`.
3. Netlify > **Deploys > Trigger deploy**. The switch works from the moment this deploy is published, not before.
4. Open `https://ceylonrylabs.io/.netlify/functions/health`. Go on when it shows `"closed":true`, and wait one more minute for what was still running.

Leave it closed after the move: a device that still finds the old address must not save there. Somebody who chooses a new password during these minutes has to do it again.

Going back to the old site (only before the new one is opened to customers): remove `SITE_CLOSED`, trigger a deploy, and set the users limit back. Never set `SITE_CLOSED` on our own server.

## What the messages mean

| Message | Meaning |
|---|---|
| This database already holds data | It is not empty. Use a new database. |
| shows no accounts or no documents | Wrong key or project, or a scope is missing. |
| has a password in another form | This person must use "Forgot password" once. |
| not found when it was read | Deleted in that moment, or a piece of a large document is missing. Run it again to find out. |
| changed on our server after it was copied | Somebody worked in this database. Nothing was overwritten. |
| the sales do not add up | Stop and look into this business before going on. |
