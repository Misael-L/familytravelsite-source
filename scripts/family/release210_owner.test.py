"""Schema210-only contracts; native TLS/HTTP qualification is separate."""
from pathlib import Path
import copy
import runpy
import sys
import unittest

sys.path.insert(0, str(Path(__file__).parent))
import release210_media as media
import release210_recovery as recovery
from release210_operator import ReleaseOperator as P
from release195_operator import ReleaseOperator as Old
from media_control import LeaseFailure

f = runpy.run_path(str(Path(__file__).with_name('media_control.test.py')))
ROOT, NONCE, CANARIES = f['ROOT'], f['NONCE'], f['CANARIES']


class OwnerContract(unittest.TestCase):
    def controller(self, **options):
        self.clock, self.channel = f['Clock'](), f['Channel']()
        return media.ReleaseController(self.channel, NONCE, lambda: copy.deepcopy(CANARIES),
            operator=P.CLI, clock=self.clock, sleep=self.clock.tick, **options)

    def captured(self):
        c = self.controller(); c.acquire(); self.task = f['Capture']()
        c.capture(lambda: self.task)
        return c

    def test_baseline195_and_target210_share_one_owner(self):
        c = self.captured()
        self.assertEqual(c._ledger, 195)
        c.apply_release_group(ROOT)
        self.assertEqual(c._ledger, 210)
        result = c.commit_release_group()
        self.assertEqual(result['schema'], 210)
        self.assertEqual(c.phase, 'committed')
        self.assertTrue(all('family_release210' in sql for sql in self.channel.sql))
        self.assertTrue('do $media_owner$' in self.channel.sql[-1])
        self.assertTrue('commit;' in self.channel.sql[-1])

    def test_old_operator_is_refused(self):
        with self.assertRaises(ValueError):
            media.ReleaseController(None, NONCE, None, operator=Old.CLI)
        with self.assertRaises(ValueError):
            media.acquire_transaction(NONCE, operator='cli-postgres-210')

    def test_old_methods_are_terminal(self):
        for name in ('apply_qualified_five_file_group', 'commit_qualified_group'):
            c = self.captured()
            if name.startswith('commit'):
                c.apply_release_group(ROOT)
            with self.assertRaises(LeaseFailure):
                getattr(c, name)(ROOT) if name.startswith('apply') else getattr(c, name)()
            self.assertEqual(c.phase, 'invalid')
            self.assertTrue(self.task.quarantined)

    def test_owner_substitution_invalidates_capture(self):
        c = self.captured()
        self.channel.mutate = lambda row, previous: {**row, 'pid': row['pid'] + 1}
        with self.assertRaises(LeaseFailure): c.apply_release_group(ROOT)
        self.assertTrue(self.task.quarantined)
        self.assertIsNone(c.capture_digest)

    def test_partial_http_pause_is_refused(self):
        c = self.controller(); c._canaries = lambda: {**CANARIES, 'member': (200, None)}
        with self.assertRaises(LeaseFailure): c.acquire()
        self.assertEqual(self.channel.sql, [])

    def test_uncertain_commit_cannot_be_retried(self):
        c = self.captured(); c.apply_release_group(ROOT)
        self.channel.mutate = lambda row, previous: {**row, 'challenge': '0' * 32}
        with self.assertRaises(LeaseFailure): c.commit_release_group()
        self.assertTrue(self.task.quarantined)
        before = len(self.channel.sql)
        with self.assertRaises(LeaseFailure): c.commit_release_group()
        self.assertEqual(len(self.channel.sql), before)

    def test_expired_owner_does_not_run_sql(self):
        c = self.captured(); before = len(self.channel.sql); self.clock.tick(301)
        with self.assertRaises(LeaseFailure): c.apply_release_group(ROOT)
        self.assertEqual(len(self.channel.sql), before)
        self.assertTrue(self.task.quarantined)


class RecoveryContract(unittest.TestCase):
    def test_checkpoint_only_exact_release_outcomes(self):
        for count in (195, 210):
            sql = recovery.context_receipt(NONCE, count)
            self.assertIn('family_release210', sql)
            self.assertIn('CLI_context_checkpoint', sql)
        for count in (186, 194, 196, 209, 211, True, '195'):
            with self.assertRaises(ValueError): recovery.context_receipt(NONCE, count)

    def test_recovery_keeps_deadline_and_admissions(self):
        for count in (195, 210):
            sql = recovery.recover_transaction(NONCE, count, 'a' * 64, 0,
                credential_lifetime_seconds=300)
            self.assertIn("'cli-postgres-210'", sql)
            self.assertIn('clock_timestamp()<not_after', sql)
            self.assertIn('recovery_generation=recovery_generation+1', sql)
            self.assertIn('in exclusive mode nowait', sql)
            self.assertNotIn('set not_after', sql)
            self.assertNotIn('alter role', sql.lower())
            self.assertNotIn('cron.alter_job', sql)
            self.assertNotIn('create or replace function', sql)
            self.assertIn("'requires_new_capture'," + str(count == 195).lower(), sql)

    def test_explicit_commitment_and_bounded_generation(self):
        for digest, generation in (('', 0), ('A' * 64, 0), ('a' * 64, -1),
                                   ('a' * 64, 3), ('a' * 64, True)):
            with self.assertRaises(ValueError):
                recovery.recover_transaction(NONCE, 195, digest, generation)
        for generation in range(3):
            self.assertIn('recovery_generation=' + str(generation),
                recovery.recover_transaction(NONCE, 210, 'a' * 64, generation))

    def test_recovery_rejects_partial_schema(self):
        for count in (186, 194, 196, 209, 211, False):
            with self.assertRaises(ValueError):
                recovery.recover_transaction(NONCE, count, 'a' * 64, 0)

    def test_recovery_binds_role_identity_and_extended_expiry(self):
        sql = recovery.recover_transaction(NONCE, 195, 'a' * 64, 0)
        self.assertIn("(previous-'roles') is distinct from (renewed-'roles')", sql)
        self.assertIn('>= (select', sql)
        self.assertIn("r-'rolvaliduntil'", sql)
        self.assertIn("usename='cli_login_postgres' and pid<>pg_backend_pid()", sql)


if __name__ == '__main__': unittest.main()
