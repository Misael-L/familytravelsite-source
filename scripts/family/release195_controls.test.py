"""Closed release195 recipe/controller contracts; real SQL is qualified separately."""
from pathlib import Path
import hashlib,json,runpy,sys,tempfile,unittest
sys.path.insert(0,str(Path(__file__).parent))
import release195_maintenance as release
import release195_recovery as recovery
from release195_operator import ReleaseOperator as Operator
from release195_media import ReleaseController
from release_operator import ReleaseOperator as HistoricalOperator
from media_control import LeaseFailure
from channel_protocol import FINAL_REPLY
fixture=runpy.run_path(str(Path(__file__).with_name('media_control.test.py')))
ROOT=Path(__file__).resolve().parents[2];NONCE=fixture['NONCE']


class NineFileControls(unittest.TestCase):
 def controller(self):
  channel=fixture['Channel']();clock=fixture['Clock']();return ReleaseController(channel,NONCE,lambda:fixture['CANARIES'],operator=Operator.CLI,clock=clock,sleep=clock.tick),channel
 def test_full_group_has_nine_receipts_and_exact195_acknowledgement(self):
  c,ch=self.controller();c.acquire();c.capture(fixture['Capture']);c.apply_release_group(ROOT)
  self.assertEqual(c.commit_release_group()['schema'],195);self.assertEqual(c.phase,'committed')
  batch=next(s for s in ch.sql if 'insert into supabase_migrations.schema_migrations'in s)
  self.assertEqual(batch.count('insert into supabase_migrations.schema_migrations'),9)
  self.assertIn('family_release195.command_state',batch)
 def test_group_is_one_invoker_command_with_exact_ordered_guarded_contents(self):
  pieces=[]
  for name in release.FILES:
   recipe=release.migration_transaction(name,(ROOT/'supabase/migrations'/name).read_bytes(),NONCE,operator=Operator.CLI)
   pieces.append(recipe[len('begin;\n'):-len('commit;\n')])
  original='\n'.join(pieces);digest=hashlib.sha256(original.encode()).hexdigest()
  result=release.migration_group(ROOT,NONCE,operator=Operator.CLI)
  self.assertEqual(result,release.single_command_group(original))
  self.assertIn('$family_sql_'+digest+'$'+original+'$family_sql_'+digest+'$',result)
  self.assertNotIn('security definer',result[:result.index(original)].lower())
  self.assertEqual(result.count('insert into supabase_migrations.schema_migrations'),9)
 def test_group_keeps_embedded_quotes_dollar_bodies_and_backslashes_unchanged(self):
  original="select 'a''b', E'c\\\\d'; do $$ begin perform 1; end $$;"
  self.assertIn(original,release.single_command_group(original))
  for value in ['',None,b'select 1;',True,'select 1;\0']:
   with self.subTest(value=value),self.assertRaises(ValueError):release.single_command_group(value)
 def test_historical_profile_and_methods_never_select_the_new_release(self):
  for operator in [HistoricalOperator.CLI,HistoricalOperator.DIRECT,None,'cli-postgres-195',True]:
   with self.subTest(operator=operator),self.assertRaises(ValueError):release.pause_transaction(NONCE,'a'*64,operator=operator)
  for action in ['apply','commit']:
   c,ch=self.controller();c.acquire();task=fixture['Capture']();c.capture(lambda:task)
   with self.assertRaises(LeaseFailure):c.apply_qualified_five_file_group(ROOT)if action=='apply'else c.commit_qualified_group()
   self.assertTrue(task.quarantined and ch.aborted)
 def test_migration_sources_and_order_are_exact_before_any_DDL(self):
  for changed in [*release.FILES,'order','manifest','float','unknown']:
   with self.subTest(changed=changed),tempfile.TemporaryDirectory()as directory:
    root=Path(directory);(root/'supabase/migrations').mkdir(parents=True);(root/'docs/backend-origin').mkdir(parents=True)
    manifest=json.loads((ROOT/'docs/backend-origin/release195-migrations.json').read_text())
    if changed=='order':manifest['migrations'].reverse()
    if changed=='manifest':manifest['target']=193
    if changed=='float':manifest['target']=195.0
    if changed=='unknown':manifest['override']=True
    (root/'docs/backend-origin/release195-migrations.json').write_text(json.dumps(manifest))
    for name in release.FILES:(root/'supabase/migrations'/name).write_bytes((ROOT/'supabase/migrations'/name).read_bytes()+(b'-- drift\n'if name==changed else b''))
    c,ch=self.controller();c.acquire();task=fixture['Capture']();c.capture(lambda:task)
    with self.assertRaises(LeaseFailure):c.apply_release_group(root)
    self.assertTrue(task.quarantined and ch.aborted);self.assertFalse(any('insert into supabase_migrations'in s for s in ch.sql))
 def test_unknown_commit_is_terminal_and_never_retried(self):
  c,ch=self.controller();c.acquire();task=fixture['Capture']();c.capture(lambda:task);c.apply_release_group(ROOT)
  def lose(data,previous):
   if data.get('scope')=='commit_ack':raise ConnectionError('Lost reply')
   return data
  ch.mutate=lose
  with self.assertRaises(LeaseFailure):c.commit_release_group()
  with self.assertRaises(LeaseFailure):c.commit_release_group()
  self.assertTrue(task.quarantined and ch.aborted);self.assertEqual(sum("'scope','commit_ack'"in s for s in ch.sql),1)
 def test_wrong193_commit_receipt_is_not_an_accepted195_result(self):
  c,ch=self.controller();c.acquire();task=fixture['Capture']();c.capture(lambda:task);c.apply_release_group(ROOT)
  ch.mutate=lambda data,previous:dict(data,ledger=193)if data.get('scope')=='commit_ack'else data
  with self.assertRaises(LeaseFailure):c.commit_release_group()
  self.assertTrue(task.quarantined)
 def test_closing_and_recovery_counts_are_explicit(self):
  for count in [185,187,191,193,194,196,True,'195']:
   with self.subTest(count=count),self.assertRaises(ValueError):recovery.context_receipt(NONCE,count)
   with self.subTest(count=count),self.assertRaises(ValueError):recovery.recover_transaction(NONCE,count,'a'*64,0)
  for value in [None,'true',1,0]:
   with self.assertRaises(ValueError):release.restore_transaction(NONCE,completed_release=value)
  for value in [None,'a'*64,'']:
   with self.assertRaises(ValueError):release.restore_transaction(NONCE,completed_release=True,installed_dispatcher_sha256=value)
 def test_booking_execution_roles_and_retired_exports_are_distinct(self):
  bookings={n:v for n,v in release.COMMANDS.items()if v[1]=='authenticated'}
  self.assertEqual(len(bookings),3);self.assertTrue(all(v==(194,'authenticated',True)for v in bookings.values()))
  self.assertEqual(sum(not v[2]for v in release.COMMANDS.values()),4)
  with self.assertRaises(TypeError):release.COMMANDS['unsafe']=(186,'public',True)
 def test_recovery_never_replays_migrations_changes_passwords_or_reopens(self):
  for count in [186,195]:
   sql=recovery.recover_transaction(NONCE,count,'a'*64,0)
   self.assertIn("'admissions_paused',true",sql);self.assertEqual(sql.count(FINAL_REPLY),1)
   for forbidden in ['insert into supabase_migrations','alter role','cron.alter_job','drop policy','pg_terminate_backend','pg_cancel_backend']:
    self.assertNotIn(forbidden,sql.lower())
 def test_recovery_requires_nonce_digest_generation_and_unchanged_role_identity(self):
  for nonce,digest,generation in [('', 'a'*64,0),(NONCE,'a'*63,0),(NONCE,'A'*64,0),(NONCE,'a'*64,True),(NONCE,'a'*64,3)]:
   with self.assertRaises(ValueError):recovery.recover_transaction(nonce,195,digest,generation)
  sql=recovery.recover_transaction(NONCE,195,'a'*64,0)
  self.assertIn("previous->>'profile' <> 'cli-postgres-195'",sql);self.assertIn("previous-'roles'",sql)
 def test_short_credential_window_keeps_the_explicit_handoff_budget(self):
  for seconds in [180,600]:self.assertIn("interval '240 seconds'",Operator.CLI.admission_guard_for(seconds,**({'credential_lifetime_seconds':300}if seconds==600 else {})))
  for seconds in [True,0,300,'600']:
   with self.assertRaises(ValueError):Operator.CLI.admission_guard_for(seconds)
 def test_193_catalog_and_recipes_remain_separate(self):
  import release_maintenance as previous
  self.assertEqual(len(previous.FILES),7);self.assertEqual(previous.SCHEMA,'family_release193')
  with self.assertRaises(ValueError):previous.window_assertion(NONCE,195)
  self.assertNotEqual(previous.CATALOG_SHA256,release.CATALOG_SHA256)


if __name__=='__main__':unittest.main()
