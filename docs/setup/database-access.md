# Looking at the database

The database (PostgreSQL, name `ceylonry`) runs on our own server and is **not reachable from the internet**. A tool on your computer reaches it through the same secure login (SSH) you use for the server. Keep it that way: do not open port 5432.

For this there is a login that can only look: **`viewer`**. It cannot change or delete anything, and a question that takes longer than 60 seconds is stopped.

## Once: give the login a password

It has no password until you set one, and cannot be used until then. Use a long one from your password manager. Never put it in this file, in the repository or in a chat.

1. Connect to the server:

       ssh -i ~/.ssh/ceylonry_vps ceylonry@srv1.ceylonrylabs.io

2. On the server, type this, then the new password twice (nothing shows while you type):

       sudo -u postgres psql -c '\password viewer'

## Connect with a tool

Works with any tool that can connect "over SSH" or "through an SSH tunnel": DBeaver (free), pgAdmin, TablePlus, Postico, Beekeeper Studio, DataGrip.

| Setting | Value |
|---|---|
| Type | PostgreSQL |
| Host | `127.0.0.1` |
| Port | `5432` |
| Database | `ceylonry` |
| User | `viewer` |
| Password | the one you set |
| **SSH tunnel** | **on** |
| SSH host | `srv1.ceylonrylabs.io` |
| SSH port | `22` |
| SSH user | `ceylonry` |
| SSH sign-in | key file `~/.ssh/ceylonry_vps`, no passphrase |

`127.0.0.1` is right: it is the server's own address, seen from inside the tunnel.

DBeaver: **New Connection > PostgreSQL**, fill in the first tab, then the **SSH** tab (*Use SSH Tunnel*, method *Public Key*), **Test Connection**. To see all tables, open **ceylonry > Schemas**.

A tool without SSH settings: run this on your computer, leave it open, and connect to host `127.0.0.1`, port `15432`:

    ssh -i ~/.ssh/ceylonry_vps -N -L 15432:127.0.0.1:5432 ceylonry@srv1.ceylonrylabs.io

### Websites that connect to databases

Do not use the key file `ceylonry_vps` with a website: it opens the **whole server**, not only the database. The website's company would also be able to read all customer data. If you ever need one, first make a separate SSH key for it that can reach only the database.

## What is where

| Schema | What it holds |
|---|---|
| `pos` | The businesses' data, one table per list: `sales`, `sale_lines`, `products`, `customers`, ... `account_id` is the business |
| `accounts` | `users`: who can sign in |
| `admin` | `audit_log`: what administrators did. `admins`: who they are |
| `viewer` | `documents`: everything that is not a list, such as profiles and invoices |
| `public` | `images`: the list of uploaded pictures |

**Hidden on purpose:** password hashes, sign-in tokens, staff PINs, backups, and the keys of malls, shops and AI services. In `viewer.documents` the `data` of such documents is empty. In `pos.users`, `accounts.users` and `admin.admins` some columns are refused, so `select *` answers "permission denied": name the columns, for example

    select account_id, name, role, active from pos.users;

Some tools show this error when they open those three tables. That is expected.

It is real customer data once customers have moved: do not export it to places where others can read it.

## Later

* **Change the password:** the same command as above.
* **Switch the login off:** `sudo -u postgres psql -c 'alter role viewer nologin'`. On again: `... login`.
* **New server, or a restored database:** copy `scripts/server/db-viewer.sql` to it, run the command in its second line, then set the password again. It can be run any number of times.
* **Changing data:** not with this login. Use the admin portal.
