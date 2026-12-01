"""Pinned schema195→210 SQL controls. No connection, credentials or execution.

The full physical-owner, capture and release sequence must be qualified separately.
Reopen accepts an attestation binding; it does not establish product acceptance.
Historical release recipes, dispatcher and permanent session hook stay unchanged.
"""
from hashlib import sha256
import json
from pathlib import Path
import re
from types import MappingProxyType

from maintenance_replay import token, SESSION_HOOK
from recovery_migration import literal, migration_parts
from release195_maintenance import native_request_hook_permission, single_command_group
from release210_operator import ReleaseOperator, checked

SCHEMA = 'family_release210'
HOOK = SCHEMA + '.write_guard'
COMMAND_CATALOG_SHA256 = '689442f562ac7d4014e89585f455617e2695161ff0801eb0e5588ba4803a31b9'
CATALOG_PATH = 'docs/backend-origin/release210-command-catalog.json'
_body = (Path(__file__).resolve().parents[2] / CATALOG_PATH).read_bytes()
if sha256(_body).hexdigest() != COMMAND_CATALOG_SHA256:
    raise ValueError('Pinned command catalog changed')
_catalog = json.loads(_body)
FILES = MappingProxyType(_catalog['source_migrations'])
BASELINE_VERSIONS_SHA256 = _catalog['baseline_versions_sha256']
_commands = tuple(_catalog['commands'])
COMMANDS = tuple(c['signature'] for c in _commands)
CATALOG_SHA256 = sha256(_body).hexdigest()


def validate_sources(root):
    root = Path(root)
    body = (root / CATALOG_PATH).read_bytes()
    if sha256(body).hexdigest() != COMMAND_CATALOG_SHA256:
        raise ValueError('Pinned command catalog changed')
    manifest = json.loads((root / 'docs/backend-origin/release210-migrations.json').read_text())
    if (set(manifest) != {'format','baseline','target','migrations'}
            or manifest['format'] != 'family-release210-migrations-v1'
            or type(manifest['baseline']) is not int or manifest['baseline'] != 195
            or type(manifest['target']) is not int or manifest['target'] != 210):
        raise ValueError('Exact schema195→210 manifest required')
    actual = {x['file']: x['sha256'] for x in manifest['migrations']}
    if len(manifest['migrations']) != 15 or list(actual) != list(FILES) or actual != FILES:
        raise ValueError('Exact ordered fifteen-file group required')
    for name, digest in FILES.items():
        if sha256((root / 'supabase/migrations' / name).read_bytes()).hexdigest() != digest:
            raise ValueError('Migration source changed')


def _count(count):
    if type(count) is not int or count not in range(195, 211):
        raise ValueError('Explicit schema195 through210 required')


def _hash(value):
    if not isinstance(value, str) or not re.fullmatch('[0-9a-f]{64}', value):
        raise ValueError('Exact SHA256 commitment required')
    return literal(value)


def acl_json(acl, owner):
    return ("(select coalesce(jsonb_agg(jsonb_build_object('grantor',pg_get_userbyid(a.grantor),"
            "'grantee',case when a.grantee=0 then 'PUBLIC' else pg_get_userbyid(a.grantee) end,"
            "'grantable',a.is_grantable)order by pg_get_userbyid(a.grantor),"
            "case when a.grantee=0 then 'PUBLIC' else pg_get_userbyid(a.grantee) end,a.is_grantable),'[]')"
            "from aclexplode(coalesce(" + acl + ",acldefault('f'," + owner + ')))a)')


def expected_values(count):
    _count(count)
    rows = []
    for command in _commands:
        revisions = [r for r in command['revisions'] if r['schema'] <= count]
        if not revisions: continue
        revision = revisions[-1]
        baseline = command['revisions'][0]['acl'] if command['introduced'] == 195 else None
        values = [literal(command['signature']),str(command['introduced']),str(revision['schema']),
                  literal(revision['definition_sha256']),literal(json.dumps(revision['acl']))+'::jsonb',
                  literal(json.dumps(baseline))+'::jsonb',
                  literal(json.dumps([a for a in revision['acl'] if a['grantee'] not in ('PUBLIC','anon','authenticated','service_role')]))+'::jsonb']
        rows.append('(' + ','.join(values) + ')')
    return ',\n'.join(rows)


def register_commands(count):
    _count(count)
    return f"""do $commands$
declare r record;p record;saved record;actual jsonb;paused jsonb;
begin
 for r in select * from(values {expected_values(count)})v(signature,introduced,revision,definition,resume_acl,baseline_acl,paused_acl)loop
  select proowner,proacl,encode(sha256(convert_to(pg_get_functiondef(oid),'UTF8')),'hex')as definition
    into p from pg_proc where oid=to_regprocedure(r.signature);
  if not found or p.proowner<>'postgres'::regrole or p.definition<>r.definition then
   raise exception 'Pinned command definition or owner changed'using errcode='55000';end if;
  actual:={acl_json('p.proacl','p.proowner')};
  paused:=r.paused_acl;
  select * into saved from {SCHEMA}.command_state where signature=r.signature;
  if not found then
   if actual<>r.resume_acl then raise exception 'Command preimage ACL changed'using errcode='55000';end if;
  elsif actual<>saved.paused_acl and not(r.revision={count} and actual=r.resume_acl)then
   raise exception 'Unplanned command ACL change'using errcode='55000';
  end if;
  execute 'revoke execute on function '||r.signature||' from public,anon,authenticated,service_role';
  select {acl_json('proacl','proowner')} into actual from pg_proc where oid=to_regprocedure(r.signature);
  if actual<>paused then raise exception 'Command pause ACL differs'using errcode='55000';end if;
  insert into {SCHEMA}.command_state(signature,introduced,definition_revision,definition_sha256,baseline_acl,resume_acl,paused_acl)
   values(r.signature,r.introduced,r.revision,r.definition,nullif(r.baseline_acl,'null'::jsonb),r.resume_acl,paused)
   on conflict(signature)do update set definition_revision=excluded.definition_revision,definition_sha256=excluded.definition_sha256,
    resume_acl=excluded.resume_acl,paused_acl=excluded.paused_acl;
 end loop;
end $commands$;
"""


def set_hook():
    return "do $$begin execute format('alter role authenticator in database %I set pgrst.db_pre_request=%L',current_database()," + literal(HOOK) + ');end$$;\n'


def authenticator_settings_sha256():
    return """(select encode(sha256(convert_to(coalesce(jsonb_agg(jsonb_build_object('database',s.setdatabase,
      'settings',(select coalesce(jsonb_agg(v order by v),'[]')from unnest(s.setconfig)v where v not like'pgrst.db_pre_request=%'))
      order by s.setdatabase),'[]')::text,'UTF8')),'hex')from pg_db_role_setting s
      where s.setrole='authenticator'::regrole and s.setdatabase in(0,(select oid from pg_database where datname=current_database())))"""


def _window_assertion(nonce,count,*,operator,context_predicate):
    checked(operator);_count(count);marker=token(nonce)
    files=list(FILES.items())[:count-195]
    values=','.join('('+','.join(map(literal,(n[:14],n[15:-4],h)))+')'for n,h in files)or'(null::text,null::text,null::text)'
    future=','.join(literal(c['signature'])for c in _commands if c['introduced']>count)or'null::text'
    hook=_catalog['session_hook']
    return operator.guard+f"""do $window$
begin
 perform set_config('search_path','pg_catalog',true);perform set_config('timezone','UTC',true);
 if(select count(*)from {SCHEMA}.window_state where nonce={marker} and catalog_sha256={literal(CATALOG_SHA256)}
     and {context_predicate} and clock_timestamp()<not_after)<>1
  or(select count(*)from {SCHEMA}.window_state)<>1
  or(select count(*)from supabase_migrations.schema_migrations)<>{count}
  or(select encode(sha256(convert_to(pg_get_functiondef('{HOOK}()'::regprocedure),'UTF8')),'hex'))
       is distinct from(select guard_sha256 from {SCHEMA}.window_state)
  or(select encode(sha256(convert_to(pg_get_functiondef('{SESSION_HOOK}()'::regprocedure),'UTF8')),'hex'))
       is distinct from {literal(hook['definition_sha256'])}
  or not exists(select from pg_proc p where p.oid=to_regprocedure('{SESSION_HOOK}()')and p.proowner='postgres'::regrole
       and {acl_json('p.proacl','p.proowner')}={literal(json.dumps(hook['acl']))}::jsonb)
  or {authenticator_settings_sha256()} is distinct from(select authenticator_settings_sha256 from {SCHEMA}.window_state)
  or(select encode(sha256(convert_to(jsonb_agg(to_jsonb(m)order by version)::text,'UTF8')),'hex')
      from supabase_migrations.schema_migrations m where version<='20261129181547')
       is distinct from(select baseline_receipts_sha256 from {SCHEMA}.window_state)
  or exists(select from supabase_migrations.schema_migrations m where version>'20261129181547'and not exists(
    select from(values {values})v(version,title,digest)where m.version=v.version and m.name=v.title and cardinality(m.statements)=1
      and encode(sha256(convert_to(m.statements[1],'UTF8')),'hex')=v.digest))
  or exists(select from unnest(array[{future}])v where to_regprocedure(v)is not null)
  or not exists(select from pg_db_role_setting s cross join lateral unnest(s.setconfig)v
     where s.setrole='authenticator'::regrole and s.setdatabase=(select oid from pg_database where datname=current_database())and v='pgrst.db_pre_request={HOOK}')
  or(select count(*)from pg_policy where polrelid='storage.objects'::regclass and polname in('family_release210_insert','family_release210_update','family_release210_delete')
    and not polpermissive and cardinality(polroles)=2 and polroles @>array['anon'::regrole::oid,'authenticated'::regrole::oid]
    and case polname when'family_release210_insert'then polcmd='a'and polqual is null and pg_get_expr(polwithcheck,polrelid)='false'
     when'family_release210_update'then polcmd='w'and pg_get_expr(polqual,polrelid)='false'and pg_get_expr(polwithcheck,polrelid)='false'
     when'family_release210_delete'then polcmd='d'and pg_get_expr(polqual,polrelid)='false'and polwithcheck is null else false end)<>3
  or(select count(*)from {SCHEMA}.command_state)<>{sum(c['introduced']<=count for c in _commands)}
  or exists(select from {SCHEMA}.command_state c left join pg_proc p on p.oid=to_regprocedure(c.signature)
   where p.oid is null or p.proowner<>'postgres'::regrole or {acl_json('p.proacl','p.proowner')} is distinct from c.paused_acl
    or encode(sha256(convert_to(pg_get_functiondef(p.oid),'UTF8')),'hex')is distinct from c.definition_sha256
    or has_function_privilege('anon',p.oid,'EXECUTE')or has_function_privilege('authenticated',p.oid,'EXECUTE')or has_function_privilege('service_role',p.oid,'EXECUTE')
    or not exists(select from(values {expected_values(count)})v(signature,introduced,revision,definition,resume_acl,baseline_acl,paused_acl)
      where c.signature=v.signature and c.introduced=v.introduced and c.definition_revision=v.revision and c.definition_sha256=v.definition
       and c.resume_acl=v.resume_acl and c.paused_acl=v.paused_acl and coalesce(c.baseline_acl,'null'::jsonb)=v.baseline_acl))
  or(select encode(sha256(convert_to(coalesce(jsonb_agg(to_jsonb(j)order by id),'[]')::text,'UTF8')),'hex')from public.family_export_jobs j)
     is distinct from(select export_jobs_sha256 from {SCHEMA}.window_state)
  or exists(select from public.family_export_jobs where locked_at is not null or status in('queued','processing'))
  or exists(select from cron.job where active)
  or not exists(select from cron.job j join {SCHEMA}.window_state w on j.jobid=w.export_job_id where not j.active
    and encode(sha256(convert_to((to_jsonb(j)-'active')::text,'UTF8')),'hex')=w.cron_sha256)
  or(select encode(sha256(convert_to(coalesce(jsonb_agg(to_jsonb(p)order by polname),'[]')::text,'UTF8')),'hex')from pg_policy p
      where polrelid='storage.objects'::regclass and polname not in('family_release210_insert','family_release210_update','family_release210_delete'))
     is distinct from(select storage_policies_sha256 from {SCHEMA}.window_state)
 then raise exception 'Schema210 release window changed or expired'using errcode='55000';end if;
end $window$;
"""


def window_assertion(nonce,count,*,operator=ReleaseOperator.DIRECT):
    return _window_assertion(nonce,count,operator=operator,context_predicate='operator_context='+checked(operator).context)


def pause_transaction(nonce,runtime_acceptance_sha256,*,operator=ReleaseOperator.DIRECT,maximum_release_seconds=600,credential_lifetime_seconds=None):
    checked(operator);marker=token(nonce);acceptance=_hash(runtime_acceptance_sha256)
    admission=operator.admission_guard_for(maximum_release_seconds,credential_lifetime_seconds=credential_lifetime_seconds)
    return operator.setup+"begin;set local search_path=pg_catalog;set local timezone='UTC';set local lock_timeout='4s';set local statement_timeout='30s';\n"+admission+f"""
do $baseline$begin
 if to_regnamespace('{SCHEMA}')is not null or to_regnamespace('family_release195')is not null or to_regnamespace('family_release193')is not null or to_regnamespace('family_security_cutover')is not null
  or(select count(*)from supabase_migrations.schema_migrations)<>195
  or(select encode(sha256(convert_to(string_agg(version,','order by version),'UTF8')),'hex')from supabase_migrations.schema_migrations)<> {literal(BASELINE_VERSIONS_SHA256)}
  or not {native_request_hook_permission()}
  or not pg_has_role(current_user,'pg_read_all_stats','USAGE')
  or not has_schema_privilege(current_user,'cron','USAGE')
  or not has_table_privilege(current_user,'cron.job','SELECT')
  or not exists(select from pg_roles where rolname=current_user and rolcreaterole)
  or exists(select from pg_roles where rolname='authenticator'and rolsuper)
  or not has_function_privilege(current_user,'cron.alter_job(bigint,text,text,text,text,boolean)','EXECUTE')
  or not exists(select from pg_auth_members where roleid='authenticator'::regrole and member=current_user::regrole and admin_option)
  or not exists(select from pg_db_role_setting s cross join lateral unnest(s.setconfig)v where s.setrole='authenticator'::regrole
    and s.setdatabase=(select oid from pg_database where datname=current_database())and v='pgrst.db_pre_request={SESSION_HOOK}')
  or exists(select from pg_db_role_setting s cross join lateral unnest(s.setconfig)v where s.setrole='authenticator'::regrole
    and s.setdatabase in(0,(select oid from pg_database where datname=current_database()))and v like'pgrst.db_pre_request=%'and v<>'pgrst.db_pre_request={SESSION_HOOK}')
  or exists(select from pg_policy where polrelid='storage.objects'::regclass and polname like'family_release%')
  or(select count(*)from cron.job where active)<>1
  or(select count(*)from cron.job where active and jobname='dispatch-family-exports-5m'and username='postgres'and command like'%dispatch-family-exports%')<>1
  or exists(select from storage.s3_multipart_uploads)or exists(select from pg_prepared_xacts where database=current_database())then
  raise exception 'Schema195 baseline or managed admission changed'using errcode='55000';end if;
end $baseline$;
lock table public.family_export_jobs in share row exclusive mode;
create schema {SCHEMA};revoke all on schema {SCHEMA} from public;
grant usage on schema {SCHEMA} to authenticator,anon,authenticated,service_role;
create table {SCHEMA}.window_state(singleton boolean primary key check(singleton),nonce text not null,catalog_sha256 text not null,
 operator_context jsonb not null,runtime_acceptance_sha256 text not null,opened_at timestamptz not null,not_after timestamptz not null,
 recovery_generation integer not null default 0 check(recovery_generation between 0 and 3),operator_recoveries jsonb not null default'[]',
 baseline_receipts_sha256 text not null,export_jobs_sha256 text not null,storage_policies_sha256 text not null,authenticator_settings_sha256 text not null,
 export_job_id bigint not null,cron_sha256 text not null,guard_sha256 text,
 check(not_after>opened_at and not_after<=opened_at+interval'600 seconds'),
 check(jsonb_typeof(operator_recoveries)='array'and jsonb_array_length(operator_recoveries)=recovery_generation));
create table {SCHEMA}.command_state(signature text primary key,introduced integer not null,definition_revision integer not null,
 definition_sha256 text not null,baseline_acl jsonb,resume_acl jsonb not null,paused_acl jsonb not null,
 check(introduced between 195 and 210),check((introduced=195)=(baseline_acl is not null)));
alter table {SCHEMA}.window_state enable row level security;alter table {SCHEMA}.command_state enable row level security;
revoke all on table {SCHEMA}.window_state,{SCHEMA}.command_state from public,anon,authenticated,service_role;
insert into {SCHEMA}.window_state(singleton,nonce,catalog_sha256,operator_context,runtime_acceptance_sha256,opened_at,not_after,
 baseline_receipts_sha256,export_jobs_sha256,storage_policies_sha256,authenticator_settings_sha256,export_job_id,cron_sha256)
select true,{marker},{literal(CATALOG_SHA256)},{operator.context},{acceptance},transaction_timestamp(),transaction_timestamp()+make_interval(secs=>{maximum_release_seconds}),
 (select encode(sha256(convert_to(jsonb_agg(to_jsonb(m)order by version)::text,'UTF8')),'hex')from supabase_migrations.schema_migrations m),
 (select encode(sha256(convert_to(coalesce(jsonb_agg(to_jsonb(e)order by id),'[]')::text,'UTF8')),'hex')from public.family_export_jobs e),
 (select encode(sha256(convert_to(coalesce(jsonb_agg(to_jsonb(p)order by polname),'[]')::text,'UTF8')),'hex')from pg_policy p where polrelid='storage.objects'::regclass),
 {authenticator_settings_sha256()},
 jobid,encode(sha256(convert_to((to_jsonb(j)-'active')::text,'UTF8')),'hex')from cron.job j where active and jobname='dispatch-family-exports-5m';
select cron.alter_job((select export_job_id from {SCHEMA}.window_state),active:=false);
create policy family_release210_insert on storage.objects as restrictive for insert to anon,authenticated with check(false);
create policy family_release210_update on storage.objects as restrictive for update to anon,authenticated using(false)with check(false);
create policy family_release210_delete on storage.objects as restrictive for delete to anon,authenticated using(false);
create function {HOOK}()returns void language plpgsql stable security invoker set search_path=pg_catalog as $guard$
begin
 if coalesce(current_setting('request.method',true),'')not in('GET','HEAD','OPTIONS')then
  raise sqlstate'PT503'using message='Family maintenance. Writes are paused; retry later.';end if;
 perform {SESSION_HOOK}();
end $guard$;
revoke all on function {HOOK}()from public,anon,authenticated,service_role;
grant execute on function {HOOK}()to authenticator,anon,authenticated,service_role;
update {SCHEMA}.window_state set guard_sha256=encode(sha256(convert_to(pg_get_functiondef('{HOOK}()'::regprocedure),'UTF8')),'hex');
"""+register_commands(195)+set_hook()+window_assertion(nonce,195,operator=operator)+"notify pgrst,'reload config';commit;\n"


def migration_transaction(name,body,nonce,*,operator=ReleaseOperator.DIRECT,inject_failure=False):
    checked(operator)
    if name not in FILES: raise ValueError('Only the pinned fifteen migrations are supported')
    index=list(FILES).index(name);inner,ledger=migration_parts(name,body,FILES[name])
    return ('begin;\n'+window_assertion(nonce,195+index,operator=operator)+inner+'\n'+ledger
            +register_commands(196+index)+set_hook()+window_assertion(nonce,196+index,operator=operator)
            +('select 1/0;\n'if inject_failure else '')+"notify pgrst,'reload config';\ncommit;\n")


def migration_group(root,nonce,*,operator=ReleaseOperator.DIRECT):
    checked(operator);validate_sources(root)
    return single_command_group('\n'.join(migration_transaction(n,(Path(root)/'supabase/migrations'/n).read_bytes(),nonce,operator=operator)[len('begin;\n'):-len('commit;\n')]for n in FILES))


def restore_transaction(nonce,*,completed_release,runtime_acceptance_sha256=None,operator=ReleaseOperator.DIRECT):
    checked(operator)
    if type(completed_release)is not bool: raise ValueError('Explicit release outcome required')
    if completed_release: acceptance=_hash(runtime_acceptance_sha256)
    elif runtime_acceptance_sha256 is not None: raise ValueError('Untouched abort accepts no product attestation')
    count=210 if completed_release else 195
    from media_control import drain_assertion
    return operator.setup+"begin;set local search_path=pg_catalog;set local timezone='UTC';set local lock_timeout='4s';set local statement_timeout='30s';\n"+window_assertion(nonce,count,operator=operator)+drain_assertion()+f"""
do $restore$
declare r record;a jsonb;wanted jsonb;actual jsonb;
begin
 {('if(select runtime_acceptance_sha256 from '+SCHEMA+'.window_state)is distinct from '+acceptance+"then raise exception 'Runtime acceptance binding changed'using errcode='55000';end if;")if completed_release else ''}
 for r in select * from {SCHEMA}.command_state loop
  wanted:=r.{'resume_acl'if completed_release else 'baseline_acl'};
  if wanted is null then raise exception 'Abort cannot undo a partial release'using errcode='55000';end if;
  for a in select * from jsonb_array_elements(wanted)loop
   if a->>'grantee'in('authenticated','service_role')then
    execute 'grant execute on function '||r.signature||' to '||quote_ident(a->>'grantee')||case when(a->>'grantable')::boolean then' with grant option'else''end;
   end if;
  end loop;
  select {acl_json('proacl','proowner')} into actual from pg_proc where oid=to_regprocedure(r.signature);
  if actual<>wanted then raise exception 'Exact command resume ACL differs'using errcode='55000';end if;
 end loop;
end $restore$;
do $$begin execute format('alter role authenticator in database %I set pgrst.db_pre_request=%L',current_database(),{literal(SESSION_HOOK)});end$$;
drop policy family_release210_insert on storage.objects;drop policy family_release210_update on storage.objects;drop policy family_release210_delete on storage.objects;
select cron.alter_job((select export_job_id from {SCHEMA}.window_state),active:=true);
drop function {HOOK}();drop table {SCHEMA}.command_state,{SCHEMA}.window_state;drop schema {SCHEMA};
notify pgrst,'reload config';commit;
"""
