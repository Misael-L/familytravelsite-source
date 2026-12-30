import { expect, it } from 'vitest';
import { metadataId as id, metadataGolden } from '../../../tests/helpers/tripMetadataCommand';
import {
  metadataValueDigest,
  parseTripMetadataAck,
  parseTripMetadataCommand,
  parseTripMetadataContext,
  parseTripMetadataOutcome,
  parseTripMetadataUploadReceipt,
  prepareTripMetadataCommand,
} from './tripMetadataCommandContract';
const golden = metadataGolden[0],
  command = golden.command;
if (command.format !== 'family.trip-header-command.v1') throw Error('Header fixture required');
const fields = command.fields;
const context = async () => ({
  format: 'family.trip-header-context.v1',
  scope: command.scope,
  expected_revision: 4,
  header: fields,
  header_sha256: await metadataValueDigest(fields),
  admission: { edit: true, website_controls: false },
});
it.each(metadataGolden)('validates genuine SQL original and outcome $sha256', async (g) => {
  expect(await metadataValueDigest(parseTripMetadataCommand(g.command))).toBe(g.sha256);
  expect(await parseTripMetadataAck(g.ack, g.command)).toEqual(g.ack);
  const kind = g.command.format === 'family.trip-header-command.v1' ? 'header' : 'cover';
  const p = {
    format: `family.trip-${kind}-outcome.v1`,
    operation_id: g.command.operation_id,
    current_scope: g.command.scope,
    status: g.ack.status,
    acknowledgement: g.ack,
  };
  expect(await parseTripMetadataOutcome(p, g.command, g.command.scope)).toEqual(p);
});
it('binds the complete review, preserves null/empty notes and freezes the original', async () => {
  const c = await context();
  const draft = { kind: 'header' as const, fields: { ...fields, notes: '' } };
  const promise = prepareTripMetadataCommand(c, draft, id(1), command.scope);
  draft.fields.notes = 'late edit';
  const p = await promise;
  expect(p.format).toBe('family.trip-header-command.v1');
  expect(p).toMatchObject({ fields: { notes: '' }, expected_revision: 4, header_sha256: c.header_sha256 });
  expect(Object.isFrozen(p)).toBe(true);
  const next = await prepareTripMetadataCommand(
    c,
    { kind: 'header', fields: { ...fields, notes: null } },
    id(2),
    command.scope
  );
  expect(next).toMatchObject({ fields: { notes: null } });
});
it.each(['version', 'layer', 'trip_id', 'family_id', 'user_id', 'person_id', 'session_id'])(
  'rejects changed review scope %s',
  async (key) => {
    const c = await context();
    await expect(
      parseTripMetadataContext(c, 'header', {
        ...command.scope,
        [key]: key === 'version' ? 2 : key === 'layer' ? 'draft' : id(50),
      } as never)
    ).rejects.toThrow();
  }
);
it.each(['hash', 'state', 'permission', 'unknown', 'kind'])('rejects changed review %s', async (kind) => {
  const c = await context();
  const raw =
    kind === 'hash'
      ? { ...c, header_sha256: '0'.repeat(64) }
      : kind === 'state'
        ? { ...c, header: { ...fields, notes: 'different' } }
        : kind === 'permission'
          ? { ...c, admission: { ...c.admission, edit: false } }
          : kind === 'unknown'
            ? { ...c, calendar: [] }
            : c;
  await expect(
    prepareTripMetadataCommand(
      raw,
      { kind: kind === 'kind' ? 'cover' : 'header', fields } as never,
      id(1),
      command.scope
    )
  ).rejects.toThrow();
});
it.each([
  { fields: { ...fields, name: '' } },
  { fields: { ...fields, name: ' padding' } },
  { fields: { ...fields, name: 'line\nname' } },
  { fields: { ...fields, name: '😀'.repeat(501) } },
  { fields: { ...fields, notes: 'x'.repeat(100001) } },
  { fields: { ...fields, notes: '\0' } },
  { fields: { ...fields, notes: '\ud800' } },
  { fields: { ...fields, occasion: 'birthday' } },
  { fields: { ...fields, reminder_days: 31 } },
  { fields: { ...fields, reminder_days: 1.5 } },
  { fields: { ...fields, currency_code: 'EUR' } },
  { expected_revision: 0 },
  { expected_revision: 9007199254740992 },
  { scope: { ...command.scope, layer: 'draft' } },
  { operation_id: 'UPPERCASE' },
  { header_sha256: 'A'.repeat(64) },
  { cover_url: 'https://example.invalid/extra' },
])('refuses noncanonical or out-of-domain header fields %#', (change) =>
  expect(() => parseTripMetadataCommand({ ...command, ...change })).toThrow()
);
it.each([
  { kind: 'clear', url: null },
  { kind: 'remote', url: 'http://example.invalid/image' },
  { kind: 'remote', url: 'https://example.invalid/storage/v1/object/sign/private' },
  { kind: 'remote', url: 'https://user:password@example.invalid/image' },
  { kind: 'remote', url: 'https://example.invalid/#fragment' },
  { kind: 'upload', file_id: id(1) },
  { kind: 'upload', sha256: '0'.repeat(64), mime_type: 'image/heic', byte_size: 1 },
  { kind: 'upload', sha256: '0'.repeat(64), mime_type: 'image/png', byte_size: 8388609 },
])('refuses unsafe or incomplete cover intent %#', (desired) =>
  expect(() =>
    parseTripMetadataCommand({
      format: 'family.trip-cover-command.v1',
      operation_id: id(1),
      scope: command.scope,
      expected_revision: 1,
      cover_sha256: '0'.repeat(64),
      desired,
    })
  ).toThrow()
);
it.each(['operation', 'trip', 'session', 'revision', 'changed', 'extra'])(
  'rejects mismatched terminal evidence %s',
  async (kind) => {
    const p = structuredClone(golden.ack);
    const patch =
      kind === 'operation'
        ? { operation_id: id(77) }
        : kind === 'trip'
          ? { trip_id: id(77) }
          : kind === 'session'
            ? { original_session_id: id(77) }
            : kind === 'revision'
              ? { revision_after: 888 }
              : kind === 'changed'
                ? { changed: !p.changed }
                : { hidden: true };
    await expect(parseTripMetadataAck({ ...p, ...patch }, command)).rejects.toThrow();
  }
);
it('permits only the same actor successor to inspect an original', async () => {
  const next = { ...command.scope, session_id: id(80) },
    unknown = {
      format: 'family.trip-header-outcome.v1',
      operation_id: command.operation_id,
      current_scope: next,
      status: 'unknown',
      acknowledgement: null,
    };
  expect((await parseTripMetadataOutcome(unknown, command, next)).status).toBe('unknown');
  await expect(parseTripMetadataOutcome({ ...unknown, acknowledgement: golden.ack }, command, next)).rejects.toThrow();
  await expect(
    parseTripMetadataOutcome({ ...unknown, current_scope: { ...next, person_id: id(81) } }, command, next)
  ).rejects.toThrow();
});

const uploadGolden = metadataGolden.find(
  (g) =>
    g.command.format === 'family.trip-cover-command.v1' &&
    g.command.desired.kind === 'upload' &&
    g.ack.status === 'committed'
)!;
it('validates the complete versioned inspected-Edge response envelope', async () => {
  const g = uploadGolden;
  expect(
    await parseTripMetadataUploadReceipt(
      {
        format: 'family.trip-cover-upload-response.v1',
        status: 'committed',
        acknowledgement: g.ack,
        read_current_required: true,
      },
      g.command
    )
  ).toEqual(g.ack);
});
it.each([
  { status: 'cancelled' },
  { read_current_required: false },
  { acknowledgement: null },
  { extra: true },
  { format: 'wrong-version' },
  { format: undefined },
])('refuses malformed inspected-Edge envelopes %#', async (patch) => {
  const g = uploadGolden;
  await expect(
    parseTripMetadataUploadReceipt(
      {
        format: 'family.trip-cover-upload-response.v1',
        status: 'committed',
        acknowledgement: g.ack,
        read_current_required: true,
        ...patch,
      },
      g.command
    )
  ).rejects.toThrow();
});

it.each(['operation_id', 'trip_id', 'family_id', 'user_id', 'person_id', 'session_id'])(
  'requires canonical lowercase SQL UUID encoding for %s',
  (key) => {
    const changed =
      key === 'operation_id'
        ? { ...command, operation_id: command.operation_id.toUpperCase() }
        : {
            ...command,
            scope: {
              ...command.scope,
              [key]: command.scope[key as keyof typeof command.scope].toString().toUpperCase(),
            },
          };
    expect(() => parseTripMetadataCommand(changed)).toThrow();
  }
);
