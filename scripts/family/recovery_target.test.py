import copy
import importlib.util
from pathlib import Path
import unittest

spec = importlib.util.spec_from_file_location('recovery_target', Path(__file__).with_name('recovery_target.py'))
guard = importlib.util.module_from_spec(spec)
spec.loader.exec_module(guard)


class RecoveryTargetTests(unittest.TestCase):
    def fixture(self):
        state = {'name': 'family-security-recovery-test', 'volume': 'family-security-recovery-test-data',
                 'container_id': 'c' * 64, 'image': guard.IMAGE, 'nonce': 'a' * 32,
                 'protected_container_ids': ['b' * 64], 'protected_volume_names': ['older-database']}
        info = {'Id': state['container_id'], 'Name': '/' + state['name'], 'Image': guard.IMAGE,
                'State': {'Running': True},
                'Config': {'Labels': {guard.LABEL: state['nonce']}, 'User': '100:101', 'ExposedPorts': {}},
                'HostConfig': {'NetworkMode': 'none', 'PortBindings': {}, 'ReadonlyRootfs': True,
                               'Privileged': False, 'CapDrop': ['ALL'], 'CapAdd': [],
                               'SecurityOpt': ['no-new-privileges'], 'Binds': [], 'Devices': [],
                               'PidMode': '', 'IpcMode': 'private', 'Tmpfs': {'/tmp': 'rw,noexec,nosuid,size=256m'}},
                'NetworkSettings': {'Ports': {}},
                'Mounts': [{'Type': 'volume', 'Name': state['volume'], 'Destination': guard.DATA, 'RW': True}]}
        volume = {'Name': state['volume'], 'Labels': {guard.LABEL: state['nonce']}, 'Driver': 'local', 'Options': {}}
        return info, volume, state

    def test_exact_new_isolated_target_is_admitted(self):
        info, volume, state = self.fixture()
        self.assertEqual(guard.validate_target(info, volume, state), state['container_id'])
        info['Config']['ExposedPorts'] = {'5432/tcp': {}}
        self.assertEqual(guard.validate_target(info, volume, state), state['container_id'])

    def test_substitutions_are_refused_before_database_access(self):
        mutations = [
            (0, ('Id',), 'd' * 64), (0, ('Name',), '/production'), (0, ('Image',), 'unreviewed'),
            (0, ('State', 'Running'), False), (0, ('Config', 'Labels', guard.LABEL), 'foreign'),
            (0, ('Config', 'User'), '0'), (0, ('HostConfig', 'NetworkMode'), 'bridge'),
            (0, ('HostConfig', 'PortBindings'), {'5432/tcp': [{'HostPort': '5432'}]}),
            (0, ('NetworkSettings', 'Ports'), {'5432/tcp': []}),
            (0, ('Config', 'ExposedPorts'), {'9999/tcp': {}}),
            (0, ('HostConfig', 'ReadonlyRootfs'), False), (0, ('HostConfig', 'Privileged'), True),
            (0, ('HostConfig', 'CapDrop'), []), (0, ('HostConfig', 'CapAdd'), ['SYS_ADMIN']),
            (0, ('HostConfig', 'SecurityOpt'), []), (0, ('HostConfig', 'Binds'), ['/host:/data']),
            (0, ('HostConfig', 'Devices'), ['/dev/disk']), (0, ('HostConfig', 'PidMode'), 'host'),
            (0, ('HostConfig', 'IpcMode'), 'host'), (0, ('HostConfig', 'Tmpfs'), {}),
            (0, ('Mounts',), []),
            (1, ('Name',), 'older-database'), (1, ('Labels', guard.LABEL), 'foreign'),
            (1, ('Driver',), 'nfs'), (1, ('Options',), {'device': '/host'}),
            (2, ('name',), 'production'), (2, ('volume',), 'production-data'),
            (2, ('nonce',), 'a'), (2, ('image',), 'different'),
            (2, ('protected_container_ids',), ['c' * 64]),
            (2, ('protected_volume_names',), ['family-security-recovery-test-data']),
        ]
        for index, path, value in mutations:
            with self.subTest(index=index, path=path):
                rows = copy.deepcopy(self.fixture())
                row = rows[index]
                for key in path[:-1]:
                    row = row[key]
                row[path[-1]] = value
                with self.assertRaises(ValueError):
                    guard.validate_target(*rows)

    def test_bind_foreign_volume_extra_mount_and_wrong_destination_are_refused(self):
        for patch in [{'Type': 'bind'}, {'Name': 'older-database'}, {'Destination': '/elsewhere'}, {'RW': False}]:
            with self.subTest(patch=patch):
                info, volume, state = self.fixture()
                info['Mounts'][0].update(patch)
                with self.assertRaises(ValueError):
                    guard.validate_target(info, volume, state)
        info, volume, state = self.fixture()
        info['Mounts'].append(copy.deepcopy(info['Mounts'][0]))
        with self.assertRaises(ValueError):
            guard.validate_target(info, volume, state)

    def test_bounded_ram_profile_and_refusals(self):
        info, _, state = self.fixture()
        state.update(storage='bounded-ram-v1', volume=None)
        info['Mounts'] = []
        info['HostConfig']['Tmpfs'][guard.DATA] = guard.RAM_DATA
        info['HostConfig']['Memory'] = 2 * 1024**3
        self.assertEqual(guard.validate_target(info, None, state), state['container_id'])
        mutations = [
            (0, ('Mounts',), [{'Type': 'bind', 'Destination': guard.DATA}]),
            (0, ('HostConfig', 'Tmpfs'), {'/tmp': 'rw'}),
            (0, ('HostConfig', 'Memory'), 0),
            (0, ('HostConfig', 'Tmpfs', guard.DATA), 'rw,size=8g'),
            (0, ('HostConfig', 'NetworkMode'), 'bridge'),
            (0, ('HostConfig', 'PortBindings'), {'5432/tcp': [{'HostPort': '5432'}]}),
            (2, ('volume',), 'existing-data'),
            (2, ('storage',), 'unknown-profile'),
        ]
        for index, path, value in mutations:
            with self.subTest(index=index, path=path):
                rows = copy.deepcopy((info, None, state))
                row = rows[index]
                for key in path[:-1]:
                    row = row[key]
                row[path[-1]] = value
                with self.assertRaises(ValueError):
                    guard.validate_target(*rows)
        with self.assertRaises(ValueError):
            guard.validate_target(info, {'Name': 'foreign-volume'}, state)


if __name__ == '__main__':
    unittest.main()
