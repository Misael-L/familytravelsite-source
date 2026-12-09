import { useEffect, useState, type ReactNode } from 'react';
import { onPrivateSessionEnd } from '../../db/privateSessionEvents';
import { captureReadSession } from '../../sync/readSession';
import { onFamilyActorChange } from './actorEvents';
import { useFamilyPlannerController } from './plannerControllerContext';
/** Private identity and source lifetime shared by the original and FX forms. */
export function ExpenseFormLifetime({
  children,
  endedMessage = 'This expense form ended. Reopen it in the current Trip.',
}: {
  children: ReactNode;
  endedMessage?: string;
}) {
  const owner = useFamilyPlannerController()?.owner;
  const [opening] = useState(() => {
    try {
      if (!owner) return null;
      return {
        owner,
        read: captureReadSession(),
        context: owner.repository.captureContext(undefined, { revision: false }),
      };
    } catch {
      return null;
    }
  });
  const [retired, setRetired] = useState(false),
    [, refresh] = useState(0);
  useEffect(() => {
    const end = onPrivateSessionEnd(() => setRetired(true));
    const actor = onFamilyActorChange(() => refresh((n) => n + 1));
    return () => {
      end();
      actor();
    };
  }, []);
  let current = !!opening && !retired && owner === opening.owner;
  try {
    opening?.read.assertCurrent();
    opening?.context.assertCurrent();
  } catch {
    current = false;
  }
  if (!current) return <p role="status">{endedMessage}</p>;
  return <>{children}</>;
}
