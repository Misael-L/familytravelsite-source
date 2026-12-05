import { describe, expect, it } from 'vitest';
import wire from '../../../tests/helpers/fixtures/fileWorkspaceWire.json';
import {
  bindFileSelectionReceipt,
  fileSelectionCommand,
  fileSelectionCurrent,
  fileSelectionReceipt,
  prepareFileSelection,
} from './fileSelectionContract';
import { fileRecovery, fileWorkspace } from './fileWorkspaceContract';
const clone = <T>(v: T): T => structuredClone(v);
describe('actual SQL complete Files workspace and selection wire', () => {
  it('accepts complete active, Trash and partial-result workspaces', () => {
    for (const w of [wire.active, wire.trashed, wire.partialWorkspace]) expect(fileWorkspace.parse(w)).toBeDefined();
  });
  it('accepts active, Trashed and purged metadata recovery', () => {
    for (const w of [wire.recoveryActive, wire.recoveryTrashed, wire.recoveryPurged])
      expect(fileRecovery.parse(w)).toBeDefined();
    expect(fileRecovery.parse(wire.recoveryPurged).metadata).toBeNull();
  });
  it('binds every real partial result and keeps byte deletion false', () => {
    const p = fileSelectionCommand.parse(wire.partialSelection),
      r = bindFileSelectionReceipt(wire.partialReceipt, p);
    expect(r.results.map((f) => f.status)).toEqual(['committed', 'refused']);
    expect(r.bytes_deleted).toBe(false);
  });
  it('accepts current selected identities and matching workspace', () =>
    expect(fileSelectionCurrent.parse(wire.currentSelection)).toBeDefined());
  it('keeps non-admitted items in the original selection', () => {
    const w = fileWorkspace.parse(wire.partialWorkspace);
    expect(prepareFileSelection(w.trash.files, 'purge').files).toHaveLength(2);
  });
  it.each(['active', 'lifecycle', 'trash'] as const)('rejects mixed %s observations', (key) => {
    const w = clone(wire.active);
    w[key].trip_revision++;
    expect(fileWorkspace.safeParse(w).success).toBe(false);
  });
  it('rejects missing active lifecycle observations', () => {
    const w = clone(wire.active);
    w.lifecycle.files = [];
    expect(fileWorkspace.safeParse(w).success).toBe(false);
  });
  it('rejects metadata from another original', () => {
    const w = clone(wire.active);
    w.active.files[0].context.state.original_name = 'Other.pdf';
    expect(fileWorkspace.safeParse(w).success).toBe(false);
  });
  it('rejects duplicate identities', () => {
    const w = clone(wire.trashed);
    w.trash.files.push(w.trash.files[0]);
    expect(fileWorkspace.safeParse(w).success).toBe(false);
  });
  it('refuses claiming an active row for purged recovery', () =>
    expect(
      fileRecovery.safeParse({ ...clone(wire.recoveryPurged), metadata: wire.recoveryActive.metadata }).success
    ).toBe(false));
  it.each(['missing', 'extra', 'reversed'] as const)('refuses %s results', (mode) => {
    const p = fileSelectionCommand.parse(wire.partialSelection),
      r = clone(wire.partialReceipt);
    if (mode === 'missing') r.results.pop();
    if (mode === 'extra') r.results.push(r.results[0]);
    if (mode === 'reversed') r.results.reverse();
    expect(() => bindFileSelectionReceipt(r, p)).toThrow();
  });
  it('rejects another selected operation', () => {
    const p = fileSelectionCommand.parse(wire.selection);
    expect(() => bindFileSelectionReceipt(wire.receipt, { ...p, operation_id: crypto.randomUUID() })).toThrow();
  });
  it('rejects a contradictory aggregate revision outcome', () => {
    const r = clone(wire.partialReceipt);
    r.trip_revision_after = r.trip_revision_before;
    expect(fileSelectionReceipt.safeParse(r).success).toBe(false);
  });
  it('rejects a receipt claiming queued cleanup deleted bytes', () =>
    expect(fileSelectionReceipt.safeParse({ ...wire.receipt, bytes_deleted: true }).success).toBe(false));
  it('rejects duplicate, empty and oversized originals', () => {
    const p = fileSelectionCommand.parse(wire.selection);
    for (const files of [
      [],
      [p.files[0], p.files[0]],
      Array.from({ length: 51 }, () => ({ ...p.files[0], file_id: crypto.randomUUID() })),
    ])
      expect(fileSelectionCommand.safeParse({ ...p, files }).success).toBe(false);
  });
  it('rejects a duplicated selected current identity', () => {
    const c = clone(wire.currentSelection);
    c.selected.push(c.selected[0]);
    expect(fileSelectionCurrent.safeParse(c).success).toBe(false);
  });
  it('binds two changed items to the one aggregate revision', () => {
    const p = fileSelectionCommand.parse(wire.twoChangedSelection),
      r = bindFileSelectionReceipt(wire.twoChangedReceipt, p);
    expect(r.results.map((f) => f.status === 'committed' && f.acknowledgement.changed)).toEqual([true, true]);
    expect(r.trip_revision_after).toBe(r.trip_revision_before + 1);
  });
});
