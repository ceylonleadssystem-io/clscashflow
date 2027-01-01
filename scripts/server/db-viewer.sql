-- A database login that can only look, for DBeaver, pgAdmin and the like. How to use it: docs/setup/database-access.md
--   sudo -u postgres psql -v ON_ERROR_STOP=1 -d ceylonry < db-viewer.sql      (can be run again)
-- It has no password until somebody sets one, and so cannot sign in. It does not see: password hashes, sign-in tokens, staff PINs, the keys of
-- malls, shops and AI services, and backups. Those are left out here, not only hidden in the tool. A new table in "pos" is visible by itself.
begin;
do $$ begin create role viewer; exception when duplicate_object then null; end $$;
alter role viewer with login nosuperuser nocreatedb nocreaterole noreplication nobypassrls connection limit 5;
alter role viewer in database ceylonry set default_transaction_read_only = on;
alter role viewer in database ceylonry set statement_timeout = '60s'; -- a slow question must not hold up the tills
alter role viewer in database ceylonry set idle_in_transaction_session_timeout = '5min';
grant connect on database ceylonry to viewer;
revoke all on all tables in schema pos, accounts, admin, public from viewer;

grant usage on schema pos, accounts, admin to viewer;
grant select on all tables in schema pos to viewer;
alter default privileges for role functions in schema pos grant select on tables to viewer;
-- the staff list without the PIN ("extra" holds what has no column of its own)
revoke select on pos.users from viewer;
do $$ begin execute (select 'grant select (' || string_agg(quote_ident(column_name), ', ') || ') on pos.users to viewer' from information_schema.columns where table_schema = 'pos' and table_name = 'users' and column_name not in ('pin', 'extra', 'row_hash')); end $$;
grant select (id, email, name, active, created_at, last_sign_in_at) on accounts.users to viewer;
grant select (id, email, name, role, active, last_login_at) on admin.admins to viewer;
grant select on admin.audit_log, public.images to viewer;

-- every other document: the contents only of the kinds that hold no keys
create schema if not exists viewer;
create or replace view viewer.documents with (security_barrier) as
  select path, doc_id, owner_uid, email, created_at, updated_at,
    case when path in ('users', 'publicInvoices', 'publicMenus', 'subscriptionPayments', 'platformVisits') or path ~ '^users/[^/]+/(posInvoices|team)$' then data end as data
  from public.documents;
alter view viewer.documents owner to functions;
grant usage on schema viewer to functions, viewer;
grant select on viewer.documents to viewer;
commit;
