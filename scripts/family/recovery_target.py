"""Physical isolation checks for a new, offline database recovery target.

This guard does not admit an existing development stack or a generic localhost
connection. The caller must retain its private creation receipt and use the
verified immutable container ID for every docker exec.
"""

IMAGE = 'sha256:7f9767b254b1c1fbb6621fa2224d1a7dc11b9d149c554ea749643bb1d921559f'
LABEL = 'family.security.recovery.nonce'
DATA = '/var/lib/postgresql/data'
RAM_DATA = 'rw,noexec,nosuid,size=1024m,uid=100,gid=101,mode=0700'


def validate_target(info, volume, state):
    def require(value, reason):
        if not value:
            raise ValueError('Recovery target refused: ' + reason)

    require(state['name'].startswith('family-security-recovery-'), 'target namespace')
    storage = state.get('storage', 'named-volume-v1')
    require(storage in ('named-volume-v1', 'bounded-ram-v1'), 'storage profile')
    if storage == 'named-volume-v1':
        require(state['volume'].startswith('family-security-recovery-'), 'volume namespace')
    require(len(state['nonce']) == 32 and all(c in '0123456789abcdef' for c in state['nonce']), 'nonce')
    require(state['image'] == IMAGE, 'pinned image')
    require(info['Id'] == state['container_id'], 'immutable container identity')
    require(info['Id'] not in state['protected_container_ids'], 'preexisting container')
    require(info['Name'] == '/' + state['name'], 'container name')
    require(info['Image'] == IMAGE and info['State']['Running'] is True, 'image or running state')
    config, host = info['Config'], info['HostConfig']
    require(config.get('Labels', {}).get(LABEL) == state['nonce'], 'container marker')
    require(config['User'] == '100:101', 'database OS identity')
    require(host['NetworkMode'] == 'none', 'network isolation')
    require(not host.get('PortBindings') and not info['NetworkSettings'].get('Ports'), 'published ports')
    # The pinned image declares PostgreSQL's port; declaration alone publishes
    # nothing. NetworkMode and both actual publication checks above stay strict.
    require(set(config.get('ExposedPorts') or {}) <= {'5432/tcp'}, 'unexpected declared ports')
    require(host['ReadonlyRootfs'] is True and host['Privileged'] is False, 'filesystem or privilege')
    require(host['CapDrop'] == ['ALL'] and not host.get('CapAdd'), 'Linux capabilities')
    require('no-new-privileges' in host.get('SecurityOpt', []), 'privilege escalation')
    require(not host.get('Binds') and not host.get('Devices'), 'host binds or devices')
    require(not host.get('PidMode') and not host.get('IpcMode', '').startswith('host'), 'host namespaces')
    if storage == 'bounded-ram-v1':
        require(state['volume'] is None and volume is None, 'RAM target has a volume')
        require(not info['Mounts'], 'RAM target has a persistent mount')
        require(set(host.get('Tmpfs', {})) == {'/tmp', DATA}, 'RAM filesystem paths')
        require(host['Tmpfs'][DATA] == RAM_DATA, 'bounded RAM filesystem configuration')
        require(host.get('Memory') == 2 * 1024**3, 'RAM container memory limit')
        return info['Id']
    require(set(host.get('Tmpfs', {})) == {'/tmp'}, 'temporary filesystem')
    require(len(info['Mounts']) == 1, 'unexpected mounts')
    mount = info['Mounts'][0]
    require(mount['Type'] == 'volume' and mount['Name'] == state['volume'], 'named data volume')
    require(mount['Destination'] == DATA and mount['RW'] is True, 'data mount')
    require(volume['Name'] == state['volume'], 'volume identity')
    require(volume['Name'] not in state['protected_volume_names'], 'preexisting volume')
    require(volume.get('Labels', {}).get(LABEL) == state['nonce'], 'volume marker')
    require(volume.get('Driver') == 'local' and not volume.get('Options'), 'volume driver')
    return info['Id']
