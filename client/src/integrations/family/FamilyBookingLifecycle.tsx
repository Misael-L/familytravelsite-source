import { useEffect, useRef, useSyncExternalStore } from 'react';
import Modal from '../../components/shared/Modal';
import { useNetworkMode } from '../../hooks/useNetworkMode';
import { BookingLifecycleDecision } from './BookingLifecycleDecision';
import { BookingLifecycleLists } from './BookingLifecycleLists';
import type { BookingLifecycleWorkspacePort } from './bookingLifecycleWorkspacePort';
import { bookingReviewButton } from './BookingReviewDecision';
import { FamilyPlannerTaskRecovery } from './FamilyPlannerTaskRecovery';
import { useFamilyPlannerController } from './plannerControllerContext';
import { useBookingLifecycleWorkspace } from './useBookingLifecycleWorkspace';
export function FamilyBookingLifecycleEntry() {
  const controller = useFamilyPlannerController(),
    port = controller?.owner.bookingLifecycle,
    publication = controller?.publication;
  return port && publication?.current() && publication.layer === 'published' ? (
    <button type="button" className={bookingReviewButton} onClick={() => port.navigation.show(publication.trip)}>
      Booking Trash &amp; review
    </button>
  ) : null;
}
export function FamilyBookingLifecycle({ port }: { port: BookingLifecycleWorkspacePort }) {
  const launch = useSyncExternalStore(port.navigation.subscribe, port.navigation.get, port.navigation.get);
  const endRef = useRef(() => {});
  useEffect(
    () => () => {
      endRef.current();
      port.navigation.clear();
    },
    [port]
  );
  return (
    <Modal
      isOpen={launch !== null}
      title="Booking Trash & review"
      dialogLabel="Booking Trash and Family review"
      size="2xl"
      align="top"
      onClose={() => {
        endRef.current();
        port.navigation.clear();
      }}
    >
      {launch && (
        <BookingLifecyclePanel port={port} tripId={launch.tripId} initialId={launch.reservationId} endRef={endRef} />
      )}
    </Modal>
  );
}
function BookingLifecyclePanel({
  port,
  tripId,
  initialId,
  endRef,
}: {
  port: BookingLifecycleWorkspacePort;
  tripId: number | string;
  initialId?: number;
  endRef: React.RefObject<() => void>;
}) {
  const state = useBookingLifecycleWorkspace(port, tripId, initialId),
    { offline } = useNetworkMode();
  useEffect(() => {
    endRef.current = state.close;
  }, [endRef, state.close]);
  if (state.session && !state.current())
    return (
      <p role="alert" className="p-4">
        This booking Trash session ended. Close it and reopen the current Trip.
      </p>
    );
  return (
    <div className="space-y-4 p-4 sm:p-5" aria-busy={state.busy}>
      {offline && <p role="status">Reconnect to change or review booking Trash. Your original work is kept.</p>}
      {state.error && (
        <>
          <p role="alert">{state.error}</p>
          <button
            type="button"
            className={bookingReviewButton}
            disabled={state.busy || offline}
            onClick={() => void state.retryLoad()}
          >
            Retry booking Trash
          </button>
        </>
      )}
      <p role="status">{state.busy ? 'Loading booking Trash…' : state.message}</p>
      <fieldset className="m-0 min-w-0 border-0 p-0" disabled={offline}>
        {state.selection ? (
          <BookingLifecycleDecision
            selection={state.selection}
            current={state.current}
            done={state.done}
            back={() => {
              state.setSelection(null);
              void state.reload();
            }}
          />
        ) : (
          <BookingLifecycleLists state={state} />
        )}
        {!state.selection && state.session && (state.data?.retained || state.error) && (
          <FamilyPlannerTaskRecovery
            recovery={state.session.recovery}
            problem={{ current: state.session.current, retry: state.reload }}
          />
        )}
      </fieldset>
    </div>
  );
}
