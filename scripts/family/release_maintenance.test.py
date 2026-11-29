from pathlib import Path
import json
import runpy
import sys
import tempfile
import unittest

sys.path.insert(0, str(Path(__file__).parent))
import release_maintenance as recipes
from release_media import ReleaseController
from media_control import LeaseFailure
from release_operator import ReleaseOperator
from maintenance_replay import ROLE_GUARD

fixture = runpy.run_path(str(Path(__file__).with_name('media_control.test.py')))
ROOT = Path(__file__).resolve().parents[2]
NONCE = fixture['NONCE']


class SevenFileReleaseContract(unittest.TestCase):
    def controller(self):
        self.channel = fixture['Channel']()
        clock = fixture['Clock']()
        return ReleaseController(self.channel, NONCE, lambda: fixture['CANARIES'], clock=clock, sleep=clock.tick)

    def test_exact_release_captures_and_commits193(self):
        c = self.controller(); c.acquire(); c.capture(fixture['Capture'])
        c.apply_release_group(ROOT)
        self.assertEqual(c.commit_release_group()['schema'], 193)
        self.assertEqual(c.phase, 'committed')
        mutations = [sql for sql in self.channel.sql if 'insert into supabase_migrations.schema_migrations' in sql]
        self.assertEqual(len(mutations), 1)
        self.assertEqual(mutations[0].count('insert into supabase_migrations.schema_migrations'), 7)
        self.assertTrue(all('family_release193.window_state' in sql for sql in self.channel.sql))

    def test_historical_methods_cannot_select_a_different_release(self):
        for operation in ['apply', 'commit']:
            c = self.controller(); c.acquire(); task = fixture['Capture'](); c.capture(lambda: task)
            with self.assertRaises(LeaseFailure):
                c.apply_qualified_five_file_group(ROOT) if operation == 'apply' else c.commit_qualified_group()
            self.assertTrue(task.quarantined and self.channel.aborted)

    def test_refused_historical_calls_preserve_a_committed_result(self):
        c = self.controller(); c.acquire(); task = fixture['Capture'](); c.capture(lambda: task)
        c.apply_release_group(ROOT); c.commit_release_group()
        for action in [lambda: c.apply_qualified_five_file_group(ROOT), c.commit_qualified_group]:
            with self.assertRaises(LeaseFailure): action()
            self.assertEqual(c.phase, 'committed')
            self.assertEqual(c.capture_digest, 'a'*64)
            self.assertFalse(task.quarantined)

    def test_all_seven_hashes_and_manifest_are_required_before_mutation(self):
        for changed in [*recipes.FILES, 'manifest']:
            c = self.controller(); c.acquire(); task = fixture['Capture'](); c.capture(lambda: task)
            with tempfile.TemporaryDirectory() as temporary:
                root = Path(temporary); (root/'supabase/migrations').mkdir(parents=True)
                (root/'docs/backend-origin').mkdir(parents=True)
                manifest = json.loads((ROOT/'docs/backend-origin/forward-migrations.json').read_text())
                if changed == 'manifest': manifest['migrations'].pop()
                (root/'docs/backend-origin/forward-migrations.json').write_text(json.dumps(manifest))
                for name in recipes.FILES:
                    body = (ROOT/'supabase/migrations'/name).read_bytes()
                    (root/'supabase/migrations'/name).write_bytes(body + (b'-- drift\n' if name == changed else b''))
                with self.subTest(changed=changed), self.assertRaises(LeaseFailure): c.apply_release_group(root)
            self.assertTrue(task.quarantined)
            self.assertFalse(any('insert into supabase_migrations.schema_migrations' in sql for sql in self.channel.sql))

    def test_unknown193_commit_is_terminal_and_is_never_retried(self):
        c = self.controller(); c.acquire(); task = fixture['Capture'](); c.capture(lambda: task); c.apply_release_group(ROOT)
        def lose(data, previous):
            if data.get('scope') == 'commit_ack': raise ConnectionError('lost acknowledgement')
            return data
        self.channel.mutate = lose
        with self.assertRaises(LeaseFailure): c.commit_release_group()
        with self.assertRaises(LeaseFailure): c.commit_release_group()
        self.assertTrue(task.quarantined)
        self.assertEqual(sum("'scope','commit_ack'" in sql for sql in self.channel.sql), 1)

    def test_reopen_requires_explicit_outcome_and_installed_worker_binding(self):
        for decision in [None, '', 0, 1, 'true']:
            with self.subTest(decision=decision), self.assertRaises(ValueError): recipes.restore_transaction(NONCE, completed_release=decision)
        for binding in [None, '', '0'*64, 'old-worker']:
            with self.subTest(binding=binding), self.assertRaises(ValueError): recipes.restore_transaction(NONCE, completed_release=True, installed_dispatcher_sha256=binding)
        recipes.restore_transaction(NONCE, completed_release=True, installed_dispatcher_sha256=recipes.DISPATCHER_SHA256)
        recipes.restore_transaction(NONCE, completed_release=False)

    def test_window_cannot_accept_a_foreign_or_out_of_scope_count(self):
        for value in [185, 194, True, '193', '193;select 1;']:
            with self.assertRaises(ValueError): recipes.window_assertion(NONCE, value)
        for nonce in ['', 'ab'*15, "';select 1;--"]:
            with self.assertRaises(ValueError): recipes.window_assertion(nonce, 193)

    def test_mutation_and_commit_keep_fresh_owner_assertions(self):
        c = self.controller(); c.acquire(); c.capture(fixture['Capture']); c.apply_release_group(ROOT); c.commit_release_group()
        for sql in self.channel.sql:
            if 'insert into supabase_migrations.schema_migrations' in sql or "'scope','commit_ack'" in sql:
                self.assertIn('do $media_owner$', sql)
                self.assertIn('family_release193.command_state', sql)
                self.assertIn('pg_stat_clear_snapshot()', sql)

    def test_CLI_profile_reaches_every_stage_and_reselects_role_after_discard(self):
        channel, clock = fixture['Channel'](), fixture['Clock']()
        c = ReleaseController(channel, NONCE, lambda: fixture['CANARIES'],
                              operator=ReleaseOperator.CLI, clock=clock, sleep=clock.tick)
        c.acquire(); c.capture(fixture['Capture']); c.apply_release_group(ROOT); c.commit_release_group()
        for sql in channel.sql:
            self.assertIn('do $cli_operator$', sql)
            self.assertIn('operator_context=jsonb_build_object', sql)
            self.assertNotIn(ROLE_GUARD, sql)
        self.assertLess(channel.sql[0].index('discard all;'), channel.sql[0].index('set role postgres;'))
        self.assertLess(channel.sql[0].index('set role postgres;'), channel.sql[0].index('begin isolation'))

    def test_CLI_pause_and_restore_use_the_same_bound_context(self):
        for body in [recipes.pause_transaction(NONCE, 'a'*64, operator=ReleaseOperator.CLI),
                     recipes.restore_transaction(NONCE, completed_release=False, operator=ReleaseOperator.CLI),
                     recipes.restore_transaction(NONCE, completed_release=True,
                        installed_dispatcher_sha256=recipes.DISPATCHER_SHA256, operator=ReleaseOperator.CLI)]:
            self.assertTrue(body.startswith('set role postgres;\nbegin;'))
            self.assertIn(ReleaseOperator.CLI.context, body)
            self.assertIn('do $cli_operator$', body)

    def test_profile_choice_is_closed_without_changing_historical_direct_default(self):
        for profile in [None, 'cli-postgres-193', True, object()]:
            with self.assertRaises(ValueError): recipes.pause_transaction(NONCE, 'a'*64, operator=profile)
            with self.assertRaises(ValueError): recipes.migration_group(ROOT, NONCE, operator=profile)
            with self.assertRaises(ValueError): ReleaseController(None, NONCE, None, operator=profile)
        self.assertIn(ROLE_GUARD, recipes.pause_transaction(NONCE, 'a'*64))
        self.assertIn(ROLE_GUARD, recipes.migration_group(ROOT, NONCE))

    def test_whole_migration_batch_timeout_is_terminal_even_when_last_reply_is_valid(self):
        channel, clock = fixture['Channel'](), fixture['Clock']()
        c = ReleaseController(channel, NONCE, lambda: fixture['CANARIES'],
                              operator=ReleaseOperator.CLI, clock=clock, sleep=clock.tick)
        c.acquire(); task = fixture['Capture'](); c.capture(lambda: task)
        def delayed(data, previous):
            if data.get('scope') == 'after_migration': clock.tick(9)
            return data
        channel.mutate = delayed
        with self.assertRaises(LeaseFailure): c.apply_release_group(ROOT)
        self.assertTrue(channel.aborted and task.quarantined)
        self.assertFalse(any("'scope','commit_ack'" in sql for sql in channel.sql))

    def test_remaining_lease_bounds_the_whole_batch(self):
        channel, clock = fixture['Channel'](), fixture['Clock']()
        c = ReleaseController(channel, NONCE, lambda: fixture['CANARIES'], duration=2,
                              operator=ReleaseOperator.CLI, clock=clock, sleep=clock.tick)
        c.acquire(); task = fixture['Capture'](); c.capture(lambda: task)
        base = channel.request
        def delayed(sql, timeout):
            if 'insert into supabase_migrations' in sql:
                self.assertLessEqual(timeout, 2)
                clock.tick(3)
            return base(sql, timeout)
        channel.request = delayed
        with self.assertRaises(LeaseFailure): c.apply_release_group(ROOT)
        self.assertTrue(channel.aborted and task.quarantined)


if __name__ == '__main__': unittest.main()
