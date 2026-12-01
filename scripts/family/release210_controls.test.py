"""Closed schema210 SQL generation; native execution is qualified separately."""
from pathlib import Path
from hashlib import sha256
import json, re, tempfile, unittest
import release210_maintenance as release
from release210_operator import ReleaseOperator as Operator
from release195_operator import ReleaseOperator as PreviousOperator
import release195_maintenance as previous

ROOT=Path(__file__).resolve().parents[2]
NONCE='ab'*16


class Schema210Controls(unittest.TestCase):
    def test_exact_catalog_contains_every_native_revision_and_retired_preimage(self):
        release.validate_sources(ROOT)
        catalog=json.loads((ROOT/release.CATALOG_PATH).read_text())
        self.assertEqual(len(release.FILES),15);self.assertEqual(len(release.COMMANDS),48)
        self.assertEqual(sum(c['introduced']==195 for c in catalog['commands']),17)
        self.assertEqual(sum(c['introduced']>195 for c in catalog['commands']),31)
        for signature,row in previous.COMMANDS.items():
            if not row[2]:
                command=next(c for c in catalog['commands']if c['signature']==signature)
                self.assertTrue(all(not r['execute']['service_role']for r in command['revisions']))

    def test_group_is_one_invoker_request_with_fifteen_exact_receipts(self):
        sql=release.migration_group(ROOT,NONCE,operator=Operator.CLI)
        self.assertEqual(sql.count('insert into supabase_migrations.schema_migrations'),15)
        self.assertTrue(sql.startswith('do $family_group_'))
        pieces=[]
        for name in release.FILES:
            item=release.migration_transaction(name,(ROOT/'supabase/migrations'/name).read_bytes(),NONCE,operator=Operator.CLI)
            pieces.append(item[len('begin;\n'):-len('commit;\n')])
        body='\n'.join(pieces);digest=sha256(body.encode()).hexdigest()
        self.assertTrue('$family_sql_'+digest+'$'+body+'$family_sql_'+digest+'$'in sql,'Exact ordered SQL body must be preserved')
        self.assertTrue(sql==release.single_command_group(body),'One canonical invoker statement required')

    def test_historical_operator_never_selects_schema210(self):
        for operator in [PreviousOperator.CLI,PreviousOperator.DIRECT,None,'cli-postgres-210',True]:
            with self.subTest(operator=operator),self.assertRaises(ValueError):
                release.pause_transaction(NONCE,'a'*64,operator=operator)
        with self.assertRaises(ValueError):previous.window_assertion(NONCE,210)
        self.assertEqual(len(previous.FILES),9)

    def test_only_original_budget_modes_and_expiry_guard_are_used(self):
        for duration,kwargs in [(180,{}),(600,{}),(600,{'credential_lifetime_seconds':300})]:
            sql=release.pause_transaction(NONCE,'a'*64,operator=Operator.CLI,maximum_release_seconds=duration,**kwargs)
            self.assertIn(f'make_interval(secs=>{duration})',sql)
            self.assertIn('rolvaliduntil',sql)
        for duration in [True,0,300,601,'600']:
            with self.assertRaises(ValueError):release.pause_transaction(NONCE,'a'*64,maximum_release_seconds=duration)

    def test_wrong_count_nonce_and_runtime_digest_are_refused(self):
        for count in [194,211,True,'210',None]:
            with self.subTest(count=count),self.assertRaises(ValueError):release.window_assertion(NONCE,count)
        for nonce in ['', 'ab'*15, 'AB'*16,True]:
            with self.assertRaises(ValueError):release.pause_transaction(nonce,'a'*64)
        for digest in ['',None,'a'*63,'A'*64,True]:
            with self.assertRaises(ValueError):release.pause_transaction(NONCE,digest)

    def test_no_partial_schema_can_abort_or_reopen(self):
        abort=release.restore_transaction(NONCE,completed_release=False)
        reopen=release.restore_transaction(NONCE,completed_release=True,runtime_acceptance_sha256='a'*64)
        self.assertIn('schema_migrations)<>195',abort)
        self.assertIn('schema_migrations)<>210',reopen)
        for result in [None,0,1,'true']:
            with self.assertRaises(ValueError):release.restore_transaction(NONCE,completed_release=result)
        with self.assertRaises(ValueError):release.restore_transaction(NONCE,completed_release=True)
        with self.assertRaises(ValueError):release.restore_transaction(NONCE,completed_release=False,runtime_acceptance_sha256='a'*64)

    def test_every_source_order_and_catalog_is_rechecked_before_group_rendering(self):
        for change in [*release.FILES,'order','target','catalog']:
            with self.subTest(change=change),tempfile.TemporaryDirectory()as folder:
                root=Path(folder);(root/'supabase/migrations').mkdir(parents=True);(root/'docs/backend-origin').mkdir(parents=True)
                catalog=(ROOT/release.CATALOG_PATH).read_bytes()
                (root/release.CATALOG_PATH).write_bytes(catalog+(b' 'if change=='catalog'else b''))
                manifest=json.loads((ROOT/'docs/backend-origin/release210-migrations.json').read_text())
                if change=='order':manifest['migrations'].reverse()
                if change=='target':manifest['target']=210.0
                (root/'docs/backend-origin/release210-migrations.json').write_text(json.dumps(manifest))
                for name in release.FILES:
                    (root/'supabase/migrations'/name).write_bytes((ROOT/'supabase/migrations'/name).read_bytes()+(b'-- drift\n'if name==change else b''))
                with self.assertRaises(ValueError):release.migration_group(root,NONCE)

    def test_public_inventories_cannot_be_mutated(self):
        with self.assertRaises(TypeError):release.FILES['unsafe']='a'*64
        self.assertIsInstance(release.COMMANDS,tuple)
        self.assertTrue(all(isinstance(n,str)for n in release.COMMANDS))

    def test_rendered_dynamic_tokens_keep_keyword_boundaries(self):
        statements=[release.pause_transaction(NONCE,'a'*64),
                    release.migration_group(ROOT,NONCE),
                    release.restore_transaction(NONCE,completed_release=False),
                    release.restore_transaction(NONCE,completed_release=True,runtime_acceptance_sha256='a'*64)]
        statements.extend(release.window_assertion(NONCE,count)for count in range(195,211))
        bad=[]
        for text in statements:
            bad.extend(re.findall(r'(?<![A-Za-z_0-9])[0-9]+(?:and|or|then)\b|family_release210(?:from|to|where|set|and|or|loop)\b',text))
        self.assertEqual(bad,[])


if __name__=='__main__':unittest.main()
