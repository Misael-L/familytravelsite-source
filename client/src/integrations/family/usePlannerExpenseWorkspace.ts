import { useLayoutEffect, useRef } from 'react';
import { onPrivateSessionEnd } from '../../db/privateSessionEvents';
import { expenseCommandFailure } from './expenseCommandOriginal';
import { useFamilyPlannerController } from './plannerControllerContext';
import type { PlannerExpenseWorkspace } from './plannerExpenseWorkspacePort';
type Binding = {
  close: () => void;
  current: () => boolean;
  add: (session: PlannerExpenseWorkspace) => void;
  owner: unknown;
  port: unknown;
  tripId: number | string;
};

/** Future exact expense controls use this owned surface; absence never admits a legacy numeric writer. */
export function usePlannerExpenseWorkspace(tripId: number | string) {
  const controller = useFamilyPlannerController(),
    owner = controller?.owner,
    port = owner?.expenseWorkspace,
    lifetime = useRef<Binding | null>(null);
  // A visible committed view must already own its workspace and private-end listener.
  useLayoutEffect(() => {
    let live = true;
    const sessions = new Set<PlannerExpenseWorkspace>();
    const binding = {
      owner,
      port,
      tripId,
      current: () => live,
      close: () => {
        live = false;
        for (const session of sessions) session.close();
        sessions.clear();
      },
      add: (session: PlannerExpenseWorkspace) => sessions.add(session),
    };
    lifetime.current = binding;
    const unwatch = onPrivateSessionEnd(binding.close);
    return () => {
      unwatch();
      binding.close();
      if (lifetime.current === binding) lifetime.current = null;
    };
  }, [owner, port, tripId]);
  const publication = controller?.publication;
  const available =
    !!port &&
    !!publication &&
    publication.layer === 'published' &&
    String(publication.ids.register('trip', publication.trip)) === String(tripId);
  return {
    available,
    async open() {
      const binding = lifetime.current;
      if (
        !available ||
        !binding?.current() ||
        !port ||
        binding.owner !== owner ||
        binding.port !== port ||
        binding.tripId !== tripId
      )
        throw expenseCommandFailure('This Trip has no admitted expense workspace.');
      const session = await port.open(tripId);
      if (lifetime.current !== binding || !binding.current()) {
        session.close();
        throw expenseCommandFailure('The original expense view ended.');
      }
      binding.add(session);
      return session;
    },
  };
}
