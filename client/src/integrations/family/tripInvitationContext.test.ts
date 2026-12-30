import { readFileSync, writeFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { parseTripInvitationContext, tripInvitationPreviewRequest } from './tripInvitationContext';
import { createTripLinkSecret } from './tripLinkLifecycleContract';
import { metadataValueDigest } from './tripMetadataCommandContract';

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const actor = { family_id: id(1), user_id: id(2), person_id: id(3), session_id: id(4) };
const expected = { identity: actor, token_sha256: 'a'.repeat(64) };
async function context(attending = false) {
  const subject = { person_id: actor.person_id, roster_id: attending ? id(7) : null, is_active: attending };
  return {
    format: 'family.trip-invitation-context.v1',
    scope: { version: 1, layer: 'published', trip_id: id(5), ...actor },
    trip: { trip_id: id(5), name: 'Family proposal' },
    expected_revision: 2,
    link: { link_id: id(6), revision: 1, token_sha256: expected.token_sha256, expires_at: '2026-12-25T00:00:00.000Z' },
    subject,
    subject_sha256: await metadataValueDigest(subject),
    admission: { eligible: true, already_attending: attending, acceptance_enabled: false, website_controls: false },
  };
}

it.each([false, true])(
  'validates and freezes a preview, attending=%s, without enabling acceptance',
  async (attending) => {
    const raw = await context(attending);
    const value = await parseTripInvitationContext(raw, expected);
    expect(value.subject.roster_id).toBe(attending ? id(7) : null);
    expect(value.admission.acceptance_enabled).toBe(false);
    expect(Object.isFrozen(value)).toBe(true);
    expect(Object.isFrozen(value.scope)).toBe(true);
    raw.trip.name = 'changed after parsing';
    expect(value.trip.name).toBe('Family proposal');
  }
);
it.each(['family_id', 'user_id', 'person_id', 'session_id'] as const)('refuses a changed current %s', async (field) => {
  await expect(
    parseTripInvitationContext(await context(), { ...expected, identity: { ...actor, [field]: id(99) } })
  ).rejects.toThrow();
});
it.each([
  'root-extra',
  'scope-extra',
  'scope-layer',
  'scope-version',
  'trip-extra',
  'trip-mismatch',
  'private-notes',
  'person-mismatch',
  'invalid-uuid',
  'roster-inactive',
  'roster-missing',
  'attendance-mismatch',
  'subject-hash',
  'token-hash',
  'raw-token',
  'link-extra',
  'unsafe-revision',
  'zero-revision',
  'string-revision',
  'link-zero',
  'invalid-expiry',
  'invalid-calendar',
  'acceptance-enabled',
  'controls-enabled',
  'ineligible',
  'title-too-large',
])('refuses corrupt or overbroad %s context', async (kind) => {
  const c = await context();
  if (kind === 'root-extra') Object.assign(c, { allow: true });
  if (kind === 'scope-extra') Object.assign(c.scope, { role: 'patriarch' });
  if (kind === 'scope-layer') c.scope.layer = 'personal';
  if (kind === 'scope-version') c.scope.version = 2;
  if (kind === 'trip-extra') Object.assign(c.trip, { family_id: id(99) });
  if (kind === 'trip-mismatch') c.trip.trip_id = id(99);
  if (kind === 'private-notes') Object.assign(c.trip, { notes: 'private' });
  if (kind === 'person-mismatch') c.subject.person_id = id(99);
  if (kind === 'invalid-uuid') c.link.link_id = 'invalid';
  if (kind === 'roster-inactive') Object.assign(c.subject, { roster_id: id(7), is_active: false });
  if (kind === 'roster-missing') c.subject.is_active = true;
  if (kind === 'attendance-mismatch') c.admission.already_attending = true;
  if (kind === 'subject-hash') c.subject_sha256 = 'b'.repeat(64);
  if (kind === 'token-hash') c.link.token_sha256 = 'b'.repeat(64);
  if (kind === 'raw-token') Object.assign(c.link, { token: 'ti1_private' });
  if (kind === 'link-extra') Object.assign(c.link, { permissions: { edit: true } });
  if (kind === 'unsafe-revision') c.expected_revision = Number.MAX_SAFE_INTEGER + 1;
  if (kind === 'zero-revision') c.expected_revision = 0;
  if (kind === 'string-revision') Object.assign(c, { expected_revision: '2' });
  if (kind === 'link-zero') c.link.revision = 0;
  if (kind === 'invalid-expiry') c.link.expires_at = '2026-12-25';
  if (kind === 'invalid-calendar') c.link.expires_at = '2026-02-30T00:00:00.000Z';
  if (kind === 'acceptance-enabled') c.admission.acceptance_enabled = true;
  if (kind === 'controls-enabled') c.admission.website_controls = true;
  if (kind === 'ineligible') c.admission.eligible = false;
  if (kind === 'title-too-large') c.trip.name = '界'.repeat(667);
  await expect(parseTripInvitationContext(c, expected)).rejects.toThrow();
});
it('refuses another invitation hash even when the server context is otherwise valid', async () => {
  await expect(
    parseTripInvitationContext(await context(), { ...expected, token_sha256: 'b'.repeat(64) })
  ).rejects.toThrow();
});
it('hashes only canonical invitation bearers and retains no bearer in the request', async () => {
  const invite = await createTripLinkSecret('trip_invite');
  const request = await tripInvitationPreviewRequest(invite.token);
  expect(request).toEqual({ p_token_sha256: invite.token_sha256 });
  expect(JSON.stringify(request)).not.toContain(invite.token);
  const publicLink = await createTripLinkSecret('public_read');
  await expect(tripInvitationPreviewRequest(publicLink.token)).rejects.toThrow();
  for (const invalid of [invite.token + '=', invite.token.slice(0, -1) + 'B', 'ti1_short', ' ti1_secret']) {
    await expect(tripInvitationPreviewRequest(invalid)).rejects.toThrow();
  }
});
const fixturePath = process.env.FAMILY_TRIP_INVITATION342_CONTEXTS;
it.skipIf(!fixturePath)('validates genuine Auth/PostgREST invitation previews', async () => {
  const fixture = JSON.parse(readFileSync(fixturePath!, 'utf8')) as {
    cases: { context: unknown; expected: Parameters<typeof parseTripInvitationContext>[1] }[];
    proof: string;
  };
  expect(fixture.cases.length).toBeGreaterThanOrEqual(4);
  for (const c of fixture.cases) await parseTripInvitationContext(c.context, c.expected);
  writeFileSync(fixture.proof, JSON.stringify({ complete: true, cases: fixture.cases.length }));
});
