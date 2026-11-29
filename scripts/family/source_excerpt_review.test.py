"""Check modified-copy diagnostics against disposable immutable Git history."""
from pathlib import Path
import json
import subprocess
import tempfile
import unittest

from source_excerpt_review import inspect


class ExcerptReview(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory(prefix='family-excerpt-review-')
        self.addCleanup(temp.cleanup)
        self.repo = Path(temp.name)
        self.git('init', '-q')
        self.body = ''.join(
            f'select fixture_column_{i}, original_private_value_{i} from fixture_table_{i} where fixture_owner_{i} = fixture_actor_{i};\n'
            for i in range(6))
        self.put('supabase/migrations/one.sql', self.body)
        self.put('docs/backend-origin/import-manifest.json', json.dumps({
            'origin': {'commit': '1' * 40}, 'files': []}))
        self.put('docs/history.sql', '-- retained historical variant\n' + self.body)
        self.commit()
        self.baseline = self.git('rev-parse', 'HEAD')

    def git(self, *args):
        return subprocess.check_output(['git', '-C', str(self.repo), *args], stderr=subprocess.PIPE,
                                       text=True).strip()

    def put(self, name, body):
        path = self.repo / name
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(body)

    def commit(self):
        self.git('add', '.')
        self.git('-c', 'user.name=Local Fixture', '-c', 'user.email=fixture@example.invalid',
                 '-c', 'commit.gpgsign=false', '-c', 'core.hooksPath=/dev/null', 'commit', '-qm', 'fixture')

    def report(self):
        return inspect('HEAD', self.baseline, repo=self.repo)

    def test_modified_copy_is_reported_without_copied_text_or_publication_permission(self):
        result = self.report()
        self.assertEqual(result['candidate_paths'], 1)
        row = result['matches'][0]
        self.assertEqual(row['retained_path'], 'docs/history.sql')
        self.assertEqual(row['protected_path'], 'supabase/migrations/one.sql')
        self.assertTrue(row['identical_to_comparison_baseline'])
        self.assertFalse(result['eligible_for_publication'])
        self.assertFalse(result['publication_guard_changed'])
        self.assertNotIn('fixture_column_0', json.dumps(result))

    def test_whitespace_changes_do_not_hide_overlap(self):
        self.put('docs/history.sql', self.body.replace(', ', ',   ').replace(' from ', '   from\t'))
        self.commit()
        row = self.report()['matches'][0]
        self.assertEqual(row['distinct_significant_lines'], 6)
        self.assertFalse(row['identical_to_comparison_baseline'])

    def test_checkout_and_untracked_edits_are_not_review_inputs(self):
        self.put('docs/history.sql', 'dirty checkout without overlap\n')
        self.put('docs/untracked.sql', self.body)
        result = self.report()
        self.assertEqual([r['retained_path'] for r in result['matches']], ['docs/history.sql'])
        self.assertTrue(result['matches'][0]['identical_to_comparison_baseline'])

    def test_exact_copy_stays_in_the_separate_whole_file_inventory(self):
        self.put('docs/exact.sql', self.body)
        self.commit()
        self.assertEqual([r['retained_path'] for r in self.report()['matches']], ['docs/history.sql'])

    def test_repeated_single_line_cannot_inflate_distinct_evidence(self):
        self.put('docs/history.sql', self.body.splitlines()[0] + '\n')
        self.put('docs/repeated.sql', (self.body.splitlines()[0] + '\n') * 20)
        self.commit()
        self.assertEqual(self.report()['candidate_pairs'], 0)

    def test_common_generated_boilerplate_is_not_claimed_as_a_specific_origin(self):
        for i in range(4):
            self.put(f'supabase/migrations/common_{i}.sql', self.body + f'-- source {i}\n')
        self.commit()
        self.assertEqual(self.report()['candidate_pairs'], 0)

    def test_binary_and_large_inputs_are_explicitly_counted_as_unreviewed(self):
        self.put('docs/binary', '\0' + self.body)
        self.put('docs/large', 'x' * 2_000_001)
        self.commit()
        self.assertEqual(self.report()['skipped_binary_invalid_utf8_or_large_files'], 2)

    def test_unsafe_links_are_rejected_without_following_their_target(self):
        blob = self.git('rev-parse', 'HEAD:docs/history.sql')
        self.git('update-index', '--add', '--cacheinfo', '120000', blob, 'docs/link')
        self.git('-c', 'user.name=Local Fixture', '-c', 'user.email=fixture@example.invalid',
                 '-c', 'commit.gpgsign=false', '-c', 'core.hooksPath=/dev/null', 'commit', '-qm', 'link fixture')
        with self.assertRaisesRegex(ValueError, 'Nonregular'):
            self.report()


if __name__ == '__main__':
    unittest.main()
