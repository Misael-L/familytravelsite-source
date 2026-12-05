import { beforeEach, expect, it, vi } from 'vitest';
import wire from '../../../tests/helpers/fixtures/fileLocationCommandWire.json';
import { matchesNativeFile } from './fileCommandOriginal';
import {
  bindFileReceipt,
  fileChanges,
  fileCommand,
  fileCommandContext,
  fileCommandOutcome,
  fileListView,
  prepareFileCommand,
} from './fileCommandV2Contract';
import { executeFileCommand, readFileCommandContext, readFileCommandOutcome } from './fileCommandV2Rpc';
import { projectFile } from './fileCommandView';
import { FamilyIdentityRegistry } from './identity';

const { rpc } = vi.hoisted(() => ({ rpc: vi.fn() }));
vi.mock('./legacy/data/supabase/client', () => ({ getSupabaseBrowserClient: () => ({ rpc }) }));
const id = (v: number) => `00000000-0000-4000-8000-${String(v).padStart(12, '0')}`;
function context() {
  return {
    format: 'family.trip-file-context.v2',
    scope: {
      version: 1,
      layer: 'published',
      trip_id: id(1),
      family_id: id(2),
      user_id: id(3),
      person_id: id(4),
      session_id: id(5),
    },
    file_id: id(6),
    observation: { trip_revision: 8, file_sha256: 'a'.repeat(64) },
    state: {
      id: id(6),
      trip_id: id(1),
      storage_path: `${id(2)}/${id(1)}/${id(6)}_ticket.pdf`,
      original_name: 'ticket.pdf',
      mime_type: 'application/pdf',
      size_bytes: 32,
      uploaded_by: id(4),
      starred: false,
      description: 'Keep',
      deleted_at: null,
      links: [],
    },
    admission: { metadata: true },
    native_controls: false,
  };
}
function original() {
  return prepareFileCommand(context(), { metadata: { starred: true }, links: [] }, id(8));
}
function receipt() {
  return {
    format: 'family.trip-file-receipt.v2',
    state: 'published',
    operation_id: id(8),
    file_id: id(6),
    trip_id: id(1),
    changed: true,
    trip_revision_before: 8,
    trip_revision_after: 9,
    file_sha256_after: 'b'.repeat(64),
    read_current_required: true,
  };
}
beforeEach(() => rpc.mockReset());
it('keeps omission distinct from explicit description clearing and a false star', () => {
  const p = prepareFileCommand(context(), { metadata: { description: null, starred: false }, links: [] }, id(8));
  expect(p.changes.metadata).toEqual({ description: null, starred: false });
  expect(original().changes.metadata).not.toHaveProperty('description');
});
it.each([
  { metadata: { starred: null }, links: [] },
  { metadata: { description: 4 }, links: [] },
  { metadata: { description: undefined }, links: [] },
  { metadata: { starred: undefined }, links: [] },
  { metadata: { original_name: 'new.pdf' }, links: [] },
  { metadata: {}, links: [] },
  { metadata: { description: '🧳'.repeat(5001) }, links: [] },
])('refuses malformed or dropped metadata before HTTP %#', async (changes) => {
  expect(fileChanges.safeParse(changes).success).toBe(false);
  await expect(executeFileCommand({ ...original(), changes } as never)).rejects.toThrow();
  expect(rpc).not.toHaveBeenCalled();
});
it.each(['assignment', 'expense', 'budget_item', 'trip', 'unknown'])(
  'keeps the unqualified %s attachment out of the protocol',
  (kind) => {
    expect(fileChanges.safeParse({ metadata: {}, links: [{ kind, target_id: id(7), present: true }] }).success).toBe(
      false
    );
  }
);
it.each(['NUL\u0000note', '\ud800', '\udc00'])(
  'refuses database-invalid text before retention or HTTP %#',
  async (description) => {
    const p = { ...original(), changes: { metadata: { description }, links: [] } };
    expect(fileCommand.safeParse(p).success).toBe(false);
    await expect(executeFileCommand(p)).rejects.toThrow();
    expect(rpc).not.toHaveBeenCalled();
  }
);
it('requires explicit unique desired link states and does not toggle a server value', () => {
  const link = { kind: 'reservation' as const, target_id: id(7), present: false };
  expect(fileChanges.parse({ metadata: {}, links: [link] }).links[0].present).toBe(false);
  expect(fileChanges.safeParse({ metadata: {}, links: [link, { ...link, present: true }] }).success).toBe(false);
  expect(fileChanges.safeParse({ metadata: {}, links: [{ ...link, present: undefined }] }).success).toBe(false);
  expect(
    fileChanges.safeParse({
      metadata: {},
      links: Array.from({ length: 33 }, (_, n) => ({ ...link, target_id: id(100 + n) })),
    }).success
  ).toBe(false);
});
it('does not mutate the original observation or changes when making a packet', () => {
  const c = context(),
    changes = { metadata: { description: 'Original' }, links: [] },
    p = prepareFileCommand(c, changes, id(8));
  c.state.description = 'Later';
  changes.metadata.description = 'Changed';
  c.observation.trip_revision = 10;
  expect(p.changes.metadata.description).toBe('Original');
  expect(p.observation.trip_revision).toBe(8);
});
it('requires current Direct admission and matching active file/source identities', () => {
  expect(() =>
    prepareFileCommand({ ...context(), admission: { metadata: false } }, { metadata: { starred: true }, links: [] })
  ).toThrow();
  for (const patch of [
    { file_id: id(9) },
    { native_controls: true },
    { state: { ...context().state, trip_id: id(9) } },
    { state: { ...context().state, deleted_at: '2026-12-04' } },
    { state: { ...context().state, storage_path: 'wrong/source.pdf' } },
  ])
    expect(fileCommandContext.safeParse({ ...context(), ...patch }).success).toBe(false);
});
it('requires canonical identities, exact root keys and a distinct operation identity', () => {
  const p = original();
  expect(fileCommand.safeParse({ ...p, extra: true }).success).toBe(false);
  expect(fileCommand.safeParse({ ...p, operation_id: p.file_id }).success).toBe(false);
  expect(
    fileCommand.safeParse({
      ...p,
      scope: { ...p.scope, trip_id: p.scope.trip_id.toUpperCase().replace('4000', 'AAAA') },
    }).success
  ).toBe(false);
  expect(
    fileCommand.safeParse({ ...p, observation: { ...p.observation, trip_revision: Number.MAX_SAFE_INTEGER + 1 } })
      .success
  ).toBe(false);
});
it.each(['operation_id', 'file_id', 'trip_id'])('binds the receipt %s to the exact original', (key) => {
  expect(() => bindFileReceipt({ ...receipt(), [key]: id(99) }, original())).toThrow();
});
it('requires explicit current-read acknowledgement and consistent terminal outcomes', () => {
  expect(() => bindFileReceipt({ ...receipt(), read_current_required: false }, original())).toThrow();
  expect(() => bindFileReceipt({ ...receipt(), trip_revision_before: 7 }, original())).toThrow();
  expect(() => bindFileReceipt({ ...receipt(), trip_revision_after: 6 }, original())).toThrow();
  expect(fileCommandOutcome.safeParse({ status: 'committed', acknowledgement: null }).success).toBe(false);
  expect(fileCommandOutcome.safeParse({ status: 'unknown', acknowledgement: receipt() }).success).toBe(false);
  expect(fileCommandOutcome.safeParse({ status: 'cancelled', acknowledgement: receipt() }).success).toBe(false);
});
it('sends the exact packet and accepts only its bound acknowledgement', async () => {
  const p = original();
  rpc.mockResolvedValue({ data: receipt(), error: null });
  expect(await executeFileCommand(p)).toEqual(receipt());
  expect(rpc).toHaveBeenCalledWith('execute_family_trip_file_command_v2', { p_command: p });
  expect(p).toEqual(original());
  rpc.mockResolvedValue({ data: { ...receipt(), file_id: id(12) }, error: null });
  await expect(executeFileCommand(p)).rejects.toThrow();
});
it('never refreshes the observation or retransmits a command during outcome/cancellation', async () => {
  const p = original();
  rpc.mockResolvedValue({ data: { status: 'cancelled', acknowledgement: null }, error: null });
  expect(await readFileCommandOutcome(p, true)).toEqual({ status: 'cancelled', acknowledgement: null });
  expect(rpc).toHaveBeenCalledTimes(1);
  expect(rpc).toHaveBeenCalledWith('get_family_trip_file_command_outcome_v2', { p_command: p, p_cancel: true });
});
it('checks context and outcome identities and propagates service failures', async () => {
  rpc.mockResolvedValue({ data: context(), error: null });
  expect(await readFileCommandContext(id(1), id(6))).toEqual(context());
  await expect(readFileCommandContext(id(11), id(6))).rejects.toThrow();
  rpc.mockResolvedValue({
    data: { status: 'committed', acknowledgement: { ...receipt(), operation_id: id(18) } },
    error: null,
  });
  await expect(readFileCommandOutcome(original())).rejects.toThrow();
  const error = new Error('Private session required');
  rpc.mockResolvedValue({ data: null, error });
  await expect(executeFileCommand(original())).rejects.toBe(error);
});

it('accepts actual isolated SQL contexts, original commands and terminal receipts', () => {
  expect(fileCommandContext.parse(wire.context).native_controls).toBe(false);
  expect(fileCommandContext.parse(wire.linked_context).state.links).toHaveLength(3);
  const p = fileCommand.parse(wire.command);
  expect(bindFileReceipt(wire.receipt, p)).toEqual(wire.receipt);
  expect(fileCommandOutcome.parse(wire.committed_outcome).status).toBe('committed');
  expect(fileCommandOutcome.parse(wire.unknown_outcome).status).toBe('unknown');
  expect(fileCommand.parse(wire.cancelled_command)).toEqual(wire.cancelled_command);
  expect(fileCommandOutcome.parse(wire.cancelled_outcome).status).toBe('cancelled');
});

it('bounds the escaped JSON original before HTTP as well as the UTF8 description', async () => {
  const p = { ...original(), changes: { metadata: { description: '\u0001'.repeat(12000) }, links: [] } };
  expect(fileCommand.safeParse(p).success).toBe(false);
  await expect(executeFileCommand(p)).rejects.toThrow();
  expect(rpc).not.toHaveBeenCalled();
});

it('accepts actual v2 saved locations and keeps global-place references distinct', () => {
  const c = fileCommandContext.parse(wire.location_context);
  expect(c.state.links.some((l) => l.kind === 'location')).toBe(true);
  expect(fileCommand.parse(wire.location_command).format).toBe('family.trip-file-command.v2');
  const v = fileListView.parse(wire.files_view),
    links = v.files[0].context.state.links;
  expect(links.filter((l) => ['place', 'location'].includes(l.kind))).toHaveLength(2);
  expect(v.files[0].legacy_places).toHaveLength(1);
});
it.each(['duplicate', 'revision', 'session', 'unknown'] as const)(
  'refuses an incoherent full Files view: %s',
  (kind) => {
    const v = structuredClone(wire.files_view);
    if (kind === 'duplicate') v.files.push(v.files[0]);
    if (kind === 'revision') v.trip_revision++;
    if (kind === 'session') v.files[0].context.scope.session_id = id(99);
    expect(fileListView.safeParse(kind === 'unknown' ? { ...v, extra: true } : v).success).toBe(false);
  }
);

it('binds rendered day attachments to their observed identities before another edit', () => {
  const c = fileCommandContext.parse(context());
  c.state.links.push({ id: id(10), kind: 'day', target_id: id(11) });
  const ids = new FamilyIdentityRegistry(id(2));
  const file = projectFile({ context: c, created_at: '2026-12-04', legacy_places: [] }, ids);
  expect(file.family_linked_day_ids).toEqual([ids.register('day', id(11))]);
  expect(matchesNativeFile(c, file, ids)).toBe(true);
  expect(matchesNativeFile(c, { ...file, family_linked_day_ids: [] }, ids)).toBe(false);
  expect(matchesNativeFile(c, { ...file, family_linked_day_ids: [ids.register('day', id(12))] }, ids)).toBe(false);
});
