import { expect, it } from 'vitest';
import { metadataId as id, metadataGolden } from '../../../tests/helpers/tripMetadataCommand';
import {
  parseTripCoverAckV2,
  parseTripCoverCommandV2,
  parseTripCoverContextV2,
  parseTripCoverOutcomeV2,
  prepareTripCoverCommandV2,
} from './tripCoverCommandContract';
import { metadataValueDigest, parseTripMetadataCommand } from './tripMetadataCommandContract';
const scope = metadataGolden[0].command.scope;
const external = { kind: 'external' as const, fact_id: id(61), fact_sha256: 'b'.repeat(64) };
function command() {
  return parseTripCoverCommandV2({
    format: 'family.trip-cover-command.v2',
    operation_id: id(60),
    scope,
    expected_revision: 4,
    cover_sha256: 'a'.repeat(64),
    desired: external,
  });
}
function ack(status: 'committed' | 'cancelled' = 'committed') {
  const c = command();
  return {
    format: 'family.trip-cover-ack.v2',
    operation_id: c.operation_id,
    trip_id: scope.trip_id,
    status,
    changed: status === 'committed' ? true : null,
    revision_before: 4,
    revision_after: status === 'committed' ? 5 : null,
    file_id: null,
    fact_id: external.fact_id,
    original_session_id: scope.session_id,
    read_current_required: true,
  };
}
async function context() {
  const cover = {
    ...external,
    provider: 'unsplash',
    photo_id: 'Synthetic335',
    url: 'https://images.unsplash.com/photo-1700000000000-a1b2c3d4e5f6?w=1080',
    thumb_url: 'https://images.unsplash.com/photo-1700000000000-a1b2c3d4e5f6?w=200',
    author: { name: 'Synthetic credit', username: 'synthetic' },
  };
  return {
    format: 'family.trip-cover-context.v2',
    scope,
    expected_revision: 4,
    cover,
    cover_sha256: await metadataValueDigest(cover),
    admission: { edit: true, website_controls: false, upload_edge_qualified: false },
  };
}
it('preserves a strict immutable provider original with a closed upload/UI context', async () => {
  const d = await context(),
    before = structuredClone(d),
    p = await parseTripCoverContextV2(d, scope),
    c = await prepareTripCoverCommandV2(d, external, id(60), scope);
  expect(c.desired).toEqual(external);
  expect(c.cover_sha256).toBe(d.cover_sha256);
  expect(d).toEqual(before);
  expect(Object.isFrozen(p.cover)).toBe(true);
  expect(Object.isFrozen(c.scope)).toBe(true);
  expect(() => parseTripMetadataCommand(c)).toThrow();
  expect(() => parseTripCoverCommandV2(metadataGolden[0].command)).toThrow();
});
it('copies reviewed intent and observation before awaiting a hash', async () => {
  const d: any = await context(),
    wanted: any = { ...external },
    pending = prepareTripCoverCommandV2(d, wanted, id(60), scope),
    expected = d.cover_sha256;
  wanted.fact_id = id(99);
  d.cover.author.name = 'Changed after review';
  d.scope = { ...scope, session_id: id(99) };
  const c = await pending;
  expect(c.desired).toEqual(external);
  expect(c.cover_sha256).toBe(expected);
  expect(c.scope).toEqual(scope);
});
it.each([
  'extra-command',
  'extra-desired',
  'wrong-format',
  'upper-id',
  'fraction',
  'unsafe-revision',
  'zero-revision',
  'bad-hash',
  'URL-only',
  'external-url',
  'null-scope',
  'extra-scope',
  'remote-http',
  'signed-remote',
  'huge-remote',
  'mime',
  'size',
])('rejects %s before preparing an original', (kind) => {
  const c: any = structuredClone(command());
  if (kind === 'extra-command') c.extra = true;
  if (kind === 'extra-desired') c.desired.trusted = true;
  if (kind === 'wrong-format') c.format = 'family.trip-cover-command.v3';
  if (kind === 'upper-id') c.operation_id = c.operation_id.toUpperCase();
  if (kind === 'fraction') c.expected_revision = 1.5;
  if (kind === 'unsafe-revision') c.expected_revision = 9007199254740992;
  if (kind === 'zero-revision') c.expected_revision = 0;
  if (kind === 'bad-hash') c.desired.fact_sha256 = 'x';
  if (kind === 'URL-only')
    c.desired = { kind: 'external', url: 'https://images.unsplash.com/photo-1700000000000-a1b2c3d4e5f6' };
  if (kind === 'external-url') c.desired.url = 'https://example.invalid/a';
  if (kind === 'null-scope') c.scope = null;
  if (kind === 'extra-scope') c.scope.can_write = true;
  if (kind === 'remote-http') c.desired = { kind: 'remote', url: 'http://example.invalid/a' };
  if (kind === 'signed-remote')
    c.desired = { kind: 'remote', url: 'https://example.invalid/storage/v1/object/sign/a?token=private' };
  if (kind === 'huge-remote') c.desired = { kind: 'remote', url: 'https://example.invalid/' + 'a'.repeat(4096) };
  if (kind === 'mime') c.desired = { kind: 'upload', sha256: 'a'.repeat(64), mime_type: 'image/svg+xml', byte_size: 1 };
  if (kind === 'size')
    c.desired = { kind: 'upload', sha256: 'a'.repeat(64), mime_type: 'image/png', byte_size: 8388609 };
  expect(() => parseTripCoverCommandV2(c)).toThrow();
});
it.each([
  'credit',
  'hash',
  'photo-url',
  'thumb-url',
  'author-control',
  'username',
  'provider',
  'scope',
  'version',
  'extra-cover',
  'UI-admission',
  'upload-admission',
])('rejects changed %s context', async (kind) => {
  const d: any = await context();
  if (kind === 'credit') d.cover.author.name += ' changed';
  if (kind === 'hash') d.cover_sha256 = '0'.repeat(64);
  if (kind === 'photo-url') d.cover.url = 'https://other.invalid/a';
  if (kind === 'thumb-url') d.cover.thumb_url = 'https://images.unsplash.com@other.invalid/a';
  if (kind === 'author-control') d.cover.author.name = '\u0001';
  if (kind === 'username') d.cover.author.username = '../private';
  if (kind === 'provider') d.cover.provider = 'other';
  if (kind === 'scope') d.scope = { ...scope, person_id: id(99) };
  if (kind === 'version') d.format = 'family.trip-cover-context.v1';
  if (kind === 'extra-cover') d.cover.download_location = 'unreviewed';
  if (kind === 'UI-admission') d.admission.website_controls = true;
  if (kind === 'upload-admission') d.admission.upload_edge_qualified = true;
  await expect(parseTripCoverContextV2(d, scope)).rejects.toThrow();
});
it('refuses preparing a save from read-only context', async () => {
  const d = await context();
  d.admission.edit = false;
  await expect(prepareTripCoverCommandV2(d, external, id(60), scope)).rejects.toThrow();
});
it.each(['committed', 'cancelled'] as const)(
  'binds the original external fact even for %s acknowledgement',
  async (status) => {
    const p = await parseTripCoverAckV2(ack(status), command());
    expect(p.fact_id).toBe(external.fact_id);
    expect(p.read_current_required).toBe(true);
  }
);
it.each([
  'operation_id',
  'trip_id',
  'original_session_id',
  'revision_before',
  'fact_id',
  'file_id',
  'revision_after',
  'read_current_required',
  'format',
  'extra',
])('refuses mismatched %s acknowledgement', async (field) => {
  const p: any = ack();
  if (['operation_id', 'trip_id', 'original_session_id', 'fact_id', 'file_id'].includes(field)) p[field] = id(99);
  if (field === 'revision_before') p[field] = 3;
  if (field === 'revision_after') p[field] = 6;
  if (field === 'read_current_required') p[field] = false;
  if (field === 'format') p[field] = 'family.trip-cover-ack.v1';
  if (field === 'extra') p[field] = true;
  await expect(parseTripCoverAckV2(p, command())).rejects.toThrow();
});
it('checks remote/clear/upload acknowledgement changes from exact observed digests', async () => {
  for (const desired of [
    { kind: 'clear' },
    { kind: 'remote', url: 'https://images.example.invalid/a' },
    { kind: 'upload', sha256: 'c'.repeat(64), mime_type: 'image/png', byte_size: 8 },
  ] as const) {
    const c = parseTripCoverCommandV2({
      ...command(),
      cover_sha256: await metadataValueDigest({ kind: 'none' }),
      desired,
    });
    const p = {
      ...ack(),
      fact_id: null,
      file_id: desired.kind === 'upload' ? id(80) : null,
      changed: desired.kind !== 'clear',
      revision_after: desired.kind === 'clear' ? 4 : 5,
    };
    expect(await parseTripCoverAckV2(p, c)).toEqual(p);
    await expect(
      parseTripCoverAckV2({ ...p, changed: !p.changed, revision_after: p.changed ? 4 : 5 }, c)
    ).rejects.toThrow();
  }
});
it('allows successor outcome discovery without changing the original session', async () => {
  const next = { ...scope, session_id: id(71) },
    o = {
      format: 'family.trip-cover-outcome.v2',
      operation_id: command().operation_id,
      current_scope: next,
      status: 'committed',
      acknowledgement: ack(),
    };
  const p = await parseTripCoverOutcomeV2(o, command(), next);
  expect(p.acknowledgement?.original_session_id).toBe(scope.session_id);
  await expect(parseTripCoverOutcomeV2(o, command(), scope)).rejects.toThrow();
  await expect(parseTripCoverOutcomeV2({ ...o, status: 'unknown' }, command(), next)).rejects.toThrow();
  await expect(
    parseTripCoverOutcomeV2({ ...o, current_scope: { ...next, person_id: id(99) } }, command(), {
      ...next,
      person_id: id(99),
    })
  ).rejects.toThrow();
});
