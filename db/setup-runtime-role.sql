-- Run with psql as the database owner after schema.sql, never as the app role.
-- Example: psql "$DATABASE_ADMIN_URL" -f db/setup-runtime-role.sql
-- Provision a login/password separately, then grant portal_runtime to that login.
-- The application login must not own the database/schema/tables, be a superuser,
-- or inherit any other role with broader privileges.
\set ON_ERROR_STOP on
begin;
do $$
begin
  if not exists (select 1 from pg_roles where rolname = 'portal_runtime') then
    create role portal_runtime nologin nosuperuser nocreatedb nocreaterole noreplication;
  end if;
end;
$$;
grant usage on schema public to portal_runtime;
revoke create on schema public from public, portal_runtime;
grant select, insert, update on employees, requests, request_history, dictionary_items, portal_users, notification_jobs, ad_jobs to portal_runtime;
grant usage, select on sequence request_history_id_seq to portal_runtime;
revoke all on audit_logs from portal_runtime;
grant select, insert on audit_logs to portal_runtime;
grant usage, select on sequence audit_logs_id_seq to portal_runtime;
commit;
