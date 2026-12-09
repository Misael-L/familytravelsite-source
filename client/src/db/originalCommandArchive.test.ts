import { expect, it } from 'vitest';
import * as prior from '../../tests/fixtures/bookingCreationArchive-b40122d';
import * as frozenV10 from '../../tests/fixtures/originalCommandArchive-2615fe4';
import * as frozenV3 from '../../tests/fixtures/originalCommandArchive-55f306d';
import * as frozenV2 from '../../tests/fixtures/originalCommandArchive-7c3c5fb';
import * as frozenV4 from '../../tests/fixtures/originalCommandArchive-c70a66e';
import * as frozenV5 from '../../tests/fixtures/originalCommandArchive-e20d186';
import * as frozenV6 from '../../tests/fixtures/originalCommandArchive-f82f5d0';
import type { QueuedMutation } from './offlineDb';
import {
  originalCommandBlocks,
  originalCommandCount,
  originalCommandDomains,
  originalCommandMetadata,
  originalCommandPending,
  type OriginalCommandEntry,
} from './originalCommandArchive';
type LegacyEntry = Omit<OriginalCommandEntry, 'state'> & { state: 'pending' | 'committed' | 'cancelled' };
const entry = (id: string, state: LegacyEntry['state'] = 'committed'): LegacyEntry => ({
  id,
  row: { id, body: { preserved: undefined, zero: -0 } } as QueuedMutation,
  row_sha256: 'a'.repeat(64),
  state,
  proof: state === 'pending' ? null : { original: id },
});
it('leaves booking-only metadata on the exact legacy format', () => {
  const e = entry('booking'),
    meta = originalCommandMetadata(undefined, 'booking_creation', [e]);
  expect(prior.bookingCreationArchiveEntries(meta)).toEqual([e]);
  expect(originalCommandDomains(meta)?.booking_creation).toEqual([e]);
});
it('preserves legacy body representation while adding the transport namespace', () => {
  const e = entry('booking'),
    old = originalCommandMetadata(undefined, 'booking_creation', [e]);
  const next = originalCommandMetadata(old, 'transport_route', [entry('route')]);
  const kept = originalCommandDomains(next)?.booking_creation[0];
  expect(kept).toEqual(e);
  if (!kept) throw new Error('Missing preserved booking');
  expect(Object.prototype.hasOwnProperty.call(kept.row.body, 'preserved')).toBe(true);
  expect(Object.is((kept.row.body as { zero: number }).zero, -0)).toBe(true);
  expect(originalCommandCount(next)).toBe(2);
  expect(originalCommandDomains(old)?.transport_route).toEqual([]);
});
it('makes the frozen production parser retain v2 as opaque and block replay', () => {
  const meta = originalCommandMetadata(undefined, 'transport_route', [entry('route')]);
  expect(prior.bookingCreationArchiveEntries(meta)).toBeNull();
  expect(prior.hasPendingBookingCreation(meta)).toBe(true);
  expect(prior.bookingCreationArchiveCount(meta)).toBe(1);
});
it.each(['booking_creation', 'transport_route'] as const)(
  'holds all generic retries for a pending %s decision',
  (domain) => {
    const meta = originalCommandMetadata(undefined, domain, [entry(domain, 'pending')]);
    expect(originalCommandPending(meta)).toBe(true);
    expect(originalCommandCount(meta, [{ id: domain }] as QueuedMutation[])).toBe(0);
  }
);
it('keeps transport originals while settling another booking', () => {
  const route = entry('route'),
    meta = originalCommandMetadata(undefined, 'transport_route', [route]);
  const result = originalCommandMetadata(meta, 'booking_creation', [entry('booking')]);
  expect(originalCommandDomains(result)?.transport_route).toEqual([route]);
});
it('rejects duplicate operation identities across namespaces', () => {
  const old = originalCommandMetadata(undefined, 'booking_creation', [entry('same')]);
  expect(() => originalCommandMetadata(old, 'transport_route', [entry('same')])).toThrow('bound');
});
it('keeps unknown future journal formats opaque and refuses rewriting them', () => {
  const meta = originalCommandMetadata(undefined, 'transport_route', []);
  meta.familyBookingCreationArchive = { format: 'family.original-command-archive.v99' };
  expect(originalCommandDomains(meta)).toBeNull();
  expect(originalCommandPending(meta)).toBe(true);
  expect(() => originalCommandMetadata(meta, 'transport_route', [])).toThrow('unsupported');
});
it('refuses malformed or excessive entries before merging another protocol', () => {
  expect(() =>
    originalCommandMetadata(
      undefined,
      'transport_route',
      Array.from({ length: 1001 }, (_, i) => entry(String(i)))
    )
  ).toThrow();
  const meta = originalCommandMetadata(undefined, 'transport_route', [entry('route')]);
  (meta.familyBookingCreationArchive as { transport_route: unknown[] }).transport_route[0] = {
    unexpected: true,
  };
  expect(originalCommandPending(meta)).toBe(true);
  expect(() => originalCommandMetadata(meta, 'booking_creation', [])).toThrow();
});

it('holds sparse arrays opaque instead of flattening away a retained record', () => {
  const meta = originalCommandMetadata(undefined, 'transport_route', []);
  (meta.familyBookingCreationArchive as { transport_route: unknown[] }).transport_route = new Array(1);
  expect(originalCommandDomains(meta)).toBeNull();
  expect(originalCommandPending(meta)).toBe(true);
});

it('reserves archived operation UUIDs across both command protocols before dispatch', () => {
  const meta = originalCommandMetadata(undefined, 'booking_creation', [entry('original-booking')]);
  expect(originalCommandBlocks(meta, 'original-booking')).toBe(true);
  expect(originalCommandBlocks(meta, 'new-route')).toBe(false);
});

it('keeps complete document originals opaque to the exact prior v2 interpreter', () => {
  const booking = entry('booking'),
    route = entry('route'),
    document = entry('document');
  const old = originalCommandMetadata(
    originalCommandMetadata(undefined, 'booking_creation', [booking]),
    'transport_route',
    [route]
  );
  const next = originalCommandMetadata(old, 'transport_document', [document]);
  expect(frozenV2.originalCommandDomains(old)?.transport_route).toEqual([route]);
  expect(frozenV2.originalCommandDomains(next)).toBeNull();
  expect(frozenV2.originalCommandPending(next)).toBe(true);
  expect(frozenV2.originalCommandCount(next)).toBe(1);
  expect(() => frozenV2.originalCommandMetadata(next, 'transport_route', [])).toThrow('unsupported');
  expect(originalCommandDomains(next)?.booking_creation).toEqual([booking]);
  expect(originalCommandDomains(next)?.transport_route).toEqual([route]);
  expect(originalCommandDomains(next)?.transport_document).toEqual([document]);
});
it('does not downgrade a v3 journal while settling another protocol', () => {
  const meta = originalCommandMetadata(undefined, 'transport_document', []);
  const next = originalCommandMetadata(meta, 'booking_creation', [entry('booking')]);
  expect((next.familyBookingCreationArchive as { format: string }).format).toBe(
    'family.original-command-archive.v3'
  );
  expect(originalCommandDomains(next)?.booking_creation).toEqual([entry('booking')]);
});
it('counts and blocks complete pending originals across all domains', () => {
  const meta = originalCommandMetadata(undefined, 'transport_document', [entry('pending', 'pending')]);
  expect(originalCommandPending(meta)).toBe(true);
  expect(originalCommandBlocks(meta, 'unrelated')).toBe(true);
  expect(originalCommandCount(meta)).toBe(1);
  expect(() => originalCommandMetadata(meta, 'transport_route', [entry('pending')])).toThrow();
});

it('keeps conversion originals opaque to the exact prior v3 interpreter', () => {
  const document = entry('document'),
    conversion = entry('conversion');
  const prior = originalCommandMetadata(undefined, 'transport_document', [document]);
  const next = originalCommandMetadata(prior, 'transport_conversion', [conversion]);
  expect(frozenV3.originalCommandDomains(prior)?.transport_document).toEqual([document]);
  expect(frozenV3.originalCommandDomains(next)).toBeNull();
  expect(frozenV3.originalCommandPending(next)).toBe(true);
  expect(() => frozenV3.originalCommandMetadata(next, 'transport_document', [])).toThrow('unsupported');
  expect(originalCommandDomains(next)?.transport_document).toEqual([document]);
  const kept = originalCommandDomains(next)?.transport_conversion[0];
  expect(kept).toEqual(conversion);
  expect(Object.is((kept?.row.body as { zero: number }).zero, -0)).toBe(true);
  expect(Object.prototype.hasOwnProperty.call(kept?.row.body, 'preserved')).toBe(true);
});
it('never downgrades a v4 journal while settling another domain', () => {
  const before = originalCommandMetadata(undefined, 'transport_conversion', [entry('conversion', 'pending')]);
  const after = originalCommandMetadata(before, 'transport_document', [entry('document')]);
  expect((after.familyBookingCreationArchive as { format: string }).format).toBe(
    'family.original-command-archive.v4'
  );
  expect(originalCommandDomains(after)?.transport_conversion).toEqual([entry('conversion', 'pending')]);
  expect(originalCommandPending(after)).toBe(true);
  expect(originalCommandCount(after)).toBe(2);
  expect(() => originalCommandMetadata(after, 'booking_creation', [entry('conversion')])).toThrow();
});
it('keeps stay originals opaque to the exact prior v4 interpreter and preserves every older domain', () => {
  const before = originalCommandMetadata(undefined, 'transport_conversion', [entry('transport')]);
  const after = originalCommandMetadata(before, 'stay_management', [entry('stay')]);
  expect(frozenV4.originalCommandDomains(before)?.transport_conversion).toEqual([entry('transport')]);
  expect(frozenV4.originalCommandDomains(after)).toBeNull();
  expect(frozenV4.originalCommandPending(after)).toBe(true);
  expect(() => frozenV4.originalCommandMetadata(after, 'transport_conversion', [])).toThrow('unsupported');
  expect(originalCommandDomains(after)?.stay_management).toEqual([entry('stay')]);
  expect(originalCommandDomains(after)?.transport_conversion).toEqual([entry('transport')]);
});
it('preserves all five older domains while the frozen v5 interpreter holds new booking originals opaque', () => {
  let before = originalCommandMetadata(undefined, 'booking_creation', [entry('booking')]);
  for (const domain of [
    'transport_route',
    'transport_document',
    'transport_conversion',
    'stay_management',
  ] as const)
    before = originalCommandMetadata(before, domain, [entry(domain)]);
  const after = originalCommandMetadata(before, 'booking_units', [entry('unit')]);
  expect(frozenV5.originalCommandDomains(before)).not.toBeNull();
  expect(frozenV5.originalCommandDomains(after)).toBeNull();
  expect(frozenV5.originalCommandPending(after)).toBe(true);
  expect(() => frozenV5.originalCommandMetadata(after, 'stay_management', [])).toThrow('unsupported');
  for (const domain of [
    'booking_creation',
    'transport_route',
    'transport_document',
    'transport_conversion',
    'stay_management',
  ] as const)
    expect(originalCommandDomains(after)[domain]).toEqual(originalCommandDomains(before)[domain]);
  expect(originalCommandDomains(after).booking_units).toEqual([entry('unit')]);
  expect(
    (originalCommandMetadata(after, 'transport_route', []).familyBookingCreationArchive as { format: string })
      .format
  ).toBe('family.original-command-archive.v6');
});
it('does not upgrade a legacy v5 journal when no booking unit has been stored', () => {
  const old = frozenV5.originalCommandMetadata(undefined, 'stay_management', [entry('stay')]);
  expect(originalCommandMetadata(old, 'transport_document', [])).toEqual(
    frozenV5.originalCommandMetadata(old, 'transport_document', [])
  );
});

it('preserves all six earlier domains while frozen v6 holds booking review originals opaque', () => {
  let old = originalCommandMetadata(undefined, 'booking_creation', [entry('creation')]);
  for (const domain of [
    'transport_route',
    'transport_document',
    'transport_conversion',
    'stay_management',
    'booking_units',
  ] as const)
    old = originalCommandMetadata(old, domain, [entry(domain)]);
  const next = originalCommandMetadata(old, 'booking_unit_reviews', [entry('review', 'pending')]);
  expect(frozenV6.originalCommandDomains(old)).not.toBeNull();
  expect(frozenV6.originalCommandDomains(next)).toBeNull();
  expect(frozenV6.originalCommandPending(next)).toBe(true);
  expect(() => frozenV6.originalCommandMetadata(next, 'booking_units', [])).toThrow('unsupported');
  for (const domain of [
    'booking_creation',
    'transport_route',
    'transport_document',
    'transport_conversion',
    'stay_management',
    'booking_units',
  ] as const)
    expect(originalCommandDomains(next)[domain]).toEqual(originalCommandDomains(old)[domain]);
  expect(originalCommandDomains(next).booking_unit_reviews).toEqual([entry('review', 'pending')]);
  expect(
    (originalCommandMetadata(next, 'booking_units', []).familyBookingCreationArchive as { format: string })
      .format
  ).toBe('family.original-command-archive.v7');
});
it('keeps v6 writer bytes unchanged until a booking review domain is stored', () => {
  const old = frozenV6.originalCommandMetadata(undefined, 'booking_units', [entry('unit')]);
  expect(originalCommandMetadata(old, 'transport_route', [])).toEqual(
    frozenV6.originalCommandMetadata(old, 'transport_route', [])
  );
});

it('preserves v10 lifecycle originals across every later legacy-domain merge without downgrading', () => {
  const e = entry('lifecycle', 'pending');
  let meta = originalCommandMetadata(undefined, 'booking_lifecycle', [e]);
  for (const domain of [
    'booking_creation',
    'transport_route',
    'transport_document',
    'transport_conversion',
    'stay_management',
    'booking_units',
    'booking_unit_reviews',
  ] as const) {
    meta = originalCommandMetadata(meta, domain, [entry(domain)]);
    expect((meta.familyBookingCreationArchive as { format: string }).format).toBe(
      'family.original-command-archive.v10'
    );
    expect(originalCommandDomains(meta)?.booking_lifecycle).toEqual([e]);
  }
  expect(originalCommandPending(meta)).toBe(true);
  expect(() => originalCommandMetadata(meta, 'booking_units', [entry('lifecycle')])).toThrow();
});

it('v11 governance keeps v10 domains exact and older readers hold it opaque', () => {
  const old = originalCommandMetadata(undefined, 'booking_lifecycle', [entry('lifecycle')]);
  expect(frozenV10.originalCommandDomains(old)).not.toBeNull();
  const next = originalCommandMetadata(old, 'plan_governance', [entry('governance', 'pending')]);
  expect(frozenV10.originalCommandDomains(next)).toBeNull();
  expect(frozenV10.originalCommandPending(next)).toBe(true);
  expect(originalCommandDomains(next)?.booking_lifecycle).toEqual(
    originalCommandDomains(old)?.booking_lifecycle
  );
  const after = originalCommandMetadata(next, 'transport_route', [entry('route')]);
  expect(originalCommandDomains(after)?.plan_governance).toEqual([entry('governance', 'pending')]);
  expect(originalCommandDomains(after)?.booking_lifecycle).toEqual([entry('lifecycle')]);
});
