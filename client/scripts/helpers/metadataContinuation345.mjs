/** Explicit saved-state driver contract. No transport, Auth or App substitution. */
import assert from 'node:assert/strict';
import { journalDigest345 } from '../../../scripts/backend/governance345_managed_sessions.mjs';
const profiles = ['desktop', 'phone'];
const uuid = (v) => typeof v === 'string' && /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(v);
const hash = (v) => typeof v === 'string' && /^[a-f0-9]{64}$/.test(v);
const exact = (v, keys) => v && Object.getPrototypeOf(v) === Object.prototype &&
  Object.keys(v).sort().join('\0') === [...keys].sort().join('\0');
const sorted = (rows, key) => [...rows].sort((a, b) => a[key].localeCompare(b[key]));
const kinds = ['header', 'guest', 'guest', 'owner', 'membership', 'membership'];

export function metadataContinuation345(input) {
  if (!Object.hasOwn(input, 'metadata_start')) {
    assert.notEqual(input.plan?.format, 'family.governance345-metadata-continuation-plan.v1');
    return null;
  }
  assert.equal(input.scope, 'metadata_people');
  const p = structuredClone(input.metadata_start), plan = input.plan;
  assert(exact(p, ['format','partial_start_binding','old_operation_ids','profiles','new_QA_admission','execution_ready']));
  const six = p.format === 'family.retained345-six-browser-start.v1';
  assert(p.format === 'family.retained345-browser-start.v1' || six);
  const oldCount = six ? 6 : 3;
  assert(hash(p.partial_start_binding));
  assert.equal(p.new_QA_admission, false);assert.equal(p.execution_ready, false);
  assert.equal(plan.format, 'family.governance345-metadata-continuation-plan.v1');
  assert.deepEqual(plan.continuation, p);
  const {run_sha256, ...body} = plan;
  assert(hash(run_sha256));assert.equal(journalDigest345(body), run_sha256);
  assert.equal(input.run_context.plan_sha256, run_sha256);
  assert(exact(p.profiles, profiles));
  assert(Array.isArray(p.old_operation_ids) && p.old_operation_ids.length === oldCount &&
    p.old_operation_ids.every(uuid) && new Set(p.old_operation_ids).size === oldCount);
  const owner = input.run_context, oldPeople = new Set(), oldRosters = new Set();
  for (const profile of profiles) {
    const start = p.profiles[profile], c = input.cases[profile], a = input.actors[profile];
    assert(exact(start, ['trip','title','revision','owner','guests','roster']));
    assert(uuid(start.trip) && typeof start.title === 'string' && start.title.length <= 220);
    assert(Number.isSafeInteger(start.revision) && start.revision >= 1 && start.revision < Number.MAX_SAFE_INTEGER - 6);
    assert.equal(start.owner, owner.person_id);
    assert.deepEqual(c, {...plan.scope[profile], title: start.title});
    assert.equal(start.trip, c.trip);assert.equal(a.child.person, c.child_person);
    assert.equal(a.owner.id, owner.user_id);assert.equal(a.owner.person, owner.person_id);
    assert.equal(a.owner.family, owner.family_id);assert.equal(c.family, owner.family_id);
    assert(Array.isArray(start.guests) && start.guests.length === (profile === 'desktop' ? (six ? 4 : 2) : 0));
    assert(Array.isArray(start.roster) && start.roster.length === start.guests.length + 1);
    const guests = new Set();
    for (const g of start.guests) {
      assert(exact(g, ['person_id','name']) && uuid(g.person_id) && g.name === 'Same combined name');
      assert(!guests.has(g.person_id) && !oldPeople.has(g.person_id));guests.add(g.person_id);oldPeople.add(g.person_id);
    }
    const people = new Set();
    for (const r of start.roster) {
      assert(exact(r, ['id','person_id','active']) && uuid(r.id) && uuid(r.person_id) && r.active === true);
      assert(!oldRosters.has(r.id) && !people.has(r.person_id));oldRosters.add(r.id);people.add(r.person_id);
    }
    assert.deepEqual([...people].sort(), [owner.person_id, ...guests].sort());
  }
  const dispatched = new Set(), counts = Object.fromEntries(profiles.map(p => [p,0]));
  const selected = new Map(), finished = new Set();
  function saved(profile, facts) {
    const start = p.profiles[profile];assert(start);
    for (const old of start.guests)
      assert.deepEqual(facts.guests.filter(g => g.person_id === old.person_id), [old]);
    for (const old of start.roster)
      assert.deepEqual(facts.roster.filter(r => r.id === old.id), [old]);
  }
  return Object.freeze({
    case(profile) { assert(p.profiles[profile]);return structuredClone(input.cases[profile]); },
    before(profile, facts) {
      assert.equal(counts[profile], 0);assert.equal(facts.owner, p.profiles[profile].owner);
      assert.deepEqual(sorted(facts.guests,'person_id'), sorted(p.profiles[profile].guests,'person_id'));
      assert.deepEqual(sorted(facts.roster,'id'), sorted(p.profiles[profile].roster,'id'));
    },
    dispatch(profile, name, command) {
      assert(!finished.has(profile));const index = counts[profile], kind = kinds[index];
      assert(kind);assert.equal(name, 'save_family_trip_' + kind + '_v1');
      assert(uuid(command.operation_id) && !p.old_operation_ids.includes(command.operation_id) && !dispatched.has(command.operation_id));
      assert.equal(command.format, 'family.trip-' + kind + '-command.v1');
      const c = input.cases[profile], scope = command.scope;
      assert(exact(scope, ['version','layer','trip_id','family_id','user_id','person_id','session_id']));
      assert.deepEqual(scope, {version:1,layer:'published',trip_id:c.trip,family_id:owner.family_id,
        user_id:owner.user_id,person_id:owner.person_id,session_id:scope.session_id});
      assert(uuid(scope.session_id));assert.equal(command.expected_revision, p.profiles[profile].revision + index);
      dispatched.add(command.operation_id);counts[profile]++;
    },
    newGuest(profile, facts) {
      saved(profile, facts);const start = p.profiles[profile];
      assert.equal(facts.guests.length, start.guests.length + 2);
      assert.equal(new Set(facts.guests.map(g => g.person_id)).size, facts.guests.length);
      const fresh = facts.guests.filter(g => !oldPeople.has(g.person_id));assert.equal(fresh.length, 2);
      for (const g of fresh) {
        assert(uuid(g.person_id) && g.name === 'Same combined name' && g.person_id !== owner.person_id && g.person_id !== input.cases[profile].child_person);
        const rows = facts.roster.filter(r => r.person_id === g.person_id);
        assert.equal(rows.length,1);assert(uuid(rows[0].id) && !oldRosters.has(rows[0].id) && rows[0].active === true);
      }
      assert.equal(facts.roster.length, start.roster.length + 2);
      assert.equal(new Set(facts.roster.map(r => r.id)).size, facts.roster.length);
      const person = fresh[0].person_id, roster = facts.roster.find(r => r.person_id === person).id;
      const result = {guestID:person,rosterID:roster};selected.set(profile,result);return {...result};
    },
    finish(profile, facts) {
      assert.equal(counts[profile],6);saved(profile,facts);
      const pick = selected.get(profile);assert(pick);assert.equal(facts.owner,input.cases[profile].child_person);
      assert(!facts.roster.some(r => r.person_id === facts.owner));
      assert.equal(facts.guests.length,p.profiles[profile].guests.length+2);
      assert.equal(facts.roster.length,p.profiles[profile].roster.length+2);
      assert(facts.roster.every(r => r.active === true));
      assert.equal(facts.roster.find(r => r.person_id === pick.guestID)?.id,pick.rosterID);
      assert(!finished.has(profile));finished.add(profile);
    },
    evidence() { assert.deepEqual([...finished].sort(), [...profiles].sort());return structuredClone(p); },
  });
}
