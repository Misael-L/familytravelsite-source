# Replay template: provide the synthetic fixture URL through FAMILY_REVIEW_FIXTURE_URL.
from pathlib import Path, PurePosixPath
import hashlib, importlib.util, json, os, shutil, subprocess, tarfile, tempfile

root = Path('/private/tmp/family-trek-521-delivery-20261126/site')
out = root.parent
spec = importlib.util.spec_from_file_location('boundary', root / 'scripts/family/source_boundary.py')
boundary = importlib.util.module_from_spec(spec)
spec.loader.exec_module(boundary)
commit = subprocess.check_output(['git', 'rev-parse', 'HEAD'], cwd=root, text=True).strip()
review = boundary.review(commit)
work = Path(tempfile.mkdtemp(prefix='family-codec-source-proof-', dir='/private/tmp'))
full, website = work / 'full', work / 'website'
full.mkdir()
raw = subprocess.check_output(['git', 'ls-tree', '-r', '-l', '-z', commit], cwd=root)
tree = {}
for entry in raw.split(b'\0'):
    if not entry: continue
    meta, name = entry.split(b'\t', 1)
    mode, kind, oid, size = meta.decode().split()
    name = name.decode()
    assert kind == 'blob' and mode in ['100644', '100755']
    assert not PurePosixPath(name).is_absolute() and all(p not in ['', '.', '..', '.git'] for p in name.split('/'))
    assert not any(c in name for c in ['\\', '\n', '\r', '\x00'])
    tree[name] = {'mode': mode, 'blob': oid, 'bytes': int(size)}
plan = '.cursor/plans/existing-family-backend-integration.plan.md'
with tempfile.TemporaryFile() as handle:
    subprocess.run(['git', 'archive', '--format=tar', commit], cwd=root, stdout=handle, check=True)
    handle.seek(0)
    with tarfile.open(fileobj=handle, mode='r:') as archive:
        members = archive.getmembers()
        assert {m.name for m in members if m.isfile()} == set(tree)
        for member in members:
            assert member.isdir() or member.isfile()
            if member.isdir(): continue
            name = member.name
            expected = tree[name]
            body = archive.extractfile(member).read()
            assert hashlib.sha1(b'blob ' + str(len(body)).encode() + b'\0' + body).hexdigest() == expected['blob']
            assert bool(member.mode & 0o111) == (expected['mode'] == '100755')
            if name == plan:
                assert hashlib.sha256(body).hexdigest() == 'c4677c13b949e3f714fe3f07f58f10c0a54af72a23537d7bb43e356240512449'
                continue
            dest = full / name
            dest.parent.mkdir(parents=True, exist_ok=True)
            dest.write_bytes(body)
            dest.chmod(0o755 if expected['mode'] == '100755' else 0o644)
shutil.copytree(full, website)
# Replace the website codec only from the source download actually served by the candidate.
source_download = out / 'codec-licensed-build/dist/legal/heic-codec-source.tar.gz'
expected_codec = {str(p.relative_to(full/'heic-codec')): hashlib.sha256(p.read_bytes()).hexdigest() for p in (full/'heic-codec').rglob('*') if p.is_file()}
shutil.rmtree(website / 'heic-codec')
with tarfile.open(source_download, 'r:gz') as codec_tar:
    members = codec_tar.getmembers()
    assert all(m.isfile() and m.name.startswith('heic-to-family/') and '..' not in PurePosixPath(m.name).parts for m in members)
    assert {m.name.removeprefix('heic-to-family/') for m in members} == set(expected_codec)
    for member in members:
        name = member.name.removeprefix('heic-to-family/')
        body = codec_tar.extractfile(member).read()
        assert hashlib.sha256(body).hexdigest() == expected_codec[name]
        dest = website / 'heic-codec' / name
        dest.parent.mkdir(parents=True, exist_ok=True)
        dest.write_bytes(body)

omitted = set(review['pending_files']) | {v['path'] for v in review['additional_exact_copy_paths']}
for name in omitted:
    assert not name.startswith(('client/', 'server/', 'shared/', 'family-backend/', 'family-shared/', 'licenses/', 'heic-codec/'))
    (website / name).unlink()
assert not any(p.is_file() for p in (website / 'supabase').rglob('*'))
workspace = {json.loads((root / rel / 'package.json').read_text())['name']: rel for rel in json.loads((root / 'package.json').read_text())['workspaces']}

def deps(src, dest, project):
    dest.mkdir(exist_ok=True)
    for path in src.iterdir():
        if path.name.startswith('.') and path.name != '.bin': continue
        target = dest / path.name
        if path.name.startswith('@'):
            deps(path, target, project)
            continue
        pkg = path / 'package.json'
        name = json.loads(pkg.read_text()).get('name') if pkg.is_file() else None
        target.symlink_to(project / workspace[name] if name in workspace else path.resolve(), target_is_directory=path.is_dir())

env = {k: v for k, v in os.environ.items() if not k.startswith(('VITE_', 'FAMILY_', 'SUPABASE_', 'CLOUDFLARE_', 'CF_'))}
env['PATH'] = '/Users/Misael/.nvm/versions/node/v24.22.2/bin:' + env.get('PATH', '')
env['NODE_OPTIONS'] = '--max-old-space-size=8192'
env['VITE_SUPABASE_URL'] = os.environ['FAMILY_REVIEW_FIXTURE_URL']
recipe = '''import {createRequire} from 'node:module';
import {writeFileSync} from 'node:fs';
import {resolve} from 'node:path';
const root=process.argv[2],out=process.argv[3],source=process.argv[4];
const require=createRequire(resolve(root,'client/package.json'));
const {build}=await import(require.resolve('vite'));
Object.assign(process.env,{VITE_DATA_PLANE:'supabase',VITE_SUPABASE_URL:process.env.VITE_SUPABASE_URL,VITE_SUPABASE_ANON_KEY:'sb_publishable_fixture_supported_core',VITE_FAMILY_CORE_WRITER_PROFILE:'isolated-task-planner-packing-v1',FAMILY_SOURCE_COMMIT:source,FAMILY_RELEASE_BUILD:'0'});
process.chdir(resolve(root,'client'));
await build({root:resolve(root,'client'),configFile:resolve(root,'client/vite.config.js'),envDir:resolve(out,'no-env-files'),build:{outDir:resolve(out,'dist'),emptyOutDir:false},plugins:[{name:'source-boundary-proof',writeBundle:{order:'post',handler(_o,bundle){writeFileSync(resolve(out,'modules.json'),JSON.stringify(Object.values(bundle).filter(v=>v.type==='chunk').map(v=>({file:v.fileName,entry:v.isEntry,imports:v.imports,dynamicImports:v.dynamicImports,modules:Object.keys(v.modules)}))))}}}]});
'''
build_script = work / 'build.mjs'
build_script.write_text(recipe)
for label, project in [('full', full), ('website', website)]:
    deps(root / 'node_modules', project / 'node_modules', project)
    for rel in json.loads((root / 'package.json').read_text())['workspaces']:
        if (root / rel / 'node_modules').exists(): deps(root / rel / 'node_modules', project / rel / 'node_modules', project)
    output = work / (label + '-build')
    output.mkdir()
    with (out / ('codec-source-' + label + '-build.log')).open('w') as log:
        for command in [['npm', 'run', 'build', '--workspace=@family/shared-compat'], ['npm', 'run', 'build', '--workspace=@trek/shared'], ['node', str(build_script), str(project), str(output), commit]]:
            subprocess.run(command, cwd=project, env=env, stdout=log, stderr=subprocess.STDOUT, timeout=180, check=True)

def inventory(project):
    return {str(p.relative_to(project)): hashlib.sha256(p.read_bytes()).hexdigest() for p in sorted(project.rglob('*')) if p.is_file()}
reference = inventory(work / 'full-build/dist')
reduced = inventory(work / 'website-build/dist')
assert reference == reduced, 'Build bytes differ after removing private implementation and exact copies'
modules = json.loads((work / 'website-build/modules.json').read_text())
project_modules = [name for chunk in modules for name in chunk['modules'] if str(website) in name]
assert not any('/supabase/' in name.removeprefix(str(website))[:10] or '/scripts/backend/' in name for name in project_modules)
assert not any(str(root) in name or str(full) in name for chunk in modules for name in chunk['modules'])
manifest = {name: tree[name] for name in sorted(omitted)}
receipt = {'downloaded_codec_recombined': True, 'downloaded_codec_files': len(expected_codec), 'format': 'family-source-boundary-build-proof-v1', 'source_commit': commit, 'workdir': str(work), 'scope': 'Private review extracts; no source offer, licence grant or publication. Third-party dependencies reused from verified caches; all workspace links redirected to the respective extract. Not a clean npm install or live-backend qualification.', 'canonical_backend_files_removed': len(review['pending_files']), 'additional_exact_copy_paths_removed': len(review['additional_exact_copy_paths']), 'private_plan_omitted_by_existing_pinned_policy': True, 'retained_source_files': len(tree) - len(omitted) - (plan in tree), 'omission_manifest_sha256': hashlib.sha256(json.dumps(manifest,sort_keys=True).encode()).hexdigest(), 'full_and_reduced_builds_identical': True, 'identical_asset_files': len(reference), 'asset_manifest_sha256': hashlib.sha256(json.dumps(reference,sort_keys=True).encode()).hexdigest(), 'foreign_project_modules': 0, 'raw_private_backend_files_in_website': 0, 'source_files_sent_to_external_services': 0, 'production_mutations': 0}
(out / 'codec-source-build-proof.json').write_text(json.dumps(receipt, indent=2) + '\n')
print(json.dumps(receipt))
