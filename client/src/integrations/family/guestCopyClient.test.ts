import { expect, it, vi } from 'vitest';
import sql from '../../../tests/fixtures/familyGuestCopy322.json';
import { createGuestCopyClient } from './guestCopyClient';
import { parseGuestCopyOriginal } from './guestCopyContract';
const r = sql.records;
function fixture() {
  const original = parseGuestCopyOriginal(r.original);
  let scope = { ...original.command.scope },
    source = original.source_url;
  const assertCurrent = vi.fn();
  const call = vi.fn(async (name: string) =>
    name === 'get_family_trip_guest_copy_write_context_v3'
      ? r.write_context
      : name === 'copy_family_trip_with_guest_identities_v3'
        ? r.ack
        : r.committed_outcome
  );
  const client = createGuestCopyClient(call, {
    source: () => source,
    scope: () => scope,
    surface: 'web',
    assertCurrent,
  });
  return {
    original,
    call,
    client,
    assertCurrent,
    setScope: (value: typeof scope) => {
      scope = value;
    },
    setSource: (value: string) => {
      source = value;
    },
  };
}
it('opening a client never reads or sends; explicit calls correlate exact originals', async () => {
  const f = fixture();
  expect(f.call).not.toHaveBeenCalled();
  expect(await f.client.writeContext(f.original.command.source_trip_id)).toEqual(r.write_context);
  expect(await f.client.save(f.original)).toEqual(r.ack);
  expect(f.call.mock.calls[1]).toEqual([
    'copy_family_trip_with_guest_identities_v3',
    { p_command: f.original.command },
  ]);
});
it('does not automatically repeat a request when a reply is lost', async () => {
  const f = fixture();
  f.call.mockRejectedValueOnce(Error('Reply lost'));
  await expect(f.client.save(f.original)).rejects.toThrow('Reply lost');
  expect(f.call).toHaveBeenCalledTimes(1);
  expect(f.original).toEqual(r.original);
});
it('allows successor inspection but rejects successor send before transport', async () => {
  const f = fixture();
  f.setScope(r.successor_outcome.current_scope as typeof f.original.command.scope);
  f.call.mockResolvedValue(r.successor_outcome as never);
  await expect(f.client.save(f.original)).rejects.toThrow();
  expect(f.call).not.toHaveBeenCalled();
  expect((await f.client.inspect(f.original)).status).toBe('committed');
});
it.each(['scope', 'source', 'owner'])('refuses late %s drift after a rejected request', async (kind) => {
  const f = fixture();
  f.call.mockImplementation(async () => {
    if (kind === 'scope') f.setScope({ ...f.original.command.scope, person_id: crypto.randomUUID() });
    if (kind === 'source') f.setSource('https://foreign.invalid');
    if (kind === 'owner')
      f.assertCurrent.mockImplementation(() => {
        throw Error('Owner ended');
      });
    throw Error('Network unavailable');
  });
  await expect(f.client.save(f.original)).rejects.toThrow();
  expect(f.call).toHaveBeenCalledTimes(1);
});
it('rejects an uncorrelated acknowledgement', async () => {
  const f = fixture();
  f.call.mockResolvedValue({ ...r.ack, operation_id: crypto.randomUUID() } as never);
  await expect(f.client.save(f.original)).rejects.toThrow();
});

it('keeps the native surface closed even for a valid V3 original', async () => {
  const original = parseGuestCopyOriginal(r.original),
    call = vi.fn();
  const client = createGuestCopyClient(call, {
    source: () => original.source_url,
    scope: () => original.command.scope,
    surface: 'native',
    assertCurrent: () => {},
  });
  await expect(client.save(original)).rejects.toThrow();
  expect(call).not.toHaveBeenCalled();
});
