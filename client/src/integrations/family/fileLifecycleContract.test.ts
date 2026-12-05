import { beforeEach, expect, it, vi } from 'vitest';
import wire from '../../../tests/helpers/fixtures/fileLifecycleWire.json';
import {
  bindFileLifecycleReceipt,
  fileLifecycleCommand,
  fileLifecycleContext,
  fileLifecycleOutcome,
  fileLifecycleReceipt,
  fileLifecycleView,
  prepareFileLifecycle,
} from './fileLifecycleContract';
import {
  executeFileLifecycle,
  readFileLifecycle,
  readFileLifecycleOutcome,
  readFileLifecycleView,
} from './fileLifecycleRpc';
const { rpc } = vi.hoisted(() => ({ rpc: vi.fn() }));
vi.mock('./legacy/data/supabase/client', () => ({ getSupabaseBrowserClient: () => ({ rpc }) }));
const id = (n: number) => `10000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
beforeEach(() => rpc.mockReset());
it.each([
  'active_context',
  'trashed_context',
  'queued_context',
  'deleting_context',
  'day_held_context',
  'retry_context',
  'failed_context',
  'metadata_trashed_context',
  'purged_context',
  'uncertain_delete_context',
] as const)('accepts recorded SQL lifecycle state: %s', (key) => {
  expect(fileLifecycleContext.parse(wire[key])).toEqual(wire[key]);
});
it('keeps active and Trash full views explicit and binds every file to the same observation', () => {
  expect(fileLifecycleView.parse(wire.active_view).trash).toBe(false);
  expect(fileLifecycleView.parse(wire.trash_view).trash).toBe(true);
  const v = structuredClone(wire.trash_view);
  v.files[0].observation.trip_revision++;
  expect(fileLifecycleView.safeParse(v).success).toBe(false);
});
it('captures the rendered observation without rebasing it or changing the input', () => {
  const before = structuredClone(wire.active_context),
    p = prepareFileLifecycle(before, 'trash', id(1));
  expect(p.scope).toEqual(before.scope);
  expect(p.observation).toEqual(before.observation);
  expect(p.operation_id).toBe(id(1));
  expect(before).toEqual(wire.active_context);
});
it.each(['purged_context', 'day_held_context', 'failed_context'] as const)(
  'does not prepare purge when the observed %s does not admit it',
  (key) => {
    expect(() => prepareFileLifecycle(wire[key], 'purge')).toThrow();
  }
);
it('separates purge request acknowledgement from verified later byte deletion', () => {
  expect(fileLifecycleReceipt.parse(wire.purge_receipt).bytes_deleted).toBe(false);
  expect(fileLifecycleContext.parse(wire.purged_context).state.phase).toBe('purged');
  expect(fileLifecycleReceipt.safeParse({ ...wire.purge_receipt, bytes_deleted: true }).success).toBe(false);
  expect(fileLifecycleReceipt.safeParse({ ...wire.purge_receipt, phase_after: 'purged' }).success).toBe(false);
});
it.each(['bytes', 'file', 'proof', 'armed', 'reason', 'permission'] as const)(
  'refuses an inconsistent purged assertion: %s',
  (kind) => {
    const c = structuredClone(fileLifecycleContext.parse(wire.purged_context));
    if (kind === 'bytes') c.state.object_registered = true;
    if (kind === 'file') c.state.file = wire.active_context.state.file;
    if (kind === 'proof') c.state.cleanup = null;
    if (kind === 'armed') c.state.cleanup.delete_armed = false;
    if (kind === 'reason') c.state.cleanup.completion_reason = null;
    if (kind === 'permission') c.admission.restore = true;
    expect(fileLifecycleContext.safeParse(c).success).toBe(false);
  }
);
it('refuses queued/failed/deleting states that conceal an active file or missing lease facts', () => {
  const v = structuredClone(wire.deleting_context);
  v.state.cleanup.delete_armed = false;
  expect(fileLifecycleContext.safeParse(v).success).toBe(false);
  expect(
    fileLifecycleContext.safeParse({
      ...wire.active_context,
      state: { ...wire.active_context.state, phase: 'trashed' },
    }).success
  ).toBe(false);
  expect(
    fileLifecycleContext.safeParse({ ...wire.queued_context, state: { ...wire.queued_context.state, cleanup: null } })
      .success
  ).toBe(false);
});
it.each(['file_id', 'trip_id', 'operation_id', 'action', 'trip_revision_before'] as const)(
  'binds receipt %s to the exact original',
  (key) => {
    expect(() =>
      bindFileLifecycleReceipt(
        {
          ...wire.trash_receipt,
          [key]:
            key === 'action'
              ? 'restore'
              : key === 'trip_revision_before'
                ? wire.trash_receipt.trip_revision_before + 1
                : id(99),
        },
        wire.trash_command as never
      )
    ).toThrow();
  }
);
it.each(['extra', 'unknown-action', 'missing-observation', 'draft', 'operation-reuse', 'unsafe-revision'] as const)(
  'rejects malformed original before HTTP: %s',
  async (kind) => {
    const p = structuredClone(wire.trash_command) as Record<string, unknown>;
    if (kind === 'extra') p.hidden_overwrite = true;
    if (kind === 'unknown-action') p.action = 'delete';
    if (kind === 'missing-observation') delete p.observation;
    if (kind === 'draft') p.scope = { ...wire.trash_command.scope, layer: 'myDraft' };
    if (kind === 'operation-reuse') p.operation_id = p.file_id;
    if (kind === 'unsafe-revision')
      p.observation = { ...wire.trash_command.observation, trip_revision: Number.MAX_SAFE_INTEGER + 1 };
    expect(fileLifecycleCommand.safeParse(p).success).toBe(false);
    await expect(executeFileLifecycle(p as never)).rejects.toThrow();
    expect(rpc).not.toHaveBeenCalled();
  }
);
it('preserves metadata/attachment history in a later Trashed current context', () => {
  const c = fileLifecycleContext.parse(wire.metadata_trashed_context);
  expect(c.state.file?.description).toBe('Keep this committed original');
  expect(c.state.phase).toBe('trashed');
  expect(c.state.file?.id).toBe(c.file_id);
});
it('sends one exact desired action and rejects a receipt for another action', async () => {
  rpc.mockResolvedValueOnce({ data: wire.trash_receipt, error: null });
  expect(await executeFileLifecycle(wire.trash_command as never)).toEqual(wire.trash_receipt);
  expect(rpc).toHaveBeenCalledExactlyOnceWith('execute_family_trip_file_lifecycle_v1', {
    p_command: wire.trash_command,
  });
  rpc.mockResolvedValueOnce({ data: { ...wire.trash_receipt, action: 'restore' }, error: null });
  await expect(executeFileLifecycle(wire.trash_command as never)).rejects.toThrow();
});
it('outcome and cancellation never send a replacement execute', async () => {
  rpc.mockResolvedValue({ data: wire.cancelled_outcome, error: null });
  expect(await readFileLifecycleOutcome(wire.cancelled_command as never, true)).toEqual(wire.cancelled_outcome);
  expect(rpc).toHaveBeenCalledExactlyOnceWith('get_family_trip_file_lifecycle_outcome_v1', {
    p_command: wire.cancelled_command,
    p_cancel: true,
  });
  expect(fileLifecycleOutcome.safeParse({ status: 'cancelled', acknowledgement: wire.trash_receipt }).success).toBe(
    false
  );
});
it('rejects an unexpected file or Trip context and propagates permission failure', async () => {
  rpc.mockResolvedValue({ data: wire.active_context, error: null });
  await expect(readFileLifecycle(id(1), wire.active_context.file_id)).rejects.toThrow();
  rpc.mockResolvedValue({ data: null, error: { code: '42501' } });
  await expect(readFileLifecycle(wire.active_context.scope.trip_id, wire.active_context.file_id)).rejects.toEqual({
    code: '42501',
  });
});
it('read-only terminal context exposes no replacement file or download path', async () => {
  rpc.mockResolvedValue({ data: wire.purged_context, error: null });
  const c = await readFileLifecycle(wire.purged_context.scope.trip_id, wire.purged_context.file_id);
  expect(c.state.file).toBeNull();
  expect(c.state).not.toHaveProperty('storage_path');
});
it('refuses a different Trash view, duplicate file, scope or unknown field', async () => {
  const c = wire.trash_view;
  rpc.mockResolvedValue({ data: c, error: null });
  await expect(readFileLifecycleView(c.scope.trip_id, false)).rejects.toThrow();
  for (const v of [
    { ...c, files: [...c.files, ...c.files] },
    { ...c, extra: true },
    { ...c, files: [{ ...c.files[0], scope: { ...c.scope, user_id: id(2) } }] },
  ])
    expect(fileLifecycleView.safeParse(v).success).toBe(false);
});

it('an unknown deletion response never becomes permission to restore merely because the armed flag cleared', () => {
  const c = fileLifecycleContext.parse(wire.uncertain_delete_context);
  expect(c.state.purge_started).toBe(true);
  expect(c.state.object_registered).toBe(true);
  expect(c.state.cleanup?.delete_armed).toBe(false);
  expect(c.admission.restore).toBe(false);
  expect(() => prepareFileLifecycle(c, 'restore')).toThrow();
  expect(fileLifecycleContext.safeParse({ ...c, admission: { ...c.admission, restore: true } }).success).toBe(false);
});
