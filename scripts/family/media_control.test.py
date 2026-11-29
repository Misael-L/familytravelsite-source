import copy
from pathlib import Path
import re
import sys
import tempfile
import unittest

sys.path.insert(0, str(Path(__file__).parent))
import media_control as m

ROOT = Path(__file__).resolve().parents[2]
NONCE = 'ab' * 16
IDENTITY = {'nonce': NONCE, 'pid': 321, 'backend_start': '2026-11-28T10:00:00+00:00',
            'xact_start': '2026-11-28T10:01:00+00:00', 'xid': '7654'}
CANARIES = {name: (503, 'PT503') for name in ('anon', 'member', 'service')}


class Clock:
    def __init__(self): self.now = 0
    def __call__(self): return self.now
    def tick(self, seconds): self.now += seconds


class Channel:
    def __init__(self): self.aborted = False; self.mutate = None; self.sql = []; self.last = None
    def request(self, sql, timeout):
        self.sql.append(sql)
        if 'media_barrier_ready' in sql:
            data = {**IDENTITY, 'media_barrier_ready': True, 'isolation': 'read committed'}
        else:
            scope = re.findall(r"'scope','([a-z_]+)'", sql)[-1]
            challenge = re.findall(r"'challenge','([a-f0-9]{32})'", sql)[-1]
            count = int(re.findall(r"'ledger',([0-9]+)", sql)[-1])
            data = {**IDENTITY, 'scope': scope, 'challenge': challenge, 'ledger': count,
                    'isolation': 'read committed', 'drained': True,
                    'locks': {name: True for name in m.TABLES}}
        previous, self.last = self.last, copy.deepcopy(data)
        return self.mutate(copy.deepcopy(data), previous) if self.mutate else data
    def abort(self): self.aborted = True


class Capture:
    def __init__(self, pending=0, status=0, digest='a' * 64):
        self.pending, self.status, self.digest = pending, status, digest
        self.cancelled = self.quarantined = False
    def poll(self):
        if self.pending:
            self.pending -= 1
            return None
        return self.status
    def sha256(self): return self.digest
    def cancel(self): self.cancelled = True
    def quarantine(self): self.quarantined = True


class MediaLeaseContract(unittest.TestCase):
    def setup_controller(self, **options):
        self.clock, self.channel = Clock(), Channel()
        self.controller = m.MediaController(self.channel, NONCE, lambda: copy.deepcopy(CANARIES),
            clock=self.clock, sleep=self.clock.tick, **options)
        return self.controller

    def test_healthy_capture_five_file_group_and_commit(self):
        c = self.setup_controller(); c.acquire(); task = Capture(pending=2)
        self.assertEqual(c.capture(lambda: task), 'a' * 64)
        c.apply_qualified_five_file_group(ROOT)
        result = c.commit_qualified_group()
        self.assertEqual(result, {'committed': True, 'schema': 191, 'capture_sha256': 'a' * 64})
        self.assertEqual(c.phase, 'committed')
        self.assertFalse(task.quarantined)
        commit_sql = self.channel.sql[-1]
        self.assertLess(commit_sql.index('do $media_owner$'), commit_sql.index('commit;'))

    def test_terminal_commit_cannot_authorize_another_operation(self):
        c = self.setup_controller(); c.acquire(); c.capture(Capture)
        c.apply_qualified_five_file_group(ROOT); c.commit_qualified_group()
        for action in (c.acquire, lambda: c.capture(Capture), lambda: c.apply_qualified_five_file_group(ROOT), c.commit_qualified_group):
            with self.assertRaises(m.LeaseFailure): action()
        self.assertEqual(c.phase, 'committed')

    def test_capture_and_migration_order_cannot_be_skipped(self):
        for phase in ('new', 'held'):
            for action in ('migration', 'commit'):
                with self.subTest(phase=phase, action=action):
                    c = self.setup_controller()
                    if phase == 'held': c.acquire()
                    with self.assertRaises(m.LeaseFailure):
                        c.apply_qualified_five_file_group(ROOT) if action == 'migration' else c.commit_qualified_group()
                    self.assertEqual(c.phase, 'invalid')
                    self.assertTrue(self.channel.aborted)

    def test_every_owner_identity_field_is_pinned(self):
        mutations = {'nonce': 'cd' * 16, 'pid': 322, 'backend_start': '2026-11-28T10:00:01+00:00',
                     'xact_start': '2026-11-28T10:01:01+00:00', 'xid': '7655'}
        for field, value in mutations.items():
            with self.subTest(field=field):
                c = self.setup_controller(); c.acquire(); task = Capture(pending=1)
                def mutate(data, previous):
                    if data.get('scope') == 'capture_watch': data[field] = value
                    return data
                self.channel.mutate = mutate
                with self.assertRaises(m.LeaseFailure): c.capture(lambda: task)
                self.assertTrue(task.cancelled and task.quarantined)
                self.assertIsNone(c.capture_digest)
                self.assertEqual(c.phase, 'invalid')

    def test_missing_or_weak_lock_proof_invalidates_capture(self):
        for name in m.TABLES:
            for value in (False, 1, None):
                with self.subTest(table=name, value=value):
                    c = self.setup_controller(); c.acquire(); task = Capture(pending=1)
                    def mutate(data, previous):
                        if data.get('scope') == 'capture_watch': data['locks'][name] = value
                        return data
                    self.channel.mutate = mutate
                    with self.assertRaises(m.LeaseFailure): c.capture(lambda: task)
                    self.assertTrue(task.quarantined)

    def test_replayed_probe_is_not_a_fresh_owner_receipt(self):
        c = self.setup_controller(); c.acquire(); task = Capture(pending=1)
        self.channel.mutate = lambda data, previous: previous if data.get('scope') == 'capture_watch' else data
        with self.assertRaises(m.LeaseFailure): c.capture(lambda: task)
        self.assertTrue(task.quarantined)

    def test_wrong_challenge_scope_ledger_or_drain_is_refused(self):
        for change in ({'challenge': 'de' * 16}, {'scope': 'before_commit'}, {'ledger': 193},
                       {'ledger': True}, {'drained': False}, {'drained': 1}, {'isolation': 'repeatable read'}):
            with self.subTest(change=change):
                c = self.setup_controller(); c.acquire()
                self.channel.mutate = lambda data, previous: {**data, **change}
                with self.assertRaises(m.LeaseFailure): c.capture(Capture)
                self.assertTrue(self.channel.aborted)

    def test_response_timeout_and_slow_response_invalidate_authorization(self):
        for kind in ('timeout', 'stale'):
            c = self.setup_controller(); c.acquire(); task = Capture(pending=1)
            def mutate(data, previous):
                if data.get('scope') == 'capture_watch':
                    if kind == 'timeout': raise TimeoutError('fixture')
                    self.clock.tick(9)
                return data
            self.channel.mutate = mutate
            with self.assertRaises(m.LeaseFailure): c.capture(lambda: task)
            self.assertTrue(task.cancelled and task.quarantined)

    def test_deadline_cannot_be_extended_by_healthy_probes(self):
        c = self.setup_controller(duration=2); c.acquire(); task = Capture(pending=5)
        with self.assertRaises(m.LeaseFailure): c.capture(lambda: task)
        self.assertTrue(task.cancelled and task.quarantined)

    def test_bad_or_rewound_clock_is_terminal(self):
        for value in (-1, float('inf'), float('nan'), True):
            c = self.setup_controller(); c.acquire(); self.clock.now = value
            with self.assertRaises(m.LeaseFailure): c.capture(Capture)
            self.assertTrue(self.channel.aborted)

    def test_invalid_time_bounds_never_open_a_channel(self):
        for field, value in (('duration', 0), ('duration', 601), ('max_probe_age', 31),
                             ('heartbeat_interval', 10), ('duration', True), ('duration', float('inf'))):
            with self.assertRaises(ValueError): self.setup_controller(**{field: value})
            self.assertEqual(self.channel.sql, [])

    def test_missing_or_stale_API_canaries_prevent_starting_capture(self):
        for mode in ('missing', 'wrong_error', 'slow'):
            c = self.setup_controller(); c.acquire(); started = []
            def canaries():
                if mode == 'slow': self.clock.tick(9); return CANARIES
                if mode == 'wrong_error': return {name: (503, 'upstream_error') for name in CANARIES}
                return {'anon': (503, 'PT503')}
            c._canaries = canaries
            with self.assertRaises(m.LeaseFailure): c.capture(lambda: started.append(True))
            self.assertEqual(started, [])

    def test_pause_drift_after_capture_cannot_authorize_mutation(self):
        c = self.setup_controller(); c.acquire(); task = Capture(); c.capture(lambda: task)
        c._canaries = lambda: {name: (200, None) for name in CANARIES}
        with self.assertRaises(m.LeaseFailure): c.apply_qualified_five_file_group(ROOT)
        self.assertTrue(task.quarantined and self.channel.aborted)
        self.assertFalse(any('insert into supabase_migrations.schema_migrations' in sql for sql in self.channel.sql))

    def test_failed_capture_or_invalid_digest_cannot_authorize_migration(self):
        for task in (Capture(status=1), Capture(digest='short'), Capture(digest=None)):
            c = self.setup_controller(); c.acquire()
            with self.assertRaises(m.LeaseFailure): c.capture(lambda: task)
            with self.assertRaises(m.LeaseFailure): c.apply_qualified_five_file_group(ROOT)
            self.assertTrue(task.quarantined)

    def test_owner_loss_during_hashing_cannot_accept_capture(self):
        c = self.setup_controller(); c.acquire(); task = Capture()
        def digest():
            self.channel.mutate = lambda data, previous: {**data, 'xid': '9999'}
            return 'a' * 64
        task.sha256 = digest
        with self.assertRaises(m.LeaseFailure): c.capture(lambda: task)
        self.assertTrue(task.quarantined)
        self.assertIsNone(c.capture_digest)

    def test_cleanup_errors_never_restore_authorization(self):
        c = self.setup_controller(); c.acquire(); task = Capture(status=1)
        task.cancel = lambda: (_ for _ in ()).throw(RuntimeError('fixture'))
        with self.assertRaises(m.LeaseFailure): c.capture(lambda: task)
        self.assertTrue(task.quarantined and self.channel.aborted)
        self.assertEqual(c.phase, 'invalid')

    def test_invalid_capture_handle_still_aborts_the_owner(self):
        c = self.setup_controller(); c.acquire()
        with self.assertRaises(m.LeaseFailure): c.capture(object)
        self.assertTrue(self.channel.aborted)
        self.assertEqual(c.phase, 'invalid')

    def test_changed_migration_source_is_refused_before_group_execution(self):
        c = self.setup_controller(); c.acquire(); task = Capture(); c.capture(lambda: task)
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory); path = root / 'supabase/migrations'; path.mkdir(parents=True)
            for name in m.media_barrier.FILES:
                (path/name).write_bytes((ROOT/'supabase/migrations'/name).read_bytes())
            changed = path/next(iter(m.media_barrier.FILES)); changed.write_bytes(changed.read_bytes()+b'-- changed\n')
            with self.assertRaises(m.LeaseFailure): c.apply_qualified_five_file_group(root)
        self.assertFalse(any('insert into supabase_migrations.schema_migrations' in sql for sql in self.channel.sql))
        self.assertTrue(task.quarantined)

    def test_unknown_commit_result_never_retries_or_reopens(self):
        c = self.setup_controller(); c.acquire(); task = Capture(); c.capture(lambda: task)
        c.apply_qualified_five_file_group(ROOT)
        def lost(data, previous):
            if data.get('scope') == 'commit_ack': raise ConnectionError('lost after commit')
            return data
        self.channel.mutate = lost
        with self.assertRaises(m.LeaseFailure): c.commit_qualified_group()
        self.assertTrue(task.quarantined)
        self.assertEqual(c.phase, 'invalid')
        self.assertEqual(sum("'scope','commit_ack'" in sql for sql in self.channel.sql), 1)
        with self.assertRaises(m.LeaseFailure): c.commit_qualified_group()

    def test_receipt_validation_rejects_ambiguous_ids_and_unzoned_timestamps(self):
        for change in ({'pid': True}, {'xid': None}, {'xid': str(2**64)},
                       {'xact_start': '2026-11-28T10:00:00'}, {'nonce': 'x' * 32}):
            with self.assertRaises(ValueError): m.Identity.read({**IDENTITY, **change}, NONCE)
        with self.assertRaises(ValueError): m.ownership_assertion(IDENTITY, 186)


if __name__ == '__main__': unittest.main()
