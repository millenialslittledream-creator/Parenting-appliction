-- Least-privilege login for the Python API. It can only see the `parenting` schema.
-- It has no password until the owner sets one:  alter role parenting_app with password '...';
do $$
begin
  if not exists (select 1 from pg_roles where rolname = 'parenting_app') then
    create role parenting_app login;
  end if;
end $$;

revoke all on schema parenting from public;
grant usage on schema parenting to parenting_app;
grant select, insert, update, delete on all tables in schema parenting to parenting_app;
grant usage, select on all sequences in schema parenting to parenting_app;
alter default privileges in schema parenting grant select, insert, update, delete on tables to parenting_app;
alter default privileges in schema parenting grant usage, select on sequences to parenting_app;
alter role parenting_app set search_path = parenting;
