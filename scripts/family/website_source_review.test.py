"""Exercise private review extraction against disposable, real Git trees."""
from pathlib import Path
import hashlib
import json
import shutil
import subprocess
import sys
import tempfile
import unittest

sys.path.insert(0, str(Path(__file__).parent))
import website_source_review as review


class ReviewExtract(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory(prefix='family-source-review-test-')
        self.addCleanup(self.temp.cleanup)
        self.base = Path(self.temp.name)
        self.repo = self.base / 'repo'
        self.repo.mkdir()
        self.git('init', '-q')
        self.policy = json.loads(Path(__file__).with_name('website-source-review-policy.json').read_text())
        for name in self.policy['mandatory_files']:
            self.put(name, 'fixture source: ' + name + '\n')
        self.put('supabase/migrations/one.sql', 'private database implementation\n')
        self.put('docs/backend-origin/LICENSE', 'private origin; distribution requires permission\n')
        self.put('docs/backend-origin/import-manifest.json', json.dumps({
            'origin': {'commit': '1' * 40},
            'files': [{'destination_path': 'docs/imported-private.md'}]
        }))
        self.put('docs/imported-private.md', 'private imported design\n')
        self.put('docs/history/one.sql', 'private database implementation\n')
        self.put('docs/history/changed.sql', 'modified excerpt; remains for separate review\n')
        self.put('client/src/contracts.ts', 'public browser API contract\n')
        self.put('family-backend/src/sdk.ts', 'public browser SDK source\n')
        self.put('scripts/build-web.sh', '#!/bin/sh\nexit 0\n', executable=True)
        self.put('.retained-file', 'keep unrecognized files by default\n')
        self.put('untracked.txt', 'never include untracked data\n')
        self.put(self.policy['private_plan']['path'], 'private fixture operational plan\n')
        self.policy['private_plan']['sha256'] = hashlib.sha256(b'private fixture operational plan\n').hexdigest()
        self.write_policy()
        self.git('add', '.')
        self.git('reset', '--', 'untracked.txt')
        self.commit()

    def git(self, *args):
        return subprocess.check_output(['git', '-C', str(self.repo), *args], stderr=subprocess.PIPE).decode().strip()

    def put(self, name, body, executable=False):
        path = self.repo / name
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(body)
        path.chmod(0o755 if executable else 0o644)

    def write_policy(self):
        self.put(review.POLICY, json.dumps(self.policy))

    def commit(self):
        self.git('-c', 'user.name=Local Fixture', '-c', 'user.email=fixture@example.invalid',
                 '-c', 'commit.gpgsign=false', '-c', 'core.hooksPath=/dev/null', 'commit', '-qm', 'fixture')

    def run_review(self, name='review', **kwargs):
        return review.prepare('HEAD', self.base / name, repo=self.repo, **kwargs)

    def test_exact_tree_default_retention_and_complete_omission_receipt(self):
        # Checkout changes are not source inputs.
        self.put('client/src/contracts.ts', 'dirty uncommitted content\n')
        receipt = self.run_review()
        extract = self.base / 'review/website'
        retained = {row['path']: row for row in receipt['retained_manifest']}
        omitted = {row['path']: row for row in receipt['omission_manifest']}
        tracked = set(self.git('ls-tree', '-r', '--name-only', 'HEAD').splitlines())
        self.assertEqual(set(retained) | set(omitted), tracked)
        self.assertFalse(set(retained) & set(omitted))
        self.assertEqual(set(str(p.relative_to(extract)) for p in extract.rglob('*') if p.is_file()), set(retained))
        self.assertFalse(receipt['eligible_for_publication'])
        self.assertFalse((extract / 'untracked.txt').exists())
        self.assertEqual((extract / 'client/src/contracts.ts').read_text(), 'public browser API contract\n')
        self.assertIn('family-backend/src/sdk.ts', retained)
        self.assertIn('docs/history/changed.sql', retained)
        self.assertIn('.retained-file', retained)
        self.assertEqual(omitted['docs/history/one.sql']['reason'], 'exact_nonempty_private_backend_copy_review_pending')
        self.assertFalse((extract / 'supabase/migrations/one.sql').exists())
        self.assertEqual((self.base / 'review').stat().st_mode & 0o777, 0o700)
        for name, row in retained.items():
            self.assertEqual(hashlib.sha256((extract / name).read_bytes()).hexdigest(), row['sha256'])
            self.assertEqual((extract / name).stat().st_mode & 0o777, 0o755 if row['mode'] == '100755' else 0o644)

    def test_reference_preserves_original_private_license_but_excludes_plan(self):
        self.run_review(with_private_reference=True)
        reference = self.base / 'review/private-reference'
        self.assertEqual((reference / 'docs/backend-origin/LICENSE').read_bytes(),
                         (self.repo / 'docs/backend-origin/LICENSE').read_bytes())
        self.assertTrue((reference / 'supabase/migrations/one.sql').is_file())
        self.assertFalse((reference / self.policy['private_plan']['path']).exists())

    def test_export_ignore_cannot_remove_build_source(self):
        self.put('.gitattributes', 'client/src/contracts.ts export-ignore\n')
        self.git('add', '.gitattributes')
        self.commit()
        self.run_review()
        self.assertTrue((self.base / 'review/website/client/src/contracts.ts').is_file())

    def test_required_browser_source_cannot_be_omitted_as_private_copy(self):
        self.put('family-backend/src/copy.ts', 'private database implementation\n')
        self.git('add', 'family-backend/src/copy.ts')
        self.commit()
        with self.assertRaisesRegex(ValueError, 'intersects required website source'):
            self.run_review()
        self.assertFalse((self.base / 'review').exists())

    def test_missing_mandatory_source_refuses_review(self):
        self.git('rm', 'package-lock.json')
        self.commit()
        with self.assertRaisesRegex(ValueError, 'Mandatory source missing'):
            self.run_review()

    def test_changed_private_plan_hash_or_executable_bit_refuses_and_cleans_output(self):
        for mode in ('content', 'executable'):
            with self.subTest(mode=mode):
                plan = self.policy['private_plan']['path']
                self.put(plan, 'changed private plan\n' if mode == 'content' else 'private fixture operational plan\n',
                         executable=(mode == 'executable'))
                self.git('add', plan)
                self.commit()
                with self.assertRaisesRegex(ValueError, 'Private plan changed'):
                    self.run_review()
                self.assertFalse((self.base / 'review').exists())

    def test_nonregular_or_nonportable_trees_refuse_before_output(self):
        for name, content in [('docs/unsafe\\name', 'backslash'), ('docs/unsafe\nname', 'newline'),
                              ('docs/Case', 'first'), ('docs/case', 'second')]:
            # Use Git's index directly so this also works on case-insensitive filesystems.
            blob = subprocess.check_output(['git', '-C', str(self.repo), 'hash-object', '-w', '--stdin'],
                                           input=content.encode()).decode().strip()
            self.git('update-index', '--add', '--cacheinfo', '100644', blob, name)
            self.commit()
            if name == 'docs/Case':
                continue
            with self.assertRaises(ValueError):
                self.run_review()
            self.assertFalse((self.base / 'review').exists())
            self.git('update-index', '--force-remove', name)
            self.commit()

    def test_symlink_and_gitlink_are_not_followed(self):
        for mode, oid in [('120000', self.git('rev-parse', 'HEAD:NOTICE.md')),
                          ('160000', self.git('rev-parse', 'HEAD'))]:
            self.git('update-index', '--add', '--cacheinfo', mode, oid, 'docs/unsafe-link')
            self.commit()
            with self.assertRaisesRegex(ValueError, 'Nonregular'):
                self.run_review()
            self.assertFalse((self.base / 'review').exists())
            self.git('update-index', '--force-remove', 'docs/unsafe-link')
            self.commit()

    def test_existing_directory_file_or_symlink_is_never_modified(self):
        output = self.base / 'review'
        for kind in ('directory', 'file', 'symlink'):
            with self.subTest(kind=kind):
                if kind == 'directory':
                    output.mkdir()
                    (output / 'keep').write_text('untouched')
                elif kind == 'file':
                    output.write_text('untouched')
                else:
                    output.symlink_to(self.base / 'absent')
                with self.assertRaises(FileExistsError):
                    self.run_review()
                if kind == 'directory':
                    self.assertEqual((output / 'keep').read_text(), 'untouched')
                    (output / 'keep').unlink()
                    output.rmdir()
                else:
                    if kind == 'file':
                        self.assertEqual(output.read_text(), 'untouched')
                    else:
                        self.assertTrue(output.is_symlink())
                    output.unlink()

    def test_review_stays_outside_checkout_and_never_accepts_public_policy(self):
        with self.assertRaisesRegex(ValueError, 'outside the source checkout'):
            review.prepare('HEAD', self.repo / 'review', repo=self.repo)
        self.policy['eligible_for_publication'] = True
        self.write_policy()
        self.git('add', review.POLICY)
        self.commit()
        with self.assertRaisesRegex(ValueError, 'private review policy'):
            self.run_review()

    def test_committed_policy_overrides_dirty_policy(self):
        self.policy['eligible_for_publication'] = True
        self.write_policy()
        self.assertFalse(self.run_review()['eligible_for_publication'])

    def test_sha256_git_objects_are_verified(self):
        other = self.base / 'sha256-repo'
        shutil.copytree(self.repo, other, ignore=shutil.ignore_patterns('.git'))
        self.repo = other
        self.git('init', '-q', '--object-format=sha256')
        self.git('add', '.')
        self.commit()
        receipt = self.run_review()
        self.assertEqual(len(receipt['source_commit']), 64)
        self.assertTrue(all(len(row['blob']) == 64 for row in receipt['retained_manifest']))


if __name__ == '__main__':
    unittest.main()
