# Replay template: provide the synthetic fixture URL through FAMILY_REVIEW_FIXTURE_URL.
from pathlib import Path
import hashlib, json, os, subprocess

out = Path('/private/tmp/family-trek-521-delivery-20261126')
receipt = json.loads((out / 'codec-source-build-proof.json').read_text())
work = Path(receipt['workdir'])
env = {k: v for k, v in os.environ.items() if not k.startswith(('VITE_', 'FAMILY_', 'SUPABASE_', 'CLOUDFLARE_', 'CF_'))}
env.update({'PATH': '/Users/Misael/.nvm/versions/node/v24.22.2/bin:' + env.get('PATH',''), 'NODE_OPTIONS': '--max-old-space-size=8192', 'VITE_DATA_PLANE': 'supabase', 'VITE_SUPABASE_URL': os.environ['FAMILY_REVIEW_FIXTURE_URL'], 'VITE_SUPABASE_ANON_KEY': 'sb_publishable_fixture_supported_core', 'VITE_FAMILY_CORE_WRITER_PROFILE': 'isolated-task-planner-packing-v1', 'FAMILY_SOURCE_COMMIT': receipt['source_commit'], 'FAMILY_RELEASE_BUILD': '0'})
for label in ['full', 'website']:
    with (out / ('codec-canonical-' + label + '.log')).open('w') as log:
        subprocess.run(['npm', 'run', 'build:web'], cwd=work / label, env=env, stdout=log, stderr=subprocess.STDOUT, timeout=240, check=True)
def inventory(project):
    return {str(p.relative_to(project)): hashlib.sha256(p.read_bytes()).hexdigest() for p in sorted(project.rglob('*')) if p.is_file()}
reference = inventory(work / 'full/client/dist')
reduced = inventory(work / 'website/client/dist')
assert reference == reduced, 'Canonical website build differs after backend/source-copy removal'
receipt.update({'canonical_build_command': 'npm run build:web', 'canonical_build_includes_icon_generation_and_precompression': True, 'canonical_full_and_reduced_assets_identical': True, 'canonical_asset_files': len(reference), 'canonical_asset_manifest_sha256': hashlib.sha256(json.dumps(reference,sort_keys=True).encode()).hexdigest()})
(out / 'codec-source-build-proof.json').write_text(json.dumps(receipt, indent=2) + '\n')
print(json.dumps(receipt))
