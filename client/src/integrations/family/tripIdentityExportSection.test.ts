import { expect, it } from 'vitest';
import fixture from '../../../tests/fixtures/familyTripIdentityExport319.json';
import { parseTripIdentityExportSection } from './tripIdentityExportSection';
for (const [name, d] of Object.entries(fixture.documents))
  it('validates genuine ' + name + ' identity history without mutating the document', () => {
    const before = structuredClone(d),
      result = parseTripIdentityExportSection(d);
    expect(d).toEqual(before);
    expect(result.replayAllowed).toBe(false);
    expect(Object.isFrozen(result.tables)).toBe(true);
  });

import { TRIP_IDENTITY_EXPORT_POLICY, TRIP_IDENTITY_EXPORT_TABLES } from './tripIdentityExportSchema';
type Snapshot = typeof fixture.documents.owner;
const patch = (change: (d: Snapshot) => void) => {
  const d = structuredClone(fixture.documents.owner);
  change(d);
  return d;
};
const rowDocument = (name: string) => {
  const d = Object.values(fixture.documents).find((d) => ((d.tables as Record<string, unknown[]>)[name] ?? []).length);
  if (!d) throw Error('Missing representative table ' + name);
  return structuredClone(d) as Snapshot;
};
const table = (d: Snapshot, name: string) => (d.tables as unknown as Record<string, Record<string, unknown>[]>)[name];
for (const name of TRIP_IDENTITY_EXPORT_TABLES) {
  it('refuses missing identity table ' + name, () => {
    const d = patch((d) => {
      delete (d.tables as Record<string, unknown>)[name];
      delete (d.row_counts as Record<string, unknown>)[name];
    });
    expect(() => parseTripIdentityExportSection(d)).toThrow();
  });
  it('refuses dishonest row counts for ' + name, () =>
    expect(() =>
      parseTripIdentityExportSection(
        patch((d) => {
          (d.row_counts as Record<string, number>)[name]++;
        })
      )
    ).toThrow()
  );
  it('refuses unknown fields in ' + name, () => {
    const d = rowDocument(name);
    table(d, name)[0].extra = 'unreviewed';
    expect(() => parseTripIdentityExportSection(d)).toThrow();
  });
  it('refuses duplicate identity keys for ' + name, () => {
    const d = rowDocument(name);
    table(d, name).push(structuredClone(table(d, name)[0]));
    (d.row_counts as Record<string, number>)[name]++;
    expect(() => parseTripIdentityExportSection(d)).toThrow();
  });
}
it('never interprets an older or unknown version as export19', () => {
  for (const version of [18, 20, '19', null])
    expect(() => parseTripIdentityExportSection({ ...fixture.documents.owner, schema_version: version })).toThrow();
});
it.each(Object.keys(TRIP_IDENTITY_EXPORT_POLICY))('binds the exact preserve-only policy field %s', (key) => {
  const d = patch((d) => {
    (d.trip_identity_restore_policy as Record<string, unknown>)[key] = key === 'replay_allowed' ? true : 'other';
  });
  expect(() => parseTripIdentityExportSection(d)).toThrow();
});
it('keeps decimal identity revisions beyond JavaScript integer precision exact', () => {
  const d = structuredClone(fixture.documents.trash),
    r = d.tables.trip_identity_trip_references_v1.find((r) => r.deleted_at !== null);
  if (!r) throw Error('Missing Trash reference');
  r.revision = '9007199254740993';
  const value = parseTripIdentityExportSection(d);
  expect(value.tables.trip_identity_trip_references_v1.find((v) => v.id === r.id)?.revision).toBe('9007199254740993');
});
it.each(['0', '01', '-1', '1.5', '1e9', '9223372036854775808'])(
  'refuses a non-canonical or out-of-range revision %s',
  (revision) => {
    expect(() =>
      parseTripIdentityExportSection(
        patch((d) => {
          d.tables.trip_identity_trip_references_v1[0].revision = revision;
        })
      )
    ).toThrow();
  }
);
it('refuses a foreign Family row', () =>
  expect(() =>
    parseTripIdentityExportSection(
      patch((d) => {
        d.tables.trip_guests[0].family_id = '00000000-0000-4000-8000-000000000999';
      })
    )
  ).toThrow());
it('refuses a missing canonical Person', () => {
  const d = patch((d) => {
    const person = d.tables.trip_guests[0].person_id;
    d.tables.people = d.tables.people.filter((p) => p.id !== person);
    d.row_counts.people = d.tables.people.length;
  });
  expect(() => parseTripIdentityExportSection(d)).toThrow();
});
it('does not treat a Family child as a guest based on missing Auth linkage', () => {
  const d = fixture.documents.owner,
    person = d.tables.people.find((p) => p.display_name === 'Unlinked Family child');
  if (!person) throw Error('Missing unlinked child');
  expect(person.user_id).toBeNull();
  const result = parseTripIdentityExportSection(d);
  expect(result.tables.trip_guests.some((g) => g.person_id === person.id)).toBe(false);
  expect(
    result.tables.trip_copy_person_mappings_v3.some(
      (m) =>
        m.source_person_id === person.id && m.destination_person_id === person.id && m.identity_kind === 'family_person'
    )
  ).toBe(true);
});
it('refuses an owner original for another requester', () =>
  expect(() =>
    parseTripIdentityExportSection(
      patch((d) => {
        d.tables.trip_owner_operations_v1[0].actor_user_id = '00000000-0000-4000-8000-000000000999';
      })
    )
  ).toThrow());
it.each(['actor_user_id', 'original_session_id', 'command_sha256', 'subject_sha256', 'requested_name'])(
  'refuses leaked private peer cancellation field %s',
  (field) => {
    const d = rowDocument('trip_guest_operation_references_v1'),
      r = table(d, 'trip_guest_operation_references_v1').find((r) => r.status === 'cancelled');
    if (!r) throw Error('Missing peer cancellation');
    r[field] = 'private';
    expect(() => parseTripIdentityExportSection(d)).toThrow();
  }
);
it('refuses incomplete mapped identity history even with adjusted counts', () =>
  expect(() =>
    parseTripIdentityExportSection(
      patch((d) => {
        d.tables.trip_copy_person_mappings_v3.pop();
        d.row_counts.trip_copy_person_mappings_v3--;
      })
    )
  ).toThrow());
it('refuses guest identity reuse', () =>
  expect(() =>
    parseTripIdentityExportSection(
      patch((d) => {
        const m = d.tables.trip_copy_person_mappings_v3.find((m) => m.identity_kind === 'trip_guest');
        if (!m) throw Error('Missing guest map');
        m.destination_person_id = m.source_person_id;
      })
    )
  ).toThrow());
it('refuses a changed destination roster', () =>
  expect(() =>
    parseTripIdentityExportSection(
      patch((d) => {
        d.tables.trip_copy_person_mappings_v3[0].destination_roster_id =
          d.tables.trip_copy_person_mappings_v3[0].source_roster_id;
      })
    )
  ).toThrow());
it('refuses changed retained attendance', () =>
  expect(() =>
    parseTripIdentityExportSection(
      patch((d) => {
        const m = d.tables.trip_copy_person_mappings_v3.find((m) => m.source_explicit_participation === false);
        if (!m) throw Error('Missing retired guest');
        m.source_active = true;
      })
    )
  ).toThrow());
it('refuses a booking allocation for a different mapped traveler', () =>
  expect(() =>
    parseTripIdentityExportSection(
      patch((d) => {
        d.tables.trip_copy_booking_people_v3[0].destination_person_id = d.requester_person_id;
      })
    )
  ).toThrow());
it('refuses a wrong typed management lineage', () =>
  expect(() =>
    parseTripIdentityExportSection(
      patch((d) => {
        d.tables.trip_copy_guest_history_v3[0].source_history_ref =
          d.tables.trip_copy_membership_history_v3[0].source_history_ref;
      })
    )
  ).toThrow());
it('refuses malformed UTC timestamps', () =>
  expect(() =>
    parseTripIdentityExportSection(
      patch((d) => {
        d.tables.trip_guest_operations_v1[0].recorded_at = '2026-02-30T00:00:00Z';
      })
    )
  ).toThrow());
it('refuses oversized input before graph parsing', () =>
  expect(() =>
    parseTripIdentityExportSection({ ...fixture.documents.owner, oversize: 'x'.repeat(8388608) })
  ).toThrow());
it('returns independently owned frozen identity data without advertising full-file validation or replay', () => {
  const d = patch(() => {}),
    v = parseTripIdentityExportSection(d);
  expect(v).not.toHaveProperty('snapshot');
  expect(v).not.toHaveProperty('command');
  expect(v).not.toHaveProperty('financialEvidence');
  d.tables.trip_identity_trip_references_v1[0].revision = '2';
  expect(Object.isFrozen(v.tables.trip_identity_trip_references_v1[0])).toBe(true);
  expect(v.tables.trip_identity_trip_references_v1[0].revision).not.toBe('2');
});
it.each([
  'actor_user_id',
  'actor_person_id',
  'family_id',
  'source_trip_id',
  'original_session_id',
  'request_sha256',
  'operation_id',
  'recorded_at',
])('binds a requester Copy to its exact normalized %s', (field) => {
  const d = patch((d) => {
    const copy = d.tables.removal_copy_operations_v2.find(
      (r) => r.command.format === 'family.trip-planning-copy-command.v3'
    );
    if (!copy) throw Error('Missing own V3 original');
    (copy as Record<string, unknown>)[field] =
      field === 'request_sha256'
        ? 'a'.repeat(64)
        : field === 'recorded_at'
          ? '2026-01-01T00:00:00Z'
          : '00000000-0000-4000-8000-000000000999';
  });
  expect(() => parseTripIdentityExportSection(d)).toThrow();
});

it('binds an immutable Copy receipt to the actual actor instead of another Family member', () => {
  const d = patch((d) => {
    const effect = d.tables.removal_copy_effects_v2.find(
        (e) => e.requester_owned && e.acknowledgement.format === 'family.trip-planning-copy-ack.v3'
      ),
      peer = d.tables.people.find((p) => p.user_id !== null && p.user_id !== d.requester_user_id);
    if (!effect || !peer) throw Error('Missing representative actors');
    effect.actor_person_id = peer.id;
  });
  expect(() => parseTripIdentityExportSection(d)).toThrow();
});
