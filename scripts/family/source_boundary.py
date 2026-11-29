#!/usr/bin/env python3
"""Describe the immutable source-license boundary; never grant publication."""
from pathlib import Path
import argparse, collections, hashlib, json, subprocess

ROOT = Path(__file__).resolve().parents[2]


def protected_aliases(files, pending):
    """Find exact nonempty copies outside protected paths, without inferring rights."""
    by_blob = collections.defaultdict(list)
    for name, meta in pending.items():
        if meta['bytes']:
            by_blob[meta['blob']].append(name)
    return [
        {'path': name, **meta, 'protected_paths': sorted(by_blob[meta['blob']])}
        for name, meta in sorted(files.items())
        if name not in pending and meta['bytes'] and meta['blob'] in by_blob
    ]


def review(commit, repo=None):
    def git(*args): return subprocess.check_output(['git', '-C', str(repo or ROOT), *args])
    commit = git('rev-parse', '--verify', '--end-of-options', commit+'^{commit}').decode().strip()
    origin = json.loads(git('show', commit+':docs/backend-origin/import-manifest.json'))
    imported = {entry['destination_path'] for entry in origin['files']}
    files = {}
    for entry in git('ls-tree', '-r', '-l', '-z', commit).split(b'\0'):
        if not entry: continue
        fields, name = entry.split(b'\t',1)
        mode, kind, blob, size = fields.decode().split()
        if kind != 'blob' or mode not in ('100644','100755'): raise ValueError('Nonregular source tree entry')
        files[name.decode()] = {'blob':blob,'bytes':int(size)}
    if not imported.issubset(files): raise ValueError('Imported source missing')
    pending = {name:meta for name,meta in files.items() if name in imported or name.startswith(
        ('supabase/','scripts/backend/','docs/backend-origin/','scripts/family/check-backend-import'))}
    aliases = protected_aliases(files, pending)
    fingerprint = hashlib.sha256(json.dumps(pending,sort_keys=True).encode()).hexdigest()
    return {'format':'family-source-boundary-review-v1','source_commit':commit,
            'status':'rights_review_pending_no_publication_authorized',
            'website_license':'AGPL-3.0-only','backend_origin_commit':origin['origin']['commit'],
            'backend_origin_license':'Private, non-commercial family use; prior written permission required for distribution.',
            'original_licenses_and_hashes_preserved':True,'publication_guard':'unchanged; --push refuses a backend import',
            'pending_file_count':len(pending),'pending_bytes':sum(meta['bytes'] for meta in pending.values()),
            'pending_manifest_sha256':fingerprint,'pending_files':pending,
            'additional_exact_copy_paths': aliases,
            'additional_exact_copy_count': len(aliases),
            'copy_review_scope': 'Exact nonempty Git blob matches only. Copies in older website history may have separate prior publication authority; this inventory neither revokes that authority nor grants new rights. Absence of an exact match does not exclude excerpts or modified copies.',
            'pending_scope_counts':dict(collections.Counter(
                '/'.join(name.split('/')[:2]) if name.startswith(('supabase/','scripts/backend/','docs/backend-origin/'))
                else 'imported docs/scripts' for name in pending)),
            'recommended_owner_decision':
                'Preserve the private backend by default. Assess a website-only corresponding-source offer that retains its public client/API contracts and build material; HTTP transport or separate folders alone do not establish a legal component boundary. An authorized compatible grant for owner-controlled backend material is an alternative, not a prerequisite inferred from consolidation.',
            'candidate_options': [
                {'id':'separate_private_backend','state':'technical_and_license_boundary_review_required',
                 'conditions':['Retain complete website/client source, API interfaces and build scripts.','Prove the website builds without private backend implementation.','Review the communication semantics and applicable source requirements before any omission.']},
                {'id':'owner_source_grant','state':'no_grant_authorized',
                 'conditions':['Confirm rights to each proposed backend source item.','Define exact public scope and compatible terms while retaining original notices.','Do not include live data, credentials, media or private operational plans.']},
            ],
            'no_approval_inferred_from': ['source consolidation','local verification','prior website releases','this report'],
            'excluded_from_any_proposed_source_offer': ['live database contents','media library','credentials','local service linkage','private operational plans'],
            'sources': ['https://www.gnu.org/licenses/agpl-3.0.html','https://www.gnu.org/licenses/gpl-faq.html#HeardOtherLicense']}


if __name__ == '__main__':
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--commit',default='HEAD')
    parser.add_argument('--out',type=Path,required=True)
    args=parser.parse_args(); result=review(args.commit)
    args.out.write_text(json.dumps(result,indent=2)+'\n')
    print(json.dumps({key:result[key] for key in ['source_commit','status','pending_file_count','pending_bytes','pending_manifest_sha256','additional_exact_copy_count']}))
