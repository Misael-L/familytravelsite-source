"""Explicit CLI expiry recovery for an intact, paused195 or paused210 window.

No connection, credential issuance, migration replay or admission reopening.
A caller must retain the original private context digest and close its previous
owner/capture. A renewed login may change only its finite credential expiry.
"""
import re

from channel_protocol import FINAL_REPLY
from maintenance_replay import token
from recovery_migration import literal
import release210_maintenance as release
from release210_operator import ReleaseOperator


def context_digest(expression):
    return "encode(sha256(convert_to((" + expression + ")::text,'UTF8')),'hex')"


def _without_cli_expiry(expression):
    return ("(select jsonb_agg(case when r->>'rolname'='cli_login_postgres' "
            "then r-'rolvaliduntil' else r end order by (r->>'oid')::oid) "
            "from jsonb_array_elements(" + expression + "->'roles') r)")


def operator_identity_digest(expression):
    """Post-reopen identity: omit only the renewable CLI expiry.

    Never substitute this for the full paused-window context guard. Callers
    must separately run the CLI guard against the actual credential expiry.
    Role OIDs, flags, memberships and the effective/session identities remain
    bound, including postgres's own expiry.
    """
    return context_digest("jsonb_set(("+expression+"),'{roles}',"+_without_cli_expiry(expression)+")")


def context_receipt(nonce, count):
    """Capture a private recovery commitment while the normal profile is valid."""
    marker = token(nonce)
    if type(count) is not int or count not in (195, 210):
        raise ValueError('Recovery receipt requires an exact195 or210 outcome')
    return (ReleaseOperator.CLI.setup
            + release.window_assertion(nonce, count, operator=ReleaseOperator.CLI)
            + FINAL_REPLY + f"""select jsonb_build_object('scope','CLI_context_checkpoint','nonce',{marker},
  'schema',{count},'generation',recovery_generation,'context_sha256',{context_digest('operator_context')},
  'session_user',session_user,'current_user',current_user,'admissions_paused',true)
  from {release.SCHEMA}.window_state;
""")


def recover_transaction(nonce, count, previous_context_sha256, generation, *,
                        maximum_release_seconds=600, credential_lifetime_seconds=None):
    """Rebind exactly one pinned CLI context; normal runner guards stay strict."""
    marker = token(nonce)
    if type(count) is not int or count not in (195, 210):
        raise ValueError('Recovery requires an exact195 or210 outcome')
    if type(generation) is not int or generation not in range(3):
        raise ValueError('Explicit unexhausted recovery generation required')
    if not isinstance(previous_context_sha256, str) or not re.fullmatch('[0-9a-f]{64}', previous_context_sha256):
        raise ValueError('Previously captured private context digest required')
    operator = ReleaseOperator.CLI
    prior = literal(previous_context_sha256)
    return (operator.setup + "begin;\nset local search_path=pg_catalog;\nset local timezone='UTC';\n"
            "set local lock_timeout='4s';\nset local statement_timeout='15s';\n"
            + operator.admission_guard_for(maximum_release_seconds,credential_lifetime_seconds=credential_lifetime_seconds) + f"""
-- Do not take over or terminate somebody else's session. All prior owners must
-- already be closed, and an unsettled migration owner prevents these locks.
lock table {release.SCHEMA}.window_state in exclusive mode nowait;
lock table storage.buckets,storage.s3_multipart_uploads,storage.s3_multipart_uploads_parts in share mode nowait;
lock table storage.objects in exclusive mode nowait;
do $recovery_admission$ begin
  if not pg_has_role(current_user,'pg_read_all_stats','USAGE')
      or current_setting('track_activities') <> 'on' then
    raise exception 'Recovery requires complete session visibility' using errcode='42501'; end if;
  perform pg_stat_clear_snapshot();
  if exists(select 1 from pg_stat_activity where datid=(select oid from pg_database where datname=current_database())
      and usename='cli_login_postgres' and pid<>pg_backend_pid())
      or exists(select 1 from pg_prepared_xacts where database=current_database())
      or exists(select 1 from storage.s3_multipart_uploads) then
    raise exception 'Prior CLI owner or unsettled operation remains' using errcode='55000'; end if;
end $recovery_admission$;
""" + release._window_assertion(nonce, count, operator=operator,
                    context_predicate=context_digest('operator_context') + '=' + prior)
            + f"""do $recover_context$
declare previous jsonb; renewed jsonb := {operator.context}; log jsonb;
begin
  select operator_context,operator_recoveries into strict previous,log
    from {release.SCHEMA}.window_state where nonce={marker} and recovery_generation={generation};
  if previous->>'profile' <> 'cli-postgres-210' or previous->>'session_user' <> 'cli_login_postgres'
      or previous->>'current_user' <> 'postgres'
      or (previous-'roles') is distinct from (renewed-'roles')
      or {_without_cli_expiry('previous')} is distinct from {_without_cli_expiry('renewed')}
      or previous=renewed
      or (select (r->>'rolvaliduntil')::timestamptz from jsonb_array_elements(previous->'roles') r where r->>'rolname'='cli_login_postgres')
         >= (select (r->>'rolvaliduntil')::timestamptz from jsonb_array_elements(renewed->'roles') r where r->>'rolname'='cli_login_postgres') then
    raise exception 'Recovery changes more than the CLI expiry or repeats a completed rebind' using errcode='55000'; end if;
  update {release.SCHEMA}.window_state set operator_context=renewed,
    recovery_generation=recovery_generation+1,
    operator_recoveries=log || jsonb_build_array(jsonb_build_object(
      'generation',{generation + 1},'previous_sha256',{prior},'renewed_sha256',{context_digest('renewed')},
      'schema',{count},'at',clock_timestamp(),'session_user',session_user,'current_user',current_user,
      'pid',pg_backend_pid(),'backend_start',(select backend_start from pg_stat_activity where pid=pg_backend_pid())))
    where nonce={marker} and recovery_generation={generation};
  if not found then raise exception 'Recovery generation changed' using errcode='55000'; end if;
end $recover_context$;
""" + release.window_assertion(nonce, count, operator=operator)
            + "commit;\n" + operator.guard + release.window_assertion(nonce, count, operator=operator)
            + FINAL_REPLY + f"""select jsonb_build_object('scope','CLI_context_recovery','nonce',{marker},
  'schema',{count},'generation',recovery_generation,'context_sha256',{context_digest('operator_context')},
  'session_user',session_user,'current_user',current_user,'admissions_paused',true,
  'requires_new_capture',{str(count == 195).lower()}) from {release.SCHEMA}.window_state;
""")
