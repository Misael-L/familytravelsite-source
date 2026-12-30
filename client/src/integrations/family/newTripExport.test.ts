import { readFileSync, writeFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import metadata from '../../../tests/fixtures/familyTripMetadataExport326.json';
import { NEW_TRIP_EXPORT_POLICY, NEW_TRIP_EXPORT_TABLES, newTripExportHistoryRef } from './newTripExportLayer';
import { EXTERNAL_COVER_EXPORT_POLICY, EXTERNAL_COVER_EXPORT_TABLES } from './tripExternalCoverExportLayer';
import {
  TRIP_LINK_EXPORT_POLICY,
  TRIP_LINK_EXPORT_TABLES,
  parseFamilyNewTripExport,
  parseFamilyTripExternalCoverExport,
  readFamilyNewTripExportDocument,
} from './tripLinkExport';
import { metadataExportValueDigest as digest } from './tripMetadataExportDigest';
const uid = (n: number) => 'af338000-0000-4000-8000-' + String(n).padStart(12, '0');
const recount = (d: any) => {
  for (const [k, v] of Object.entries(d.tables)) d.row_counts[k] = (v as unknown[]).length;
};
async function fixture(fields: any = {}) {
  const d: any = structuredClone(metadata.documents.owner);
  d.schema_version = 23;
  d.financial_format = 'family.financial-export.v20';
  d.new_trip_restore_policy = { ...NEW_TRIP_EXPORT_POLICY };
  d.trip_link_restore_policy = { ...TRIP_LINK_EXPORT_POLICY };
  d.external_cover_restore_policy = { ...EXTERNAL_COVER_EXPORT_POLICY };
  for (const k of [...TRIP_LINK_EXPORT_TABLES, ...EXTERNAL_COVER_EXPORT_TABLES, ...NEW_TRIP_EXPORT_TABLES])
    d.tables[k] = [];
  const f = {
    name: 'Proposal 東京',
    notes: 'Exact\nnotes',
    start_date: null,
    end_date: null,
    day_count: 7,
    primary_country_id: uid(1),
    occasion: 'trip',
    reminder_days: 3,
    currency_code: 'EUR',
    ...fields,
  };
  const history = await newTripExportHistoryRef(d.requester_user_id, uid(2));
  const command = {
    format: 'family.new-trip-command.v1',
    operation_id: uid(2),
    scope: {
      version: 1,
      layer: 'proposal',
      family_id: d.family_id,
      user_id: d.requester_user_id,
      person_id: d.requester_person_id,
      session_id: uid(3),
    },
    fields: { ...f, country_ids: [uid(1)], place_ids: [uid(4)], traveler_person_ids: [d.requester_person_id] },
    cover: { kind: 'none' },
  };
  d.tables.new_trip_operations_v1 = [
    {
      history_ref: history,
      operation_id: uid(2),
      family_id: d.family_id,
      actor_person_id: d.requester_person_id,
      actor_user_id: d.requester_user_id,
      original_session_id: uid(3),
      ...f,
      command_sha256: await digest(command),
      status: 'cancelled',
      cancelled_by_session_id: uid(5),
      trip_id: null,
      proposal_id: null,
      resulting_revision: null,
      recorded_at: '2026-12-10T12:00:00Z',
    },
  ];
  d.tables.new_trip_covers_v1 = [
    { history_ref: history, kind: 'none', fact_id: null, content_sha256: null, mime_type: null, byte_size: null },
  ];
  d.tables.new_trip_countries_v1 = [{ history_ref: history, country_id: uid(1) }];
  d.tables.new_trip_places_v1 = [{ history_ref: history, place_id: uid(4) }];
  d.tables.new_trip_travelers_v1 = [{ history_ref: history, person_id: d.requester_person_id, family_id: d.family_id }];
  d.tables.new_trip_country_references_v1 = [{ id: uid(1), name: 'Synthetic country', iso2: 'MX', iso3: 'MEX' }];
  d.tables.new_trip_place_references_v1 = [{ id: uid(4), country_id: uid(1), name: 'Synthetic place' }];
  d.tables.new_trip_currency_references_v1 = [{ code: 'EUR', name: 'Synthetic Euro' }];
  recount(d);
  return { d, command };
}
const corruptions: Record<string, (d: any) => void> = {
  policy: (d) => {
    d.new_trip_restore_policy.replay_allowed = true;
  },
  version: (d) => {
    d.schema_version = 24;
  },
  missingCover: (d) => {
    d.tables.new_trip_covers_v1 = [];
  },
  extraCover: (d) => {
    d.tables.new_trip_covers_v1.push({ ...d.tables.new_trip_covers_v1[0], history_ref: 'a'.repeat(64) });
  },
  duplicateCountry: (d) => {
    d.tables.new_trip_countries_v1.push({ ...d.tables.new_trip_countries_v1[0] });
  },
  missingCountry: (d) => {
    d.tables.new_trip_country_references_v1 = [];
  },
  extraCurrency: (d) => {
    d.tables.new_trip_currency_references_v1.push({ code: 'USD', name: 'Unused' });
  },
  foreignTraveler: (d) => {
    d.tables.new_trip_travelers_v1[0].family_id = uid(99);
  },
  missingTraveler: (d) => {
    d.tables.new_trip_travelers_v1 = [];
  },
  foreignPlace: (d) => {
    d.tables.new_trip_place_references_v1[0].country_id = uid(99);
  },
  foreignHistory: (d) => {
    d.tables.new_trip_countries_v1[0].history_ref = 'a'.repeat(64);
  },
  wrongUser: (d) => {
    d.tables.new_trip_operations_v1[0].actor_user_id = uid(99);
  },
  changedOriginal: (d) => {
    d.tables.new_trip_operations_v1[0].notes = 'rewritten';
  },
  calendar: (d) => {
    d.tables.new_trip_operations_v1[0].start_date = '2027-02-30';
  },
  unsafeRevision: (d) => {
    d.tables.new_trip_operations_v1[0].resulting_revision = '9007199254740992';
  },
  cancelWithTrip: (d) => {
    d.tables.new_trip_operations_v1[0].status = 'cancelled';
    d.tables.new_trip_operations_v1[0].trip_id = d.tables.trips[0].id;
  },
  leakedRawCommand: (d) => {
    d.tables.new_trip_operations_v1[0].command = {};
  },
  unexpectedImage: (d) => {
    d.tables.new_trip_covers_v1[0].content_sha256 = 'a'.repeat(64);
  },
  orphanDecision: (d) => {
    d.tables.new_trip_cover_resolutions_v1.push({
      history_ref: 'a'.repeat(64),
      status: 'cancelled',
      file_id: null,
      resulting_revision: null,
      recorded_at: '2026-12-10T12:00:00Z',
      decided_by_session_id: uid(6),
    });
  },
  peerLeak: (d) => {
    const o = d.tables.new_trip_operations_v1[0];
    d.tables.new_trip_operation_references_v1.push({
      history_ref: 'a'.repeat(64),
      operation_id: uid(7),
      family_id: d.family_id,
      actor_person_id: d.requester_person_id,
      status: 'cancelled',
      trip_id: null,
      proposal_id: null,
      resulting_revision: null,
      recorded_at: o.recorded_at,
      original_session_id: o.original_session_id,
    });
  },
  counts: (d) => {
    d.row_counts.new_trip_operations_v1 = 0;
  },
};
describe('complete preserve-only New Trip export23', () => {
  it.each([
    {},
    { start_date: '2028-02-28', day_count: 3 },
    { end_date: '2028-03-01', day_count: 3 },
    { start_date: '0001-01-01', day_count: 1 },
    { end_date: '9999-12-31', day_count: 1 },
  ])('retains exact typed cancellation and civil-date intent %#', async (fields) => {
    const { d, command } = await fixture(fields),
      before = structuredClone(d),
      result = await readFamilyNewTripExportDocument(JSON.stringify(d));
    expect(result.schemaVersion).toBe(23);
    expect(result.snapshot).toEqual(before);
    expect(d).toEqual(before);
    expect(result.newTripEvidence.originals[0].command).toEqual(command);
    expect(result.newTripEvidence.originals[0].acknowledgement.status).toBe('cancelled');
    expect(result.newTripEvidence.originals[0].coverAcknowledgement).toBeNull();
    expect(result.newTripEvidence).toMatchObject({
      mode: 'preserve_only',
      replayAllowed: false,
      creationAllowed: false,
      uploadAllowed: false,
    });
    expect(Object.isFrozen(result.newTripEvidence.originals[0].command.fields)).toBe(true);
    await expect(parseFamilyTripExternalCoverExport(d)).rejects.toThrow();
  });

  it.each(Object.keys(corruptions))('refuses %s without external I/O', async (key) => {
    const { d } = await fixture();
    corruptions[key](d);
    if (key !== 'counts') recount(d);
    const fetch = vi.spyOn(globalThis, 'fetch').mockRejectedValue(Error('Reader must not fetch'));
    try {
      await expect(parseFamilyNewTripExport(d)).rejects.toThrow();
      expect(fetch).not.toHaveBeenCalled();
    } finally {
      fetch.mockRestore();
    }
  });
  it('requires complete aggregate size and JSON text', async () => {
    await expect(readFamilyNewTripExportDocument('{')).rejects.toThrow();
    await expect(readFamilyNewTripExportDocument(' '.repeat(8388609))).rejects.toThrow();
  });
});
const configPath = process.env.FAMILY_NEW_TRIP_EXPORT338_CONFIG;
it.skipIf(!configPath)(
  'validates genuine compiled23 archives, exact original commands and both acknowledgements',
  async () => {
    const c = JSON.parse(readFileSync(configPath!, 'utf8')),
      results = [];
    const fetch = vi.spyOn(globalThis, 'fetch').mockRejectedValue(Error('No external I/O'));
    try {
      for (const entry of c.documents) {
        const raw = readFileSync(entry.path, 'utf8'),
          d = JSON.parse(raw),
          result = await readFamilyNewTripExportDocument(raw);
        expect(result.snapshot).toEqual(d);
        expect(Object.isFrozen(result)).toBe(true);
        expect(result.newTripEvidence.originals).toHaveLength(entry.vectors.length);
        for (const wire of entry.vectors) {
          const original = result.newTripEvidence.originals.find(
            (x: any) => x.command.operation_id === wire.command.operation_id
          );
          expect(original?.command).toEqual(wire.command);
          expect(original?.acknowledgement).toEqual(wire.acknowledgement);
          expect(original?.coverAcknowledgement).toEqual(wire.coverAcknowledgement ?? null);
        }
        let refused = 0;
        for (const key of Object.keys(corruptions)) {
          const bad = structuredClone(d);
          if (!bad.tables.new_trip_operations_v1.length) continue;
          corruptions[key](bad);
          if (key !== 'counts') recount(bad);
          await expect(parseFamilyNewTripExport(bad)).rejects.toThrow();
          refused++;
        }
        results.push({ originals: entry.vectors.length, corruptions_refused: refused });
      }
      expect(fetch).not.toHaveBeenCalled();
      writeFileSync(
        c.proof,
        JSON.stringify({
          complete: true,
          documents: results.length,
          results,
          external_calls: 0,
          replay_admission: false,
        }) + '\n'
      );
    } finally {
      fetch.mockRestore();
    }
  },
  60000
);
