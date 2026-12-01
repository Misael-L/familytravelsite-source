import hashlib
import importlib.util
import json
from pathlib import Path
import unittest

spec = importlib.util.spec_from_file_location('recovery_migration', Path(__file__).with_name('recovery_migration.py'))
module = importlib.util.module_from_spec(spec)
spec.loader.exec_module(module)


class ReplaySourceTests(unittest.TestCase):
    def call(self, body, name='20261128000000_example.sql', expected=None):
        body = body.encode()
        return module.replay_transaction(name, body, expected or hashlib.sha256(body).hexdigest())

    def test_changed_source_is_refused(self):
        with self.assertRaisesRegex(ValueError, 'hash'):
            self.call('begin;\nselect 1;\ncommit;\n', expected='0' * 64)

    def test_nontransactional_or_extra_sql_is_refused(self):
        for source in ['select 1;', 'begin;\nselect 1;', 'commit;\nbegin;',
                       'begin;\nbegin;\ncommit;', 'begin;\ncommit;\ncommit;',
                       'select 1;\nbegin;\ncommit;', 'begin;\ncommit;\nselect 1;']:
            with self.subTest(source=source), self.assertRaises(ValueError):
                self.call(source)

    def test_unsafe_names_are_refused(self):
        for name in ['../20261128000000_x.sql', '-20261128000000_x.sql', 'x.sql', '20261128000000_x;select_1.sql']:
            with self.subTest(name=name), self.assertRaises(ValueError):
                self.call('begin;\ncommit;', name=name)

    def test_all_exact_pending_files_have_supported_transaction_boundaries(self):
        root = Path(__file__).resolve().parents[2]
        catalog_spec = importlib.util.spec_from_file_location('migration_catalog', root / 'scripts/backend/migration_catalog.py')
        catalog_module = importlib.util.module_from_spec(catalog_spec)
        catalog_spec.loader.exec_module(catalog_module)
        delta = [(name, digest) for name, digest in catalog_module.migration_catalog(root).items()
                 if name[:14] > '20261122222205']
        imported = json.loads((root / 'docs/backend-origin/import-manifest.json').read_text())
        forward = json.loads((root / 'docs/backend-origin/forward-migrations.json').read_text())
        expected = {Path(entry['destination_path']).name for entry in imported['files']
                    if entry['destination_path'].startswith('supabase/migrations/')
                    and Path(entry['destination_path']).name[:14] > '20261122222205'}
        expected.update(entry['file'] for entry in forward['migrations'])
        for manifest in (root / 'docs/backend-origin').glob('release*-migrations.json'):
            expected.update(entry['file'] for entry in json.loads(manifest.read_text())['migrations'])
        self.assertTrue(expected)
        self.assertEqual({name for name, _ in delta}, expected)
        for name, digest in delta:
            with self.subTest(migration=name):
                module.replay_transaction(name, (root / 'supabase/migrations' / name).read_bytes(), digest)


if __name__ == '__main__':
    unittest.main()
