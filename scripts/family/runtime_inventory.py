#!/usr/bin/env python3
"""Offline browser provenance: emitted modules -> lockfile -> cached SRI archive.

Reads existing local packages/cache only. It never installs, audits remotely or
uploads a dependency inventory. The build map is a local sidecar, not a public
asset. Shared package caches may live outside the checkout; project sources may
not. Every consumed dependency file must match its integrity-checked tarball.
"""
from pathlib import Path
import argparse, base64, hashlib, json, re, sys, tarfile


def digest_file(path, algorithm='sha256'):
    digest = hashlib.new(algorithm)
    with path.open('rb') as stream:
        for part in iter(lambda: stream.read(1024 * 1024), b''): digest.update(part)
    return digest.hexdigest()


def checked_archive(cache, integrity):
    parts = [p for p in integrity.split() if p.startswith('sha512-')]
    if len(parts) != 1: raise ValueError('A single SHA-512 integrity is required')
    encoded = parts[0].split('-', 1)[1]
    raw = base64.b64decode(encoded, validate=True)
    if len(raw) != 64: raise ValueError('Invalid SHA-512 integrity')
    key = raw.hex()
    path = cache / 'content-v2' / 'sha512' / key[:2] / key[2:4] / key[4:]
    if not path.is_file() or digest_file(path, 'sha512') != key:
        raise ValueError('Missing or modified offline package archive')
    return path


def verify_package(root, entries, consumed, cache):
    package = json.loads((root / 'package.json').read_text())
    if any(entry.get('version') != package['version'] for _, entry in entries):
        raise ValueError('Installed package differs from lockfile version')
    integrity = {entry.get('integrity', '') for _, entry in entries}
    if len(integrity) != 1: raise ValueError('Ambiguous package integrity')
    integrity = integrity.pop()
    archive = checked_archive(cache, integrity)
    # No extraction or links from the archive are followed.
    license_files = {p.name for p in root.iterdir() if p.is_file() and not p.is_symlink()
                     and re.fullmatch(r'(?i)(?:MIT-)?(licen[cs]e|notice|copying)([._-].*)?', p.name)}
    verified_paths = consumed | {'package.json'} | license_files
    wanted = {'package/' + relative: relative for relative in verified_paths}
    checked = {}
    with tarfile.open(archive, 'r:*') as tar:
        for member in tar:
            if member.name not in wanted: continue
            relative = wanted[member.name]
            if relative in checked or not member.isfile(): raise ValueError('Invalid archive member')
            body = tar.extractfile(member)
            if body is None: raise ValueError('Archive member missing')
            actual = hashlib.sha256(body.read()).hexdigest()
            if actual != digest_file(root / relative): raise ValueError('Installed module differs from locked archive')
            checked[relative] = actual
    if set(checked) != verified_paths: raise ValueError('Consumed module absent from locked archive')
    return {'name': package['name'], 'version': package['version'],
            'install_paths': sorted(path for path, _ in entries),
            'license': package.get('license'), 'integrity': integrity,
            'license_files': sorted(license_files),
            'consumed_files': len(consumed), 'verified_files_including_metadata': len(checked),
            'consumed_sha256': hashlib.sha256(json.dumps(checked, sort_keys=True).encode()).hexdigest()}


def inventory(root, module_map, dist, cache, progress=None):
    root = root.resolve()
    lock_bytes = (root / 'package-lock.json').read_bytes()
    lock = json.loads(lock_bytes)
    if lock['lockfileVersion'] != 3: raise ValueError('Unsupported lockfile')
    packages = {}
    for path, entry in lock['packages'].items():
        if '/node_modules/' not in '/' + path or entry.get('link'): continue
        installed = root / path
        if installed.is_dir(): packages.setdefault(installed.resolve(), []).append((path, entry))
    used, project, virtual = {}, {}, set()
    chunks = []
    if not isinstance(module_map, list) or not module_map: raise ValueError('Empty module map')
    for chunk in module_map:
        file = chunk['file']
        if not re.fullmatch(r'assets/[A-Za-z0-9_-][A-Za-z0-9_.-]*\.js', file): raise ValueError('Unsafe output path')
        chunks.append({'file': file, 'sha256': digest_file(dist / file), 'entry': chunk['entry']})
        for identifier in chunk['modules']:
            if identifier.startswith('\x00'):
                virtual.add(identifier); continue
            path = Path(identifier.split('?', 1)[0])
            if not path.is_absolute(): raise ValueError('Unknown module identifier')
            path = path.resolve(strict=True)
            # Walk ancestors once, rather than comparing every module against
            # every installed package (thousands of unnecessary path matches).
            package = next((parent for parent in path.parents if parent in packages), None)
            if package:
                used.setdefault(package, set()).add(path.relative_to(package).as_posix()); continue
            if not path.is_relative_to(root): raise ValueError('Foreign project source')
            relative = path.relative_to(root).as_posix()
            # This public atlas asset is intentionally shared with the browser
            # (attribution is in NOTICE.md); it is not a stock Node service.
            if relative.startswith(('server/', 'supabase/')) and relative != 'server/assets/atlas/admin0.geojson.gz':
                raise ValueError('Server source in browser bundle')
            project[relative] = digest_file(path)
    verified = []
    for path, consumed in sorted(used.items()):
        verified.append(verify_package(path, packages[path], consumed, cache))
        if progress: progress(len(verified), len(used))
    if any(p['name'].startswith('@nestjs/') for p in verified): raise ValueError('Node server dependency in browser')
    if not project or not verified: raise ValueError('Incomplete browser inventory')
    return {'format': 'family-browser-runtime-inventory-v1',
            'lockfile_sha256': hashlib.sha256(lock_bytes).hexdigest(),
            'chunks': sorted(chunks, key=lambda c: c['file']), 'packages': verified,
            'project_module_count': len(project),
            'project_modules_sha256': hashlib.sha256(json.dumps(project, sort_keys=True).encode()).hexdigest(),
            'virtual_module_count': len(virtual),
            'package_source_verified_against_offline_sri_archives': True,
            'foreign_project_modules': 0, 'stock_node_server_modules': 0,
            'advisories_queried': False, 'external_inventory_disclosure': False}


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--module-map', type=Path, required=True)
    parser.add_argument('--dist', type=Path, required=True)
    parser.add_argument('--cache', type=Path, required=True)
    parser.add_argument('--out', type=Path, required=True)
    parser.add_argument('--progress', action='store_true')
    args = parser.parse_args()
    progress = (lambda done,total: print(f'archive verification {done}/{total}',file=sys.stderr,flush=True)) if args.progress else None
    result = inventory(Path(__file__).resolve().parents[2], json.loads(args.module_map.read_text()), args.dist, args.cache, progress)
    args.out.write_text(json.dumps(result, indent=2) + '\n')
    print(json.dumps({'browser_chunks': len(result['chunks']), 'verified_packages': len(result['packages']),
                      'consumed_dependency_files': sum(p['consumed_files'] for p in result['packages'])}))
