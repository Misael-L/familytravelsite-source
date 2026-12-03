import { useEffect, useId, useRef, useState } from 'react';
import { DialogButton, DialogFooter, DialogShell, FooterSpacer } from '../../components/shared/DialogShell';
import { useToast } from '../../components/shared/Toast';
import {
  currentPlannerBookingPort,
  type PlannerBookingConversionSession,
  type PlannerBookingRequest,
} from '../../repo/plannerBookingPort';
import { openingBookingConversion, type BookingConversionDraft } from './bookingConversionDraft';
import { BookingConversionFields } from './BookingConversionFields';

export function useBookingConversionDialog(parentOpen: boolean, request: PlannerBookingRequest, saved: () => void) {
  const [active, setActive] = useState(false),
    [state, setState] = useState<{ session: PlannerBookingConversionSession; draft: BookingConversionDraft } | null>(
      null
    ),
    [error, setError] = useState(''),
    [saving, setSaving] = useState(false);
  const ticket = useRef<{ closed: boolean; session?: PlannerBookingConversionSession } | null>(null),
    title = useId(),
    toast = useToast();
  const identity = parentOpen ? `${request.tripId}:${request.original?.id ?? 'new'}` : null;
  const [stateIdentity, setStateIdentity] = useState(identity);
  if (stateIdentity !== identity) {
    setStateIdentity(identity);
    setActive(false);
    setState(null);
    setError('');
  }

  const close = () => {
    if (ticket.current) {
      ticket.current.closed = true;
      ticket.current.session?.close();
      ticket.current = null;
    }
    setActive(false);
    setState(null);
    setError('');
  };
  useEffect(
    () => () => {
      if (ticket.current) {
        ticket.current.closed = true;
        ticket.current.session?.close();
        ticket.current = null;
      }
    },
    [identity]
  );
  const port = currentPlannerBookingPort();
  const available = conversionAvailable(parentOpen, port, request);
  const begin = async () => {
    if (!available || !port?.openConversion || currentPlannerBookingPort() !== port) return;
    close();
    setActive(true);
    setSaving(false);
    const slot = { closed: false, session: undefined as PlannerBookingConversionSession | undefined };
    ticket.current = slot;
    try {
      const session = await port.openConversion(structuredClone(request));
      slot.session = session;
      if (slot.closed || ticket.current !== slot) {
        session.close();
        return;
      }
      setState({ session, draft: openingBookingConversion(session.context) });
    } catch (e) {
      if (!slot.closed && ticket.current === slot)
        setError(e instanceof Error ? e.message : 'The saved booking could not be opened.');
    }
  };
  const submit = async () => {
    if (!state || saving) return;
    const slot = ticket.current;
    setSaving(true);
    setError('');
    try {
      const result = await state.session.save(structuredClone(state.draft));
      if (slot?.closed || ticket.current !== slot) return;
      toast.success(result.status === 'proposed' ? 'Conversion submitted for Family review.' : 'Booking converted.');
      close();
      saved();
    } catch (e) {
      if (!slot?.closed && ticket.current === slot)
        setError(
          e instanceof Error ? e.message : 'The conversion could not be confirmed. Your choices are still here.'
        );
    } finally {
      if (!slot?.closed && ticket.current === slot) setSaving(false);
    }
  };
  const dialog = (
    <DialogShell
      open={active && parentOpen}
      onClose={() => {
        if (!saving) close();
      }}
      blocked={saving}
      labelledBy={title}
      width="editor"
      align="top"
      header={
        <h2 id={title} className="p-5 text-lg font-semibold">
          Convert saved booking
        </h2>
      }
      footer={
        <DialogFooter>
          <FooterSpacer />
          <DialogButton onClick={close} disabled={saving}>
            Return to booking edits
          </DialogButton>
          <DialogButton
            variant="primary"
            onClick={() => void submit()}
            disabled={!state || saving || !state.draft.reason.trim()}
          >
            {saving
              ? 'Confirming…'
              : state?.draft.publication === 'propose'
                ? 'Submit conversion proposal'
                : 'Convert booking'}
          </DialogButton>
        </DialogFooter>
      }
      discardGuard={state?.draft}
      onSubmit={(e) => {
        e.preventDefault();
        void submit();
      }}
    >
      {error && (
        <p role="alert" className="text-sm">
          {error}
        </p>
      )}
      {!state && !error && <p role="status">Loading the saved booking and its relationships…</p>}
      {state && (
        <fieldset disabled={saving} className="min-w-0 border-0 p-0">
          <BookingConversionFields
            context={state.session.context}
            value={state.draft}
            people={state.session.people}
            change={(draft) => setState((old) => (old ? { ...old, draft } : old))}
          />
        </fieldset>
      )}
    </DialogShell>
  );
  const launcher = available ? (
    <button type="button" className="text-sm underline" onClick={() => void begin()}>
      Convert saved booking…
    </button>
  ) : null;
  return { active, available, begin, close, dialog, launcher, parentVisible: parentOpen && !active };
}

function conversionAvailable(
  parentOpen: boolean,
  port: ReturnType<typeof currentPlannerBookingPort>,
  request: PlannerBookingRequest
) {
  return (
    parentOpen &&
    port?.conversionMode === true &&
    !!port.openConversion &&
    !!request.original &&
    ['hotel', 'restaurant', 'event', 'tour', 'parking', 'other'].includes(request.original.type)
  );
}
