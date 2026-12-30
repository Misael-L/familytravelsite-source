import test from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {metadataContinuation345} from './metadataContinuation345.mjs';
import {journalDigest345} from '../../../scripts/backend/governance345_managed_sessions.mjs';
const script = `from pathlib import Path
import importlib.util,json,sys
from unittest.mock import patch
r=Path.cwd();sys.path[:0]=[str(r),str(r/'supabase/tests')];sys.dont_write_bytecode=True
spec=importlib.util.spec_from_file_location('continued_six_js_fixture',r/'scripts/backend/governance345_retained_six_entry.test.py');m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m)
fixture_owner=m.Frame();fixture_owner.setUp();f=fixture_owner.delta()
try:
 from scripts.backend import governance345_driver_input as inputs
 q=m.flow.m.qa.IDENTITY
 owner=dict(id=q['user_id'],person=q['person_id'],family=q['family_id'],email='family-release-qa-'+'a'*32+'@example.invalid',password='Qa1!'+'a'*52,secret='A'*32,name='Synthetic QA')
 with patch.object(m.flow.m.qa,'api_key'),patch.object(inputs,'frozen_artifact',return_value=dict(artifact='/private/tmp/frozen',manifest={})):
  value=f.flow.prepare_input(f.plan,{},'synthetic-public-key',owner)
 print(json.dumps(dict(input=value,before=f.before,after=f.after,browser=f.browser)))
finally:fixture_owner.doCleanups()
`;
const fixture=JSON.parse(execFileSync('python3',['-B','-c',script],{encoding:'utf8',maxBuffer:4*1024**2}));
const clone = structuredClone;
const facts = (value,p) => {const t=value.trips[p];return clone({owner:t.owner,guests:t.guests,roster:t.roster});};
const run = (helper,p) => {
  helper.before(p,facts(fixture.before,p));
  for(const wire of fixture.browser.metadata_runs[p==='desktop'?0:1].commands)
    helper.dispatch(p,wire.name,clone(wire.command));
  const after=facts(fixture.after,p), selected=helper.newGuest(p,after);
  assert(!fixture.input.metadata_start.profiles.desktop.guests.some(g=>g.person_id===selected.guestID));
  helper.finish(p,after);
};
test('explicit six-original continuation keeps four old guests and runs both profiles',()=>{
  assert.equal(fixture.input.metadata_start.format,'family.retained345-six-browser-start.v1');
  assert.equal(fixture.input.metadata_start.old_operation_ids.length,6);
  assert.equal(fixture.input.metadata_start.profiles.desktop.guests.length,4);
  const helper=metadataContinuation345(clone(fixture.input));
  assert.equal(helper.case('desktop').title,fixture.before.trips.desktop.trip.name);
  run(helper,'desktop');run(helper,'phone');assert.deepEqual(helper.evidence(),fixture.input.metadata_start);
});
test('untagged original plans remain on the default driver path',()=>{
  assert.equal(metadataContinuation345({plan:{format:'family.governance345-metadata-flow-plan.v1'}}),null);
});
test('missing or mismatched explicit contract refuses before any driver work',()=>{
  let value=clone(fixture.input);delete value.metadata_start;
  assert.throws(()=>metadataContinuation345(value));
  value=clone(fixture.input);value.plan.format='family.governance345-metadata-flow-plan.v1';
  assert.throws(()=>metadataContinuation345(value));
  value=clone(fixture.input);value.metadata_start.old_operation_ids.pop();assert.throws(()=>metadataContinuation345(value));
});
test('plan bytes, current title, guest and roster scope are bound',()=>{
  for(const change of [v=>v.plan.run_sha256='0'.repeat(64),v=>v.cases.desktop.title='wrong',v=>v.actors.desktop.owner.id=v.actors.desktop.child.id,
    v=>v.metadata_start.profiles.desktop.roster[0].active=false]){
    const value=clone(fixture.input);change(value);assert.throws(()=>metadataContinuation345(value));
  }
});
test('old operation, duplicate dispatch and wrong revision refuse before forwarding',()=>{
  for(const change of [c=>c.operation_id=fixture.input.metadata_start.old_operation_ids[0],c=>c.expected_revision=1,c=>c.scope.family_id=fixture.input.cases.phone.trip]){
    const helper=metadataContinuation345(clone(fixture.input));const wire=clone(fixture.browser.metadata_runs[0].commands[0]);change(wire.command);
    assert.throws(()=>helper.dispatch('desktop',wire.name,wire.command));
  }
  const helper=metadataContinuation345(clone(fixture.input)),wire=clone(fixture.browser.metadata_runs[0].commands[0]);
  helper.dispatch('desktop',wire.name,wire.command);assert.throws(()=>helper.dispatch('desktop',wire.name,wire.command));
});
test('retained guest or roster changes and merged new identities refuse',()=>{
  for(const change of [v=>v.guests[0].name='changed',v=>v.roster[0].active=false,v=>v.guests[v.guests.length-1].person_id=v.guests[v.guests.length-2].person_id]){
    const helper=metadataContinuation345(clone(fixture.input)),value=facts(fixture.after,'desktop');change(value);
    assert.throws(()=>helper.newGuest('desktop',value));
  }
});
test('incomplete profiles never produce a continuation receipt',()=>{
  const helper=metadataContinuation345(clone(fixture.input));run(helper,'desktop');assert.throws(()=>helper.evidence());
});
test('saved-state counters cannot be coerced or detached by rehashing the plan',()=>{
  const value=clone(fixture.input);value.metadata_start.profiles.desktop.revision=true;value.plan.continuation=clone(value.metadata_start);
  const {run_sha256,...body}=value.plan;value.plan.run_sha256=journalDigest345(body);value.run_context.plan_sha256=value.plan.run_sha256;
  assert.throws(()=>metadataContinuation345(value));
});

test('three-operation protocol cannot be relabeled to admit six retained operations',()=>{
  const value=clone(fixture.input);value.metadata_start.format='family.retained345-browser-start.v1';value.plan.continuation=clone(value.metadata_start);
  const {run_sha256,...body}=value.plan;value.plan.run_sha256=journalDigest345(body);value.run_context.plan_sha256=value.plan.run_sha256;
  assert.throws(()=>metadataContinuation345(value));
});
