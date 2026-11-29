from pathlib import Path
import sys
import unittest

sys.path.insert(0, str(Path(__file__).parent))
import release_recovery as recovery
import release_maintenance as release
from release_operator import ReleaseOperator
from channel_protocol import FINAL_REPLY

NONCE = 'ab' * 16


class RecoveryRecipeContract(unittest.TestCase):
    def test_only_complete_transaction_outcomes_and_bounded_generations_are_allowed(self):
        for count in [185, 187, 191, 192, 194, True, '193']:
            with self.subTest(count=count), self.assertRaises(ValueError):
                recovery.recover_transaction(NONCE, count, 'a'*64, 0)
        for generation in [-1, 3, True, '0', None]:
            with self.subTest(generation=generation), self.assertRaises(ValueError):
                recovery.recover_transaction(NONCE, 193, 'a'*64, generation)

    def test_private_prior_receipt_and_nonce_must_be_well_formed(self):
        for digest in ['', 'a'*63, 'A'*64, "';select 1;", None]:
            with self.assertRaises(ValueError): recovery.recover_transaction(NONCE, 186, digest, 0)
        for nonce in ['', 'ab'*15, "';select 1;"]:
            with self.assertRaises(ValueError): recovery.recover_transaction(nonce, 186, 'a'*64, 0)

    def test_recovery_remains_paused_and_never_replays_or_changes_credentials(self):
        for count in [186, 193]:
            sql = recovery.recover_transaction(NONCE, count, 'a'*64, 0)
            self.assertEqual(sql.count(FINAL_REPLY), 1)
            body, reply = sql.split(FINAL_REPLY)
            self.assertIn('commit;', body)
            self.assertTrue(reply.startswith('select '))
            self.assertIn("'admissions_paused',true", reply)
            for forbidden in ['insert into supabase_migrations', 'alter role', 'cron.alter_job',
                              'drop policy', 'pg_terminate_backend', 'pg_cancel_backend']:
                self.assertNotIn(forbidden, sql.lower())

    def test_normal_profile_stays_strict_after_recovery_seam_is_added(self):
        sql = release.window_assertion(NONCE, 193, operator=ReleaseOperator.CLI)
        self.assertIn('operator_context=' + ReleaseOperator.CLI.context, sql)
        self.assertIn('do $cli_operator$', sql)
        self.assertNotIn('previous_sha256', sql)


if __name__ == '__main__': unittest.main()
