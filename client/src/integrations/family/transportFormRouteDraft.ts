import {
  emptyTransportClock,
  emptyTransportLeg,
  type TransportEndpointDraft,
  type TransportFormDraft,
} from './transportFormDraft';
export type TransportRoutePreview = {
  before: string;
  after: TransportFormDraft;
  removed: {
    leg: TransportFormDraft['route']['legs'][number];
    timing: TransportFormDraft['schedule']['legs'][number];
  }[];
};
/** Preserve each unchanged edge and its clocks; a new connection gets a new, empty logical leg. */
export function previewTransportRoute(
  draft: TransportFormDraft,
  stops: readonly TransportEndpointDraft[]
): TransportRoutePreview {
  if (stops.length < 2 || stops.length > 64 || new Set(stops.map((e) => e.id.toLowerCase())).size !== stops.length)
    throw new Error('Use between two and 64 distinct transport stops.');
  const endpoints = stops.map((e, i) => ({
    ...structuredClone(e),
    sequence: i,
    role: i === 0 ? ('from' as const) : i === stops.length - 1 ? ('to' as const) : ('stop' as const),
  }));
  const legs = endpoints.slice(0, -1).map((from, i) => {
    const to = endpoints[i + 1],
      prior = draft.route.legs.find((l) => l.from_endpoint_id === from.id && l.to_endpoint_id === to.id);
    return prior ? { ...structuredClone(prior), sequence: i } : emptyTransportLeg(from.id, to.id, i);
  });
  const timing = (id: string) => {
    const found = draft.schedule.legs.find((l) => l.leg_id === id);
    if (!found) throw new Error('The original leg timing is missing. Reopen the transport form.');
    return structuredClone(found);
  };
  return {
    before: JSON.stringify(draft),
    after: {
      ...structuredClone(draft),
      route: { endpoints, legs },
      schedule: {
        ...draft.schedule,
        legs: legs.map((l) =>
          draft.route.legs.some((prior) => prior.id === l.id)
            ? timing(l.id)
            : {
                leg_id: l.id,
                departure: emptyTransportClock(),
                arrival: emptyTransportClock(),
              }
        ),
      },
    },
    removed: draft.route.legs
      .filter((l) => !legs.some((next) => next.id === l.id))
      .map((leg) => ({
        leg: structuredClone(leg),
        timing: timing(leg.id),
      })),
  };
}
export function applyTransportRoute(draft: TransportFormDraft, preview: TransportRoutePreview, confirmed: boolean) {
  if (JSON.stringify(draft) !== preview.before) throw new Error('The form changed. Review the route change again.');
  if (preview.removed.length && !confirmed) throw new Error('Confirm the leg details and clocks being replaced first.');
  return structuredClone(preview.after);
}
