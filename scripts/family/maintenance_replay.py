"""SQL recipes for the pinned schema-186 security cutover rehearsal.

This module has no connection or execution capability. Its caller must validate
the physical offline recovery target before every command. A hosted runner and
HTTP/Storage drain qualification are separate release prerequisites.
"""
import re

from recovery_migration import literal, replay_transaction


HOOK = 'family_security_cutover.write_guard'
SESSION_HOOK = 'public.check_family_api_session'
FILES = {
    '20261127043658_family_security_session_and_profile_boundary.sql':
        'f77790bf739ccd979ecc712d2eb7dce3623875d28b890c24baaa4fabcc5b6ab1',
    '20261127053613_family_private_api_assurance.sql':
        'e32c47523811b565a270deb61ad50dbdb236b09b4b522e8f8879dc0763c56fa0',
    '20261127062547_family_invitation_request_boundary.sql':
        '2a77834224be67474008a7b26fbc237aeb7c56d722d51e566792030391f74ba8',
    '20261127064913_family_trip_file_read_boundary.sql':
        '0bbdd056ee4a79126e4109d1b841fc16f88005c2fb49e06ca34a43cc94c81d15',
    '20261127071209_family_registered_image_boundary.sql':
        '7b7eaefd7b33bd6d0bd8f86c4d0914098db7a233189a9bd0671b07779be23058',
}
ROLE_GUARD = """do $operator$
begin
  if current_user <> 'postgres' or session_user <> 'postgres'
     or current_setting('is_superuser') <> 'off' then
    raise exception 'Direct managed migration login required' using errcode='42501';
  end if;
end $operator$;
"""
SET_HOOK = """do $hook$ begin
  execute format('alter role authenticator in database %I set pgrst.db_pre_request = %L',
    current_database(), 'family_security_cutover.write_guard');
end $hook$;
"""
RESET_HOOK = """do $hook$ begin
  execute format('alter role authenticator in database %I reset pgrst.db_pre_request', current_database());
end $hook$;
"""


def token(value):
    if not isinstance(value, str) or not re.fullmatch('[0-9a-f]{32}', value):
        raise ValueError('Expected a private 128-bit window nonce')
    return literal(value)


def window_assertion(nonce, count):
    """Refuse missing, foreign, modified or partially restored window controls."""
    marker = token(nonce)
    if type(count) is not int or count not in range(186, 192):
        raise ValueError('Unsupported cutover ledger count')
    return f"""do $window$
begin
  if (select count(*) from family_security_cutover.window_state where nonce={marker}) <> 1
     or (select count(*) from family_security_cutover.window_state) <> 1
     or (select encode(sha256(convert_to(pg_get_functiondef('{HOOK}()'::regprocedure),'UTF8')),'hex'))
       is distinct from (select guard_sha256 from family_security_cutover.window_state)
     or (select count(*) from supabase_migrations.schema_migrations) <> {count}
     or not exists (select 1 from pg_db_role_setting s cross join lateral unnest(s.setconfig) v
       where s.setrole='authenticator'::regrole
         and s.setdatabase=(select oid from pg_database where datname=current_database())
         and v='pgrst.db_pre_request={HOOK}')
     or exists (select 1 from cron.job where active)
     or has_function_privilege('service_role','public.expire_family_export_jobs()','EXECUTE')
     or has_function_privilege('service_role','public.claim_family_export_jobs(integer,text)','EXECUTE')
     or (select count(*) from pg_policy where polrelid='storage.objects'::regclass
       and polname in ('family_security_cutover_insert','family_security_cutover_update','family_security_cutover_delete')
       and not polpermissive and cardinality(polroles)=2
       and polroles @> array['anon'::regrole::oid,'authenticated'::regrole::oid]
       and case polname
         when 'family_security_cutover_insert' then polcmd='a' and polqual is null and pg_get_expr(polwithcheck,polrelid)='false'
         when 'family_security_cutover_update' then polcmd='w' and pg_get_expr(polqual,polrelid)='false' and pg_get_expr(polwithcheck,polrelid)='false'
         when 'family_security_cutover_delete' then polcmd='d' and pg_get_expr(polqual,polrelid)='false' and polwithcheck is null
         else false end) <> 3
     then raise exception 'Cutover window state changed' using errcode='55000'; end if;
end $window$;
"""


def pause_transaction(nonce, baseline_versions_sha256):
    marker = token(nonce)
    if not re.fullmatch('[0-9a-f]{64}', baseline_versions_sha256):
        raise ValueError('Expected baseline ledger digest')
    return 'begin;\n' + ROLE_GUARD + f"""
set local lock_timeout='4s'; set local statement_timeout='30s';
do $baseline$
begin
  if to_regnamespace('family_security_cutover') is not null
     or to_regprocedure('public.check_family_api_session()') is not null
     or (select count(*) from supabase_migrations.schema_migrations) <> 186
     or (select encode(sha256(convert_to(string_agg(version,',' order by version),'UTF8')),'hex')
       from supabase_migrations.schema_migrations) <> {literal(baseline_versions_sha256)}
     or exists (select 1 from pg_db_role_setting s cross join lateral unnest(s.setconfig) v
       where s.setrole='authenticator'::regrole
         and s.setdatabase in (0,(select oid from pg_database where datname=current_database()))
         and v like 'pgrst.db_pre_request=%' and v <> 'pgrst.db_pre_request=')
     or exists (select 1 from pg_policy where polrelid='storage.objects'::regclass
       and polname like 'family_security_cutover_%')
     or (select count(*) from cron.job where active) <> 1
     or (select count(*) from cron.job where active and jobname='dispatch-family-exports-5m'
       and username='postgres' and command like '%dispatch-family-exports%') <> 1
     or exists (select 1 from public.family_export_jobs
       where locked_at is not null or status::text in ('queued','pending','running','processing'))
     or exists (select 1 from storage.s3_multipart_uploads)
     or exists (select 1 from pg_prepared_xacts where database=current_database())
     then raise exception 'Cutover baseline or admission state changed' using errcode='55000'; end if;
end $baseline$;
create schema family_security_cutover;
revoke all on schema family_security_cutover from public;
grant usage on schema family_security_cutover to authenticator,anon,authenticated,service_role;
create table family_security_cutover.window_state (
  singleton boolean primary key default true check (singleton), nonce text not null,
  previous_hook_present boolean not null, export_job_id bigint not null,
  expire_acl text not null, claim_acl text not null,
  guard_sha256 text check(guard_sha256 ~ '^[0-9a-f]{{64}}$')
);
alter table family_security_cutover.window_state enable row level security;
revoke all on family_security_cutover.window_state from public,anon,authenticated,service_role;
insert into family_security_cutover.window_state
select true,{marker},exists(select 1 from pg_db_role_setting s cross join lateral unnest(s.setconfig) v
  where s.setrole='authenticator'::regrole and s.setdatabase=(select oid from pg_database where datname=current_database())
    and v='pgrst.db_pre_request='),
  (select jobid from cron.job where active and jobname='dispatch-family-exports-5m'),
  (select proacl::text from pg_proc where oid='public.expire_family_export_jobs()'::regprocedure),
  (select proacl::text from pg_proc where oid='public.claim_family_export_jobs(integer,text)'::regprocedure),null;
select cron.alter_job((select export_job_id from family_security_cutover.window_state),active:=false);
revoke execute on function public.expire_family_export_jobs(),public.claim_family_export_jobs(integer,text) from service_role;
create policy family_security_cutover_insert on storage.objects as restrictive for insert to anon,authenticated with check(false);
create policy family_security_cutover_update on storage.objects as restrictive for update to anon,authenticated using(false) with check(false);
create policy family_security_cutover_delete on storage.objects as restrictive for delete to anon,authenticated using(false);
create function family_security_cutover.write_guard() returns void
language plpgsql stable security invoker set search_path=pg_catalog as $guard$
begin
  if coalesce(current_setting('request.method',true),'') not in ('GET','HEAD','OPTIONS') then
    raise sqlstate 'PT503' using message='Family maintenance. Writes are paused; retry later.';
  end if;
  if to_regprocedure('public.check_family_api_session()') is not null then
    execute 'select public.check_family_api_session()';
  end if;
end $guard$;
revoke all on function family_security_cutover.write_guard() from public,anon,authenticated,service_role;
grant execute on function family_security_cutover.write_guard() to authenticator,anon,authenticated,service_role;
update family_security_cutover.window_state set guard_sha256=
  encode(sha256(convert_to(pg_get_functiondef('family_security_cutover.write_guard()'::regprocedure),'UTF8')),'hex');
""" + SET_HOOK + window_assertion(nonce, 186) + "notify pgrst,'reload config';\ncommit;\n"


def migration_transaction(name, body, nonce, *, inject_failure=False):
    """Keep the committed pause while installing the immutable request-hook DDL.

    Only the first pinned file needs its old role setting detached. Detach, DDL,
    ledger insertion and pause reattachment share one transaction. Other API
    connections therefore observe either the old pause or the new pause.
    """
    if name not in FILES:
        raise ValueError('Only the five pinned security migrations are supported')
    index = list(FILES).index(name)
    sql = replay_transaction(name, body, FILES[name])
    prefix = window_assertion(nonce, 186 + index)
    if index == 0:
        prefix += RESET_HOOK
    # The role guard from replay_transaction remains immediately after BEGIN.
    split = sql.index('$replay_role$;') + len('$replay_role$;')
    sql = sql[:split] + '\n' + prefix + sql[split:]
    suffix = SET_HOOK + window_assertion(nonce, 187 + index)
    if inject_failure:
        suffix += 'select 1/0;\n'
    assert sql.endswith('commit;\n')
    return sql[:-len('commit;\n')] + suffix + "notify pgrst,'reload config';\ncommit;\n"


def restore_transaction(nonce, *, completed_security):
    """Abort at 186, or reopen at 191 while preserving all new security fences.

    Partial migration counts deliberately stay paused; finish forward or review
    their exact state. Preserved insecure SQL/Edge preimages are not a rollback.
    """
    if type(completed_security) is not bool:
        raise ValueError('An explicit completed-security decision is required')
    count = 191 if completed_security else 186
    hook = ("""do $hook$ begin
  if to_regprocedure('public.check_family_api_session()') is null then
    raise exception 'Security request hook missing' using errcode='55000'; end if;
  execute format('alter role authenticator in database %I set pgrst.db_pre_request=%L',
    current_database(),'public.check_family_api_session');
end $hook$;
""" if completed_security else """do $hook$ begin
  if to_regprocedure('public.check_family_api_session()') is not null then
    raise exception 'Unexpected security hook on abort' using errcode='55000'; end if;
  if (select previous_hook_present from family_security_cutover.window_state) then
    execute format('alter role authenticator in database %I set pgrst.db_pre_request=%L',current_database(),'');
  else
    execute format('alter role authenticator in database %I reset pgrst.db_pre_request',current_database());
  end if;
end $hook$;
""")
    return 'begin;\n' + ROLE_GUARD + "set local lock_timeout='4s';\n" + window_assertion(nonce, count) + hook + """
drop policy family_security_cutover_insert on storage.objects;
drop policy family_security_cutover_update on storage.objects;
drop policy family_security_cutover_delete on storage.objects;
grant execute on function public.expire_family_export_jobs(),public.claim_family_export_jobs(integer,text) to service_role;
do $acl$ begin
  if (select proacl::text from pg_proc where oid='public.expire_family_export_jobs()'::regprocedure)
       is distinct from (select expire_acl from family_security_cutover.window_state)
     or (select proacl::text from pg_proc where oid='public.claim_family_export_jobs(integer,text)'::regprocedure)
       is distinct from (select claim_acl from family_security_cutover.window_state)
     then raise exception 'Export ACL differs from the captured baseline' using errcode='55000'; end if;
end $acl$;
select cron.alter_job((select export_job_id from family_security_cutover.window_state),active:=true);
drop function family_security_cutover.write_guard();
drop table family_security_cutover.window_state;
drop schema family_security_cutover;
notify pgrst,'reload config';
commit;
"""
