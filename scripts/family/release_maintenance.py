"""Pinned seven-file schema186→193 maintenance recipes; no execution or target access.

Historical five-file recipes remain separate. All source/receipt/command guards
are explicit; reopening the completed release never regrants retired commands.
The physical-session adapter, hosted preflight and release sequence are separate.
"""
from hashlib import sha256
import json
import re

from maintenance_replay import FILES as HISTORICAL_FILES, RESET_HOOK, SESSION_HOOK, token
from recovery_migration import literal, migration_parts
from release_operator import ReleaseOperator, checked

SCHEMA = 'family_release193'
HOOK = SCHEMA + '.write_guard'
FILES = {**HISTORICAL_FILES,
    '20261128223911_family_export_attempt_fencing.sql': 'f7fe8b9b50114130437809fa1498b7166294b4474c4b11540ad63c56ad6d2e6b',
    '20261128230529_family_export_artifact_retention.sql': 'e4191f71ef08d3015c363c3339eb317700effa2477d8ae30340ddb1236886708',
}
# signature -> (introduced ledger count, service execution after secure reopen)
COMMANDS = {
    'public.claim_family_export_jobs(integer,text)': (186, False),
    'public.complete_family_export_job(uuid,text,bigint,text,jsonb)': (186, False),
    'public.fail_family_export_job(uuid,text,boolean)': (186, False),
    'public.expire_family_export_jobs()': (186, False),
    'public.build_family_export_v1(uuid)': (186, True),
    'public.peek_family_export_artifact(uuid)': (186, True),
    'public.claim_family_export_jobs_v2(uuid)': (192, True),
    'public.build_family_export_v2(uuid,integer,uuid)': (192, True),
    'public.complete_family_export_job_v2(uuid,integer,uuid,text,bigint,text,jsonb)': (192, True),
    'public.fail_family_export_job_v2(uuid,integer,uuid,text,boolean)': (192, True),
    'public.claim_family_export_cleanup_v1(uuid)': (193, True),
    'public.complete_family_export_cleanup_v1(text,uuid)': (193, True),
    'public.fail_family_export_cleanup_v1(text,uuid,text)': (193, True),
}
CATALOG_SHA256 = sha256(json.dumps(FILES, sort_keys=True).encode()).hexdigest()
DISPATCHER_SHA256 = '9f5fe7a76280dc4e3ff57d919c98dd7b85be688572620d27d62efe741aa7d352'


def validate_sources(root):
    manifest = json.loads((root / 'docs/backend-origin/forward-migrations.json').read_text())
    actual = {m['file']: m['sha256'] for m in manifest['migrations']}
    if actual != FILES or len(manifest['migrations']) != 7:
        raise ValueError('Release requires the exact seven forward files')
    for name, expected in FILES.items():
        if sha256((root / 'supabase/migrations' / name).read_bytes()).hexdigest() != expected:
            raise ValueError('Release migration source hash changed')


def commands_values():
    return ',\n'.join('(' + literal(name) + ',' + str(count) + ',' + str(resume).lower() + ')'
                       for name, (count, resume) in COMMANDS.items())


def acl_fingerprint(expression):
    # ACL array order is immaterial; grantor, grantee and grant option are not.
    return ("(select encode(sha256(convert_to(coalesce(jsonb_agg(jsonb_build_array(a.grantor,a.grantee,"
            "a.privilege_type,a.is_grantable) order by a.grantor,a.grantee,a.privilege_type,a.is_grantable)"
            "::text,'[]'),'UTF8')),'hex') from aclexplode(" + expression + ') a)')


def set_hook():
    return "do $hook$ begin execute format('alter role authenticator in database %I set pgrst.db_pre_request=%L',current_database()," + literal(HOOK) + '); end $hook$;\n'


def register_commands(count):
    """Capture new migration-owned ACLs once, then close them before commit."""
    if type(count) is not int or count not in range(186, 194):
        raise ValueError('Unsupported release count')
    return f"""do $commands$
declare r record; before_acl aclitem[]; after_acl aclitem[];
begin
  for r in select * from (values {commands_values()}) v(signature,introduced,resume_service)
    where introduced <= {count} loop
    if to_regprocedure(r.signature) is null then
      raise exception 'Expected export command missing' using errcode='55000'; end if;
    if not exists(select 1 from {SCHEMA}.command_state where signature=r.signature) then
      select proacl into before_acl from pg_proc where oid=to_regprocedure(r.signature);
      if before_acl is null or not has_function_privilege('service_role',r.signature,'EXECUTE')
        or exists(select 1 from aclexplode(before_acl) a where a.privilege_type='EXECUTE'
          and (a.grantee not in ('postgres'::regrole::oid,'service_role'::regrole::oid)
            or (a.grantee='service_role'::regrole::oid and (a.is_grantable or a.grantor<>'postgres'::regrole::oid)))) then
        raise exception 'Unexpected export command ACL' using errcode='55000'; end if;
      execute 'revoke execute on function ' || r.signature || ' from service_role';
      select proacl into after_acl from pg_proc where oid=to_regprocedure(r.signature);
      insert into {SCHEMA}.command_state(signature,introduced,resume_service,baseline_acl,resume_acl,paused_acl)
      values(r.signature,r.introduced,r.resume_service,
        case when r.introduced=186 then before_acl else null end,
        case when r.resume_service then before_acl else after_acl end,after_acl);
    end if;
  end loop;
end $commands$;
"""


def window_assertion(nonce, count, *, operator=ReleaseOperator.DIRECT):
    return _window_assertion(nonce, count, operator=operator,
                             context_predicate='operator_context=' + checked(operator).context)


def _window_assertion(nonce, count, *, operator, context_predicate):
    """Shared controls; only the explicit recovery recipe supplies a prior digest."""
    checked(operator)
    marker = token(nonce)
    if type(count) is not int or count not in range(186, 194):
        raise ValueError('Unsupported seven-file release count')
    expected = [(name[:14], name[15:-4], digest) for name, digest in list(FILES.items())[:count-186]]
    forward = ','.join('(' + ','.join(map(literal, row)) + ')' for row in expected)
    if not forward:
        forward = "(null::text,null::text,null::text)"
    current_acl = acl_fingerprint('p.proacl')
    paused_acl = acl_fingerprint('c.paused_acl')
    return operator.guard + f"""do $release_window$
begin
  perform set_config('TimeZone','UTC',true);
  if (select count(*) from {SCHEMA}.window_state where nonce={marker}
        and catalog_sha256={literal(CATALOG_SHA256)}
        and {context_predicate}) <> 1
     or (select count(*) from {SCHEMA}.window_state) <> 1
     or (select encode(sha256(convert_to(pg_get_functiondef('{HOOK}()'::regprocedure),'UTF8')),'hex'))
        is distinct from (select guard_sha256 from {SCHEMA}.window_state)
     or (select count(*) from supabase_migrations.schema_migrations) <> {count}
     or (select encode(sha256(convert_to(jsonb_agg(to_jsonb(m) order by version)::text,'UTF8')),'hex')
       from supabase_migrations.schema_migrations m where version <= '20261126191518')
        is distinct from (select baseline_receipts_sha256 from {SCHEMA}.window_state)
     or exists(select 1 from supabase_migrations.schema_migrations m
       where version > '20261126191518' and not exists(select 1 from (values {forward}) v(version,title,digest)
         where m.version=v.version and m.name=v.title and cardinality(m.statements)=1
           and encode(sha256(convert_to(m.statements[1],'UTF8')),'hex')=v.digest))
     or (select encode(sha256(convert_to(coalesce(jsonb_agg(to_jsonb(j) order by id)::text,'[]'),'UTF8')),'hex')
       from public.family_export_jobs j) is distinct from (select export_jobs_sha256 from {SCHEMA}.window_state)
     or exists(select 1 from public.family_export_jobs where locked_at is not null or status in ('queued','processing'))
     or exists(select 1 from (values {commands_values()}) v(signature,introduced,resume_service)
       where introduced > {count} and to_regprocedure(signature) is not null)
     or not exists(select 1 from pg_db_role_setting s cross join lateral unnest(s.setconfig) v
       where s.setrole='authenticator'::regrole and s.setdatabase=(select oid from pg_database where datname=current_database())
         and v='pgrst.db_pre_request={HOOK}')
     or (select count(*) from pg_policy where polrelid='storage.objects'::regclass
       and polname in ('family_release193_insert','family_release193_update','family_release193_delete')
       and not polpermissive and cardinality(polroles)=2
       and polroles @> array['anon'::regrole::oid,'authenticated'::regrole::oid]
       and case polname
         when 'family_release193_insert' then polcmd='a' and polqual is null and pg_get_expr(polwithcheck,polrelid)='false'
         when 'family_release193_update' then polcmd='w' and pg_get_expr(polqual,polrelid)='false' and pg_get_expr(polwithcheck,polrelid)='false'
         when 'family_release193_delete' then polcmd='d' and pg_get_expr(polqual,polrelid)='false' and polwithcheck is null
         else false end) <> 3
     or (select count(*) from {SCHEMA}.command_state) <> {sum(c <= count for c, _ in COMMANDS.values())}
     or exists(select 1 from {SCHEMA}.command_state c left join pg_proc p on p.oid=to_regprocedure(c.signature)
       where not exists(select 1 from (values {commands_values()}) v(signature,introduced,resume_service)
         where c.signature=v.signature and c.introduced=v.introduced and c.resume_service=v.resume_service and v.introduced <= {count})
       or p.oid is null or p.proowner <> 'postgres'::regrole or {current_acl} is distinct from {paused_acl}
       or has_function_privilege('service_role',p.oid,'EXECUTE')
       or has_function_privilege('anon',p.oid,'EXECUTE') or has_function_privilege('authenticated',p.oid,'EXECUTE'))
     or exists(select 1 from cron.job where active)
     or not exists(select 1 from cron.job j join {SCHEMA}.window_state w on w.export_job_id=j.jobid
       where not j.active and encode(sha256(convert_to((to_jsonb(j)-'active')::text,'UTF8')),'hex')=w.cron_sha256)
     then raise exception 'Seven-file release window changed' using errcode='55000'; end if;
end $release_window$;
"""


def pause_transaction(nonce, baseline_versions_sha256, *, operator=ReleaseOperator.DIRECT,
                      maximum_release_seconds=600, credential_lifetime_seconds=None):
    checked(operator)
    marker = token(nonce)
    if not isinstance(baseline_versions_sha256, str) or not re.fullmatch('[0-9a-f]{64}', baseline_versions_sha256):
        raise ValueError('Expected baseline version digest')
    admission = operator.admission_guard_for(maximum_release_seconds,credential_lifetime_seconds=credential_lifetime_seconds)
    return operator.setup + "begin;\nset local search_path=pg_catalog;\nset local timezone='UTC';\n" + admission + f"""
set local lock_timeout='4s'; set local statement_timeout='30s';
do $baseline$ begin
  if to_regnamespace('{SCHEMA}') is not null or to_regnamespace('family_security_cutover') is not null
     or to_regprocedure('{SESSION_HOOK}()') is not null
     or (select count(*) from supabase_migrations.schema_migrations) <> 186
     or (select encode(sha256(convert_to(string_agg(version,',' order by version),'UTF8')),'hex')
       from supabase_migrations.schema_migrations) is distinct from {literal(baseline_versions_sha256)}
     or exists(select 1 from pg_db_role_setting s cross join lateral unnest(s.setconfig) v
       where s.setrole='authenticator'::regrole and s.setdatabase in (0,(select oid from pg_database where datname=current_database()))
       and v like 'pgrst.db_pre_request=%' and v <> 'pgrst.db_pre_request=')
     or exists(select 1 from pg_policy where polrelid='storage.objects'::regclass and polname like 'family_release193_%')
     or (select count(*) from cron.job where active) <> 1
     or (select count(*) from cron.job where active and jobname='dispatch-family-exports-5m'
       and username='postgres' and command like '%dispatch-family-exports%') <> 1
     or exists(select 1 from public.family_export_jobs where locked_at is not null or status in ('queued','processing'))
     or exists(select 1 from (values {commands_values()}) v(signature,introduced,resume_service)
       where introduced > 186 and to_regprocedure(signature) is not null)
     or exists(select 1 from storage.s3_multipart_uploads)
     or exists(select 1 from pg_prepared_xacts where database=current_database())
     then raise exception 'Seven-file baseline or admission state changed' using errcode='55000'; end if;
end $baseline$;
create schema {SCHEMA};
revoke all on schema {SCHEMA} from public;
grant usage on schema {SCHEMA} to authenticator,anon,authenticated,service_role;
create table {SCHEMA}.window_state (
  singleton boolean primary key default true check(singleton), nonce text not null,
  operator_context jsonb not null,
  recovery_generation integer not null default 0 check(recovery_generation between 0 and 3),
  operator_recoveries jsonb not null default '[]'::jsonb,
  catalog_sha256 text not null, baseline_receipts_sha256 text not null,
  export_jobs_sha256 text not null,
  previous_hook_present boolean not null, export_job_id bigint not null, cron_sha256 text not null,
  guard_sha256 text,
  check(jsonb_typeof(operator_recoveries)='array' and jsonb_array_length(operator_recoveries)=recovery_generation)
);
create table {SCHEMA}.command_state (
  signature text primary key, introduced integer not null check(introduced in (186,192,193)),
  resume_service boolean not null, baseline_acl aclitem[], resume_acl aclitem[] not null, paused_acl aclitem[] not null,
  check ((introduced=186)=(baseline_acl is not null))
);
alter table {SCHEMA}.window_state enable row level security;
alter table {SCHEMA}.command_state enable row level security;
revoke all on table {SCHEMA}.window_state,{SCHEMA}.command_state from public,anon,authenticated,service_role;
insert into {SCHEMA}.window_state(singleton,nonce,operator_context,catalog_sha256,
  baseline_receipts_sha256,export_jobs_sha256,previous_hook_present,export_job_id,cron_sha256,guard_sha256)
select true,{marker},{operator.context},{literal(CATALOG_SHA256)},
  (select encode(sha256(convert_to(jsonb_agg(to_jsonb(m) order by version)::text,'UTF8')),'hex') from supabase_migrations.schema_migrations m),
  (select encode(sha256(convert_to(coalesce(jsonb_agg(to_jsonb(e) order by id)::text,'[]'),'UTF8')),'hex') from public.family_export_jobs e),
  exists(select 1 from pg_db_role_setting s cross join lateral unnest(s.setconfig) v
    where s.setrole='authenticator'::regrole and s.setdatabase=(select oid from pg_database where datname=current_database()) and v='pgrst.db_pre_request='),
  jobid,encode(sha256(convert_to((to_jsonb(j)-'active')::text,'UTF8')),'hex'),null
  from cron.job j where active and jobname='dispatch-family-exports-5m'
    and not exists(select 1 from public.family_export_jobs where locked_at is not null or status in ('queued','processing'));
do $admission$ begin
  if (select count(*) from {SCHEMA}.window_state) <> 1 then
    raise exception 'Export work arrived during pause admission' using errcode='55000'; end if;
end $admission$;
select cron.alter_job((select export_job_id from {SCHEMA}.window_state),active:=false);
create policy family_release193_insert on storage.objects as restrictive for insert to anon,authenticated with check(false);
create policy family_release193_update on storage.objects as restrictive for update to anon,authenticated using(false) with check(false);
create policy family_release193_delete on storage.objects as restrictive for delete to anon,authenticated using(false);
create function {HOOK}() returns void language plpgsql stable security invoker set search_path=pg_catalog as $guard$
begin
  if coalesce(current_setting('request.method',true),'') not in ('GET','HEAD','OPTIONS') then
    raise sqlstate 'PT503' using message='Family maintenance. Writes are paused; retry later.';
  end if;
  if to_regprocedure('{SESSION_HOOK}()') is not null then execute 'select {SESSION_HOOK}()'; end if;
end $guard$;
revoke all on function {HOOK}() from public,anon,authenticated,service_role;
grant execute on function {HOOK}() to authenticator,anon,authenticated,service_role;
update {SCHEMA}.window_state set guard_sha256=encode(sha256(convert_to(pg_get_functiondef('{HOOK}()'::regprocedure),'UTF8')),'hex');
""" + register_commands(186) + set_hook() + window_assertion(nonce, 186, operator=operator) + "notify pgrst,'reload config';\ncommit;\n"


def migration_transaction(name, body, nonce, *, inject_failure=False, operator=ReleaseOperator.DIRECT):
    checked(operator)
    if name not in FILES:
        raise ValueError('Only the seven pinned release migrations are supported')
    index = list(FILES).index(name)
    inner, ledger = migration_parts(name, body, FILES[name])
    prefix = window_assertion(nonce, 186 + index, operator=operator)
    if index == 0:
        prefix += RESET_HOOK
    suffix = register_commands(187 + index) + set_hook() + window_assertion(nonce, 187 + index, operator=operator)
    return ('begin;\n' + operator.guard + prefix + inner + '\n' + ledger + suffix
            + ('select 1/0;\n' if inject_failure else '') + "notify pgrst,'reload config';\ncommit;\n")


def migration_group(root, nonce, *, operator=ReleaseOperator.DIRECT):
    checked(operator)
    validate_sources(root)
    fragments = []
    for name in FILES:
        sql = migration_transaction(name, (root / 'supabase/migrations' / name).read_bytes(), nonce, operator=operator)
        fragments.append(sql[len('begin;\n'):-len('commit;\n')])
    return '\n'.join(fragments)


def restore_transaction(nonce, *, completed_release, installed_dispatcher_sha256=None, operator=ReleaseOperator.DIRECT):
    """Only abort an untouched 186 window, or securely reopen exactly 193."""
    checked(operator)
    if type(completed_release) is not bool:
        raise ValueError('Explicit release outcome required')
    # This is an adapter attestation, not a hosted deployment probe. The release
    # sequencer must obtain it from the installed candidate before reopening.
    if completed_release and installed_dispatcher_sha256 != DISPATCHER_SHA256:
        raise ValueError('Verified installed dispatcher binding required before resume')
    count = 193 if completed_release else 186
    hook = ("do $hook$ begin execute format('alter role authenticator in database %I set pgrst.db_pre_request=%L',current_database(),"
            + literal(SESSION_HOOK) + '); end $hook$;\n') if completed_release else """do $hook$ begin
  if (select previous_hook_present from family_release193.window_state) then
    execute format('alter role authenticator in database %I set pgrst.db_pre_request=%L',current_database(),'');
  else execute format('alter role authenticator in database %I reset pgrst.db_pre_request',current_database()); end if;
end $hook$;
"""
    return operator.setup + "begin;\nset local search_path=pg_catalog;\nset local timezone='UTC';\n" + operator.guard + "set local lock_timeout='4s';\nset local statement_timeout='30s';\n" + window_assertion(nonce, count, operator=operator) + f"""
do $reopen$
declare r record; wanted aclitem[]; actual aclitem[]; cleanup_inflight boolean;
begin
  if (to_regprocedure('{SESSION_HOOK}()') is not null) <> {str(completed_release).lower()} then
    raise exception 'Unexpected permanent session hook state' using errcode='55000'; end if;
  if exists(select 1 from public.family_export_jobs where locked_at is not null or status in ('queued','processing'))
    or exists(select 1 from pg_prepared_xacts where database=current_database()) then
    raise exception 'Unsettled export work at reopen' using errcode='55000'; end if;
  if to_regclass('family_auth.export_artifact_cleanup') is not null then
    execute 'select exists(select 1 from family_auth.export_artifact_cleanup where cleared_at is null and worker_token is not null)' into cleanup_inflight;
    if cleanup_inflight then raise exception 'Unsettled cleanup at reopen' using errcode='55000'; end if;
  end if;
  for r in select * from {SCHEMA}.command_state loop
    wanted := case when {str(completed_release).lower()} then r.resume_acl else r.baseline_acl end;
    if not {str(completed_release).lower()} or r.resume_service then
      execute 'grant execute on function ' || r.signature || ' to service_role'; end if;
    select proacl into actual from pg_proc where oid=to_regprocedure(r.signature);
    if {acl_fingerprint('actual')} is distinct from {acl_fingerprint('wanted')} then
      raise exception 'Export resume ACL mismatch' using errcode='55000'; end if;
  end loop;
end $reopen$;
""" + hook + f"""
drop policy family_release193_insert on storage.objects;
drop policy family_release193_update on storage.objects;
drop policy family_release193_delete on storage.objects;
select cron.alter_job((select export_job_id from {SCHEMA}.window_state),active:=true);
drop function {HOOK}();
drop table {SCHEMA}.command_state,{SCHEMA}.window_state;
drop schema {SCHEMA};
notify pgrst,'reload config';
commit;
"""
