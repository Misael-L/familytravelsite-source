"""Bounded metadata-lock recipe; no connection or execution capability.

Use only through a guarded release runner. A lost/expired owning connection
invalidates the freeze receipt: stop rollout and reacquire/recapture. This does
not freeze Auth or arbitrary platform services, nor prove external byte-store
recovery. The separate maintenance hook must already close API admissions.
"""
from maintenance_replay import FILES, ROLE_GUARD, migration_transaction, token, window_assertion
from channel_protocol import FINAL_REPLY


def acquire_transaction(nonce):
    """Leave the transaction open until its owning controller releases it.

    Reserve EXCLUSIVE before admitting waiting Storage writers/row lockers.
    Plain reads and a pre-DDL dump remain possible. Policy DDL may upgrade the
    lock, so finish the capture before running the immutable migration group in
    this owning transaction. COMMIT installs all five files and releases it.
    """
    marker = token(nonce)
    return ('begin isolation level read committed;\n' + ROLE_GUARD
            + "set local lock_timeout='4s';\n"
            + "set local statement_timeout='30s';\n"
            + "set local idle_in_transaction_session_timeout='90s';\n"
            + window_assertion(nonce, 186) + """
lock table storage.buckets, storage.s3_multipart_uploads,
  storage.s3_multipart_uploads_parts in share mode;
lock table storage.objects in exclusive mode;
""" + FINAL_REPLY + "select json_build_object('media_barrier_ready',true,'nonce'," + marker
            + ",'pid',pg_backend_pid(),'isolation',current_setting('transaction_isolation'),"
            + "'backend_start',(select backend_start from pg_stat_activity where pid=pg_backend_pid()),"
            + "'xact_start',(select xact_start from pg_stat_activity where pid=pg_backend_pid()),"
            + "'xid',pg_current_xact_id()::text);\n")


def migration_group(root, nonce):
    """Exact five-file group for the existing owning transaction, no COMMIT.

    Source/hash/role/count/window guards and original ledger text are retained.
    The caller must verify the live barrier receipt before sending this SQL.
    """
    fragments = []
    for name in FILES:
        body = (root / 'supabase/migrations' / name).read_bytes()
        sql = migration_transaction(name, body, nonce)
        assert sql.startswith('begin;\n') and sql.endswith('commit;\n')
        fragments.append(sql[len('begin;\n'):-len('commit;\n')])
    return '\n'.join(fragments)


def heartbeat_query(nonce, migration_count=186):
    """Caller must also pin the owning backend PID/start time and deadline."""
    marker = token(nonce)
    return (window_assertion(nonce, migration_count)
            + "select json_build_object('nonce'," + marker + ",'pid',pg_backend_pid(),"
            + "'backend_start',(select backend_start from pg_stat_activity where pid=pg_backend_pid()),"
            + "'xact_start',(select xact_start from pg_stat_activity where pid=pg_backend_pid()),"
            + "'xid',pg_current_xact_id_if_assigned()::text);\n")
