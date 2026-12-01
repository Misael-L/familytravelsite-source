import { describe, expect, it } from 'vitest';
import fixture from '../../../tests/fixtures/transport-document-v1.json';
import { transportDocument } from './transportDocumentContract';
import {
  transportDocumentCommand,
  transportDocumentContext,
  transportDocumentIntent,
  transportDocumentOutcome,
  transportDocumentReceipt,
} from './transportDocumentOperations';
const id = (): string => crypto.randomUUID();
const scope = () => ({
  version: 1,
  layer: 'published',
  trip_id: id(),
  family_id: id(),
  user_id: id(),
  person_id: id(),
  session_id: id(),
});
const command = () => ({
  format: 'family.transport-document-command.v1',
  operation_id: id(),
  mode: 'create',
  scope: scope(),
  observation: { trip_revision: 1, state_sha256: null },
  document: transportDocument.parse(structuredClone(fixture)),
});
const receipt = () => {
  const c = command();
  return {
    format: 'family.transport-document-receipt.v1',
    state: 'published',
    mode: c.mode,
    operation_id: c.operation_id,
    trip_id: c.scope.trip_id,
    reservation_id: c.document.reservation_id,
    changed: true,
    read_current_required: true,
  };
};
const context = () => ({
  format: 'family.transport-document-context.v1',
  mode: 'create',
  reservation_id: null,
  scope: scope(),
  observation: { trip_revision: 1, state_sha256: null },
  state: null,
  admission: { save: true },
  native_controls: false,
});
const outcome = () => {
  const r = receipt();
  return {
    format: 'family.transport-document-outcome.v1',
    mode: r.mode,
    trip_id: r.trip_id,
    reservation_id: r.reservation_id,
    operation_id: r.operation_id,
    current_scope: { ...scope(), trip_id: r.trip_id },
    status: 'committed',
    acknowledgement: r,
  };
};

describe('complete original transport document operations', () => {
  it('retains a complete create command without modifying its domain facts', () => {
    const c = command();
    expect(transportDocumentCommand.parse(c)).toEqual(c);
  });
  it('retains an observed edit command', () => {
    const c = { ...command(), mode: 'edit', observation: { trip_revision: 3, state_sha256: 'a'.repeat(64) } };
    expect(transportDocumentCommand.parse(c)).toEqual(c);
  });
  it.each(['create', 'edit'])('requires the correct observation for %s', (mode) => {
    const c = {
      ...command(),
      mode,
      observation: { trip_revision: 1, state_sha256: mode === 'create' ? 'a'.repeat(64) : null },
    };
    expect(transportDocumentCommand.safeParse(c).success).toBe(false);
  });
  it.each(['draft', 'published_request', 'unknown'])('refuses unsupported mode %s', (mode) => {
    expect(transportDocumentCommand.safeParse({ ...command(), mode }).success).toBe(false);
  });
  it.each(['reservation', 'endpoint', 'leg'])('requires operation identity separate from %s', (kind) => {
    const c = command();
    c.operation_id =
      kind === 'reservation'
        ? c.document.reservation_id
        : kind === 'endpoint'
          ? c.document.route.endpoints[0].id
          : c.document.route.legs[0].id;
    expect(transportDocumentCommand.safeParse(c).success).toBe(false);
  });
  it.each(['revision', 'timestamp', 'extra'])('refuses unrepresented original envelope field %s', (key) => {
    expect(transportDocumentCommand.safeParse({ ...command(), [key]: true }).success).toBe(false);
  });
  it('retains a creation context without a guessed existing state', () => {
    const c = context();
    expect(transportDocumentContext.parse(c)).toEqual(c);
  });
  it('retains coherent edit state and scope', () => {
    const c = context(),
      d = command().document;
    const value = {
      ...c,
      mode: 'edit',
      reservation_id: d.reservation_id,
      observation: { trip_revision: 1, state_sha256: 'b'.repeat(64) },
      state: {
        format: 'family.transport-document-state.v1',
        trip_id: c.scope.trip_id,
        trip_revision: 1,
        schedule_revision: 3,
        document: d,
      },
    };
    expect(transportDocumentContext.parse(value)).toEqual(value);
    expect(transportDocumentContext.safeParse({ ...value, state: { ...value.state, trip_id: id() } }).success).toBe(
      false
    );
    expect(transportDocumentContext.safeParse({ ...value, state: { ...value.state, trip_revision: 2 } }).success).toBe(
      false
    );
    expect(transportDocumentContext.safeParse({ ...value, reservation_id: id() }).success).toBe(false);
  });
  it('keeps native admission false even when the protocol can save', () => {
    expect(transportDocumentContext.safeParse({ ...context(), native_controls: true }).success).toBe(false);
  });
  it('requires a null state and target for creation', () => {
    expect(transportDocumentContext.safeParse({ ...context(), reservation_id: id() }).success).toBe(false);
  });
  it('retains the original acknowledgement', () => {
    const r = receipt();
    expect(transportDocumentReceipt.parse(r)).toEqual(r);
    expect(transportDocumentReceipt.safeParse({ ...r, read_current_required: false }).success).toBe(false);
  });
  it('retains a committed outcome without confusing it with current state', () => {
    const o = outcome();
    expect(transportDocumentOutcome.parse(o)).toEqual(o);
  });
  it.each(['unknown', 'cancelled'])('requires no receipt for %s', (status) => {
    const o = outcome();
    expect(transportDocumentOutcome.safeParse({ ...o, status }).success).toBe(false);
    expect(transportDocumentOutcome.parse({ ...o, status, acknowledgement: null }).acknowledgement).toBeNull();
  });
  it.each(['trip_id', 'reservation_id', 'operation_id', 'mode'])('binds receipt %s to its outcome', (field) => {
    const o = outcome();
    expect(
      transportDocumentOutcome.safeParse({
        ...o,
        acknowledgement: { ...o.acknowledgement, [field]: field === 'mode' ? 'edit' : id() },
      }).success
    ).toBe(false);
  });
  it('binds current actor scope to the same trip', () => {
    const o = outcome();
    expect(transportDocumentOutcome.safeParse({ ...o, current_scope: scope() }).success).toBe(false);
  });
  it('retains source ownership outside the database command', () => {
    const p = {
      format: 'family.transport-document-intent.v1',
      source_url: 'https://fixture.invalid',
      command: command(),
    };
    expect(transportDocumentIntent.parse(p)).toEqual(p);
    expect(transportDocumentIntent.safeParse({ ...p, source_url: 'file:///tmp/fixture' }).success).toBe(false);
  });
});
