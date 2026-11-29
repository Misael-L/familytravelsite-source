import importlib.util
from pathlib import Path
import unittest


spec = importlib.util.spec_from_file_location('source_boundary', Path(__file__).with_name('source_boundary.py'))
boundary = importlib.util.module_from_spec(spec)
spec.loader.exec_module(boundary)


class ProtectedCopies(unittest.TestCase):
    def test_copy_outside_backend_directory_is_reported(self):
        original = {'blob': 'a' * 40, 'bytes': 12}
        pending = {'supabase/migrations/one.sql': original}
        files = {**pending, 'docs/old/source/one.sql': original}
        self.assertEqual(boundary.protected_aliases(files, pending), [
            {'path': 'docs/old/source/one.sql', **original, 'protected_paths': list(pending)}
        ])

    def test_all_aliases_and_protected_origins_are_retained(self):
        original = {'blob': 'a' * 40, 'bytes': 12}
        pending = {'supabase/b.sql': original, 'supabase/a.sql': original}
        files = {**pending, 'docs/z.sql': original, 'docs/a.sql': original}
        result = boundary.protected_aliases(files, pending)
        self.assertEqual([x['path'] for x in result], ['docs/a.sql', 'docs/z.sql'])
        self.assertEqual(result[0]['protected_paths'], sorted(pending))

    def test_empty_placeholder_is_not_private_source_evidence(self):
        empty = {'blob': 'e' * 40, 'bytes': 0}
        pending = {'supabase/.gitkeep': empty}
        self.assertEqual(boundary.protected_aliases({**pending, 'docs/.gitkeep': empty}, pending), [])

    def test_short_nonempty_source_is_not_silently_exempted(self):
        short = {'blob': 'b' * 40, 'bytes': 1}
        pending = {'supabase/short.sql': short}
        self.assertEqual(len(boundary.protected_aliases({**pending, 'docs/short.sql': short}, pending)), 1)

    def test_changed_content_is_not_claimed_as_an_exact_match(self):
        pending = {'supabase/one.sql': {'blob': 'a' * 40, 'bytes': 12}}
        changed = {'blob': 'b' * 40, 'bytes': 12}
        self.assertEqual(boundary.protected_aliases({**pending, 'docs/one.sql': changed}, pending), [])


if __name__ == '__main__':
    unittest.main()
