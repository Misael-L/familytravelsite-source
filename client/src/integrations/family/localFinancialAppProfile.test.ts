import { afterEach, expect, it, vi } from 'vitest';
import { bookingLifecycleProfileEnabled } from './bookingLifecycleProfile';
import { completeBookingProfileEnabled } from './completeBookingProfile';
import { completeFilesProfileEnabled } from './completeFilesProfile';
import { completePlannerQualificationEnabled } from './completePlannerQualification';
import removalProfile from './localCostsApp301Profile.json';
import copyProfile from './localCostsApp302CopyProfile.json';
import paymentsProfile from './localCostsApp302Profile.json';
import authorProfile from './localCostsApp303AuthorProfile.json';
import historyProfile from './localCostsApp303HistoryProfile.json';
import costsProfile from './localCostsAppProfile.json';
import { localFinancialAppProfileEnabled } from './localFinancialAppProfile';
import coverProfile from './localTripCoverApp340Profile.json';
import tripDiscoveryProfile from './localTripDiscoveryApp328Profile.json';
import linkExportProfile from './localTripLinkExportApp330Profile.json';
import tripMetadataProfile from './localTripMetadataApp327Profile.json';
import tripPeopleProfile from './localTripPeopleApp322Profile.json';
import sharingProfile from './localTripSharingApp343Profile.json';
vi.mock('./legacy/data/supabase/env', () => ({ getSupabaseUrl: () => import.meta.env.VITE_SUPABASE_URL }));
const env = {
  VITE_FAMILY_LOCAL_APP_PROFILE: 'expense-receipts-v1',
  VITE_DATA_PLANE: 'supabase',
  VITE_SUPABASE_URL: 'http://127.0.0.1:58071',
  VITE_FAMILY_EXPENSE_READ_QUALIFICATION: 'local-v5',
  VITE_FAMILY_EXPENSE_COMMAND_QUALIFICATION: 'local-original-v1',
  VITE_FAMILY_RECEIPT_RECOVERY_QUALIFICATION: 'local-original-v1',
  VITE_FAMILY_EXPENSE_BUNDLE_RECOVERY_QUALIFICATION: 'local-original-v1',
};
const site = 'http://127.0.0.1:35000';
const surfaces = [
  localFinancialAppProfileEnabled,
  completePlannerQualificationEnabled,
  completeBookingProfileEnabled,
  bookingLifecycleProfileEnabled,
  completeFilesProfileEnabled,
];
afterEach(() => vi.unstubAllEnvs());
it('opts every required whole-App read/port into one exact local profile', () => {
  for (const enabled of surfaces) expect(enabled(env, site)).toBe(true);
});
it.each(Object.keys(env))('refuses a missing or different required field %s', (key) => {
  for (const value of [undefined, 'unexpected'])
    expect(localFinancialAppProfileEnabled({ ...env, [key]: value }, site)).toBe(false);
});
it.each([
  'https://host.invalid',
  'http://localhost:35000',
  'http://127.0.0.1:80',
  'http://user@127.0.0.1:35000',
  'http://127.0.0.1:35000/path',
  'http://127.0.0.1:35000/?x=1',
  'http://127.0.0.1:35000/#x',
  undefined,
])('refuses a different website boundary %s', (origin) => {
  for (const enabled of surfaces) expect(enabled(env, origin)).toBe(false);
});
it.each(['https://backend.invalid', 'http://localhost:58071', 'http://127.0.0.1:58072', 'http://127.0.0.1:58071/'])(
  'refuses a different backend %s',
  (source) => {
    for (const enabled of surfaces) expect(enabled({ ...env, VITE_SUPABASE_URL: source }, site)).toBe(false);
  }
);
it.each([
  'VITE_FAMILY_CORE_WRITER_PROFILE',
  'VITE_FAMILY_COMPLETE_PLANNER_QUALIFICATION',
  'VITE_FAMILY_OFFLINE_READ_QUALIFICATION',
])('refuses mixed profiles %s', (key) => {
  expect(localFinancialAppProfileEnabled({ ...env, [key]: 'mixed' }, site)).toBe(false);
});
it('leaves default and production configurations unchanged', () => {
  for (const enabled of surfaces) expect(enabled({}, site)).toBe(false);
  expect(
    localFinancialAppProfileEnabled(
      { ...env, VITE_FAMILY_CORE_WRITER_PROFILE: 'primary-complete-files-production-v2' },
      'https://familytravelsite.lmisael0721.workers.dev'
    )
  ).toBe(false);
});

const fx = {
  ...env,
  VITE_FAMILY_LOCAL_APP_PROFILE: 'expense-fx-v1',
  VITE_FAMILY_EXPENSE_FX_RECOVERY_QUALIFICATION: 'local-original-v1',
};
it('qualifies the complete FX App only with its explicit coherent profile', () => {
  for (const enabled of surfaces) expect(enabled(fx, site)).toBe(true);
  expect(
    localFinancialAppProfileEnabled(
      { ...env, VITE_FAMILY_EXPENSE_FX_RECOVERY_QUALIFICATION: 'local-original-v1' },
      site
    )
  ).toBe(false);
  expect(localFinancialAppProfileEnabled({ ...env, VITE_FAMILY_LOCAL_APP_PROFILE: 'expense-fx-v1' }, site)).toBe(false);
});
it.each(Object.keys(fx))('refuses incomplete or mixed FX profile field %s', (key) => {
  for (const value of [undefined, 'unexpected'])
    expect(localFinancialAppProfileEnabled({ ...fx, [key]: value }, site)).toBe(false);
});
it.each(['https://host.invalid', 'http://localhost:35000', 'http://127.0.0.1:80'])(
  'FX profile refuses another website %s',
  (origin) => {
    expect(localFinancialAppProfileEnabled(fx, origin)).toBe(false);
  }
);
it.each([
  'VITE_FAMILY_CORE_WRITER_PROFILE',
  'VITE_FAMILY_COMPLETE_PLANNER_QUALIFICATION',
  'VITE_FAMILY_OFFLINE_READ_QUALIFICATION',
])('FX profile refuses mixed authority field %s', (key) => {
  expect(localFinancialAppProfileEnabled({ ...fx, [key]: 'mixed' }, site)).toBe(false);
});
it('FX profile cannot qualify hosted sources or unsupported qualification flags', () => {
  expect(localFinancialAppProfileEnabled({ ...fx, VITE_SUPABASE_URL: 'https://backend.invalid' }, site)).toBe(false);
  expect(localFinancialAppProfileEnabled({ ...fx, VITE_FAMILY_RANDOM_QUALIFICATION: 'local-v1' }, site)).toBe(false);
  expect(
    localFinancialAppProfileEnabled(
      { ...fx, VITE_FAMILY_EXPENSE_FX_RECOVERY_QUALIFICATION: 'local-original-v1' },
      'https://familytravelsite.lmisael0721.workers.dev'
    )
  ).toBe(false);
});

const costs = { ...env, VITE_FAMILY_LOCAL_APP_PROFILE: costsProfile.profile, ...costsProfile.qualifications };
it('qualifies one complete Costs candidate on loopback without mixing hosted profiles', () => {
  expect(costsProfile.schema).toBe(294);
  expect(costsProfile.api).toBe(env.VITE_SUPABASE_URL);
  for (const enabled of surfaces) expect(enabled(costs, site)).toBe(true);
  for (const origin of [
    'https://familytravelsite.lmisael0721.workers.dev',
    'https://host.invalid',
    'capacitor://localhost',
    'http://localhost:35000',
    'http://127.0.0.1:80',
  ])
    for (const enabled of surfaces) expect(enabled(costs, origin)).toBe(false);
  expect(
    localFinancialAppProfileEnabled(
      { ...costs, VITE_FAMILY_CORE_WRITER_PROFILE: 'primary-complete-files-production-v2' },
      site
    )
  ).toBe(false);
  expect(localFinancialAppProfileEnabled({ ...costs, VITE_FAMILY_RANDOM_QUALIFICATION: 'local-v1' }, site)).toBe(false);
  expect(localFinancialAppProfileEnabled({ ...costs, VITE_SUPABASE_URL: 'https://backend.invalid' }, site)).toBe(false);
});
it.each(Object.keys(costs))('refuses incomplete or altered Costs field %s', (key) => {
  for (const value of [undefined, 'unexpected'])
    expect(localFinancialAppProfileEnabled({ ...costs, [key]: value }, site)).toBe(false);
});
it('does not silently widen the earlier subset profiles', () => {
  expect(localFinancialAppProfileEnabled({ ...costs, VITE_FAMILY_LOCAL_APP_PROFILE: 'expense-fx-v1' }, site)).toBe(
    false
  );
  expect(
    localFinancialAppProfileEnabled({ ...costs, VITE_FAMILY_LOCAL_APP_PROFILE: 'expense-receipts-v1' }, site)
  ).toBe(false);
});

it.each(['costs293-v1', 'costs295-v1'])('refuses a different Costs schema profile %s', (profile) => {
  expect(localFinancialAppProfileEnabled({ ...costs, VITE_FAMILY_LOCAL_APP_PROFILE: profile }, site)).toBe(false);
});

const removal = { ...env, VITE_FAMILY_LOCAL_APP_PROFILE: removalProfile.profile, ...removalProfile.qualifications };
it('keeps schema301 removal admission distinct from frozen earlier profiles and hosted/native sites', () => {
  expect(removalProfile.schema).toBe(301);
  expect(removalProfile.api).toBe(env.VITE_SUPABASE_URL);
  for (const enabled of surfaces) {
    expect(enabled(removal, site)).toBe(true);
    for (const origin of ['https://host.invalid', 'capacitor://localhost', 'http://localhost:35000'])
      expect(enabled(removal, origin)).toBe(false);
  }
  for (const profile of [costsProfile.profile, 'expense-fx-v1', 'expense-receipts-v1'])
    expect(localFinancialAppProfileEnabled({ ...removal, VITE_FAMILY_LOCAL_APP_PROFILE: profile }, site)).toBe(false);
  expect(
    localFinancialAppProfileEnabled({ ...costs, VITE_FAMILY_LOCAL_APP_PROFILE: removalProfile.profile }, site)
  ).toBe(false);
  expect(
    localFinancialAppProfileEnabled(
      { ...removal, VITE_FAMILY_CORE_WRITER_PROFILE: 'primary-complete-files-production-v2' },
      site
    )
  ).toBe(false);
  expect(localFinancialAppProfileEnabled({ ...removal, VITE_SUPABASE_URL: 'https://backend.invalid' }, site)).toBe(
    false
  );
  expect(localFinancialAppProfileEnabled({ ...removal, VITE_FAMILY_RANDOM_QUALIFICATION: 'local-v1' }, site)).toBe(
    false
  );
});
it.each(Object.keys(removal))('schema301 profile refuses missing or altered %s', (key) => {
  for (const value of [undefined, 'unexpected'])
    expect(localFinancialAppProfileEnabled({ ...removal, [key]: value }, site)).toBe(false);
});

const payments = { ...env, VITE_FAMILY_LOCAL_APP_PROFILE: paymentsProfile.profile, ...paymentsProfile.qualifications };
it('qualifies a separate schema302 candidate while preserving earlier frozen profile bytes', () => {
  expect(paymentsProfile.schema).toBe(302);
  expect(paymentsProfile.api).toBe(env.VITE_SUPABASE_URL);
  expect(paymentsProfile.qualifications).toEqual(removalProfile.qualifications);
  for (const enabled of surfaces) {
    expect(enabled(payments, site)).toBe(true);
    for (const origin of ['https://host.invalid', 'capacitor://localhost', 'http://localhost:35000'])
      expect(enabled(payments, origin)).toBe(false);
  }
  expect(localFinancialAppProfileEnabled({ ...payments, VITE_SUPABASE_URL: 'https://backend.invalid' }, site)).toBe(
    false
  );
  expect(localFinancialAppProfileEnabled({ ...payments, VITE_FAMILY_RANDOM_QUALIFICATION: 'local-v1' }, site)).toBe(
    false
  );
  expect(
    localFinancialAppProfileEnabled(
      { ...payments, VITE_FAMILY_CORE_WRITER_PROFILE: 'primary-complete-files-production-v2' },
      site
    )
  ).toBe(false);
});
it.each(Object.keys(payments))('schema302 profile refuses missing or altered %s', (key) => {
  for (const value of [undefined, 'unexpected'])
    expect(localFinancialAppProfileEnabled({ ...payments, [key]: value }, site)).toBe(false);
});

const copy = { ...env, VITE_FAMILY_LOCAL_APP_PROFILE: copyProfile.profile, ...copyProfile.qualifications };
it('keeps removal-aware copying on a separate complete loopback profile', () => {
  expect(copyProfile.schema).toBe(302);
  for (const enabled of surfaces) {
    expect(enabled(copy, site)).toBe(true);
    for (const host of ['https://host.invalid', 'capacitor://localhost']) expect(enabled(copy, host)).toBe(false);
  }
  expect(
    localFinancialAppProfileEnabled({ ...copy, VITE_FAMILY_LOCAL_APP_PROFILE: paymentsProfile.profile }, site)
  ).toBe(false);
  expect(localFinancialAppProfileEnabled({ ...copy, VITE_SUPABASE_URL: 'https://host.invalid' }, site)).toBe(false);
  expect(localFinancialAppProfileEnabled({ ...copy, VITE_FAMILY_RANDOM_QUALIFICATION: 'local-v1' }, site)).toBe(false);
});
it.each(Object.keys(copy))('copy profile refuses missing or altered %s', (key) => {
  for (const value of [undefined, 'unexpected'])
    expect(localFinancialAppProfileEnabled({ ...copy, [key]: value }, site)).toBe(false);
});

const author = { ...env, VITE_FAMILY_LOCAL_APP_PROFILE: authorProfile.profile, ...authorProfile.qualifications };
it('admits author recovery only within the complete schema303 loopback App', () => {
  expect(authorProfile.schema).toBe(303);
  for (const enabled of surfaces) {
    expect(enabled(author, site)).toBe(true);
    expect(enabled(author, 'https://host.invalid')).toBe(false);
  }
  expect(localFinancialAppProfileEnabled({ ...author, VITE_FAMILY_LOCAL_APP_PROFILE: copyProfile.profile }, site)).toBe(
    false
  );
});
it.each(Object.keys(author))('schema303 refuses missing or altered %s', (key) => {
  for (const value of [undefined, 'unexpected'])
    expect(localFinancialAppProfileEnabled({ ...author, [key]: value }, site)).toBe(false);
});

const history = { ...env, VITE_FAMILY_LOCAL_APP_PROFILE: historyProfile.profile, ...historyProfile.qualifications };
it('keeps the complete financial export candidate separate from author-only and earlier App profiles', () => {
  expect(historyProfile.schema).toBe(303);
  for (const enabled of surfaces) {
    expect(enabled(history, site)).toBe(true);
    expect(enabled(history, 'https://host.invalid')).toBe(false);
  }
  for (const profile of [authorProfile.profile, copyProfile.profile, paymentsProfile.profile])
    expect(localFinancialAppProfileEnabled({ ...history, VITE_FAMILY_LOCAL_APP_PROFILE: profile }, site)).toBe(false);
});
it.each(Object.keys(history))('history profile refuses missing or altered %s', (key) => {
  for (const value of [undefined, 'unexpected'])
    expect(localFinancialAppProfileEnabled({ ...history, [key]: value }, site)).toBe(false);
});

const people322 = {
  ...env,
  VITE_FAMILY_LOCAL_APP_PROFILE: tripPeopleProfile.profile,
  ...tripPeopleProfile.qualifications,
};
it('selects one complete local322 App cohort without granting hosted authority', () => {
  for (const enabled of surfaces) expect(enabled(people322, site)).toBe(true);
  expect(
    localFinancialAppProfileEnabled(
      { ...people322, VITE_FAMILY_CORE_WRITER_PROFILE: 'primary-complete-trip-lifecycle-production-v1' },
      site
    )
  ).toBe(false);
  expect(localFinancialAppProfileEnabled(people322, 'https://familytravelsite.lmisael0721.workers.dev')).toBe(false);
});
it.each(Object.keys(people322))('requires every322 field %s and refuses downgrade/mixed cohorts', (key) => {
  for (const value of [undefined, 'unexpected'])
    expect(localFinancialAppProfileEnabled({ ...people322, [key]: value }, site)).toBe(false);
});
it.each(['costs303-history-v1', 'expense-receipts-v1', 'expense-fx-v1'])(
  'does not accept322 flags under predecessor %s',
  (profile) => {
    expect(localFinancialAppProfileEnabled({ ...people322, VITE_FAMILY_LOCAL_APP_PROFILE: profile }, site)).toBe(false);
  }
);
it('rejects unknown322 flags and nonloopback backends', () => {
  expect(localFinancialAppProfileEnabled({ ...people322, VITE_FAMILY_RANDOM_QUALIFICATION: 'local-v1' }, site)).toBe(
    false
  );
  expect(localFinancialAppProfileEnabled({ ...people322, VITE_SUPABASE_URL: 'https://other.invalid' }, site)).toBe(
    false
  );
});

const metadata327 = {
  ...env,
  VITE_FAMILY_LOCAL_APP_PROFILE: tripMetadataProfile.profile,
  ...tripMetadataProfile.qualifications,
};
it('selects the complete local327 metadata App and refuses hosted or mixed admission', () => {
  for (const enabled of surfaces) expect(enabled(metadata327, site)).toBe(true);
  for (const origin of ['https://familytravelsite.lmisael0721.workers.dev', 'http://localhost:58070'])
    expect(localFinancialAppProfileEnabled(metadata327, origin)).toBe(false);
  expect(
    localFinancialAppProfileEnabled(
      { ...metadata327, VITE_FAMILY_CORE_WRITER_PROFILE: 'primary-complete-trip-lifecycle-production-v1' },
      site
    )
  ).toBe(false);
  expect(localFinancialAppProfileEnabled({ ...metadata327, VITE_FAMILY_RANDOM_QUALIFICATION: 'unknown' }, site)).toBe(
    false
  );
  expect(localFinancialAppProfileEnabled({ ...people322, ...tripMetadataProfile.qualifications }, site)).toBe(false);
});
it.each(Object.keys(metadata327))('requires every327 field %s', (key) => {
  for (const value of [undefined, 'unexpected'])
    expect(localFinancialAppProfileEnabled({ ...metadata327, [key]: value }, site)).toBe(false);
});

const discovery328 = {
  ...env,
  VITE_FAMILY_LOCAL_APP_PROFILE: tripDiscoveryProfile.profile,
  ...tripDiscoveryProfile.qualifications,
};
it('selects the complete local328 discovery App and refuses hosted/mixed admission', () => {
  for (const enabled of surfaces) expect(enabled(discovery328, site)).toBe(true);
  expect(localFinancialAppProfileEnabled(discovery328, 'https://familytravelsite.lmisael0721.workers.dev')).toBe(false);
  expect(
    localFinancialAppProfileEnabled(
      { ...discovery328, VITE_FAMILY_LOCAL_APP_PROFILE: tripMetadataProfile.profile },
      site
    )
  ).toBe(false);
  expect(localFinancialAppProfileEnabled({ ...discovery328, VITE_FAMILY_RANDOM_QUALIFICATION: 'unknown' }, site)).toBe(
    false
  );
  expect(
    localFinancialAppProfileEnabled(
      { ...discovery328, VITE_FAMILY_CORE_WRITER_PROFILE: 'primary-complete-trip-lifecycle-production-v1' },
      site
    )
  ).toBe(false);
});
it.each(Object.keys(discovery328))('requires every328 field %s', (key) => {
  for (const value of [undefined, 'unexpected'])
    expect(localFinancialAppProfileEnabled({ ...discovery328, [key]: value }, site)).toBe(false);
});

it('admits only the exact separate local330 export profile and rejects mixed older settings', () => {
  const values = {
    VITE_DATA_PLANE: 'supabase',
    VITE_SUPABASE_URL: linkExportProfile.api,
    VITE_FAMILY_LOCAL_APP_PROFILE: linkExportProfile.profile,
    ...linkExportProfile.qualifications,
  };
  expect(localFinancialAppProfileEnabled(values, 'http://127.0.0.1:4567')).toBe(true);
  expect(
    localFinancialAppProfileEnabled(
      { ...values, VITE_FAMILY_LOCAL_APP_PROFILE: 'trip-discovery328-v1' },
      'http://127.0.0.1:4567'
    )
  ).toBe(false);
  expect(
    localFinancialAppProfileEnabled(
      { ...values, VITE_FAMILY_TRIP_LINK_EXPORT_QUALIFICATION: 'wrong' },
      'http://127.0.0.1:4567'
    )
  ).toBe(false);
  expect(localFinancialAppProfileEnabled(values, 'https://site.invalid')).toBe(false);
});
it('admits only the exact separate local340 export profile and rejects mixed older settings', () => {
  const values = {
    VITE_DATA_PLANE: 'supabase',
    VITE_SUPABASE_URL: coverProfile.api,
    VITE_FAMILY_LOCAL_APP_PROFILE: coverProfile.profile,
    ...coverProfile.qualifications,
  };
  expect(localFinancialAppProfileEnabled(values, 'http://127.0.0.1:4567')).toBe(true);
  expect(
    localFinancialAppProfileEnabled(
      { ...values, VITE_FAMILY_LOCAL_APP_PROFILE: 'trip-discovery328-v1' },
      'http://127.0.0.1:4567'
    )
  ).toBe(false);
  expect(
    localFinancialAppProfileEnabled(
      { ...values, VITE_FAMILY_PHOTO_TRACKING_EXPORT_QUALIFICATION: 'wrong' },
      'http://127.0.0.1:4567'
    )
  ).toBe(false);
  expect(localFinancialAppProfileEnabled(values, 'https://site.invalid')).toBe(false);
});

const sharing343 = { ...env, VITE_FAMILY_LOCAL_APP_PROFILE: sharingProfile.profile, ...sharingProfile.qualifications };
it('requires the entire343 sharing, invitation, credited public and export25 cohort on loopback only', () => {
  expect(sharingProfile.schema).toBe(343);
  for (const enabled of surfaces) {
    expect(enabled(sharing343, site)).toBe(true);
    expect(enabled(sharing343, 'https://host.invalid')).toBe(false);
  }
  for (const profile of [coverProfile.profile, tripPeopleProfile.profile, 'expense-fx-v1'])
    expect(localFinancialAppProfileEnabled({ ...sharing343, VITE_FAMILY_LOCAL_APP_PROFILE: profile }, site)).toBe(
      false
    );
  expect(localFinancialAppProfileEnabled({ ...sharing343, VITE_FAMILY_RANDOM_QUALIFICATION: 'local-v1' }, site)).toBe(
    false
  );
  expect(
    localFinancialAppProfileEnabled(
      { ...sharing343, VITE_FAMILY_CORE_WRITER_PROFILE: 'primary-complete-trip-lifecycle-production-v1' },
      site
    )
  ).toBe(false);
});
it.each(Object.keys(sharing343))('schema343 refuses missing or altered %s', (key) => {
  for (const value of [undefined, 'unexpected'])
    expect(localFinancialAppProfileEnabled({ ...sharing343, [key]: value }, site)).toBe(false);
});
