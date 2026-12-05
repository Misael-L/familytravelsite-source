import { useState } from 'react';
import type { BookingTimingDraft } from './bookingTimingDraft';
import { BookingTimingFields } from './BookingTimingFields';
import { FamilyTransportCatalog } from './FamilyTransportCatalog';
import type { HotelBookingDraft } from './hotelBookingDraft';
import { HotelBookingFields } from './HotelBookingFields';
import type { ImportNativePayload } from './importNativeDraftContract';
import type { ImportNativeEditingSession } from './importNativeEditorPort';
import { ImportTransportProposalChoices } from './ImportTransportProposalChoices';
import { TransportDocumentFields } from './TransportDocumentFields';
import type { TransportFormCatalog } from './transportFormCatalog';
import type { TransportFormDraft } from './transportFormDraft';
import { TransportFormField as Field } from './TransportFormField';
import { transportInput } from './transportFormStyles';

type Props = {
  session: ImportNativeEditingSession;
  value: ImportNativePayload;
  change: (p: ImportNativePayload) => void;
  routePending: (v: boolean) => void;
  disabled: boolean;
};
/** Same native field components on desktop and phone; only the retained import owner is different. */
export function ImportNativeDetails({ session, value: p, change, routePending, disabled }: Props) {
  const [catalog, setCatalog] = useState<TransportFormCatalog>({ endpoints: [], carriers: [] });
  if (p.kind === 'transport' || p.kind === 'transport_proposal')
    return (
      <>
        {p.kind === 'transport_proposal' && session.context.kind === 'transport_proposal' && (
          <ImportTransportProposalChoices session={session} value={p} change={change} />
        )}
        <FamilyTransportCatalog
          session={session}
          disabled={disabled}
          add={(c) =>
            setCatalog((v) => ({
              endpoints: [...v.endpoints, ...c.endpoints],
              carriers: [...v.carriers, ...c.carriers],
            }))
          }
        />
        <TransportDocumentFields
          value={p.document as TransportFormDraft}
          days={
            session.context.kind === 'transport'
              ? session.context.days.map((d) => ({ ...d, civil_day: d.civil_day ?? null }))
              : session.initial.calendar.map((d) => ({ ...d, civil_day: d.civil_day ?? null }))
          }
          catalog={catalog}
          disabled={disabled}
          routePending={routePending}
          change={(document) => change({ ...p, document })}
        />
      </>
    );
  const c = session.context;
  if (c.kind === 'transport' || c.kind === 'transport_proposal') throw new Error('Open the matching booking details.');
  return (
    <div className="space-y-4">
      <BookingHeader value={p} change={change} />
      <fieldset className="space-y-2">
        <legend className="font-semibold">Travelers</legend>
        {session.people.map((person) => (
          <label className="flex gap-2 text-sm" key={person.person_id}>
            <input
              type="checkbox"
              checked={p.travelers.includes(person.person_id)}
              onChange={(e) =>
                change({
                  ...p,
                  travelers: e.target.checked
                    ? [...p.travelers, person.person_id].sort()
                    : p.travelers.filter((id) => id !== person.person_id),
                })
              }
            />
            {person.display_name}
            {person.is_guest ? ' (guest)' : ''}
          </label>
        ))}
        {p.travelers
          .filter((id) => !session.people.some((person) => person.person_id === id))
          .map((id, i) => (
            <label className="flex gap-2 text-sm" key={id}>
              <input
                type="checkbox"
                checked
                onChange={() => change({ ...p, travelers: p.travelers.filter((person) => person !== id) })}
              />
              Traveler no longer available ({i + 1}) — clear before continuing
            </label>
          ))}
        {!session.people.length && <p className="text-sm">No travelers are available for this Trip.</p>}
      </fieldset>
      {p.kind === 'hotel' && c.kind === 'hotel' ? (
        <HotelBookingFields
          context={c.context}
          value={p.hotel as HotelBookingDraft}
          change={(hotel) => change({ ...p, hotel })}
        />
      ) : p.kind === 'ordinary' && c.kind === 'ordinary' ? (
        <>
          <OrdinaryVenue value={p} session={session} change={change} />
          <BookingTimingFields
            context={c.context}
            value={p.timing as BookingTimingDraft}
            change={(timing) => change({ ...p, timing })}
          />
          <p className="text-sm">
            {c.context.admission.direct
              ? 'This booking will be saved directly.'
              : 'This booking will be submitted for Family review.'}
          </p>
        </>
      ) : null}
    </div>
  );
}
function BookingHeader({
  value: p,
  change,
}: {
  value: Exclude<ImportNativePayload, { kind: 'transport' | 'transport_proposal' }>;
  change: Props['change'];
}) {
  const set = (key: keyof typeof p.header, value: string) => {
    if (p.kind === 'hotel') change({ ...p, header: { ...p.header, [key]: value } });
    else change({ ...p, header: { ...p.header, [key]: value } });
  };
  return (
    <div className="space-y-3">
      {p.kind === 'ordinary' && (
        <Field label="Booking type">
          <select className={transportInput} value={p.header.type} onChange={(e) => set('type', e.target.value)}>
            {['restaurant', 'event', 'tour', 'parking', 'other'].map((type) => (
              <option value={type} key={type}>
                {type[0].toUpperCase() + type.slice(1)}
              </option>
            ))}
          </select>
        </Field>
      )}
      <Field label="Booking title">
        <input className={transportInput} value={p.header.title} onChange={(e) => set('title', e.target.value)} />
      </Field>
      <Field label="Booking status">
        <select className={transportInput} value={p.header.status} onChange={(e) => set('status', e.target.value)}>
          <option value="pending">Pending</option>
          <option value="confirmed">Confirmed</option>
        </select>
      </Field>
      <Field label="Booking confirmation code">
        <input
          className={transportInput}
          value={p.header.confirmation_number ?? ''}
          onChange={(e) => set('confirmation_number', e.target.value)}
        />
      </Field>
      <Field label="Booking link">
        <input className={transportInput} value={p.header.url ?? ''} onChange={(e) => set('url', e.target.value)} />
      </Field>
      <Field label="Booking notes">
        <textarea
          className={transportInput}
          rows={4}
          value={p.header.notes ?? ''}
          onChange={(e) => set('notes', e.target.value)}
        />
      </Field>
    </div>
  );
}
function OrdinaryVenue({
  value: p,
  session,
  change,
}: {
  value: Extract<ImportNativePayload, { kind: 'ordinary' }>;
  session: ImportNativeEditingSession;
  change: Props['change'];
}) {
  const c = session.context;
  if (c.kind !== 'ordinary') return null;
  return (
    <div className="space-y-3">
      <Field label="Booking saved place">
        <select
          className={transportInput}
          value={p.venue.location_id ?? ''}
          onChange={(e) => change({ ...p, venue: { ...p.venue, location_id: e.target.value || null } })}
        >
          <option value="">No saved place</option>
          {c.context.references.locations
            .filter((l) => !l.deleted_at && !l.source_archived)
            .map((l) => (
              <option key={l.id} value={l.id}>
                {l.name}
              </option>
            ))}
        </select>
      </Field>
      <Field label="Booking address">
        <textarea
          className={transportInput}
          value={p.venue.address ?? ''}
          onChange={(e) => change({ ...p, venue: { ...p.venue, address: e.target.value || null } })}
        />
      </Field>
      <Field label="Booking itinerary stop">
        <select
          className={transportInput}
          value={p.venue.visit_id ?? ''}
          onChange={(e) => change({ ...p, venue: { ...p.venue, visit_id: e.target.value || null } })}
        >
          <option value="">No itinerary stop</option>
          {c.context.references.visits
            .filter((v) => !v.deleted_at)
            .map((v, i) => (
              <option key={v.id} value={v.id}>
                Stop {i + 1} ·{' '}
                {c.context.references.locations.find((l) => l.id === v.plan_location_id)?.name ?? 'Saved place'}
              </option>
            ))}
        </select>
      </Field>
    </div>
  );
}
