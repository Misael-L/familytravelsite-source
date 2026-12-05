import type { FamilyImportItemRow } from '../../db/familyImportRows';
import { civilDate } from './bookingCalendarContract';
import { checkedImportSourceReview, importSourceFields } from './bookingImportSourceReview';
import { openingBookingTiming } from './bookingTimingDraft';
import { openingHotelBooking } from './hotelBookingDraft';
import {
  checkedNativeContext,
  importNativePayload,
  nativeDraftIdentity,
  type ImportNativeContext,
  type ImportNativeDraft,
  type ImportNativePayload,
} from './importNativeDraftContract';
import { manualTransportTypes } from './transportDocumentContract';
import {
  emptyTransportClock,
  emptyTransportEndpoint,
  emptyTransportLeg,
  newTransportFormDraft,
} from './transportFormDraft';

type Path = (string | number)[];
type Proposal = { target: Path; value: unknown };
const key = (p: Path) => JSON.stringify(p);
/** Native coordinate controls accept decimal text. Expand exponent notation without rounding the source number. */
function coordinateText(value: unknown) {
  if (typeof value !== 'number') return String(value);
  if (Object.is(value, -0)) return '-0';
  const text = String(value),
    m = /^(-?)(\d+)(?:\.(\d+))?[eE]([+-]?\d+)$/.exec(text);
  if (!m) return text;
  const digits = m[2] + (m[3] ?? ''),
    point = m[2].length + Number(m[4]);
  if (point <= 0) return m[1] + '0.' + '0'.repeat(-point) + digits;
  if (point >= digits.length) return m[1] + digits + '0'.repeat(point - digits.length);
  return m[1] + digits.slice(0, point) + '.' + digits.slice(point);
}
const get = (o: unknown, p: Path): unknown =>
  p.reduce<unknown>(
    (v, k) =>
      v && typeof v === 'object' && Object.prototype.hasOwnProperty.call(v, k)
        ? (v as Record<string, unknown>)[k]
        : undefined,
    o
  );
function put(o: unknown, p: Path, value: unknown) {
  let at = o as Record<string, unknown>;
  for (const k of p.slice(0, -1)) at = at[k] as Record<string, unknown>;
  at[p[p.length - 1]] = value;
}
function sourceClock(value: unknown) {
  if (typeof value !== 'string') throw new Error('This extracted date or clock needs an explicit native choice.');
  const m =
    /^(\d{4}-\d\d-\d\d)(?:[Tt ]((?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d{1,9})?)?)([Zz]|[+-](?:[01]\d|2[0-3]):?[0-5]\d)?)?$/.exec(
      value
    );
  if (!m || !civilDate.safeParse(m[1]).success)
    throw new Error('The extracted calendar value needs correction; it was not converted.');
  const offset = m[3]
    ? /^[Zz]$/.test(m[3])
      ? '+00:00'
      : m[3].includes(':')
        ? m[3]
        : `${m[3].slice(0, 3)}:${m[3].slice(3)}`
    : null;
  return { date: m[1], time: m[2] ?? null, offset };
}
function initialPayload(item: FamilyImportItemRow, c: ImportNativeContext): ImportNativePayload {
  const type = item.reviewed?.type,
    header = {
      type: type ?? '',
      title: '',
      status: 'pending' as const,
      confirmation_number: null,
      notes: null,
      url: null,
    };
  if (c.kind === 'ordinary') {
    if (!['restaurant', 'event', 'tour', 'parking', 'other'].includes(type ?? ''))
      throw new Error('Use the matching complete native booking domain.');
    return importNativePayload.parse({
      kind: 'ordinary',
      header,
      travelers: [],
      venue: { location_id: null, address: null, visit_id: null },
      timing: openingBookingTiming(c.context),
    });
  }
  if (c.kind === 'hotel') {
    if (type !== 'hotel') throw new Error('Use the complete hotel context for this imported type.');
    const hotel = openingHotelBooking(c.context);
    hotel.stay_action = item.followups?.createStay ? 'create' : 'retain';
    return importNativePayload.parse({ kind: 'hotel', header, travelers: [], hotel });
  }
  return initialTransportPayload(item, c);
}
function initialTransportPayload(
  item: FamilyImportItemRow,
  c: Extract<ImportNativeContext, { kind: 'transport' | 'transport_proposal' }>
): ImportNativePayload {
  const type = item.reviewed?.type;
  if (!(manualTransportTypes as readonly string[]).includes(type ?? ''))
    throw new Error('This transport type needs its complete native integration.');
  const document = newTransportFormDraft();
  if (c.kind === 'transport_proposal') document.reservation_id = c.context.reservation_id;
  document.header.type = type as typeof document.header.type;
  const endpoints = item.original.endpoints;
  if (endpoints?.length && (endpoints.length < 2 || endpoints.length > 64))
    throw new Error('The complete source route exceeds native limits. No partial route draft was retained.');
  if (endpoints && endpoints.length >= 2 && endpoints.length <= 64) {
    document.route.endpoints = endpoints.map((_, i) => ({
      ...emptyTransportEndpoint(),
      sequence: i,
      role: i === 0 ? 'from' : i === endpoints.length - 1 ? 'to' : 'stop',
    }));
    document.route.legs = document.route.endpoints
      .slice(1)
      .map((e, i) => emptyTransportLeg(document.route.endpoints[i].id, e.id, i));
    document.schedule.legs = document.route.legs.map((l) => ({
      leg_id: l.id,
      departure: emptyTransportClock(),
      arrival: emptyTransportClock(),
    }));
  }
  return c.kind === 'transport_proposal'
    ? {
        kind: 'transport_proposal',
        document,
        publication: c.context.admission.direct ? 'direct' : 'propose',
        travelers: [],
      }
    : { kind: 'transport', document };
}
type Mapping = { targets: Path[]; proposals: Proposal[] };
type Issue = (path: string, message: string) => void;
const field = (target: Path, value: unknown): Mapping => ({
  targets: [target],
  proposals: value === null || value === undefined ? [] : [{ target, value }],
});
function hotelEvent(
  payload: Extract<ImportNativePayload, { kind: 'hotel' }>,
  targets: Path[],
  v: ReturnType<typeof sourceClock>,
  source: string,
  issue: Issue
) {
  const proposals: Proposal[] = [{ target: targets[0], value: v.date }];
  if (payload.hotel.stay_action === 'create') {
    proposals.push({ target: targets[1], value: v.date }, { target: ['hotel', 'date_kind'], value: 'civil' });
    if (v.time) proposals.push({ target: targets[2], value: v.time });
  } else if (v.time) issue(source, 'A hotel clock needs an explicit stay choice or deliberate omission before saving.');
  if (v.time?.includes('.'))
    issue(
      source,
      'Hotel stay clocks support whole seconds. Correct or omit the fractional clock explicitly; no rounding was applied.'
    );
  if (v.offset)
    issue(source, 'The source offset is retained. Choose the hotel time zone explicitly; no zone was inferred.');
  return proposals;
}
function timedEvent(targets: Path[], v: ReturnType<typeof sourceClock>, source: string, issue: Issue) {
  const proposals: Proposal[] = [{ target: targets[0], value: { kind: 'civil', value: v.date } }];
  if (v.time) proposals.push({ target: targets[1], value: v.time });
  if (v.offset === '-00:00') issue(source, 'The source uses an unknown UTC offset. It remains unconfirmed.');
  else if (v.offset) proposals.push({ target: targets[2], value: v.offset });
  if (v.time && /\.\d{7,}$/.test(v.time))
    issue(
      source,
      'This source clock exceeds native microsecond precision. Its exact text is retained; correct it explicitly.'
    );
  return proposals;
}
function nativeEvent(
  payload: ImportNativePayload,
  end: boolean,
  source: string,
  value: unknown,
  issue: Issue
): Mapping {
  const base: Path =
    payload.kind === 'transport' || payload.kind === 'transport_proposal'
      ? [
          'document',
          'schedule',
          'legs',
          end ? payload.document.schedule.legs.length - 1 : 0,
          end ? 'arrival' : 'departure',
        ]
      : ['timing', end ? 'end' : 'start'];
  const targets: Path[] =
    payload.kind === 'hotel'
      ? [
          ['hotel', 'dates', end ? 'end_date' : 'start_date'],
          ['hotel', end ? 'departure_date' : 'arrival_date'],
          ['hotel', end ? 'check_out_time' : 'check_in_time'],
        ]
      : [
          [...base, 'date'],
          [...base, 'local_time'],
          [...base, 'utc_offset'],
        ];
  if (value === null || value === undefined) return { targets, proposals: [] };
  const v = sourceClock(value),
    proposals =
      payload.kind === 'hotel' ? hotelEvent(payload, targets, v, source, issue) : timedEvent(targets, v, source, issue);
  return { targets, proposals };
}
function endpointMapping(
  payload: Extract<ImportNativePayload, { kind: 'transport' | 'transport_proposal' }>,
  path: Path,
  value: unknown,
  issue: Issue
): Mapping {
  const i = Number(path[1]),
    k = String(path[2]),
    endpoints = payload.document.route.endpoints,
    p = key(path);
  if (!Number.isSafeInteger(i) || !endpoints[i])
    throw new Error('This source route exceeds the native route bound. Its facts remain retained.');
  const names: Record<string, string> = {
    name: 'name',
    code: 'code',
    lat: 'latitude',
    lng: 'longitude',
    role: 'role',
    sequence: 'sequence',
  };
  if (Object.prototype.hasOwnProperty.call(names, k)) {
    const target: Path = ['document', 'route', 'endpoints', i, names[k]];
    if (['role', 'sequence'].includes(k) && value !== null && value !== get(payload, target)) {
      issue(p, 'The source route order or role needs an explicit native choice. Its original value remains retained.');
      return { targets: [target], proposals: [] };
    }
    return field(target, ['lat', 'lng'].includes(k) && value !== null ? coordinateText(value) : value);
  }
  const at: Path | null =
    i === 0
      ? ['document', 'schedule', 'legs', 0, 'departure']
      : i === endpoints.length - 1
        ? ['document', 'schedule', 'legs', i - 1, 'arrival']
        : null;
  if (!at) {
    if (value !== null) issue(p, 'An intermediate stop needs separate arrival and departure clock choices.');
    return { targets: [], proposals: [] };
  }
  if (k === 'timezone') return field([...at, 'time_zone'], value);
  if (k === 'local_time') {
    endpointPrecision(value, p, issue);
    return field([...at, 'local_time'], value);
  }
  if (k === 'local_date') {
    if (value !== null && !civilDate.safeParse(value).success) throw new Error('This endpoint date needs correction.');
    return field([...at, 'date'], value === null ? null : { kind: 'civil', value });
  }
  return { targets: [], proposals: [] };
}
function endpointPrecision(value: unknown, path: string, issue: Issue) {
  if (typeof value === 'string' && /\.\d{7,}$/.test(value))
    issue(path, 'This endpoint clock exceeds native microsecond precision. Its exact text remains retained.');
}
function mapper(payload: ImportNativePayload, issue: Issue) {
  const header: Path =
    payload.kind === 'transport' || payload.kind === 'transport_proposal' ? ['document', 'header'] : ['header'];
  const events = new Map([
    ['reservation_time', false],
    ['_accommodation.check_in', false],
    ['reservation_end_time', true],
    ['_accommodation.check_out', true],
  ]);
  const headers = new Map<string, Path>([
    [
      'confirmation_number',
      [
        ...header,
        payload.kind === 'transport' || payload.kind === 'transport_proposal'
          ? 'confirmation_code'
          : 'confirmation_number',
      ],
    ],
    [
      '_accommodation.confirmation',
      [
        ...header,
        payload.kind === 'transport' || payload.kind === 'transport_proposal'
          ? 'confirmation_code'
          : 'confirmation_number',
      ],
    ],
    ['metadata.url', [...header, 'url']],
    ['_venue.website', [...header, 'url']],
  ]);
  const hotelFields = new Map([
    ['_venue.name', 'location_label'],
    ['_venue.lat', 'latitude'],
    ['_venue.lng', 'longitude'],
  ]);
  return (path: Path, value: unknown): Mapping => {
    const s = path.join('.');
    if (path.length === 1 && ['type', 'title'].includes(String(path[0]))) return field([...header, path[0]], value);
    const h = headers.get(s);
    if (h) return field(h, value);
    if (events.has(s)) return nativeEvent(payload, events.get(s) === true, key(path), value, issue);
    if (s === 'location' || s === '_venue.address') {
      if (payload.kind === 'ordinary') return field(['venue', 'address'], value);
      if (payload.kind === 'hotel') return field(['hotel', 'venue_address'], value);
    }
    const hotelField = hotelFields.get(s);
    if (payload.kind === 'hotel' && hotelField)
      return field(['hotel', hotelField], value === null ? null : coordinateText(value));
    if ((payload.kind === 'transport' || payload.kind === 'transport_proposal') && path[0] === 'endpoints')
      return endpointMapping(payload, path, value, issue);
    if (value !== null && !['metadata.price', 'metadata.priceCurrency', 'type_guessed'].includes(s))
      issue(
        key(path),
        'This fact is retained with its source review and needs an explicit native mapping or omission.'
      );
    return { targets: [], proposals: [] };
  };
}
/** Source corrections are notes, never executable instructions or a guessed replacement value. */
export function projectImportNativeDraft(item: FamilyImportItemRow, rawContext: unknown) {
  const context = checkedNativeContext(rawContext),
    source = checkedImportSourceReview(item.original, item.revision, item.sourceReview),
    payload = initialPayload(item, context);
  const issues: ImportNativeDraft['projection']['issues'] = [],
    all = new Map<string, Proposal[]>(),
    masked = new Set<string>();
  const issue = (path: string, message: string) => {
    if (!issues.some((i) => i.path === path && i.message === message)) issues.push({ path, message });
  };
  const map = mapper(payload, issue),
    fields = importSourceFields(item.original).map((f, i) => {
      const check = source.fields[i],
        path = JSON.parse(f.path) as Path;
      let mapping: Mapping = { targets: [], proposals: [] },
        status: ImportNativeDraft['projection']['fields'][number]['status'];
      try {
        // Discover aliases even for omitted values, so another source field cannot reintroduce them.
        mapping = map(path, check.decision === 'use' ? f.value : null);
        if (check.decision !== 'use') {
          mapping.targets.forEach((t) => masked.add(key(t)));
          status = check.decision === 'correct' ? 'needs_review' : 'omitted';
          if (check.decision === 'correct') issue(f.path, check.note);
          if (path.length === 1 && path[0] === 'type')
            issue(f.path, 'Choose the required native booking type explicitly. The draft domain is only a scaffold.');
        } else if (nativeDraftIdentity(get(item.reviewed, path)) !== nativeDraftIdentity(get(item.original, path))) {
          issue(
            f.path,
            'Earlier reviewed values differ from the source. Both are retained; choose the native value explicitly.'
          );
          status = 'needs_review';
          mapping.targets.forEach((t) => masked.add(key(t)));
        } else {
          status = mapping.targets.length ? 'mapped' : 'retained_only';
          for (const p of mapping.proposals) all.set(key(p.target), [...(all.get(key(p.target)) ?? []), p]);
        }
      } catch (e) {
        status = 'needs_review';
        issue(f.path, e instanceof Error ? e.message : 'Choose this native value explicitly.');
      }
      return { ...check, targets: mapping.targets.map(key), status };
    });
  for (const f of fields)
    if (f.decision === 'use' && f.targets.some((t) => masked.has(t))) {
      f.status = 'needs_review';
      issue(
        f.path,
        'Another source correction or omission blocks an alias of this field. Review the native choice explicitly.'
      );
    }
  for (const [target, values] of all) {
    if (masked.has(target)) continue;
    if (values.some((v) => nativeDraftIdentity(v.value) !== nativeDraftIdentity(values[0].value))) {
      issue(target, 'Source aliases disagree. No value was selected automatically.');
      continue;
    }
    put(payload, values[0].target, values[0].value);
  }
  // Bad source ordering remains a review issue, never a silently reordered native route.
  const parsed = importNativePayload.safeParse(payload);
  if (!parsed.success)
    throw new Error(
      'The source route has incompatible structural fields. Review its route order before preparing a native draft.'
    );
  return { payload: parsed.data, projection: { fields, issues } };
}
