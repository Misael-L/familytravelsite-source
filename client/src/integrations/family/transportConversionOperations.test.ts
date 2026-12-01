import { expect, it } from 'vitest';
import { conversionProtocolFixture } from '../../../tests/helpers/familyTransportConversion';
import {
  checkedTransportConversionContext,
  checkedTransportConversionState,
  transportConversionCommand,
  transportConversionContext,
  transportConversionOutcome,
  transportConversionReceipt,
} from './transportConversionOperations';
it('retains complete original command/context/receipt/outcome bodies', async () => {
  const f = await conversionProtocolFixture();
  expect(transportConversionCommand.parse(f.command)).toEqual(f.command);
  expect(await checkedTransportConversionContext(f.context)).toEqual(f.context);
  expect(await checkedTransportConversionState(f.state)).toEqual(f.state);
  expect(transportConversionReceipt.parse(f.receipt)).toEqual(f.receipt);
  expect(transportConversionOutcome.parse(f.outcome)).toEqual(f.outcome);
});
for (const field of ['operation_id', 'resolution_note', 'scope', 'observation'] as const)
  it(`requires original ${field}`, async () => {
    const f = await conversionProtocolFixture();
    const raw = { ...f.command, [field]: undefined };
    expect(transportConversionCommand.safeParse(raw).success).toBe(false);
  });
it('does not reinterpret earlier document or route originals', async () => {
  const f = await conversionProtocolFixture();
  expect(
    transportConversionCommand.safeParse({ ...f.command, format: 'family.transport-document-command.v1', mode: 'edit' })
      .success
  ).toBe(false);
});
for (const resolution_note of ['', ' ', 'é'.repeat(2049)])
  it('requires a bounded nonempty explicit interpretation', async () => {
    const f = await conversionProtocolFixture();
    expect(transportConversionCommand.safeParse({ ...f.command, resolution_note }).success).toBe(false);
  });
it('refuses an operation aliasing a reservation or child', async () => {
  const f = await conversionProtocolFixture();
  for (const id of [
    f.command.document.reservation_id,
    f.command.document.route.endpoints[0].id,
    f.command.document.route.legs[0].id,
  ])
    expect(transportConversionCommand.safeParse({ ...f.command, operation_id: id }).success).toBe(false);
});
it('refuses draft-layer fallback', async () => {
  const f = await conversionProtocolFixture();
  expect(
    transportConversionCommand.safeParse({ ...f.command, scope: { ...f.command.scope, layer: 'myDraft' } }).success
  ).toBe(false);
});
it('refuses foreign context ownership and corrupted preserved text', async () => {
  const f = await conversionProtocolFixture();
  expect(transportConversionContext.safeParse({ ...f.context, reservation_id: f.context.scope.trip_id }).success).toBe(
    false
  );
  await expect(
    checkedTransportConversionContext({
      ...f.context,
      observation: { ...f.context.observation, state_sha256: 'a'.repeat(64) },
    })
  ).rejects.toThrow('digest');
});
it('refuses a preserved-state digest mismatch', async () => {
  const f = await conversionProtocolFixture();
  await expect(checkedTransportConversionState({ ...f.state, original_sha256: 'a'.repeat(64) })).rejects.toThrow(
    'digest'
  );
});
it('supports unknown and cancelled outcomes with no acknowledgement', async () => {
  const f = await conversionProtocolFixture();
  for (const status of ['unknown', 'cancelled'])
    expect(transportConversionOutcome.parse({ ...f.outcome, status, acknowledgement: null }).status).toBe(status);
});
for (const field of ['operation_id', 'trip_id', 'reservation_id'] as const)
  it(`binds committed outcome ${field} to its acknowledgement`, async () => {
    const f = await conversionProtocolFixture();
    expect(
      transportConversionOutcome.safeParse({
        ...f.outcome,
        acknowledgement: { ...f.receipt, [field]: '70000000-0000-4000-8000-000000000001' },
      }).success
    ).toBe(false);
  });
it('keeps successor current scope distinct from the original session', async () => {
  const f = await conversionProtocolFixture();
  expect(
    transportConversionOutcome.parse({
      ...f.outcome,
      current_scope: { ...f.outcome.current_scope, session_id: '70000000-0000-4000-8000-000000000001' },
    }).current_scope.session_id
  ).not.toBe(f.command.scope.session_id);
});
it('requires a fresh read and an actual committed conversion receipt', async () => {
  const f = await conversionProtocolFixture();
  expect(transportConversionReceipt.safeParse({ ...f.receipt, changed: false }).success).toBe(false);
  expect(transportConversionReceipt.safeParse({ ...f.receipt, read_current_required: false }).success).toBe(false);
});
