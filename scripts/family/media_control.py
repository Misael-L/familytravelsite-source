"""Own a bounded media freeze through an already guarded, non-reconnecting channel.

No connection strings, credentials, target selection or CLI are provided here.
The supplied channel exclusively owns one physical session and must abort it on
failure. Capture children must support bounded cancellation and quarantine.
The default profile is the historical five-file 186→191 group. The explicit
seven-file profile is in release_media.py; hosted target/transport qualification
and the complete release sequence remain separate prerequisites.
"""
from dataclasses import dataclass, asdict
from datetime import datetime
import math
import re
import secrets
import time

import media_barrier
from maintenance_replay import ROLE_GUARD, token, window_assertion
from recovery_migration import literal
from channel_protocol import FINAL_REPLY


TABLES = ('storage.buckets', 'storage.s3_multipart_uploads',
          'storage.s3_multipart_uploads_parts', 'storage.objects')
PROFILE = "set search_path=pg_catalog;\nset timezone='UTC';\n"


class LeaseFailure(RuntimeError):
    pass


@dataclass(frozen=True)
class Identity:
    nonce: str
    pid: int
    backend_start: str
    xact_start: str
    xid: str

    @classmethod
    def read(cls, value, nonce):
        token(nonce)
        if not isinstance(value, dict) or value.get('nonce') != nonce:
            raise ValueError('Foreign media owner')
        pid = value.get('pid')
        if type(pid) is not int or not 0 < pid < 2**31:
            raise ValueError('Invalid backend identity')
        for name in ('backend_start', 'xact_start'):
            stamp = value.get(name)
            if not isinstance(stamp, str) or len(stamp) > 40:
                raise ValueError('Invalid transaction timestamp')
            if datetime.fromisoformat(stamp).utcoffset() is None:
                raise ValueError('Unzoned transaction timestamp')
        xid = value.get('xid')
        if not isinstance(xid, str) or not re.fullmatch('[1-9][0-9]{0,19}', xid) or int(xid) >= 2**64:
            raise ValueError('Invalid assigned transaction identity')
        return cls(nonce, pid, value['backend_start'], value['xact_start'], xid)


def lock_conditions():
    return {
        name: ("exists(select 1 from pg_locks where pid=pg_backend_pid() and granted"
               " and locktype='relation' and database=(select oid from pg_database where datname=current_database())"
               " and relation=" + literal(name) + "::regclass and mode in ("
               + ("'ExclusiveLock','AccessExclusiveLock'" if name == 'storage.objects'
                  else "'ShareLock','ShareRowExclusiveLock','ExclusiveLock','AccessExclusiveLock'") + '))')
        for name in TABLES
    }


def drain_assertion():
    """Read current activity; refuse hidden statistics and unsettled writers.

This is not a global Auth/platform freeze. New read transactions are allowed.
Storage writers blocked by the relation barrier are allowed; older Data API
transactions and any unresolved export cleanup lease are not.
"""
    return PROFILE + """do $media_drain$
declare cleanup_inflight bigint:=0;
begin
  if not pg_has_role(current_user,'pg_read_all_stats','USAGE')
     or current_setting('track_activities') <> 'on' then
    raise exception 'Complete activity visibility required' using errcode='42501';
  end if;
  perform pg_stat_clear_snapshot();
  if to_regclass('family_auth.export_artifact_cleanup') is not null then
    execute 'select count(*) from family_auth.export_artifact_cleanup where cleared_at is null and worker_token is not null'
      into cleanup_inflight;
  end if;
  if cleanup_inflight <> 0
     or exists(select 1 from public.family_export_jobs where locked_at is not null
       or status in ('queued','processing'))
     or exists(select 1 from storage.s3_multipart_uploads)
     or exists(select 1 from pg_prepared_xacts where database=current_database())
     or exists(select 1 from pg_stat_activity a
       where a.datname=current_database() and a.pid <> pg_backend_pid() and a.usename='authenticator'
         and a.xact_start is not null and a.xact_start <=
           (select xact_start from pg_stat_activity where pid=pg_backend_pid())) then
    raise exception 'Media capture drain incomplete' using errcode='55000';
  end if;
end $media_drain$;
"""


def probe_query(nonce, challenge, scope, count, *, window_check=window_assertion, role_guard=ROLE_GUARD):
    if scope not in {'acquired', 'capture_start', 'capture_admit', 'capture_watch',
                     'capture_finish', 'before_migration', 'after_migration', 'before_commit'}:
        raise ValueError('Unsupported media probe scope')
    fields = ','.join(literal(name) + ',' + condition for name, condition in lock_conditions().items())
    return (PROFILE + role_guard + window_check(nonce, count) + drain_assertion()
            + FINAL_REPLY + "select json_build_object('nonce'," + token(nonce) + ",'challenge'," + token(challenge)
            + ",'scope'," + literal(scope) + ",'ledger'," + str(count)
            + ",'pid',pg_backend_pid(),'isolation',current_setting('transaction_isolation'),"
            + "'backend_start',(select backend_start from pg_stat_activity where pid=pg_backend_pid()),"
            + "'xact_start',(select xact_start from pg_stat_activity where pid=pg_backend_pid()),"
            + "'xid',pg_current_xact_id_if_assigned()::text,'drained',true,'locks',json_build_object("
            + fields + '));\n')


def ownership_assertion(identity, count, *, window_check=window_assertion, role_guard=ROLE_GUARD):
    if not isinstance(identity, Identity):
        raise ValueError('Validated media identity required')
    Identity.read(asdict(identity), identity.nonce)
    locks = ' and '.join(lock_conditions().values())
    return (PROFILE + '/* media owner assertion: must execute on the owning session */\n'
            + role_guard + window_check(identity.nonce, count) + drain_assertion()
            + "do $media_owner$ begin if pg_backend_pid() <> " + str(identity.pid)
            + " or (select backend_start from pg_stat_activity where pid=pg_backend_pid()) is distinct from "
            + literal(identity.backend_start) + '::timestamptz'
            + " or (select xact_start from pg_stat_activity where pid=pg_backend_pid()) is distinct from "
            + literal(identity.xact_start) + '::timestamptz'
            + ' or pg_current_xact_id_if_assigned()::text is distinct from ' + literal(identity.xid)
            + ' or not (' + locks + ") then raise exception 'Media owner changed' using errcode='55000';"
            + ' end if; end $media_owner$;\n')


class MediaController:
    """An in-memory lease is never resumable from a saved receipt.

    Channel.request(sql, timeout) must use the same exclusive physical session,
    without reconnect/retry or splitting a batch across sessions. abort() closes
    it, rolling back uncommitted work. The production channel/target adapter is
    still unqualified. Capture.poll/sha256/cancel/quarantine are caller-supplied
    guarded local operations; hashing/cancellation must be bounded and quarantine must
    never turn an incomplete capture into an accepted backup generation.
    """

    _window_check = staticmethod(window_assertion)
    _acquire_transaction = staticmethod(media_barrier.acquire_transaction)
    _role_guard = ROLE_GUARD
    _session_setup = ''

    def __init__(self, channel, nonce, pause_canaries, *, duration=300, max_probe_age=8,
                 heartbeat_interval=1, clock=time.monotonic, sleep=time.sleep):
        token(nonce)
        for value in (duration, max_probe_age, heartbeat_interval):
            if type(value) not in (int, float) or not math.isfinite(value) or value <= 0:
                raise ValueError('Finite positive media time bounds required')
        if duration > 600 or max_probe_age > 30 or heartbeat_interval > min(max_probe_age / 2, 30):
            raise ValueError('Unsupported media time bounds')
        self._channel, self._nonce, self._canaries = channel, nonce, pause_canaries
        self._clock, self._sleep = clock, sleep
        self._duration, self._max_age, self._interval = duration, max_probe_age, heartbeat_interval
        self._phase, self._identity, self._task, self._digest = 'new', None, None, None
        self._ledger, self._seen = 186, set()
        self._last_time = self._started = self._now()
        self._deadline = self._started + duration

    @property
    def phase(self):
        return self._phase

    @property
    def capture_digest(self):
        return self._digest

    def _now(self):
        value = self._clock()
        if type(value) not in (int, float) or not math.isfinite(value):
            raise LeaseFailure('Invalid monotonic clock')
        return value

    def _fail(self, message):
        if self._phase != 'invalid':
            self._phase, self._digest = 'invalid', None
            cleanup_failed = False
            if self._task is not None:
                for name in ('cancel', 'quarantine'):
                    try:
                        getattr(self._task, name)()
                    except Exception:
                        cleanup_failed = True
            try:
                self._channel.abort()
            except Exception:
                cleanup_failed = True
            if cleanup_failed:
                message = 'Media authorization invalid; capture/owner shutdown needs inspection'
        raise LeaseFailure(message)

    def _time(self):
        try:
            now = self._now()
        except Exception:
            self._fail('Invalid monotonic clock')
        if now < self._last_time or now >= self._deadline:
            self._fail('Media lease expired or clock moved backwards')
        self._last_time = now
        return now

    def _require(self, *phases):
        if self._phase in ('invalid', 'committed', 'closed'):
            raise LeaseFailure('Media controller is terminal')
        if self._phase not in phases:
            self._fail('Media operation out of order')
        self._time()

    def _challenge(self):
        for _ in range(3):
            value = secrets.token_hex(16)
            token(value)
            if value not in self._seen:
                self._seen.add(value)
                return value
        self._fail('Media probe challenge reused')

    def _request(self, sql):
        started = self._time()
        try:
            response = self._channel.request(PROFILE + sql, min(self._max_age, self._deadline - started))
        except Exception:
            self._fail('Media owner request failed; outcome must be inspected')
        if self._time() - started > self._max_age:
            self._fail('Media owner response is stale')
        return response

    def _accept(self, response, challenge, scope, count):
        try:
            identity = Identity.read(response, self._nonce)
            valid = (identity == self._identity and response.get('challenge') == challenge
                     and response.get('scope') == scope and type(response.get('ledger')) is int
                     and response['ledger'] == count and response.get('isolation') == 'read committed'
                     and response.get('drained') is True and isinstance(response.get('locks'), dict)
                     and set(response['locks']) == set(TABLES)
                     and all(value is True for value in response['locks'].values()))
        except Exception:
            valid = False
        if not valid:
            self._fail('Media owner, locks, drain or challenge changed')

    def _probe(self, scope):
        challenge = self._challenge()
        response = self._request(probe_query(self._nonce, challenge, scope, self._ledger,
                                             window_check=self._window_check, role_guard=self._role_guard))
        self._accept(response, challenge, scope, self._ledger)

    def _pause(self):
        started = self._time()
        try:
            canaries = self._canaries()
        except Exception:
            self._fail('Fresh API pause canaries unavailable')
        if self._time() - started > self._max_age:
            self._fail('API pause canaries are stale')
        if canaries != {name: (503, 'PT503') for name in ('anon', 'member', 'service')}:
            self._fail('Fresh API pause canaries refused capture or mutation')

    def acquire(self):
        self._require('new')
        # Observe API closure before beginning the owner transaction. The drain
        # cutoff can then conservatively include every older API transaction.
        self._pause()
        # DISCARD ALL is forbidden inside a transaction block. An already used
        # transaction (even read-only/unassigned) must not become a new lease.
        response = self._request('discard all;\n' + PROFILE + self._session_setup + self._acquire_transaction(self._nonce))
        try:
            self._identity = Identity.read(response, self._nonce)
            if response.get('media_barrier_ready') is not True or response.get('isolation') != 'read committed':
                raise ValueError('Media barrier not acquired')
        except Exception:
            self._fail('Invalid media acquisition receipt')
        self._probe('acquired')
        self._phase = 'held'

    def capture(self, start_task):
        self._require('held')
        self._probe('capture_start')
        self._pause()
        self._probe('capture_admit')
        try:
            self._task = start_task()
            self._phase = 'capturing'
            while self._task.poll() is None:
                self._sleep(self._interval)
                self._pause()
                self._probe('capture_watch')
            if self._task.poll() != 0:
                self._fail('Capture child failed')
            digest = self._task.sha256()
            self._time()
            if not isinstance(digest, str) or not re.fullmatch('[0-9a-f]{64}', digest):
                self._fail('Invalid completed capture digest')
            self._pause()
            self._probe('capture_finish')
            self._digest, self._phase = digest, 'captured'
        except LeaseFailure:
            raise
        except Exception:
            self._fail('Capture failed or was interrupted')
        return self._digest

    def apply_qualified_five_file_group(self, root):
        """Historical qualification only; never substitutes for the seven-file release."""
        return self._apply_group(root, media_barrier.migration_group, 191)

    def _apply_group(self, root, build_group, target):
        """Shared owner-loss machinery; a release subclass supplies its pinned recipes."""
        self._require('captured')
        self._pause()
        self._probe('before_migration')
        try:
            group = build_group(root, self._nonce)
        except Exception:
            self._fail('Qualified migration source changed')
        challenge = self._challenge()
        response = self._request(ownership_assertion(self._identity, 186, window_check=self._window_check, role_guard=self._role_guard) + group
                                 + probe_query(self._nonce, challenge, 'after_migration', target,
                                               window_check=self._window_check, role_guard=self._role_guard))
        self._accept(response, challenge, 'after_migration', target)
        self._ledger, self._phase = target, 'migrated'

    def commit_qualified_group(self):
        return self._commit_group(191)

    def _commit_group(self, target):
        self._require('migrated')
        if self._ledger != target:
            self._fail('Migration group does not match commit profile')
        self._pause()
        self._probe('before_commit')
        challenge = self._challenge()
        sql = (ownership_assertion(self._identity, target, window_check=self._window_check, role_guard=self._role_guard) + 'commit;\n'
               + self._role_guard + self._window_check(self._nonce, target)
               + FINAL_REPLY + "select json_build_object('scope','commit_ack','nonce'," + token(self._nonce)
               + ",'challenge'," + token(challenge) + ",'pid',pg_backend_pid(),"
               + "'backend_start',(select backend_start from pg_stat_activity where pid=pg_backend_pid()),"
               + "'ledger'," + str(target) + ");\n")
        response = self._request(sql)
        if (not isinstance(response, dict) or response.get('scope') != 'commit_ack'
                or response.get('nonce') != self._nonce or response.get('challenge') != challenge
                or type(response.get('pid')) is not int or response['pid'] != self._identity.pid
                or response.get('backend_start') != self._identity.backend_start
                or type(response.get('ledger')) is not int or response['ledger'] != target):
            self._fail('Commit acknowledgement uncertain; keep API paused and inspect forward')
        self._phase = 'committed'
        return {'committed': True, 'schema': target, 'capture_sha256': self._digest}

    def close(self):
        """Abort uncommitted work without reopening API admissions."""
        if self._phase not in ('committed', 'invalid', 'closed'):
            try:
                self._fail('Media controller closed')
            except LeaseFailure:
                pass
        self._channel.abort()
        if self._phase != 'committed':
            self._phase = 'closed'
