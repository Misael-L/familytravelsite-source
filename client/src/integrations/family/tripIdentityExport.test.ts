import { parseFamilyTripLifecycleExport } from '@family/backend/lib/exports/tripLifecycleExport';
import { describe, expect, it } from 'vitest';
import fixture from '../../../tests/fixtures/familyTripIdentityExport319.json';
import { parseFamilyTripIdentityExport, readFamilyTripIdentityExportDocument } from './tripIdentityExport';
import { TRIP_IDENTITY_EXPORT_TABLES } from './tripIdentityExportSchema';
describe('complete preserve-only export19', () => {
  for (const [name, doc] of Object.entries(fixture.documents)) {
    it(`validates exact ${name} capture without mutating or dropping its rows`, () => {
      const original = structuredClone(doc),
        parsed = parseFamilyTripIdentityExport(doc);
      expect(doc).toEqual(original);
      expect(parsed.snapshot).toEqual(doc);
      expect(parsed.schemaVersion).toBe(19);
      expect(parsed.identityEvidence.replayAllowed).toBe(false);
      expect(parsed.retentionEvidence.replayAllowed).toBe(false);
      expect(Object.isFrozen(parsed.snapshot.tables.expense_fx_facts_v1)).toBe(true);
      expect(readFamilyTripIdentityExportDocument(JSON.stringify(doc)).snapshot).toEqual(doc);
    });
  }
});

const original = fixture.documents.trash;
const changeCount = (d: any, name: string) => {
  d.row_counts[name] = d.tables[name].length;
};
const cases: [string, (d: any) => void][] = [
  [
    'current money changed independently of FX',
    (d) => {
      d.tables.trip_expenses[0].exchange_rate = '2.00000000';
    },
  ],
  [
    'orphan retained FX fact',
    (d) => {
      d.tables.expense_fx_facts_v1[0].trip_id = 'ffffffff-ffff-4fff-8fff-ffffffffffff';
    },
  ],
  [
    'missing current FX fact',
    (d) => {
      d.tables.expense_fx_facts_v1 = d.tables.expense_fx_facts_v1.filter(
        (f: any) => f.expense_id !== d.tables.trip_expenses[0].id
      );
      changeCount(d, 'expense_fx_facts_v1');
    },
  ],
  [
    'duplicate retained fact',
    (d) => {
      d.tables.expense_fx_facts_v1.push(structuredClone(d.tables.expense_fx_facts_v1[0]));
      changeCount(d, 'expense_fx_facts_v1');
    },
  ],
  [
    'active header omitted but fact retained',
    (d) => {
      const e = d.tables.trip_expenses[0];
      d.tables.trip_expenses = d.tables.trip_expenses.filter((r: any) => r.id !== e.id);
      changeCount(d, 'trip_expenses');
      for (const name of [
        'trip_expense_shares',
        'trip_expense_payers',
        'trip_expense_items',
        'trip_expense_item_participants',
      ]) {
        d.tables[name] = d.tables[name].filter((r: any) => r.expense_id !== e.id);
        changeCount(d, name);
      }
    },
  ],
  [
    'invalid retained source currency',
    (d) => {
      d.tables.expense_fx_facts_v1.find(
        (f: any) => !d.tables.trip_expenses.some((e: any) => e.id === f.expense_id)
      ).source.minor_unit = -1;
    },
  ],
  [
    'retained provider quote missing',
    (d) => {
      const f = d.tables.expense_fx_facts_v1[0];
      f.provenance = { kind: 'provider', quote_id: 'ffffffff-ffff-4fff-8fff-ffffffffffff' };
    },
  ],
  [
    'current trip removed from payload',
    (d) => {
      d.tables.trips.pop();
      changeCount(d, 'trips');
    },
  ],
  [
    'current trip replaced with minimal reference',
    (d) => {
      const i = d.tables.trips[0].id;
      d.tables.trips[0] = d.tables.trip_identity_trip_references_v1.find((r: any) => r.id === i);
    },
  ],
  [
    'foreign historical clock',
    (d) => {
      d.tables.trip_expense_versions_v1[0].trip_id = 'ffffffff-ffff-4fff-8fff-ffffffffffff';
    },
  ],
  [
    'new policy silently downgraded',
    (d) => {
      d.tables.removal_copy_effects_v2.find((e: any) =>
        e.acknowledgement.format.endsWith('v3')
      ).source_business.policy.ownership = 'grant_source_permissions';
    },
  ],
  [
    'copy source digest substitution',
    (d) => {
      d.tables.removal_copy_effects_v2.find((e: any) =>
        e.acknowledgement.format.endsWith('v3')
      ).source_business.observation.people_sha256 = 'a'.repeat(64);
    },
  ],
  [
    'source roster reference missing',
    (d) => {
      const b = d.tables.trip_copy_identity_batches_v3[0];
      const m = d.tables.trip_copy_person_mappings_v3.find((m: any) => m.copy_id === b.copy_id);
      d.tables.removal_copy_people_v2 = d.tables.removal_copy_people_v2.filter(
        (r: any) => !(r.copy_id === b.copy_id && r.person_id === m.source_person_id)
      );
      changeCount(d, 'removal_copy_people_v2');
    },
  ],
  [
    'unrelated destination guest in source references',
    (d) => {
      const b = d.tables.trip_copy_identity_batches_v3[0];
      const m = d.tables.trip_copy_person_mappings_v3.find(
        (m: any) => m.copy_id === b.copy_id && m.identity_kind === 'trip_guest'
      );
      d.tables.removal_copy_people_v2.push({
        copy_id: b.copy_id,
        family_id: d.family_id,
        person_id: m.destination_person_id,
      });
      changeCount(d, 'removal_copy_people_v2');
    },
  ],
  [
    'hidden original scopes replaced',
    (d) => {
      d.tables.removal_copy_operations_v2.find((o: any) => o.command.format.endsWith('v3')).command.scope.session_id =
        'ffffffff-ffff-4fff-8fff-ffffffffffff';
    },
  ],
  [
    'unknown table',
    (d) => {
      d.tables.unreviewed = [];
      d.row_counts.unreviewed = 0;
    },
  ],
  [
    'inventory mismatch',
    (d) => {
      d.row_counts.expense_fx_facts_v1++;
    },
  ],
  [
    'unsafe integer in inherited state',
    (d) => {
      d.tables.trips[0].revision = 9007199254740992;
    },
  ],
];
it.each(cases)('refuses %s', (_name, mutate) => {
  const d = structuredClone(original);
  mutate(d);
  expect(() => parseFamilyTripIdentityExport(d)).toThrow();
});
it('keeps retained FX evidence separate from active financial aggregates', () => {
  const p = parseFamilyTripIdentityExport(original);
  expect(p.retentionEvidence.retainedFxFacts).toBe(1);
  expect(p.snapshot.tables.expense_fx_facts_v1).toHaveLength(3);
  expect(p.snapshot.tables.trip_expenses).toHaveLength(2);
});
it('does not teach the version18 reader to accept19 or orphan retained facts', () => {
  expect(() => parseFamilyTripLifecycleExport(original)).toThrow();
  const d: any = structuredClone(original);
  d.schema_version = 18;
  d.financial_format = 'family.financial-export.v15';
  delete d.trip_identity_restore_policy;
  for (const n of TRIP_IDENTITY_EXPORT_TABLES) {
    delete d.tables[n];
    delete d.row_counts[n];
  }
  expect(() => parseFamilyTripLifecycleExport(d)).toThrow();
});
it.each(['not json', '[]', '{}'])('rejects invalid input %s', (text) => {
  expect(() => readFamilyTripIdentityExportDocument(text)).toThrow();
});
it('preserves peer Copy source ownership after its first later responsibility assignment', () => {
  const d: any = structuredClone(fixture.documents.minimal),
    t = d.tables;
  const oldPerson = t.people[0].id,
    newPerson = 'ffffffff-ffff-4fff-8fff-fffffffffff1',
    newUser = 'ffffffff-ffff-4fff-8fff-fffffffffff2',
    batch = t.trip_copy_identity_batches_v3[0];
  t.people.push({ ...t.people[0], id: newPerson, user_id: newUser });
  d.requester_user_id = newUser;
  d.requester_person_id = newPerson;
  // Project the same published Copy for a peer without constructing an author
  // command or leaking the source author's Auth/session metadata.
  for (const n of [
    'removal_copy_operations_v2',
    'removal_copy_results_v2',
    'expense_copy_operations_v1',
    'expense_copy_origins_v1',
    'expense_fx_copy_origins_v1',
    'expense_removal_copy_planning_origins_v2',
  ])
    t[n] = [];
  t.removal_copy_effects_v2.forEach((e: any) => {
    e.requester_owned = false;
  });
  const template = fixture.documents.peer.tables.trip_owner_operation_references_v1[0];
  t.trip_owner_operation_references_v1.push({
    ...template,
    trip_id: batch.source_trip_id,
    family_id: d.family_id,
    history_ref: 'f'.repeat(64),
    operation_id: 'ffffffff-ffff-4fff-8fff-fffffffffff3',
    actor_person_id: oldPerson,
    target_person_id: newPerson,
    changed: true,
    resulting_revision: '3',
    previous_owner_source: 'creator_default',
    previous_owner_person_id: oldPerson,
  });
  t.trip_owners.push({ trip_id: batch.source_trip_id, family_id: d.family_id, owner_person_id: newPerson });
  t.trip_identity_trip_references_v1.find((r: any) => r.id === batch.source_trip_id).revision = '3';
  t.trips.find((r: any) => r.id === batch.source_trip_id).revision = 3;
  for (const n of Object.keys(t)) changeCount(d, n);
  const p = parseFamilyTripIdentityExport(d);
  expect(p.snapshot).toEqual(d);
  expect(p.snapshot.tables.removal_copy_people_v2.every((r: any) => r.person_id !== newPerson)).toBe(true);
});
