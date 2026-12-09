import type { PropsWithChildren } from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { cleanup, renderHook } from '../../../tests/helpers/render';
import { FamilyPlannerControllerContext, type FamilyPlannerController } from './plannerControllerContext';
import type { PlannerExpenseWorkspace } from './plannerExpenseWorkspacePort';
import { usePlannerExpenseWorkspace } from './usePlannerExpenseWorkspace';

let context: FamilyPlannerController | null;
const open = vi.fn(),
  close = vi.fn();
const session = { close } as unknown as PlannerExpenseWorkspace;
function wrapper({ children }: PropsWithChildren) {
  return <FamilyPlannerControllerContext.Provider value={context}>{children}</FamilyPlannerControllerContext.Provider>;
}
beforeEach(() => {
  open.mockReset().mockResolvedValue(session);
  close.mockReset();
  context = {
    owner: { expenseWorkspace: { open } },
    publication: { trip: 'fixture', layer: 'published', ids: { register: () => 7 } },
  } as unknown as FamilyPlannerController;
});
afterEach(cleanup);
it('opens through the current controller and closes the owned session on unmount', async () => {
  const { result, unmount } = renderHook(() => usePlannerExpenseWorkspace(7), { wrapper });
  expect(result.current.available).toBe(true);
  expect(await result.current.open()).toBe(session);
  expect(open).toHaveBeenCalledExactlyOnceWith(7);
  unmount();
  expect(close).toHaveBeenCalledOnce();
});
it.each(['missing-owner', 'missing-port', 'no-publication', 'draft', 'foreign-trip'] as const)(
  'refuses %s with no legacy fallback',
  async (kind) => {
    if (!context?.publication) throw Error('Missing hook fixture');
    if (kind === 'missing-owner') context = null;
    else if (kind === 'missing-port') context = { ...context, owner: {} as never };
    else if (kind === 'no-publication') context = { ...context, publication: null };
    else if (kind === 'draft') context = { ...context, publication: { ...context.publication, layer: 'myDraft' } };
    const { result } = renderHook(() => usePlannerExpenseWorkspace(kind === 'foreign-trip' ? 99 : 7), {
      wrapper,
    });
    expect(result.current.available).toBe(false);
    await expect(result.current.open()).rejects.toThrow('no admitted');
    expect(open).not.toHaveBeenCalled();
  }
);
it('closes an asynchronous opening that completes after unmount', async () => {
  let complete: (session: PlannerExpenseWorkspace) => void = () => {};
  open.mockImplementation(
    () =>
      new Promise((resolve) => {
        complete = resolve;
      })
  );
  const { result, unmount } = renderHook(() => usePlannerExpenseWorkspace(7), { wrapper });
  const pending = expect(result.current.open()).rejects.toThrow('view ended');
  unmount();
  complete(session);
  await pending;
  expect(close).toHaveBeenCalledOnce();
});
it('closes owned sessions when the selected Trip changes', async () => {
  const { result, rerender } = renderHook(({ trip }) => usePlannerExpenseWorkspace(trip), {
    initialProps: { trip: 7 },
    wrapper,
  });
  await result.current.open();
  rerender({ trip: 8 });
  expect(close).toHaveBeenCalledOnce();
  expect(result.current.available).toBe(false);
});
it('rejects pending openings from a replaced controller', async () => {
  let complete: (session: PlannerExpenseWorkspace) => void = () => {};
  open.mockImplementation(
    () =>
      new Promise((resolve) => {
        complete = resolve;
      })
  );
  const { result, rerender } = renderHook(() => usePlannerExpenseWorkspace(7), { wrapper });
  const pending = expect(result.current.open()).rejects.toThrow('view ended');
  if (!context) throw Error('Missing hook fixture');
  context = { ...context, owner: { expenseWorkspace: { open } } as never };
  rerender();
  complete(session);
  await pending;
  expect(close).toHaveBeenCalledOnce();
});
it('does not close its command session merely because its own publication is paused', async () => {
  const { result, rerender } = renderHook(() => usePlannerExpenseWorkspace(7), { wrapper });
  await result.current.open();
  if (!context) throw Error('Missing hook fixture');
  context = { ...context, publication: null };
  rerender();
  expect(result.current.available).toBe(false);
  expect(close).not.toHaveBeenCalled();
});
it.each(['trip', 'owner'] as const)(
  'refuses an old open closure after %s replacement before calling the port',
  async (kind) => {
    const { result, rerender } = renderHook(({ trip }) => usePlannerExpenseWorkspace(trip), {
      initialProps: { trip: 7 },
      wrapper,
    });
    const old = result.current.open;
    if (kind === 'owner') {
      if (!context) throw Error('Missing hook fixture');
      context = { ...context, owner: { expenseWorkspace: { open } } as never };
    }
    rerender({ trip: kind === 'trip' ? 8 : 7 });
    await expect(old()).rejects.toThrow('no admitted');
    expect(open).not.toHaveBeenCalled();
  }
);
it('closes opened and pending work synchronously when the private session ends', async () => {
  const { notifyPrivateSessionEnd } = await import('../../db/privateSessionEvents');
  const { result } = renderHook(() => usePlannerExpenseWorkspace(7), { wrapper });
  await result.current.open();
  let finish: (v: PlannerExpenseWorkspace) => void = () => {};
  open.mockImplementation(
    () =>
      new Promise((resolve) => {
        finish = resolve;
      })
  );
  const pending = expect(result.current.open()).rejects.toThrow('view ended');
  notifyPrivateSessionEnd();
  expect(close).toHaveBeenCalledOnce();
  await expect(result.current.open()).rejects.toThrow('no admitted');
  finish(session);
  await pending;
  expect(close).toHaveBeenCalledTimes(2);
});
