import importlib.util
from pathlib import Path
import sys
import unittest

sys.path.insert(0, str(Path(__file__).parent))
spec = importlib.util.spec_from_file_location('maintenance_replay', Path(__file__).with_name('maintenance_replay.py'))
module = importlib.util.module_from_spec(spec)
spec.loader.exec_module(module)
NONCE = 'ab' * 16


class MaintenanceRecipes(unittest.TestCase):
    def test_marker_and_digest_inputs_reject_sql(self):
        for nonce in ['', 'ab' * 15, 'AB' * 16, "'; select 1; --", None]:
            with self.subTest(nonce=nonce), self.assertRaises(ValueError):
                module.pause_transaction(nonce, 'cd' * 32)
        for digest in ['', 'ab' * 31, "';select 1;--"]:
            with self.subTest(digest=digest), self.assertRaises(ValueError):
                module.pause_transaction(NONCE, digest)

    def test_changed_and_unpinned_migrations_are_refused(self):
        for name in [next(iter(module.FILES)), '20261128000000_other.sql', '../other.sql']:
            with self.subTest(name=name), self.assertRaises(ValueError):
                module.migration_transaction(name, b'begin;\nselect 1;\ncommit;\n', NONCE)

    def test_window_count_cannot_inject_or_expand_release_scope(self):
        for value in [185, 192, True, '186', '186;select 1;']:
            with self.subTest(count=value),self.assertRaises(ValueError):
                module.window_assertion(NONCE,value)

    def test_restore_requires_explicit_outcome(self):
        for value in [None, '', 'false', 0, 1]:
            with self.subTest(value=value),self.assertRaises(ValueError):
                module.restore_transaction(NONCE, completed_security=value)


if __name__ == '__main__':
    unittest.main()
