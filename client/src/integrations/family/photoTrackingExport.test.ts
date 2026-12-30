import { readFileSync, writeFileSync } from 'node:fs';
import { expect, it, vi } from 'vitest';
import metadata from '../../../tests/fixtures/familyTripMetadataExport326.json';
import { NEW_TRIP_EXPORT_POLICY, NEW_TRIP_EXPORT_TABLES } from './newTripExportLayer';
import { PHOTO_TRACKING_EXPORT_POLICY, PHOTO_TRACKING_EXPORT_TABLES } from './photoTrackingExportLayer';
import {
  EXTERNAL_COVER_EXPORT_POLICY,
  EXTERNAL_COVER_EXPORT_TABLES,
  externalCoverValueDigest,
} from './tripExternalCoverExportLayer';
import {
  TRIP_LINK_EXPORT_POLICY,
  TRIP_LINK_EXPORT_TABLES,
  parseFamilyNewTripExport,
  parseFamilyPhotoTrackingExport,
  readFamilyPhotoTrackingExportDocument,
} from './tripLinkExport';
type Doc = {
  schema_version: number;
  financial_format: string;
  family_id: string;
  tables: Record<string, unknown[]>;
  row_counts: Record<string, number>;
  [key: string]: unknown;
};
const id = (n: number) => 'af340000-0000-4000-8000-' + String(n).padStart(12, '0');
const row = (d: Doc, t: string, n = 0) => d.tables[t][n] as Record<string, unknown>;
const recount = (d: Doc) => {
  for (const [k, v] of Object.entries(d.tables)) d.row_counts[k] = v.length;
};
async function fixture() {
  const d = structuredClone(metadata.documents.owner) as unknown as Doc;
  d.schema_version = 24;
  d.financial_format = 'family.financial-export.v21';
  d.new_trip_restore_policy = { ...NEW_TRIP_EXPORT_POLICY };
  d.trip_link_restore_policy = { ...TRIP_LINK_EXPORT_POLICY };
  d.external_cover_restore_policy = { ...EXTERNAL_COVER_EXPORT_POLICY };
  d.photo_tracking_restore_policy = { ...PHOTO_TRACKING_EXPORT_POLICY };
  for (const k of [
    ...NEW_TRIP_EXPORT_TABLES,
    ...TRIP_LINK_EXPORT_TABLES,
    ...EXTERNAL_COVER_EXPORT_TABLES,
    ...PHOTO_TRACKING_EXPORT_TABLES,
  ])
    d.tables[k] = [];
  const url = 'https://images.unsplash.com/photo-1700000000000-a1b2c3d4e5f6',
    photo = {
      format: 'family.external-photo.v1',
      provider: 'unsplash',
      photo_id: 'Synthetic340',
      author: { id: 'Author340', name: 'Synthetic photographer', username: 'synthetic340' },
      width: 1200,
      height: 800,
      download_location: 'https://api.unsplash.com/photos/Synthetic340/download',
      renditions: [
        { role: 'regular', url: url + '?w=1080' },
        { role: 'thumb', url: url + '?w=200' },
      ],
    };
  d.tables.external_photo_facts_v1 = [
    {
      id: id(1),
      provider: photo.provider,
      provider_photo_id: photo.photo_id,
      provider_author_id: photo.author.id,
      author_name: photo.author.name,
      author_username: photo.author.username,
      width_px: 1200,
      height_px: 800,
      download_location: photo.download_location,
      metadata_sha256: await externalCoverValueDigest(photo),
      recorded_at: '2026-12-10T19:00:00Z',
    },
  ];
  d.tables.external_photo_renditions_v1 = photo.renditions.map((r) => ({ fact_id: id(1), ...r }));
  d.tables.photo_download_uses_v1 = [
    {
      id: id(2),
      trip_id: row(d, 'trip_metadata_snapshots_v1').trip_id,
      fact_id: id(1),
      recorded_at: '2026-12-10T19:00:00Z',
    },
  ];
  d.tables.photo_download_jobs_v1 = [
    {
      id: id(3),
      use_id: id(2),
      state: 'uncertain',
      current_attempt_id: id(4),
      available_at: '2026-12-10T19:00:00Z',
      recorded_at: '2026-12-10T19:00:00Z',
    },
  ];
  d.tables.photo_download_attempts_v1 = [
    { id: id(4), job_id: id(3), attempt_no: 1, issued_at: '2026-12-10T19:00:00Z', expires_at: '2026-12-10T19:01:00Z' },
  ];
  d.tables.photo_download_dispatches_v1 = [{ attempt_id: id(4), recorded_at: '2026-12-10T19:00:01Z' }];
  d.tables.photo_download_results_v1 = [
    {
      attempt_id: id(4),
      outcome: 'uncertain',
      http_status: null,
      retry_after_seconds: null,
      recorded_at: '2026-12-10T19:00:02Z',
    },
  ];
  recount(d);
  return d;
}
it('preserves a tracking-only historical fact and the complete immutable graph without admitting replay', async () => {
  const d = await fixture(),
    before = structuredClone(d),
    fetch = vi.spyOn(globalThis, 'fetch');
  try {
    const r = await parseFamilyPhotoTrackingExport(d);
    expect(r.snapshot).toEqual(before);
    expect(r.schemaVersion).toBe(24);
    expect(r.trackingEvidence).toMatchObject({
      mode: 'preserve_only',
      dispatchAllowed: false,
      requeueAllowed: false,
      reviewAllowed: false,
    });
    expect(Object.isFrozen(r.trackingEvidence.tables.photo_download_jobs_v1)).toBe(true);
    expect(fetch).not.toHaveBeenCalled();
    expect(d).toEqual(before);
    await expect(parseFamilyNewTripExport(d)).rejects.toThrow();
  } finally {
    fetch.mockRestore();
  }
});
const corruptions: Record<string, (d: Doc) => void> = {
  version: (d) => {
    d.schema_version = 23;
  },
  policy: (d) => {
    (d.photo_tracking_restore_policy as Record<string, unknown>).dispatch_allowed = true;
  },
  missingSection: (d) => {
    delete d.tables.photo_download_reviews_v1;
  },
  counts: (d) => {
    d.row_counts.photo_download_jobs_v1 = 99;
  },
  unknownField: (d) => {
    row(d, 'photo_download_jobs_v1').secret = 'credential';
  },
  duplicateUse: (d) => {
    d.tables.photo_download_uses_v1.push({ ...row(d, 'photo_download_uses_v1') });
  },
  missingJob: (d) => {
    d.tables.photo_download_jobs_v1 = [];
  },
  foreignTrip: (d) => {
    row(d, 'photo_download_uses_v1').trip_id = id(99);
  },
  foreignFact: (d) => {
    row(d, 'photo_download_uses_v1').fact_id = id(99);
  },
  orphanAttempt: (d) => {
    row(d, 'photo_download_attempts_v1').job_id = id(99);
  },
  wrongCurrent: (d) => {
    row(d, 'photo_download_jobs_v1').current_attempt_id = id(99);
  },
  sequenceGap: (d) => {
    row(d, 'photo_download_attempts_v1').attempt_no = 2;
  },
  longLease: (d) => {
    row(d, 'photo_download_attempts_v1').expires_at = '2026-12-10T19:02:00Z';
  },
  noDispatch: (d) => {
    d.tables.photo_download_dispatches_v1 = [];
  },
  noObservation: (d) => {
    d.tables.photo_download_results_v1 = [];
    row(d, 'photo_download_jobs_v1').state = 'delivered';
  },
  fakeDelivery: (d) => {
    row(d, 'photo_download_results_v1').outcome = 'delivered';
    row(d, 'photo_download_jobs_v1').state = 'delivered';
  },
  resultForeign: (d) => {
    row(d, 'photo_download_results_v1').attempt_id = id(99);
  },
  earlyDispatch: (d) => {
    row(d, 'photo_download_dispatches_v1').recorded_at = '2026-12-10T18:59:59Z';
  },
  lateDispatch: (d) => {
    row(d, 'photo_download_dispatches_v1').recorded_at = '2026-12-10T19:01:01Z';
  },
  abandonedDispatch: (d) => {
    row(d, 'photo_download_results_v1').outcome = 'abandoned';
  },
  unbackedStop: (d) => {
    row(d, 'photo_download_jobs_v1').state = 'stopped';
  },
  unbackedRetry: (d) => {
    row(d, 'photo_download_jobs_v1').state = 'retry_wait';
  },
  unbackedBlock: (d) => {
    row(d, 'photo_download_jobs_v1').state = 'blocked';
  },
  unbackedLease: (d) => {
    row(d, 'photo_download_jobs_v1').state = 'leased';
  },
  unbackedQueue: (d) => {
    row(d, 'photo_download_jobs_v1').state = 'queued';
  },
  orphanReview: (d) => {
    d.tables.photo_download_reviews_v1.push({
      id: id(5),
      job_id: id(99),
      expected_attempt_id: id(4),
      action: 'stop',
      accept_duplicate_risk: false,
      resulting_state: 'stopped',
      recorded_at: '2026-12-10T19:00:03Z',
    });
  },
  riskNotAccepted: (d) => {
    d.tables.photo_download_reviews_v1.push({
      id: id(5),
      job_id: id(3),
      expected_attempt_id: id(4),
      action: 'retry',
      accept_duplicate_risk: false,
      resulting_state: 'retry_wait',
      recorded_at: '2026-12-10T19:00:03Z',
    });
  },
  duplicateJobUse: (d) => {
    d.tables.photo_download_jobs_v1.push({ ...row(d, 'photo_download_jobs_v1'), id: id(9) });
  },
  bodyLeak: (d) => {
    row(d, 'photo_download_results_v1').body = 'private';
  },
  bad429: (d) => {
    row(d, 'photo_download_results_v1').outcome = 'rate_limited';
  },
  emptyPolicy: (d) => {
    d.photo_tracking_restore_policy = {};
  },
  negativeDelay: (d) => {
    row(d, 'photo_download_results_v1').retry_after_seconds = -1;
  },
};
for (const [name, mutate] of Object.entries(corruptions))
  it('refuses inconsistent tracking archive ' + name, async () => {
    const d = await fixture();
    mutate(d);
    if (name !== 'counts') recount(d);
    await expect(parseFamilyPhotoTrackingExport(d)).rejects.toThrow();
  });
it('preserves explicit duplicate-risk review and an undispatched successor claim', async () => {
  const d = await fixture();
  d.tables.photo_download_reviews_v1 = [
    {
      id: id(5),
      job_id: id(3),
      expected_attempt_id: id(4),
      action: 'retry',
      accept_duplicate_risk: true,
      resulting_state: 'retry_wait',
      recorded_at: '2026-12-10T19:00:03Z',
    },
  ];
  d.tables.photo_download_attempts_v1.push({
    id: id(6),
    job_id: id(3),
    attempt_no: 2,
    issued_at: '2026-12-10T19:00:04Z',
    expires_at: '2026-12-10T19:01:04Z',
  });
  Object.assign(row(d, 'photo_download_jobs_v1'), { state: 'leased', current_attempt_id: id(6) });
  recount(d);
  expect((await parseFamilyPhotoTrackingExport(d)).trackingEvidence.tables.photo_download_attempts_v1).toHaveLength(2);
});
it.runIf(Boolean(process.env.FAMILY_PHOTO_TRACKING_EXPORT340_CONFIG))(
  'reads complete genuine exported artifacts and refuses corrupt graphs without I/O',
  async () => {
    const c = JSON.parse(readFileSync(process.env.FAMILY_PHOTO_TRACKING_EXPORT340_CONFIG!, 'utf8')) as {
      documents: string[];
      proof: string;
    };
    const fetch = vi.spyOn(globalThis, 'fetch');
    let refused = 0;
    try {
      for (const path of c.documents) {
        const text = readFileSync(path, 'utf8'),
          d = JSON.parse(text) as Doc,
          r = await readFamilyPhotoTrackingExportDocument(text);
        expect(r.snapshot).toEqual(d);
        for (const name of [
          'policy',
          'missingSection',
          'counts',
          'unknownField',
          'duplicateUse',
          'missingJob',
          'foreignTrip',
          'foreignFact',
          'wrongCurrent',
          'orphanReview',
          'duplicateJobUse',
          'emptyPolicy',
        ]) {
          if (!d.tables.photo_download_jobs_v1.length) continue;
          const bad = structuredClone(d);
          corruptions[name](bad);
          if (name !== 'counts') recount(bad);
          await expect(parseFamilyPhotoTrackingExport(bad)).rejects.toThrow();
          refused++;
        }
      }
      expect(fetch).not.toHaveBeenCalled();
      writeFileSync(
        c.proof,
        JSON.stringify({
          complete: true,
          documents: c.documents.length,
          corruptions_refused: refused,
          external_calls: 0,
          dispatch_admission: false,
        })
      );
    } finally {
      fetch.mockRestore();
    }
  },
  60000
);

it('preserves a truthful delivery arriving after risk review and successor leasing', async () => {
  const d = await fixture();
  d.tables.photo_download_results_v1 = [];
  d.tables.photo_download_reviews_v1 = [
    {
      id: id(5),
      job_id: id(3),
      expected_attempt_id: id(4),
      action: 'retry',
      accept_duplicate_risk: true,
      resulting_state: 'retry_wait',
      recorded_at: '2026-12-10T19:01:01Z',
    },
  ];
  d.tables.photo_download_attempts_v1.push({
    id: id(6),
    job_id: id(3),
    attempt_no: 2,
    issued_at: '2026-12-10T19:01:02Z',
    expires_at: '2026-12-10T19:02:02Z',
  });
  d.tables.photo_download_results_v1 = [
    {
      attempt_id: id(4),
      outcome: 'delivered',
      http_status: 204,
      retry_after_seconds: null,
      recorded_at: '2026-12-10T19:01:03Z',
    },
  ];
  Object.assign(row(d, 'photo_download_jobs_v1'), { state: 'delivered', current_attempt_id: id(6) });
  recount(d);
  expect((await parseFamilyPhotoTrackingExport(d)).trackingEvidence.tables.photo_download_reviews_v1).toHaveLength(1);
});
it('refuses a successor claim without an automatic retry cause or explicit review', async () => {
  const d = await fixture();
  d.tables.photo_download_attempts_v1.push({
    id: id(6),
    job_id: id(3),
    attempt_no: 2,
    issued_at: '2026-12-10T19:00:04Z',
    expires_at: '2026-12-10T19:01:04Z',
  });
  Object.assign(row(d, 'photo_download_jobs_v1'), { state: 'leased', current_attempt_id: id(6) });
  recount(d);
  await expect(parseFamilyPhotoTrackingExport(d)).rejects.toThrow();
});

it('preserves nine legitimate reviews when late uncertainty follows a retry decision', async () => {
  const d = await fixture(),
    stamp = (seconds: number) => new Date(Date.UTC(2026, 11, 10, 19, 0, seconds)).toISOString();
  d.tables.photo_download_attempts_v1 = [];
  d.tables.photo_download_dispatches_v1 = [];
  d.tables.photo_download_results_v1 = [];
  d.tables.photo_download_reviews_v1 = [];
  for (let n = 1; n <= 4; n++) {
    const attempt = id(20 + n),
      base = (n - 1) * 120;
    d.tables.photo_download_attempts_v1.push({
      id: attempt,
      job_id: id(3),
      attempt_no: n,
      issued_at: stamp(base),
      expires_at: stamp(base + 60),
    });
    d.tables.photo_download_dispatches_v1.push({ attempt_id: attempt, recorded_at: stamp(base + 1) });
    d.tables.photo_download_results_v1.push({
      attempt_id: attempt,
      outcome: 'uncertain',
      http_status: null,
      retry_after_seconds: null,
      recorded_at: stamp(base + 62),
    });
    for (const offset of [61, 63])
      d.tables.photo_download_reviews_v1.push({
        id: id(100 + base + offset),
        job_id: id(3),
        expected_attempt_id: attempt,
        action: 'retry',
        accept_duplicate_risk: true,
        resulting_state: 'retry_wait',
        recorded_at: stamp(base + offset),
      });
  }
  d.tables.photo_download_reviews_v1.push({
    id: id(999),
    job_id: id(3),
    expected_attempt_id: id(24),
    action: 'stop',
    accept_duplicate_risk: false,
    resulting_state: 'stopped',
    recorded_at: stamp(424),
  });
  Object.assign(row(d, 'photo_download_jobs_v1'), { state: 'stopped', current_attempt_id: id(24) });
  recount(d);
  expect((await parseFamilyPhotoTrackingExport(d)).trackingEvidence.tables.photo_download_reviews_v1).toHaveLength(9);
});
