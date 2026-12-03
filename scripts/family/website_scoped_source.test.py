"""Later scope reviews must not replace or conceal frozen corresponding source."""
from pathlib import Path
import hashlib
import importlib.util
import json
import subprocess
import unittest

from website_component_source import POLICY, export_component, omission_rows
from website_source_review import prepare

spec = importlib.util.spec_from_file_location('export_fixtures', Path(__file__).with_name('website_component_source.test.py'))
fixtures = importlib.util.module_from_spec(spec); spec.loader.exec_module(fixtures)


class FrozenScope(fixtures.FixtureMixin, unittest.TestCase):
    def pending(self):
        self.put('supabase/functions/frozen/index.ts','frozen private implementation\n'); self.commit()
        return self.git('rev-parse','HEAD')

    def review(self, name='later-review'):
        self.policy['exclusions'] = omission_rows(prepare('HEAD',self.base/name,repo=self.repo))
        self.save_policy(); return self.git('rev-parse','HEAD')

    def scoped(self, source, scope, name='scoped'):
        return export_component(self.repo,source,self.base/name,scope_commit=scope)

    def test_explicit_later_review_exports_exact_old_source_and_modes(self):
        source = self.pending()
        self.put('supabase/functions/later/index.ts','later private implementation\n')
        self.put('client/src/contracts.ts','later public contract\n'); self.commit(); scope = self.review()
        self.put('client/src/contracts.ts','dirty checkout ignored\n')
        receipt = self.scoped(source,scope); tree = self.base/'scoped/extract'
        self.assertEqual(receipt['privateCommit'],source)
        self.assertEqual(receipt['componentPolicySourceCommit'],scope)
        self.assertEqual(receipt['reviewedPathsAbsentFromFrozenSource'],['supabase/functions/later/index.ts'])
        self.assertEqual((tree/'client/src/contracts.ts').read_text(),'public browser API contract\n')
        self.assertEqual((tree/'scripts/build-web.sh').stat().st_mode & 0o777,0o755)
        self.assertEqual(receipt['componentPolicySha256'],hashlib.sha256(subprocess.check_output(
            ['git','-C',str(self.repo),'show',scope+':'+POLICY])).hexdigest())
        self.assertFalse((tree/'supabase').exists())

    def test_missing_explicit_review_does_not_relax_the_old_default(self):
        source = self.pending(); self.review()
        with self.assertRaisesRegex(ValueError,'exclusions changed'):
            export_component(self.repo,source,self.base/'refused')
        self.assertFalse((self.base/'refused/extract').exists())

    def test_scope_alias_cannot_move_after_operator_selection(self):
        source = self.pending(); self.review()
        with self.assertRaisesRegex(ValueError,'immutable scope-review commit'): self.scoped(source,'HEAD')

    def test_unrelated_review_commit_is_refused(self):
        sibling_base = self.git('rev-parse','HEAD'); source = self.pending()
        self.git('checkout','-q','-b','unrelated-review',sibling_base)
        self.put('docs/sibling.md','unrelated review\n'); self.commit(); scope = self.git('rev-parse','HEAD')
        with self.assertRaisesRegex(ValueError,'must descend'): self.scoped(source,scope)

    def test_changed_private_content_cannot_retroactively_qualify_old_bytes(self):
        source = self.pending(); self.put('supabase/functions/frozen/index.ts','changed implementation\n'); self.commit()
        scope = self.review()
        with self.assertRaisesRegex(ValueError,'exclusions changed'): self.scoped(source,scope)
        self.assertFalse((self.base/'scoped/extract').exists())

    def test_changed_private_executable_mode_is_not_ignored(self):
        source = self.pending(); (self.repo/'supabase/functions/frozen/index.ts').chmod(0o755); self.commit()
        scope = self.review()
        with self.assertRaisesRegex(ValueError,'exclusions changed'): self.scoped(source,scope)

    def test_removed_scope_row_cannot_expose_a_private_file(self):
        source = self.pending(); self.review()
        self.policy['exclusions'] = [r for r in self.policy['exclusions']if r['path']!='supabase/functions/frozen/index.ts']
        self.save_policy(); scope = self.git('rev-parse','HEAD')
        with self.assertRaisesRegex(ValueError,'exclusions changed'): self.scoped(source,scope)

    def test_later_policy_still_cannot_exclude_the_old_browser_API(self):
        source = self.pending(); self.review(); name='client/src/contracts.ts'; body=(self.repo/name).read_bytes()
        self.policy['exclusions'].append({'path':name,'mode':'100644','bytes':len(body),
            'sha256':hashlib.sha256(body).hexdigest(),'reason':'separate_private_backend_component'})
        self.save_policy()
        with self.assertRaisesRegex(ValueError,'required website source'): self.scoped(source,self.git('rev-parse','HEAD'))

    def test_scope_projection_has_its_own_exact_omission_digest(self):
        source = self.pending(); self.put('supabase/functions/later/index.ts','later private\n'); self.commit(); scope=self.review()
        receipt = self.scoped(source,scope)
        self.assertNotEqual(receipt['exclusionsSha256'],receipt['reviewedExclusionsSha256'])
        from website_source_review import encoded
        self.assertEqual(receipt['exclusionsSha256'],hashlib.sha256(encoded(receipt['omissions'])).hexdigest())


class ScopedPublisher(fixtures.ComponentPublisher):
    # Inherit the nine unchanged default-path publication contracts too.
    def test_old_source_identity_and_separate_scope_are_preserved_by_the_CLI(self):
        self.put('supabase/functions/frozen/index.ts','frozen private\n'); self.commit(); source=self.git('rev-parse','HEAD')
        self.policy['exclusions']=omission_rows(prepare('HEAD',self.base/'scoped-review',repo=self.repo))
        self.save_policy(); scope=self.git('rev-parse','HEAD')
        result=self.publish('--website-only','--check','--commit',source,'--scope-commit',scope)
        self.assertEqual(result.returncode,0,result.stdout+result.stderr)
        manifest=json.loads((self.base/'published/extract/RELEASE_MANIFEST.json').read_text())
        self.assertEqual(manifest['privateSourceCommit'],source)
        self.assertEqual(manifest['buildEnvironment']['FAMILY_SOURCE_COMMIT'],source)
        self.assertEqual(manifest['sanitization']['componentPolicySourceCommit'],scope)
        self.assert_no_remote_refs()

    def test_separate_scope_cannot_authorize_a_whole_repository_archive(self):
        result=self.publish('--check','--scope-commit',self.git('rev-parse','HEAD'))
        self.assertNotEqual(result.returncode,0)
        self.assertIn('requires --website-only',result.stdout+result.stderr)
        self.assert_no_remote_refs()

    def test_prepared_source_tag_survives_a_different_publication_day(self):
        source=self.git('rev-parse','HEAD');tag='source-20261130-'+self.git('rev-parse','--short=7','HEAD')
        date=self.shim/'date';date.write_text('#!/bin/sh\nprintf "20270101\\n"\n');date.chmod(0o755)
        result=self.publish('--website-only','--check','--source-tag',tag)
        self.assertEqual(result.returncode,0,result.stdout+result.stderr)
        manifest=json.loads((self.base/'published/extract/RELEASE_MANIFEST.json').read_text())
        self.assertEqual(manifest['publicSourceTag'],tag)
        self.assertEqual(manifest['privateSourceCommit'],source)
        self.assert_no_remote_refs()

    def test_prepared_tag_cannot_bind_another_source_commit(self):
        result=self.publish('--website-only','--check','--source-tag','source-20261130-'+('0'*7))
        self.assertNotEqual(result.returncode,0)
        self.assertIn('bind the selected source commit',result.stdout+result.stderr)
        self.assertFalse((self.base/'published/extract').exists());self.assert_no_remote_refs()

    def test_prepared_tag_calendar_date_must_be_real(self):
        tag='source-20260230-'+self.git('rev-parse','--short=7','HEAD')
        result=self.publish('--website-only','--check','--source-tag',tag)
        self.assertNotEqual(result.returncode,0)
        self.assertIn('valid calendar date',result.stdout+result.stderr)
        self.assertFalse((self.base/'published/extract').exists());self.assert_no_remote_refs()


if __name__=='__main__': unittest.main()
