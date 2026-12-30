#!/usr/bin/env python3
"""Prepare private, immutable website source review extracts. Never publish."""
from pathlib import Path
import argparse
import hashlib
import json
import shutil
import subprocess
import unicodedata

from source_boundary import ROOT, review

POLICY = 'scripts/family/website-source-review-policy.json'

# Exact browser runtime contracts, not a backend folder/prefix exception.
PUBLIC_INTERFACE_PATHS = frozenset({
    'supabase/functions/_shared/externalPhoto.ts',
    'supabase/functions/_shared/newTripProtocol.ts',
    'supabase/functions/public-trip/bytes.ts',
    'supabase/functions/public-trip/projection.ts',
    'supabase/functions/public-trip/webp.ts',
    'supabase/functions/public-trip/test-fixtures/credited.json',
    'supabase/functions/public-trip/test-fixtures/projection.json',
    'supabase/tests/new_trip_protocol338_corpus.mjs',
})


def public_interface_rows(rows):
    if not isinstance(rows, list):
        raise ValueError('Public interface rows must be a list')
    selected = {}
    for row in rows:
        if (not isinstance(row, dict) or set(row) != {'path', 'mode', 'bytes', 'sha256'}
                or not isinstance(row['path'], str) or row['path'] not in PUBLIC_INTERFACE_PATHS
                or row['path'] in selected
                or row['mode'] != '100644' or type(row['bytes']) is not int or row['bytes'] <= 0
                or not isinstance(row['sha256'], str) or len(row['sha256']) != 64
                or any(c not in '0123456789abcdef' for c in row['sha256'])):
            raise ValueError('Invalid or duplicate public interface scope')
        selected[row['path']] = row
    return selected


def encoded(value):
    return (json.dumps(value, sort_keys=True, separators=(',', ':'), ensure_ascii=True) + '\n').encode()


def digest(value):
    return hashlib.sha256(encoded(value)).hexdigest()


def safe_path(name):
    parts = name.split('/')
    if (not name or '\\' in name or any(ord(c) < 32 or ord(c) == 127 for c in name)
            or any(p in ('', '.', '..') or p.casefold() == '.git' for p in parts)):
        raise ValueError('Unsafe source path')
    return name


def source_tree(repo, commit):
    files, portable = {}, set()
    raw = subprocess.check_output(['git', '-C', str(repo), 'ls-tree', '-r', '-l', '-z', commit])
    for entry in raw.split(b'\0'):
        if not entry:
            continue
        fields, name = entry.split(b'\t', 1)
        mode, kind, blob, size = fields.decode().split()
        name = safe_path(name.decode())
        key = unicodedata.normalize('NFC', name).casefold()
        if kind != 'blob' or mode not in ('100644', '100755') or key in portable:
            raise ValueError('Nonregular or nonportable source tree')
        portable.add(key)
        files[name] = {'mode': mode, 'blob': blob, 'bytes': int(size)}
    return files


def prepare(commit, output, *, repo=ROOT, with_private_reference=False, public_interfaces=None):
    repo = Path(repo).resolve()
    git = lambda *args: subprocess.check_output(['git', '-C', str(repo), *args])
    commit = git('rev-parse', '--verify', '--end-of-options', commit + '^{commit}').decode().strip()
    files = source_tree(repo, commit)
    policy_body = git('show', commit + ':' + POLICY)
    policy = json.loads(policy_body)
    if (policy['format'] != 'family-website-source-review-policy-v1'
            or policy['eligible_for_publication'] is not False
            or policy['default_action'] != 'retain_exact_git_blob_and_executable_bit'):
        raise ValueError('Not an approved private review policy')
    missing = set(policy['mandatory_files']) - files.keys()
    if missing:
        raise ValueError('Mandatory source missing: ' + ', '.join(sorted(missing)))
    boundary = review(commit, repo)
    interfaces = public_interface_rows([] if public_interfaces is None else public_interfaces)
    imported = {row['destination_path'] for row in
                json.loads(git('show', commit + ':docs/backend-origin/import-manifest.json'))['files']}
    if interfaces.keys() - files.keys() or interfaces.keys() & imported:
        raise ValueError('Public interface source missing or belongs to imported private backend')
    reasons = {name: 'canonical_private_backend_review_pending' for name in boundary['pending_files']}
    reasons.update({row['path']: 'exact_nonempty_private_backend_copy_review_pending'
                    for row in boundary['additional_exact_copy_paths']})
    for name in interfaces:
        reasons.pop(name, None)
    plan = policy['private_plan']
    safe_path(plan['path'])
    if plan['path'] in files:
        reasons[plan['path']] = 'existing_hash_pinned_private_operational_plan'
    for name in reasons:
        if name in policy['mandatory_files'] or name.startswith(tuple(policy['mandatory_prefixes'])):
            raise ValueError('Candidate exclusion intersects required website source: ' + name)
    requested = Path(output).absolute()
    output = requested.parent.resolve() / requested.name
    if output.is_relative_to(repo) or output.name in ('', '.', '..'):
        raise ValueError('Review output must be outside the source checkout')
    # Exclusive creation also refuses an existing file, directory or dangling link.
    output.mkdir(mode=0o700)
    process = None
    try:
        website = output / 'website'
        website.mkdir()
        reference = output / 'private-reference' if with_private_reference else None
        if reference:
            reference.mkdir()
        retained, omissions = [], []
        # Read raw immutable objects, not checkout bytes or an export-filtered archive.
        # Request one object at a time to avoid filling both subprocess pipes.
        process = subprocess.Popen(['git', '-C', str(repo), 'cat-file', '--batch'],
                                   stdin=subprocess.PIPE, stdout=subprocess.PIPE)
        algorithm = git('rev-parse', '--show-object-format').decode().strip()
        if algorithm not in ('sha1', 'sha256'):
            raise ValueError('Unsupported Git object format')
        for name, meta in sorted(files.items()):
            process.stdin.write((meta['blob'] + '\n').encode())
            process.stdin.flush()
            header = process.stdout.readline().decode().strip().split()
            if header != [meta['blob'], 'blob', str(meta['bytes'])]:
                raise ValueError('Git object header mismatch')
            body = process.stdout.read(meta['bytes'])
            terminator = process.stdout.read(1)
            object_id = hashlib.new(algorithm, b'blob ' + str(len(body)).encode() + b'\0' + body).hexdigest()
            if len(body) != meta['bytes'] or terminator != b'\n' or object_id != meta['blob']:
                raise ValueError('Git object contents mismatch')
            row = {'path': name, **meta, 'sha256': hashlib.sha256(body).hexdigest()}
            if name in interfaces and any(row[key] != interfaces[name][key]
                                          for key in ('mode', 'bytes', 'sha256')):
                raise ValueError('Public interface bytes or mode differ from reviewed scope: ' + name)
            if name == plan['path'] and (row['sha256'] != plan['sha256'] or meta['mode'] != plan['mode']):
                raise ValueError('Private plan changed; omission requires review')
            if name in reasons:
                omissions.append({**row, 'reason': reasons[name]})
            else:
                retained.append(row)
            destinations = [] if name in reasons else [website]
            if reference and name != plan['path']:
                destinations.append(reference)
            for root in destinations:
                target = root / name
                target.parent.mkdir(parents=True, exist_ok=True)
                target.write_bytes(body)
                target.chmod(0o755 if meta['mode'] == '100755' else 0o644)
        process.stdin.close()
        if process.wait() != 0:
            raise ValueError('Git object reader failed')
        process.stdout.close()
        receipt = {
            'format': 'family-website-source-review-v1',
            'source_commit': commit,
            'eligible_for_publication': False,
            'purpose': policy['purpose'],
            'policy_path': POLICY,
            'policy_sha256': hashlib.sha256(policy_body).hexdigest(),
            'private_reference_included': bool(reference),
            'retained_public_interfaces': list(interfaces.values()),
            'tracked_files': len(files),
            'retained_files': len(retained),
            'omitted_files': len(omissions),
            'omission_reasons': {reason: sum(row['reason'] == reason for row in omissions)
                                 for reason in sorted(set(reasons.values()))},
            'retained_manifest_sha256': digest(retained),
            'omission_manifest_sha256': digest(omissions),
            'retained_manifest': retained,
            'omission_manifest': omissions,
            'limits': [
                'No public source offer, licence grant, dependency compatibility or excerpt clearance.',
                'No network, account, hosted backend or publication action.',
                'Default retain; all browser/SDK/API/build material stays unless a mandatory-source conflict refuses the review.',
                'Exact copies only; modified excerpts and component communication semantics require separate review.',
                'The publisher backend guard is unchanged; builds qualify technical separability only.'
            ]
        }
        (output / 'REVIEW-ONLY.json').write_bytes(encoded(receipt))
        return receipt
    except BaseException:
        if process:
            if process.poll() is None:
                process.kill()
            process.wait()
            for pipe in (process.stdin, process.stdout):
                if pipe and not pipe.closed:
                    pipe.close()
        shutil.rmtree(output)
        raise


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--commit', default='HEAD')
    parser.add_argument('--out', type=Path, required=True)
    parser.add_argument('--with-private-reference', action='store_true',
                        help='Also extract the full private reference, except the pinned operational plan.')
    args = parser.parse_args()
    result = prepare(args.commit, args.out, with_private_reference=args.with_private_reference)
    print(json.dumps({key: value for key, value in result.items() if not key.endswith('_manifest')}))
