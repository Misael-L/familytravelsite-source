import type { ExpenseClientOwner } from '@family/backend/lib/costs/expenseCommandClient';
import { expenseIdentity } from '@family/backend/lib/costs/expenseContract';
import { bookingCreationScope } from './bookingCreationContract';
import {
  parseGuestCopyAck,
  parseGuestCopyOriginal,
  parseGuestCopyOutcome,
  parseGuestCopyWriteContext,
  type GuestCopyCommand,
  type GuestCopyOriginal,
} from './guestCopyContract';
import { guestCopyRpcNames } from './guestCopyRpcContract';
import { locationId } from './planLocationContract';
const same = (a: unknown, b: unknown) => expenseIdentity(a) === expenseIdentity(b);
function fail(): never {
  throw new Error('The original guest Copy owner changed.');
}
/** Correlate every response with the opening owner. Reading/constructing this client never dispatches a Copy. */
export function createGuestCopyClient(
  call: (name: string, args: unknown) => Promise<unknown>,
  owner: ExpenseClientOwner
) {
  const lifetime = (trip: string, original?: GuestCopyOriginal, write = false) => {
    owner.assertCurrent();
    const source = owner.source(),
      scope = bookingCreationScope.parse(owner.scope(trip));
    let validSource = false;
    try {
      const u = new URL(source);
      validSource = ['http:', 'https:'].includes(u.protocol) && u.origin === source && !u.username && !u.password;
    } catch {
      /* refused */
    }
    if (!validSource || owner.surface !== 'web' || scope.trip_id !== trip) fail();
    if (
      original &&
      (source !== original.source_url ||
        !same({ ...scope, session_id: original.command.scope.session_id }, original.command.scope) ||
        (write && scope.session_id !== original.command.scope.session_id))
    )
      fail();
    const fence = () => {
      owner.assertCurrent();
      if (
        owner.surface !== 'web' ||
        owner.source() !== source ||
        !same(bookingCreationScope.parse(owner.scope(trip)), scope)
      )
        fail();
    };
    return { scope, fence };
  };
  const outcome = async (raw: GuestCopyOriginal, cancel: boolean) => {
    const p = parseGuestCopyOriginal(raw),
      { scope, fence } = lifetime(p.command.source_trip_id, p);
    let value;
    try {
      fence();
      value = await call(guestCopyRpcNames[2], { p_command: p.command, p_cancel: cancel });
    } finally {
      fence();
    }
    const result = parseGuestCopyOutcome(value, p);
    if (!same(result.current_scope, scope)) fail();
    fence();
    return result;
  };
  return {
    async writeContext(trip: string) {
      const id = locationId.parse(trip),
        { scope, fence } = lifetime(id);
      let value;
      try {
        fence();
        value = await call(guestCopyRpcNames[0], { p_trip_id: id });
      } finally {
        fence();
      }
      const result = parseGuestCopyWriteContext(value);
      if (!same(result.context.scope, scope)) fail();
      fence();
      return result;
    },
    async save(raw: GuestCopyOriginal) {
      const p = parseGuestCopyOriginal(raw),
        { fence } = lifetime(p.command.source_trip_id, p, true);
      let value;
      try {
        fence();
        value = await call(guestCopyRpcNames[1], { p_command: p.command satisfies GuestCopyCommand });
      } finally {
        fence();
      }
      const result = parseGuestCopyAck(value, p.command);
      fence();
      return result;
    },
    inspect: (p: GuestCopyOriginal) => outcome(p, false),
    cancel: (p: GuestCopyOriginal) => outcome(p, true),
  };
}
