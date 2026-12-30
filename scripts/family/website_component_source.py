#!/usr/bin/env python3
"""Export the reviewed website component. No network, grant or activation action."""
from pathlib import Path
import hashlib
import json
import re
import shutil
import subprocess
import tempfile

from website_source_review import (PUBLIC_INTERFACE_PATHS, encoded, prepare,
                                   public_interface_rows, safe_path, source_tree)

POLICY = 'scripts/family/website-source-publication-policy.json'
MAP_PROFILE = 'maplibre-only-v1'
REASONS = {
    'canonical_private_backend_review_pending': 'separate_private_backend_component',
    'exact_nonempty_private_backend_copy_review_pending': 'exact_copy_of_private_backend_component',
    'existing_hash_pinned_private_operational_plan': 'hash_pinned_private_operational_plan',
}
REQUIRED_PREFIXES = ('client/', 'family-backend/', 'family-shared/', 'shared/', 'heic-codec/',
                     'licenses/', 'server/assets/atlas/')
REQUIRED_FILES = ('LICENSE', 'NOTICE.md', 'package.json', 'package-lock.json', '.nvmrc',
                  'client/package.json', 'client/vite.config.js', 'client/familyMapDistribution.mjs',
                  'family-backend/package.json', 'family-shared/package.json', 'shared/package.json',
                  'heic-codec/package.json', 'scripts/publish-corresponding-source.sh',
                  'scripts/family/source_boundary.py', 'scripts/family/website_source_review.py',
                  'scripts/family/website-source-review-policy.json', POLICY,
                  'scripts/family/website_component_source.py')


def omission_rows(receipt):
    return [{'path': row['path'], 'mode': row['mode'], 'bytes': row['bytes'],
             'sha256': row['sha256'], 'reason': REASONS[row['reason']]}
            for row in receipt['omission_manifest']]


def load_policy(repo, commit):
    body = subprocess.check_output(['git', '-C', str(repo), 'show', commit + ':' + POLICY])
    policy = json.loads(body)
    if (policy.get('format') != 'family-website-publication-policy-v1'
            or policy.get('component') != 'website'
            or policy.get('default_action') != 'retain_exact_git_blob_and_executable_bit'
            or policy.get('required_map_profile') != MAP_PROFILE):
        raise ValueError('Unsupported website publication policy')
    if not set(REQUIRED_PREFIXES).issubset(policy.get('mandatory_prefixes', [])):
        raise ValueError('Website publication policy removed a required source root')
    if not set(REQUIRED_FILES).issubset(policy.get('mandatory_files', [])):
        raise ValueError('Website publication policy removed required build material')
    interfaces = public_interface_rows(policy.get('retained_interfaces', []))
    if ('retained_interfaces' in policy and hashlib.sha256(encoded(policy['retained_interfaces'])).hexdigest()
            != policy.get('retained_interfaces_sha256')):
        raise ValueError('Public interface digest mismatch')
    paths = set()
    for row in policy['exclusions']:
        if set(row) != {'path', 'mode', 'bytes', 'sha256', 'reason'}:
            raise ValueError('Invalid website exclusion entry')
        name = safe_path(row['path'])
        if (row['mode'] not in ('100644', '100755') or type(row['bytes']) is not int or row['bytes'] < 0
                or not isinstance(row['sha256'], str) or not re.fullmatch('[0-9a-f]{64}', row['sha256'])
                or row['reason'] not in REASONS.values()):
            raise ValueError('Invalid website exclusion metadata')
        if name in paths:
            raise ValueError('Duplicate website exclusion')
        paths.add(name)
        if name in interfaces:
            raise ValueError('Exclusion intersects required public interface: ' + name)
        if (name in policy['mandatory_files'] or name.startswith(tuple(policy['mandatory_prefixes']))):
            raise ValueError('Exclusion intersects required website source: ' + name)
    if hashlib.sha256(encoded(policy['exclusions'])).hexdigest() != policy['exclusions_sha256']:
        raise ValueError('Website exclusion digest mismatch')
    return policy, hashlib.sha256(body).hexdigest()


def export_component(repo, commit, output, *, scope_commit=None):
    repo = Path(repo).resolve()
    commit = subprocess.check_output(
        ['git', '-C', str(repo), 'rev-parse', '--verify', '--end-of-options', commit + '^{commit}'],
        text=True).strip()
    policy_source = commit
    if scope_commit is not None:
        # A later exact review may qualify an already frozen source revision.
        # It never supplies replacement source bytes or an arbitrary policy file.
        if not isinstance(scope_commit, str) or not re.fullmatch('[0-9a-f]{40}|[0-9a-f]{64}', scope_commit):
            raise ValueError('Exact immutable scope-review commit required')
        resolved = subprocess.check_output(['git', '-C', str(repo), 'rev-parse', '--verify',
            '--end-of-options', scope_commit + '^{commit}'], text=True).strip()
        if resolved != scope_commit:
            raise ValueError('Scope review must name the commit object itself')
        ancestor = subprocess.run(['git', '-C', str(repo), 'merge-base', '--is-ancestor', commit, scope_commit],
            capture_output=True)
        if ancestor.returncode != 0:
            raise ValueError('Scope review must descend from the frozen source')
        policy_source = scope_commit
    policy, policy_hash = load_policy(repo, policy_source)
    files = source_tree(repo, commit)
    selected = [row for row in policy['exclusions'] if row['path'] in files]
    interfaces = public_interface_rows(policy.get('retained_interfaces', []))
    selected_interfaces = [row for row in interfaces.values() if row['path'] in files]
    if {row['path'] for row in selected_interfaces} != PUBLIC_INTERFACE_PATHS.intersection(files):
        raise ValueError('Required website protocol source has no exact scope review')
    if scope_commit is None and selected != policy['exclusions']:
        raise ValueError('Website exclusions changed; exact source scope review required')
    if set(policy['mandatory_files']) - files.keys():
        raise ValueError('Required website source is missing')
    if 'RELEASE_MANIFEST.json' in files:
        raise ValueError('Tracked RELEASE_MANIFEST.json conflicts with generated release metadata')
    requested = Path(output).absolute()
    if requested.is_symlink() or (requested.exists() and not requested.is_dir()):
        raise ValueError('Output root must be a real directory')
    requested.mkdir(mode=0o700, parents=True, exist_ok=True)
    output = requested.resolve()
    if output.is_relative_to(repo):
        raise ValueError('Website component output must be outside the source checkout')
    if any((output / name).exists() or (output / name).is_symlink()
           for name in ('extract', 'mirror', 'build', 'source-archive.json')):
        raise ValueError('Output already contains publication work; choose a fresh --out')
    extract = output / 'extract'
    created = False
    try:
        with tempfile.TemporaryDirectory(prefix='.website-component-', dir=output) as work:
            receipt = prepare(commit, Path(work) / 'review', repo=repo,
                              public_interfaces=selected_interfaces)
            actual = omission_rows(receipt)
            if actual != selected:
                raise ValueError('Website exclusions changed; review exact paths, bytes and modes before publication')
            retained = {row['path'] for row in receipt['retained_manifest']}
            if set(policy['mandatory_files']) - retained:
                raise ValueError('Required website source would be omitted')
            if any(row['path'].startswith('supabase/') and row['path'] not in interfaces
                   for row in receipt['retained_manifest']):
                raise ValueError('Raw private backend source remains in website component')
            archive = {
                'policy': 'family.website-component.v1', 'privateCommit': commit,
                'componentPolicyPath': POLICY, 'componentPolicySha256': policy_hash,
                'requiredMapProfile': MAP_PROFILE,
                'trackedFiles': receipt['tracked_files'], 'sourceFilesRetained': receipt['retained_files'],
                'allRetainedBytesAndModesMatchGit': True,
                'retainedPublicInterfaces': selected_interfaces,
                'retainedPublicInterfacesSha256': hashlib.sha256(encoded(selected_interfaces)).hexdigest(),
                'retainedManifestSha256': receipt['retained_manifest_sha256'],
                'exclusionsSha256': hashlib.sha256(encoded(actual)).hexdigest(), 'omissions': actual,
                'scope': 'Complete website/client interfaces and build inputs; separate private backend implementation excluded.',
                'authorization': 'Scope receipt only; publication and production activation remain separate actions.',
            }
            if scope_commit is not None:
                archive['componentPolicySourceCommit'] = policy_source
                archive['reviewedExclusionsSha256'] = policy['exclusions_sha256']
                archive['reviewedPathsAbsentFromFrozenSource'] = [row['path'] for row in policy['exclusions']
                    if row['path'] not in files]
            (Path(work) / 'review/website').rename(extract)
            created = True
            with (output / 'source-archive.json').open('x') as destination:
                json.dump(archive, destination, indent=2)
                destination.write('\n')
        return archive
    except BaseException:
        if created:
            shutil.rmtree(extract)
        raise
