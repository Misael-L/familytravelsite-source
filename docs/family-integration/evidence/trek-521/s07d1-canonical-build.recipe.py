# Replay template; requires a fresh private review with --with-private-reference.
# Set FAMILY_REVIEW_SITE, FAMILY_REVIEW_ROOT, FAMILY_REVIEW_NODE_BIN, FAMILY_REVIEW_NPM_CACHE and FAMILY_REVIEW_FIXTURE_URL.
from pathlib import Path
import hashlib, importlib.util, json, os, subprocess

root = Path(os.environ['FAMILY_REVIEW_SITE']).resolve()
review_root = Path(os.environ['FAMILY_REVIEW_ROOT']).resolve()
receipt = json.loads((review_root / 'REVIEW-ONLY.json').read_text())
source = receipt['source_commit']
projects = {name: review_root / name for name in ['private-reference', 'website']}
workspace = {json.loads((root / rel / 'package.json').read_text())['name']: rel
             for rel in json.loads((root / 'package.json').read_text())['workspaces']}

def dependencies(src, dest, project):
    dest.mkdir(exist_ok=True)
    for path in src.iterdir():
        if path.name.startswith('.') and path.name != '.bin':
            continue
        target = dest / path.name
        if path.name.startswith('@'):
            dependencies(path, target, project)
            continue
        pkg = path / 'package.json'
        name = json.loads(pkg.read_text()).get('name') if pkg.is_file() else None
        target.symlink_to(project / workspace[name] if name in workspace else path.resolve(),
                          target_is_directory=path.is_dir())

for project in projects.values():
    dependencies(root / 'node_modules', project / 'node_modules', project)
    for rel in workspace.values():
        if (root / rel / 'node_modules').exists():
            dependencies(root / rel / 'node_modules', project / rel / 'node_modules', project)
    for name, rel in workspace.items():
        assert (project / 'node_modules' / name).resolve() == project / rel

fixture_url = os.environ['FAMILY_REVIEW_FIXTURE_URL']
env = {k: v for k, v in os.environ.items()
       if not k.startswith(('VITE_', 'FAMILY_', 'SUPABASE_', 'CLOUDFLARE_', 'CF_', 'WORKERS_'))}
for name in ['user', 'global']:
    (review_root / (name + '.npmrc')).write_text('')
env.update({'PATH': os.environ['FAMILY_REVIEW_NODE_BIN'] + ':' + env.get('PATH', ''),
            'NODE_OPTIONS': '--max-old-space-size=8192', 'APP_VERSION': 'dev',
            'NPM_CONFIG_USERCONFIG': str(review_root / 'user.npmrc'),
            'NPM_CONFIG_GLOBALCONFIG': str(review_root / 'global.npmrc'),
            'NPM_CONFIG_CACHE': str(review_root / 'npm-cache'), 'NPM_CONFIG_AUDIT': 'false',
            'NPM_CONFIG_FUND': 'false', 'VITE_DATA_PLANE': 'supabase',
            'VITE_SUPABASE_URL': fixture_url,
            'VITE_SUPABASE_ANON_KEY': 'sb_publishable_fixture_supported_core',
            'VITE_FAMILY_CORE_WRITER_PROFILE': 'isolated-task-planner-packing-v1',
            'FAMILY_SOURCE_COMMIT': source, 'FAMILY_RELEASE_BUILD': '0'})
for label, project in projects.items():
    print('canonical build: ' + label, flush=True)
    with (review_root / (label + '-build.log')).open('w') as log:
        subprocess.run(['npm', 'run', 'build:web'], cwd=project, env=env,
                       stdout=log, stderr=subprocess.STDOUT, timeout=240, check=True)

def inventory(project):
    return {str(p.relative_to(project)): hashlib.sha256(p.read_bytes()).hexdigest()
            for p in sorted(project.rglob('*')) if p.is_file()}

reference = inventory(projects['private-reference'] / 'client/dist')
website = inventory(projects['website'] / 'client/dist')
assert reference == website, 'Canonical build outputs differ'
print('canonical assets identical: ' + str(len(website)), flush=True)

# A separate collector run qualifies module provenance from the reduced extract.
# The canonical outputs above include the normal prebuild and postbuild scripts.
collector = '''import {createRequire} from 'node:module';
import {writeFileSync} from 'node:fs';
import {resolve} from 'node:path';
const root=process.argv[2],out=process.argv[3];
const require=createRequire(resolve(root,'client/package.json'));
const {build}=await import(require.resolve('vite'));
process.chdir(resolve(root,'client'));
await build({root:resolve(root,'client'),configFile:resolve(root,'client/vite.config.js'),envDir:resolve(out,'no-env-files'),build:{outDir:resolve(out,'dist'),emptyOutDir:false},plugins:[{name:'private-source-review-module-map',writeBundle:{order:'post',handler(_o,bundle){writeFileSync(resolve(out,'modules.json'),JSON.stringify(Object.values(bundle).filter(v=>v.type==='chunk').map(v=>({file:v.fileName,entry:v.isEntry,imports:v.imports,dynamicImports:v.dynamicImports,modules:Object.keys(v.modules)}))))}}}]});
'''
collector_path = review_root / 'collect.mjs'
collector_path.write_text(collector)
collected = review_root / 'collected'
collected.mkdir()
with (review_root / 'collector-build.log').open('w') as log:
    subprocess.run(['node', str(collector_path), str(projects['website']), str(collected)],
                   cwd=projects['website'], env=env, stdout=log, stderr=subprocess.STDOUT, timeout=240, check=True)
collector_assets = inventory(collected / 'dist')
assert all(website.get(name) == sha for name, sha in collector_assets.items()), 'Collector differs from canonical output'
spec = importlib.util.spec_from_file_location('provenance', root / 'scripts/family/runtime_inventory.py')
provenance = importlib.util.module_from_spec(spec)
spec.loader.exec_module(provenance)
result = provenance.inventory(projects['website'], json.loads((collected / 'modules.json').read_text()),
                              collected / 'dist', Path(os.environ['FAMILY_REVIEW_NPM_CACHE']))
(review_root.parent / 's07d1-browser-provenance.json').write_text(json.dumps(result, indent=2) + '\n')
proof = {key: value for key, value in receipt.items() if not key.endswith('_manifest')}
proof.update({'canonical_build_command': 'npm run build:web',
              'canonical_build_includes_icon_generation_and_precompression': True,
              'canonical_full_and_reduced_assets_identical': True,
              'canonical_asset_files': len(website),
              'canonical_asset_manifest_sha256': hashlib.sha256(json.dumps(website, sort_keys=True).encode()).hexdigest(),
              'collector_asset_files': len(collector_assets),
              'collector_is_canonical_subset_with_identical_bytes': True,
              'verified_packages': len(result['packages']),
              'verified_dependency_files_including_metadata': sum(p['verified_files_including_metadata'] for p in result['packages']),
              'all_workspace_links_resolve_within_own_extract': True,
              'foreign_project_modules': result['foreign_project_modules'],
              'stock_node_server_modules': result['stock_node_server_modules'],
              'raw_private_backend_files_in_website': sum(p.is_file() for p in (projects['website'] / 'supabase').rglob('*')),
              'fresh_npm_install': False, 'production_mutations': 0,
              'executed_recipe_sha256': hashlib.sha256(Path(__file__).read_bytes()).hexdigest()})
(review_root.parent / 's07d1-source-build-proof.json').write_text(json.dumps(proof, indent=2) + '\n')
print(json.dumps(proof), flush=True)
