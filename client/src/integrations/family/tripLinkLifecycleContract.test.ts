import { createHash, webcrypto } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { afterEach, expect, it, vi } from 'vitest';
import {
  createTripLinkSecret,
  digestTripLinkSecret,
  parseTripLinkAcknowledgement,
  parseTripLinkCommand,
  parseTripLinkContext,
  parseTripLinkOutcome,
} from './tripLinkLifecycleContract';
const id = (n: number) => `ac329000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const scope = {
  version: 1 as const,
  layer: 'published' as const,
  trip_id: id(1),
  family_id: id(2),
  user_id: id(3),
  person_id: id(4),
  session_id: id(5),
};
const permissions = {
  share_map: true,
  share_bookings: false,
  share_packing: false,
  share_budget: false,
  share_collab: false,
  share_travel_only: true,
  share_hide_images: true,
};
const command = () => ({
  format: 'family.trip-link-command.v1' as const,
  operation_id: id(6),
  scope: { ...scope },
  expected_trip_revision: 1,
  expected_link_revision: 0,
  purpose: 'public_read' as const,
  desired: {
    kind: 'issue' as const,
    link_id: id(7),
    token_sha256: 'a'.repeat(64),
    expires_at: '2026-12-20T12:00:00.000Z',
    permissions: { ...permissions },
  },
});
const ack = () => ({
  format: 'family.trip-link-ack.v1',
  operation_id: id(6),
  trip_id: id(1),
  purpose: 'public_read',
  status: 'committed',
  changed: true,
  link_revision: 1,
  original_session_id: id(5),
  read_current_required: true,
});
afterEach(() => vi.unstubAllGlobals());
it('keeps a bounded exact reviewed intent immutable and contains no raw token', () => {
  const c = parseTripLinkCommand(command());
  expect(Object.isFrozen(c.desired)).toBe(true);
  expect(c.desired).not.toHaveProperty('token');
  expect(c.scope).toEqual(scope);
});
it.each([
  'raw-token',
  'unknown-root',
  'permission-extra',
  'permission-string',
  'invitation-permissions',
  'missing-permission',
  'wrong-expiry',
  'invalid-day',
  'unsafe-revision',
  'negative-revision',
  'foreign-layer',
  'unknown-scope',
  'invalid-id',
])('refuses %s', (kind) => {
  const c = command();
  if (kind === 'raw-token') Object.assign(c.desired, { token: 'secret' });
  if (kind === 'unknown-root') Object.assign(c, { trusted: true });
  if (kind === 'permission-extra') Object.assign(c.desired.permissions, { include_private: true });
  if (kind === 'permission-string') Object.assign(c.desired.permissions, { share_budget: 'true' });
  if (kind === 'invitation-permissions') Object.assign(c, { purpose: 'trip_invite' });
  if (kind === 'missing-permission') Reflect.deleteProperty(c.desired.permissions, 'share_map');
  if (kind === 'wrong-expiry') c.desired.expires_at = '2026-12-20T12:00:00Z';
  if (kind === 'invalid-day') c.desired.expires_at = '2026-02-30T12:00:00.000Z';
  if (kind === 'unsafe-revision') c.expected_link_revision = Number.MAX_SAFE_INTEGER + 1;
  if (kind === 'negative-revision') c.expected_link_revision = -1;
  if (kind === 'foreign-layer') Object.assign(c.scope, { layer: 'personal' });
  if (kind === 'unknown-scope') Object.assign(c.scope, { token: 'secret' });
  if (kind === 'invalid-id') c.operation_id = '42';
  expect(() => parseTripLinkCommand(c)).toThrow();
});
it('accepts an invitation only with no public permissions', () => {
  const c = { ...command(), purpose: 'trip_invite', desired: { ...command().desired, permissions: null } };
  expect(parseTripLinkCommand(c).purpose).toBe('trip_invite');
});
it.each(['operation_id', 'trip_id', 'purpose', 'original_session_id', 'changed', 'link_revision', 'raw-token'])(
  'refuses mismatched %s acknowledgement',
  (field) => {
    const a = ack();
    Object.assign(a, {
      [field]:
        field === 'changed' ? false : field === 'link_revision' ? 2 : field === 'purpose' ? 'trip_invite' : id(99),
    });
    expect(() => parseTripLinkAcknowledgement(a, command())).toThrow();
  }
);
it('validates cancellation and refuses partial outcomes', () => {
  const a = { ...ack(), status: 'cancelled', changed: null, link_revision: null };
  expect(parseTripLinkAcknowledgement(a, command()).status).toBe('cancelled');
  expect(() => parseTripLinkAcknowledgement({ ...a, changed: false }, command())).toThrow();
  const p = {
    format: 'family.trip-link-outcome.v1',
    operation_id: id(6),
    current_scope: scope,
    status: 'unknown',
    acknowledgement: null,
  };
  expect(parseTripLinkOutcome(p, command(), scope).status).toBe('unknown');
  expect(() => parseTripLinkOutcome({ ...p, acknowledgement: ack() }, command(), scope)).toThrow();
});
it('successor recovery accepts historical original scope but binds the current session exactly', () => {
  const successor = { ...scope, session_id: id(90) };
  const p = {
    format: 'family.trip-link-outcome.v1',
    operation_id: id(6),
    current_scope: successor,
    status: 'committed',
    acknowledgement: ack(),
  };
  expect(parseTripLinkOutcome(p, command(), successor).status).toBe('committed');
  expect(() => parseTripLinkOutcome(p, command(), scope)).toThrow();
  expect(() =>
    parseTripLinkOutcome({ ...p, current_scope: { ...successor, person_id: id(91) } }, command(), successor)
  ).toThrow();
});
it('private context binds purpose/session and never accepts an echoed secret', () => {
  const p = {
    format: 'family.trip-link-context.v1',
    scope,
    purpose: 'public_read',
    expected_trip_revision: 1,
    state: { revision: 0, current: null },
    admission: { issue: true, revoke: true, website_controls: false },
  };
  expect(parseTripLinkContext(p, { scope, purpose: 'public_read' }).state.current).toBeNull();
  expect(() => parseTripLinkContext({ ...p, purpose: 'trip_invite' }, { scope, purpose: 'public_read' })).toThrow();
  expect(() => parseTripLinkContext({ ...p, token: 'secret' }, { scope, purpose: 'public_read' })).toThrow();
});
it.each(['public_read', 'trip_invite'] as const)(
  'generates a canonical 256-bit %s secret and exact SHA-256',
  async (kind) => {
    vi.stubGlobal('crypto', webcrypto);
    const secret = await createTripLinkSecret(kind);
    expect(secret.token).toMatch(kind === 'public_read' ? /^pr1_[A-Za-z0-9_-]{43}$/ : /^ti1_[A-Za-z0-9_-]{43}$/);
    expect(Buffer.from(secret.token.slice(4), 'base64url')).toHaveLength(32);
    expect(secret.token_sha256).toBe(createHash('sha256').update(secret.token).digest('hex'));
    expect(await digestTripLinkSecret(kind, secret.token)).toBe(secret.token_sha256);
    await expect(
      digestTripLinkSecret(kind === 'public_read' ? 'trip_invite' : 'public_read', secret.token)
    ).rejects.toThrow();
    await expect(digestTripLinkSecret(kind, secret.token + '=')).rejects.toThrow();
  }
);
const liveFile = process.env.FAMILY_TRIP_LINK329_FIXTURES;
it.skipIf(!liveFile)('parses genuine local Auth/REST contexts, originals and recovery packets', () => {
  if (!liveFile) throw new Error('Local fixture path required');
  expect(liveFile.startsWith('/private/tmp/family-trip-links329-')).toBe(true);
  const input = JSON.parse(readFileSync(liveFile, 'utf8'));
  for (const row of input.cases) {
    const c = parseTripLinkCommand(row.command);
    if (row.context) parseTripLinkContext(row.context, { scope: c.scope, purpose: c.purpose });
    if (row.ack) parseTripLinkAcknowledgement(row.ack, c);
    if (row.outcome) parseTripLinkOutcome(row.outcome, c, row.outcome.current_scope);
  }
  writeFileSync(input.proof, JSON.stringify({ complete: true, genuine_cases: input.cases.length }) + '\n');
});
