import { parseRemovalCopyOriginal } from '@family/backend/lib/costs/removalCopy';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, it } from 'vitest';
import sql from '../../../tests/fixtures/familyGuestCopy322.json';
import {
  parseGuestCopyAck,
  parseGuestCopyContext,
  parseGuestCopyOriginal,
  parseGuestCopyOutcome,
  parseGuestCopyWriteContext,
  prepareGuestCopyOriginal,
} from './guestCopyContract';
const r = sql.records;
it('binds real synthetic RPC captures to the admission migration', () => {
  expect(sql.complete && sql.synthetic_only).toBe(true);
  expect(
    createHash('sha256')
      .update(
        readFileSync(
          resolve(process.cwd(), '../supabase/migrations/20261210013646_family_guest_copy_client_admission.sql')
        )
      )
      .digest('hex')
  ).toBe(sql.admission_migration_sha256);
});
it('preserves exact context, original, acknowledgement and identity mappings without converting retained dialects', () => {
  expect(parseGuestCopyWriteContext(r.write_context)).toEqual(r.write_context);
  const original = parseGuestCopyOriginal(r.original);
  expect(original).toEqual(r.original);
  expect(Object.isFrozen(original.command.context.people.roster)).toBe(true);
  expect(parseGuestCopyAck(r.ack, original.command)).toEqual(r.ack);
  expect(() => parseRemovalCopyOriginal(original)).toThrow();
  expect(
    prepareGuestCopyOriginal({
      source_url: original.source_url,
      operation_id: original.command.operation_id,
      title: ' ' + original.command.title + ' ',
      write_context: r.write_context,
    })
  ).toEqual(original);
});
it('never converts closed execution admission into an executable original', () => {
  const w = structuredClone(r.write_context);
  w.admission.commands = false;
  expect(parseGuestCopyWriteContext(w).admission.commands).toBe(false);
  expect(() =>
    prepareGuestCopyOriginal({
      source_url: r.original.source_url,
      operation_id: r.original.command.operation_id,
      title: 'Copy',
      write_context: w,
    })
  ).toThrow();
  expect(w.admission.commands).toBe(false);
});
it.each(['unknown_outcome', 'committed_outcome', 'successor_outcome'] as const)('preserves exact %s', (key) => {
  expect(parseGuestCopyOutcome(r[key], parseGuestCopyOriginal(r.original))).toEqual(r[key]);
});
it('preserves cancellation without relabeling its wire version', () => {
  expect(parseGuestCopyOutcome(r.cancelled_outcome, parseGuestCopyOriginal(r.cancelled_original))).toEqual(
    r.cancelled_outcome
  );
});
it.each([
  'guest-user',
  'guest-kind',
  'participation',
  'booking-person',
  'duplicate-person',
  'duplicate-roster',
  'ownership',
  'unknown-people',
  'unknown-policy',
  'missing-people',
  'unknown-context',
])('rejects incoherent %s source observation', (field) => {
  const c = structuredClone(r.original.command.context),
    guest = c.people.roster.find((row) => row.identity_kind === 'trip_guest');
  if (!guest) throw Error('Missing real guest row');
  if (field === 'guest-user') guest.user_id = crypto.randomUUID();
  if (field === 'guest-kind') guest.destination_identity = 'shared_canonical_person';
  if (field === 'participation') guest.is_active = !guest.is_active;
  if (field === 'booking-person') c.people.booking_travelers[0].person_id = crypto.randomUUID();
  if (field === 'duplicate-person') c.people.roster.push(structuredClone(c.people.roster[0]));
  if (field === 'duplicate-roster') c.people.roster[1].roster_id = c.people.roster[0].roster_id;
  if (field === 'ownership') c.people.ownership.effective_owner_person_id = crypto.randomUUID();
  if (field === 'unknown-people') Object.assign(c.people, { peer_email: 'peer@fixture.invalid' });
  if (field === 'unknown-policy') Object.assign(c.policy, { permission: 'copy_family_roles' });
  if (field === 'missing-people') Reflect.deleteProperty(c, 'people');
  if (field === 'unknown-context') Object.assign(c, { extra: true });
  expect(() => parseGuestCopyContext(c)).toThrow();
});
it.each([
  'missing-map',
  'duplicate-map',
  'guest-alias-source',
  'child-replaced',
  'wrong-roster',
  'roster-reused',
  'reactivated',
  'booking-link',
  'missing-booking-link',
  'people-digest',
  'copy-format',
  'financial-origin',
  'extra-ack',
])('rejects corrupt %s acknowledgement', (field) => {
  const a = structuredClone(r.ack),
    maps = a.receipt.identities.person_mappings,
    guest = maps.find((row) => row.identity_kind === 'trip_guest'),
    child = maps.find((row) => row.identity_kind === 'family_person');
  if (!guest || !child) throw Error('Missing actual identity mappings');
  if (field === 'missing-map') maps.pop();
  if (field === 'duplicate-map') maps.push(structuredClone(maps[0]));
  if (field === 'guest-alias-source') guest.destination_person_id = child.source_person_id;
  if (field === 'child-replaced') child.destination_person_id = crypto.randomUUID();
  if (field === 'wrong-roster') guest.source_roster_id = crypto.randomUUID();
  if (field === 'roster-reused') guest.destination_roster_id = guest.source_roster_id;
  if (field === 'reactivated') guest.is_active = !guest.is_active;
  if (field === 'booking-link')
    a.receipt.identities.booking_people[0].destination_person_id = child.destination_person_id;
  if (field === 'missing-booking-link') a.receipt.identities.booking_people = [];
  if (field === 'people-digest') a.receipt.identities.source_people_sha256 = '0'.repeat(64);
  if (field === 'copy-format') a.receipt.copy_format = 'family.trip-planning-copy.v2';
  if (field === 'financial-origin') Object.assign(a.receipt.financial, { history_policy: 'copied' });
  if (field === 'extra-ack') Object.assign(a, { private_originals: [] });
  expect(() => parseGuestCopyAck(a, parseGuestCopyOriginal(r.original).command)).toThrow();
});
it.each(['session', 'trip', 'operation', 'unknown-with-ack', 'cancel-with-ack', 'cancel-session', 'format'])(
  'rejects incoherent %s recovery evidence',
  (field) => {
    const outcome = structuredClone(field.startsWith('cancel') ? r.cancelled_outcome : r.committed_outcome),
      original = parseGuestCopyOriginal(field.startsWith('cancel') ? r.cancelled_original : r.original);
    if (field === 'session') outcome.current_scope.person_id = crypto.randomUUID();
    if (field === 'trip') outcome.current_scope.trip_id = crypto.randomUUID();
    if (field === 'operation') outcome.operation_id = crypto.randomUUID();
    if (field === 'unknown-with-ack') outcome.status = 'unknown';
    if (field === 'cancel-with-ack') Object.assign(outcome, { acknowledgement: r.ack });
    if (field === 'cancel-session' && outcome.cancellation)
      outcome.cancellation.original_session_id = crypto.randomUUID();
    if (field === 'format') outcome.format = 'family.trip-planning-copy-outcome.v4';
    expect(() => parseGuestCopyOutcome(outcome, original)).toThrow();
  }
);
it.each(['foreign-source', 'scope', 'empty-title', 'long-title', 'control-title', 'unknown-original', 'legacy-format'])(
  'refuses invalid %s original',
  (field) => {
    const original = structuredClone(r.original);
    if (field === 'foreign-source') original.source_url += '/?token=private';
    if (field === 'scope') original.command.scope.family_id = crypto.randomUUID();
    if (field === 'empty-title') original.command.title = '';
    if (field === 'long-title') original.command.title = 'a'.repeat(201);
    if (field === 'control-title') original.command.title = 'bad\rtitle';
    if (field === 'unknown-original') Object.assign(original, { extra: true });
    if (field === 'legacy-format') original.format = 'family.trip-planning-copy-original.v2';
    expect(() => parseGuestCopyOriginal(original)).toThrow();
  }
);
