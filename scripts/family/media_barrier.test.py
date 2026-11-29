import importlib.util
from pathlib import Path
import sys
import tempfile
import unittest

sys.path.insert(0, str(Path(__file__).parent))
spec = importlib.util.spec_from_file_location('media_barrier', Path(__file__).with_name('media_barrier.py'))
module = importlib.util.module_from_spec(spec)
spec.loader.exec_module(module)


class MediaBarrierInputs(unittest.TestCase):
    def test_invalid_marker_cannot_generate_SQL(self):
        for nonce in ['', '0' * 31, '0' * 33, "';commit;--", None]:
            for recipe in [module.acquire_transaction, module.heartbeat_query]:
                with self.subTest(nonce=nonce, recipe=recipe.__name__), self.assertRaises(ValueError):
                    recipe(nonce)

    def test_modified_migration_group_is_refused(self):
        root = Path(__file__).resolve().parents[2]
        with tempfile.TemporaryDirectory() as directory:
            candidate = Path(directory)
            files = candidate / 'supabase/migrations'
            files.mkdir(parents=True)
            for name in module.FILES:
                (files/name).write_bytes((root/'supabase/migrations'/name).read_bytes())
            changed = files / list(module.FILES)[1]
            changed.write_bytes(changed.read_bytes() + b'-- changed after qualification\n')
            with self.assertRaisesRegex(ValueError, 'hash'):
                module.migration_group(candidate, 'ab' * 16)


if __name__ == '__main__':
    unittest.main()
