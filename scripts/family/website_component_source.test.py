"""Real disposable Git/export/publisher cases. npm is substituted only in sequencing cases."""
from pathlib import Path
import hashlib
import importlib.util
import json
import os
import subprocess
import unittest

from website_component_source import POLICY, REQUIRED_FILES, REQUIRED_PREFIXES, export_component, omission_rows
from website_source_review import encoded, prepare

spec = importlib.util.spec_from_file_location('review_fixture', Path(__file__).with_name('website_source_review.test.py'))
fixtures = importlib.util.module_from_spec(spec)
spec.loader.exec_module(fixtures)
ROOT = Path(__file__).resolve().parents[2]


class FixtureMixin:
    def setUp(self):
        self.init_fixture()

    def init_fixture(self, object_format=None):
        class LocalFixture(fixtures.ReviewExtract):
            def git(self, *args):
                if args == ('init', '-q') and object_format:
                    args = (*args, '--object-format=' + object_format)
                return super().git(*args)
        fixture = LocalFixture()
        fixture.setUp()
        self.addCleanup(fixture.doCleanups)
        self.f = fixture
        self.base, self.repo = fixture.base, fixture.repo
        self.git, self.put = fixture.git, fixture.put
        def commit():
            fixture.git('add', '.')
            fixture.git('reset', '--', 'untracked.txt')
            fixture.commit()
        self.commit = commit
        for name in REQUIRED_FILES:
            if not (self.repo / name).exists():
                self.put(name, 'fixture source: ' + name + '\n')
        self.commit()
        review = prepare('HEAD', self.base / 'scope-review', repo=self.repo)
        rows = omission_rows(review)
        self.policy = {
            'format': 'family-website-publication-policy-v1', 'component': 'website',
            'default_action': 'retain_exact_git_blob_and_executable_bit',
            'required_map_profile': 'maplibre-only-v1', 'mandatory_prefixes': list(REQUIRED_PREFIXES),
            'mandatory_files': list(REQUIRED_FILES), 'exclusions': rows,
        }
        self.save_policy()

    def save_policy(self):
        self.policy['exclusions_sha256'] = hashlib.sha256(encoded(self.policy['exclusions'])).hexdigest()
        self.put(POLICY, json.dumps(self.policy))
        self.commit()

    def export(self, name='component'):
        return export_component(self.repo, 'HEAD', self.base / name)

    def refused(self, expression):
        with self.assertRaisesRegex(ValueError, expression):
            self.export()
        self.assertFalse((self.base / 'component/extract').exists())
        self.assertFalse((self.base / 'component/source-archive.json').exists())


class ComponentExport(FixtureMixin, unittest.TestCase):
    def test_exact_component_keeps_build_source_modes_and_original_private_tree(self):
        source = self.git('rev-parse', 'HEAD')
        private = (self.repo / 'supabase/migrations/one.sql').read_bytes()
        self.put('client/src/contracts.ts', 'dirty checkout\n')
        receipt = self.export()
        tree = self.base / 'component/extract'
        self.assertEqual(receipt['privateCommit'], source)
        self.assertEqual(receipt['requiredMapProfile'], 'maplibre-only-v1')
        self.assertEqual((tree / 'client/src/contracts.ts').read_text(), 'public browser API contract\n')
        self.assertTrue((tree / 'family-backend/src/sdk.ts').exists())
        self.assertEqual((tree / 'scripts/build-web.sh').stat().st_mode & 0o777, 0o755)
        self.assertFalse((tree / 'supabase').exists())
        self.assertFalse((tree / 'docs/history/one.sql').exists())
        self.assertTrue((tree / 'docs/history/changed.sql').exists())
        self.assertFalse((tree / 'untracked.txt').exists())
        self.assertEqual((self.repo / 'supabase/migrations/one.sql').read_bytes(), private)
        self.assertEqual(receipt['sourceFilesRetained'] + len(receipt['omissions']), receipt['trackedFiles'])

    def test_new_private_file_needs_review(self):
        self.put('supabase/functions/new/index.ts', 'new private server implementation\n')
        self.commit()
        self.refused('exclusions changed')

    def test_backend_operator_is_private_only_after_exact_scope_review(self):
        name='scripts/backend/psql_channel.py'
        self.put(name,'fixture database operator, not website build source\n')
        self.commit()
        self.refused('exclusions changed')
        review=prepare('HEAD',self.base/'operator-review',repo=self.repo)
        self.policy['exclusions']=omission_rows(review)
        self.save_policy()
        receipt=self.export('reviewed-operator')
        tree=self.base/'reviewed-operator/extract'
        self.assertFalse((tree/name).exists())
        self.assertTrue((tree/'client/src/contracts.ts').exists())
        self.assertTrue(any(row['path']==name for row in receipt['omissions']))

    def test_changed_private_body_needs_review(self):
        self.put('supabase/migrations/one.sql', 'changed private implementation\n')
        self.commit()
        self.refused('exclusions changed')

    def test_changed_private_mode_needs_review(self):
        (self.repo / 'supabase/migrations/one.sql').chmod(0o755)
        self.commit()
        self.refused('exclusions changed')

    def test_new_historical_copy_is_not_silently_retained(self):
        self.put('docs/extra-copy.sql', 'private database implementation\n')
        self.commit()
        self.refused('exclusions changed')

    def test_unrelated_new_website_source_is_retained(self):
        self.put('client/src/new.ts', 'export const fixture = true;\n')
        self.commit()
        self.export()
        self.assertTrue((self.base / 'component/extract/client/src/new.ts').exists())

    def test_removing_a_policy_entry_cannot_publish_private_material(self):
        self.policy['exclusions'].pop()
        self.save_policy()
        self.refused('exclusions changed')

    def test_even_hash_correct_exclusion_cannot_remove_an_api_contract(self):
        raw = (self.repo / 'client/src/contracts.ts').read_bytes()
        self.policy['exclusions'].append({'path': 'client/src/contracts.ts', 'mode': '100644',
            'bytes': len(raw), 'sha256': hashlib.sha256(raw).hexdigest(), 'reason': 'separate_private_backend_component'})
        self.save_policy()
        self.refused('required website source')

    def test_required_source_root_cannot_be_removed_from_policy(self):
        self.policy['mandatory_prefixes'].remove('client/')
        self.save_policy()
        self.refused('required source root')

    def test_required_build_file_cannot_be_removed_from_policy(self):
        self.policy['mandatory_files'].remove('package-lock.json')
        self.save_policy()
        self.refused('required build material')

    def test_wrong_profile_is_rejected(self):
        self.policy['required_map_profile'] = 'dual-v1'
        self.save_policy()
        self.refused('Unsupported website')

    def test_duplicate_exclusions_cannot_forge_the_review_count(self):
        self.policy['exclusions'].append(self.policy['exclusions'][0])
        self.save_policy()
        self.refused('Duplicate')

    def test_dirty_policy_does_not_change_the_selected_commit(self):
        self.put(POLICY, '{}')
        self.export()
        self.assertTrue((self.base / 'component/extract/NOTICE.md').exists())

    def test_export_filters_cannot_hide_required_source(self):
        self.put('.gitattributes', 'client/src/contracts.ts export-ignore\n')
        self.commit()
        self.export()
        self.assertTrue((self.base / 'component/extract/client/src/contracts.ts').exists())

    def test_manifest_collision_is_rejected(self):
        self.put('RELEASE_MANIFEST.json', '{}')
        self.commit()
        self.refused('conflicts')

    def test_existing_output_is_not_modified(self):
        output = self.base / 'component'
        output.mkdir()
        (output / 'extract').symlink_to(self.repo)
        with self.assertRaisesRegex(ValueError, 'fresh --out'):
            self.export()
        self.assertTrue((output / 'extract').is_symlink())
        self.assertEqual((self.repo / 'client/src/contracts.ts').read_text(), 'public browser API contract\n')

    def test_changed_private_plan_still_refuses(self):
        self.put(self.f.policy['private_plan']['path'], 'changed operational plan')
        self.commit()
        self.refused('Private plan changed')

    def test_sha256_git_objects_are_supported(self):
        self.init_fixture('sha256')
        receipt = self.export()
        self.assertEqual(len(receipt['privateCommit']), 64)


class ComponentPublisher(FixtureMixin, unittest.TestCase):
    def setUp(self):
        super().setUp()
        install_policy = json.loads((ROOT / 'scripts/family/website-dependency-install-policy.json').read_text())
        # npm itself is substituted here; the real installer still validates
        # the exact reviewed hook identities before invoking that substitute.
        self.put('package-lock.json', json.dumps({'lockfileVersion': 3, 'packages': {
            row['path']: {'version': row['version'], 'integrity': row['integrity'], 'hasInstallScript': True}
            for row in install_policy['packages']}}))
        self.commit()
        self.remote = self.base / 'mirror.git'
        subprocess.run(['git', 'init', '-q', '--bare', str(self.remote)], check=True)
        self.shim = self.base / 'shim'
        self.shim.mkdir()
        npm = self.shim / 'npm'
        npm.write_text('''#!/usr/bin/env python3
import json, os, pathlib, sys
with open(os.environ['COMPONENT_BUILD_LOG'], 'a') as f:
 f.write(json.dumps({'cwd':str(pathlib.Path.cwd()),'args':sys.argv[1:], 'profile':os.environ.get('FAMILY_MAP_DISTRIBUTION'),'commit':os.environ.get('FAMILY_SOURCE_COMMIT')})+'\\n')
if os.environ.get('COMPONENT_FAIL'):
 raise SystemExit(9)
if sys.argv[1:]==['run','build:web']:
 p=pathlib.Path('client/dist/assets');p.mkdir(parents=True)
 (p/'map.js').write_text('export const marker="maplibregl-canvas";'+os.environ.get('COMPONENT_EXTRA',''))
 profile=os.environ.get('COMPONENT_PROFILE','maplibre-only-v1')
 (p.parent/'family-map-profile.json').write_text(json.dumps({'format':'family-map-profile-v1','engine_profile':profile}))
''')
        npm.chmod(0o755)
        self.env = {**os.environ, 'PATH': str(self.shim) + os.pathsep + os.environ['PATH'],
            'WORKERS_VERSION_ID': '00000000-0000-4000-8000-000000000001',
            'COMPONENT_BUILD_LOG': str(self.base / 'build.log'), 'FAMILY_MAP_DISTRIBUTION': 'dual-v1',
            'FAMILY_SOURCE_COMMIT': 'b' * 40}
        for key in ['EXPECTED_MAIN_OID', 'SOURCE_MIRROR_REMOTE', 'DEPLOYMENT_ORIGIN', 'WORKERS_BUILD_UUID']:
            self.env.pop(key, None)

    def publish(self, *flags):
        return subprocess.run(['bash', str(ROOT / 'scripts/publish-corresponding-source.sh'),
            '--source-repo', str(self.repo), '--out', str(self.base / 'published'),
            '--remote', str(self.remote), *flags], env=self.env, capture_output=True, text=True)

    def assert_no_remote_refs(self):
        self.assertEqual(subprocess.check_output(['git', '-C', str(self.remote), 'for-each-ref'], text=True), '')

    def test_whole_repository_push_still_refuses_private_backend(self):
        result = self.publish('--push')
        self.assertNotEqual(result.returncode, 0)
        self.assertIn('source/license boundary', result.stdout + result.stderr)
        self.assert_no_remote_refs()

    def test_website_push_requires_verified_build(self):
        result = self.publish('--website-only', '--push')
        self.assertNotEqual(result.returncode, 0)
        self.assertIn('requires --verify-build', result.stdout + result.stderr)
        self.assert_no_remote_refs()

    def test_component_check_records_immutable_source_and_profile(self):
        result = self.publish('--website-only', '--check')
        self.assertEqual(result.returncode, 0, result.stdout + result.stderr)
        manifest = json.loads((self.base / 'published/extract/RELEASE_MANIFEST.json').read_text())
        self.assertEqual(manifest['sourceComponent'], 'website')
        self.assertEqual(manifest['buildEnvironment']['FAMILY_MAP_DISTRIBUTION'], 'maplibre-only-v1')
        self.assertEqual(manifest['buildEnvironment']['FAMILY_SOURCE_COMMIT'], self.git('rev-parse', 'HEAD'))
        self.assertEqual(manifest['privateSourceCommit'], self.git('rev-parse', 'HEAD'))
        self.assertFalse((self.base / 'published/extract/supabase').exists())
        self.assert_no_remote_refs()

    def test_verified_component_pushes_source_only_and_overrides_inherited_identity(self):
        result = self.publish('--website-only', '--push', '--verify-build')
        self.assertEqual(result.returncode, 0, result.stdout + result.stderr)
        rows = [json.loads(line) for line in (self.base / 'build.log').read_text().splitlines()]
        self.assertEqual([r['args'] for r in rows], [
            ['ci', '--ignore-scripts', '--no-audit', '--no-fund'],
            ['rebuild', '--ignore-scripts=false', '--offline', '@swc/core@1.16.22', 'esbuild@0.28.2', 'workerd@1.20261127.1'],
            ['run', 'build:web']])
        self.assertEqual({r['profile'] for r in rows}, {'maplibre-only-v1'})
        self.assertEqual(rows[-1]['commit'], self.git('rev-parse', 'HEAD'))
        paths = subprocess.check_output(['git', '-C', str(self.remote), 'ls-tree', '-r', '--name-only', 'main'], text=True).splitlines()
        self.assertIn('client/src/contracts.ts', paths)
        self.assertFalse(any(p.startswith(('supabase/', 'node_modules/', 'client/dist/')) for p in paths))
        self.assertTrue(subprocess.check_output(['git', '-C', str(self.remote), 'tag'], text=True).strip())

    def test_changed_private_source_cannot_reach_a_remote(self):
        self.put('supabase/migrations/one.sql', 'new private body\n')
        self.commit()
        result = self.publish('--website-only', '--push', '--verify-build')
        self.assertNotEqual(result.returncode, 0)
        self.assertIn('exclusions changed', result.stdout + result.stderr)
        self.assert_no_remote_refs()

    def test_wrong_built_profile_cannot_reach_a_remote(self):
        self.env['COMPONENT_PROFILE'] = 'dual-v1'
        result = self.publish('--website-only', '--push', '--verify-build')
        self.assertNotEqual(result.returncode, 0)
        self.assertIn('explicit MapLibre-only', result.stdout + result.stderr)
        self.assert_no_remote_refs()

    def test_sdk_reintroduction_cannot_reach_a_remote(self):
        self.env['COMPONENT_EXTRA'] = 'export const forbidden="events.mapbox.com";'
        result = self.publish('--website-only', '--push', '--verify-build')
        self.assertNotEqual(result.returncode, 0)
        self.assertIn('Mapbox runtime', result.stdout + result.stderr)
        self.assert_no_remote_refs()

    def test_build_failure_cannot_reach_a_remote(self):
        self.env['COMPONENT_FAIL'] = '1'
        result = self.publish('--website-only', '--push', '--verify-build')
        self.assertNotEqual(result.returncode, 0)
        self.assert_no_remote_refs()


if __name__ == '__main__':
    unittest.main()
