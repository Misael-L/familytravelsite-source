import { useLayoutEffect, useRef } from 'react';
import { onPrivateSessionEnd } from '../../db/privateSessionEvents';
import { paymentRecoveryFailure } from './paymentOriginal';
import { useFamilyPlannerController } from './plannerControllerContext';
import type { PlannerPaymentWorkspace } from './plannerPaymentWorkspacePort';
type Binding = {
  close: () => void;
  current: () => boolean;
  add: (session: PlannerPaymentWorkspace) => void;
  owner: unknown;
  port: unknown;
  tripId: number | string;
};

/** One mounted payment view owns its original workspace across publication pauses. */
export function usePlannerPaymentWorkspace(tripId: number | string) {
  const controller = useFamilyPlannerController(),
    owner = controller?.owner,
    port = owner?.paymentWorkspace,
    lifetime = useRef<Binding | null>(null);
  // A visible committed view must already own its workspace and private-end listener.
  useLayoutEffect(() => {
    let live = true;
    const sessions = new Set<PlannerPaymentWorkspace>();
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
      add: (session: PlannerPaymentWorkspace) => sessions.add(session),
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
        throw paymentRecoveryFailure();
      const session = await port.open(tripId);
      if (lifetime.current !== binding || !binding.current()) {
        session.close();
        throw paymentRecoveryFailure();
      }
      binding.add(session);
      return session;
    },
  };
}
