"""Exact frozen browser protocols survive source export without exposing handlers."""
from pathlib import Path
import hashlib
import importlib.util
import json
import unittest

from website_component_source import export_component, omission_rows
from website_source_review import encoded, prepare, public_interface_rows

spec = importlib.util.spec_from_file_location('component_fixtures', Path(__file__).with_name('website_component_source.test.py'))
fixtures = importlib.util.module_from_spec(spec)
spec.loader.exec_module(fixtures)


class ProtocolSource(fixtures.FixtureMixin, unittest.TestCase):
    protocol = 'supabase/functions/public-trip/projection.ts'
    body = 'export const format = "family.public-trip.v2";\n'

    def add_protocol(self):
        self.put(self.protocol, self.body)
        self.commit()
        return dict(path=self.protocol, mode='100644', bytes=len(self.body.encode()),
                    sha256=hashlib.sha256(self.body.encode()).hexdigest())

    def save_policy(self):
        if 'retained_interfaces' in self.policy:
            self.policy['retained_interfaces_sha256'] = hashlib.sha256(encoded(self.policy['retained_interfaces'])).hexdigest()
        super().save_policy()

    def review_interfaces(self, rows):
        review = prepare('HEAD', self.base / 'interface-review', repo=self.repo, public_interfaces=rows)
        self.policy['exclusions'] = omission_rows(review)
        self.policy['retained_interfaces'] = rows
        self.save_policy()
        return self.git('rev-parse', 'HEAD')

    def test_frozen_protocol_bytes_and_modes_survive_later_scope_and_dirty_checkout(self):
        row = self.add_protocol()
        source = self.git('rev-parse', 'HEAD')
        scope = self.review_interfaces([row])
        self.put(self.protocol, 'dirty unreviewed checkout\n')
        receipt = export_component(self.repo, source, self.base / 'frozen', scope_commit=scope)
        root = self.base / 'frozen/extract'
        self.assertEqual((root / self.protocol).read_text(), self.body)
        self.assertEqual((root / self.protocol).stat().st_mode & 0o777, 0o644)
        self.assertEqual(receipt['retainedPublicInterfaces'], [row])
        self.assertFalse((root / 'supabase/migrations/one.sql').exists())
        self.assertEqual((self.repo / self.protocol).read_text(), 'dirty unreviewed checkout\n')

    def test_synthetic_browser_fixture_is_retained_with_its_contract(self):
        row = self.add_protocol()
        fixture = 'supabase/functions/public-trip/test-fixtures/credited.json'
        body = '{"format":"family.public-trip.v2","title":"Synthetic trip"}\n'
        self.put(fixture, body)
        self.commit()
        fixture_row = dict(path=fixture, mode='100644', bytes=len(body.encode()),
                           sha256=hashlib.sha256(body.encode()).hexdigest())
        self.review_interfaces([row, fixture_row])
        receipt = self.export()
        self.assertEqual((self.base / 'component/extract' / fixture).read_text(), body)
        self.assertEqual(receipt['retainedPublicInterfaces'], [row, fixture_row])

    def test_unreviewed_protocol_refuses_even_with_exact_private_exclusion(self):
        self.add_protocol()
        review = prepare('HEAD', self.base / 'ordinary-review', repo=self.repo)
        self.policy['exclusions'] = omission_rows(review)
        self.save_policy()
        self.refused('protocol source has no exact scope review')

    def test_changed_protocol_body_is_refused_and_partial_extract_is_removed(self):
        row = self.add_protocol()
        self.review_interfaces([row])
        self.put(self.protocol, 'export const format = "changed";\n')
        self.commit()
        self.refused('bytes or mode differ')

    def test_changed_protocol_mode_is_refused(self):
        row = self.add_protocol()
        self.review_interfaces([row])
        (self.repo / self.protocol).chmod(0o755)
        self.commit()
        self.refused('bytes or mode differ')

    def test_scope_for_later_bytes_cannot_replace_frozen_protocol(self):
        self.add_protocol()
        source = self.git('rev-parse', 'HEAD')
        self.body = 'export const format = "later";\n'
        row = self.add_protocol()
        scope = self.review_interfaces([row])
        with self.assertRaisesRegex(ValueError, 'bytes or mode differ'):
            export_component(self.repo, source, self.base / 'frozen', scope_commit=scope)
        self.assertFalse((self.base / 'frozen/extract').exists())

    def test_allowlisted_path_cannot_reclassify_imported_backend(self):
        row = self.add_protocol()
        path = 'docs/backend-origin/import-manifest.json'
        origin = json.loads((self.repo / path).read_text())
        origin['files'].append({'destination_path': self.protocol})
        self.put(path, json.dumps(origin))
        self.commit()
        with self.assertRaisesRegex(ValueError, 'imported private backend'):
            self.review_interfaces([row])
        self.assertFalse((self.base / 'interface-review').exists())

    def test_interface_cannot_also_be_excluded(self):
        row = self.add_protocol()
        self.review_interfaces([row])
        self.policy['exclusions'].append({**row, 'reason': 'separate_private_backend_component'})
        self.save_policy()
        self.refused('intersects required public interface')

    def test_interface_digest_is_checked_before_export(self):
        row = self.add_protocol()
        self.review_interfaces([row])
        self.policy['retained_interfaces_sha256'] = '0' * 64
        self.put('scripts/family/website-source-publication-policy.json', json.dumps(self.policy))
        self.commit()
        self.refused('Public interface digest mismatch')

    def test_duplicate_interfaces_are_refused(self):
        row = self.add_protocol()
        self.review_interfaces([row])
        self.policy['retained_interfaces'].append(row)
        self.save_policy()
        self.refused('duplicate public interface')

    def test_handlers_migrations_prefixes_and_malformed_rows_cannot_be_retained(self):
        row = self.add_protocol()
        for path in ['supabase/functions/public-trip/index.ts', 'supabase/migrations/one.sql',
                     'supabase/functions/', '../client/src/contracts.ts', ['not-a-path']]:
            with self.subTest(path=path), self.assertRaisesRegex(ValueError, 'public interface scope'):
                public_interface_rows([{**row, 'path': path}])
        for change in [dict(mode='100755'), dict(bytes=True), dict(sha256='0' * 63), dict(extra=True)]:
            with self.subTest(change=change), self.assertRaisesRegex(ValueError, 'public interface scope'):
                public_interface_rows([{**row, **change}])

    def test_missing_interface_is_not_silently_copied_from_the_checkout(self):
        row = self.add_protocol()
        self.git('rm', self.protocol)
        self.commit()
        with self.assertRaisesRegex(ValueError, 'source missing'):
            self.review_interfaces([row])
        self.assertFalse((self.base / 'interface-review').exists())

    def test_new_edge_handler_still_requires_its_own_exclusion_review(self):
        row = self.add_protocol()
        self.review_interfaces([row])
        self.put('supabase/functions/public-trip/index.ts', 'private implementation\n')
        self.commit()
        self.refused('exclusions changed')


if __name__ == '__main__':
    unittest.main()
