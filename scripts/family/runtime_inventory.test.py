import base64, hashlib, importlib.util, io, json, tarfile, tempfile, unittest
from pathlib import Path

spec = importlib.util.spec_from_file_location('runtime_inventory', Path(__file__).with_name('runtime_inventory.py'))
module = importlib.util.module_from_spec(spec); spec.loader.exec_module(module)


class Provenance(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory(); self.addCleanup(self.temp.cleanup)
        self.base = Path(self.temp.name); self.root = self.base/'repo'; self.root.mkdir()
        self.cache = self.base/'cache'; self.package = self.root/'node_modules/library'; self.package.mkdir(parents=True)
        self.package.joinpath('package.json').write_text(json.dumps({'name':'library','version':'1.0.0','license':'MIT'}))
        self.package.joinpath('index.js').write_bytes(b'export const value = 1;')
        self.package.joinpath('LICENSE').write_text('Fixture MIT notice')
        buffer = io.BytesIO()
        with tarfile.open(fileobj=buffer, mode='w:gz') as tar:
            for name in ['index.js','package.json','LICENSE']:
                data = (self.package/name).read_bytes()
                info = tarfile.TarInfo('package/'+name); info.size = len(data)
                tar.addfile(info, io.BytesIO(data))
        raw = buffer.getvalue(); digest = hashlib.sha512(raw).digest(); hex_ = digest.hex()
        self.archive = self.cache/'content-v2/sha512'/hex_[:2]/hex_[2:4]/hex_[4:]
        self.archive.parent.mkdir(parents=True); self.archive.write_bytes(raw)
        self.entry = {'version':'1.0.0','integrity':'sha512-'+base64.b64encode(digest).decode()}
        self.entries = [('node_modules/library',self.entry)]
        self.root.joinpath('package-lock.json').write_text(json.dumps({'lockfileVersion':3,'packages':{'node_modules/library':self.entry}}))
        self.source = self.root/'client/main.js'; self.source.parent.mkdir(); self.source.write_text('import "library";')
        self.dist = self.base/'dist'; self.dist.joinpath('assets').mkdir(parents=True)
        self.dist.joinpath('assets/entry.helpers-hash.js').write_text('export{};')
        self.chunks = [{'file':'assets/entry.helpers-hash.js','entry':True,'modules':[str(self.source),str(self.package/'index.js'),'\x00rolldown/runtime.js']}]

    def verify(self):
        return module.inventory(self.root, self.chunks, self.dist, self.cache)

    def test_emitted_files_bind_to_lock_and_cached_archive(self):
        result = self.verify()
        self.assertEqual(result['packages'][0]['consumed_files'],1)
        self.assertEqual(result['packages'][0]['version'],'1.0.0')
        self.assertFalse(result['external_inventory_disclosure'])

    def test_changed_installed_source_is_rejected(self):
        self.package.joinpath('index.js').write_text('export const value = 2;')
        with self.assertRaisesRegex(ValueError,'differs from locked archive'): self.verify()

    def test_changed_archive_is_rejected(self):
        self.archive.write_bytes(b'corrupt archive')
        with self.assertRaisesRegex(ValueError,'modified offline'): self.verify()

    def test_changed_license_notice_is_rejected(self):
        self.package.joinpath('LICENSE').write_text('Changed copyright notice')
        with self.assertRaisesRegex(ValueError,'differs from locked archive'): self.verify()

    def test_prefixed_mit_notice_is_verified_and_cannot_be_changed(self):
        self.package.joinpath('LICENSE').rename(self.package/'MIT-LICENCE.txt')
        buffer = io.BytesIO()
        with tarfile.open(fileobj=buffer, mode='w:gz') as tar:
            for name in ['index.js', 'package.json', 'MIT-LICENCE.txt']:
                data = (self.package/name).read_bytes()
                info = tarfile.TarInfo('package/'+name); info.size = len(data)
                tar.addfile(info, io.BytesIO(data))
        raw = buffer.getvalue(); digest = hashlib.sha512(raw).digest(); key = digest.hex()
        archive = self.cache/'content-v2/sha512'/key[:2]/key[2:4]/key[4:]
        archive.parent.mkdir(parents=True, exist_ok=True); archive.write_bytes(raw)
        entries = [('node_modules/library', {'version':'1.0.0', 'integrity':'sha512-'+base64.b64encode(digest).decode()})]
        result = module.verify_package(self.package, entries, {'index.js'}, self.cache)
        self.assertEqual(result['license_files'], ['MIT-LICENCE.txt'])
        self.package.joinpath('MIT-LICENCE.txt').write_text('Changed attribution')
        with self.assertRaisesRegex(ValueError, 'differs from locked archive'):
            module.verify_package(self.package, entries, {'index.js'}, self.cache)

    def test_changed_package_identity_is_rejected(self):
        self.package.joinpath('package.json').write_text('{"name":"other-library","version":"1.0.0"}')
        with self.assertRaisesRegex(ValueError,'differs from locked archive'): self.verify()

    def test_version_drift_is_rejected(self):
        self.package.joinpath('package.json').write_text('{"name":"library","version":"2.0.0"}')
        with self.assertRaisesRegex(ValueError,'lockfile version'): self.verify()

    def test_missing_archive_member_is_rejected(self):
        self.package.joinpath('extra.js').write_text('extra')
        with self.assertRaisesRegex(ValueError,'absent from locked archive'):
            module.verify_package(self.package,self.entries,{'extra.js'},self.cache)

    def test_foreign_project_and_server_code_are_rejected(self):
        foreign = self.base/'foreign.js'; foreign.write_text('foreign')
        server = self.root/'server/main.js'; server.parent.mkdir(); server.write_text('server')
        for file, message in [(foreign,'Foreign project'),(server,'Server source')]:
            with self.subTest(file=file.name):
                self.chunks[0]['modules'].append(str(file))
                with self.assertRaisesRegex(ValueError,message): self.verify()
                self.chunks[0]['modules'].pop()

    def test_output_path_cannot_escape_dist(self):
        self.chunks[0]['file']='../private.js'
        with self.assertRaisesRegex(ValueError,'Unsafe output path'): self.verify()

    def test_symlinked_cached_package_still_requires_exact_locked_bytes(self):
        moved = self.base/'shared-library'; self.package.rename(moved); self.package.symlink_to(moved,target_is_directory=True)
        self.chunks[0]['modules'][1]=str(moved/'index.js')
        self.assertEqual(self.verify()['packages'][0]['name'],'library')
        moved.joinpath('index.js').write_text('changed cached bytes')
        with self.assertRaisesRegex(ValueError,'differs from locked archive'): self.verify()


if __name__ == '__main__': unittest.main()
