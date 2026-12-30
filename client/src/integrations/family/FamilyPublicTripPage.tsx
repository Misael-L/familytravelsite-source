import { lazy, Suspense, useEffect, useState } from 'react';
import { useParams } from 'react-router';
import type {
  PublicMedia,
  PublicRow,
  PublicTripDocument,
  Section,
} from '../../../../supabase/functions/public-trip/projection';
import { useNetworkMode } from '../../hooks/useNetworkMode';
import { useTranslation } from '../../i18n';
import { getSupabaseUrl } from './legacy/data/supabase/env';
import { PublicTripExternalCover } from './PublicTripExternalCover';
import { createPublicTripReader, PublicTripReadError } from './publicTripReader';
const PublicMap = lazy(() => import('../../pages/sharedTrip/SharedMap').then((m) => ({ default: m.SharedMap })));
type Reader = ReturnType<typeof createPublicTripReader>;
const button =
  'min-h-[44px] rounded-lg border border-edge-secondary bg-surface-card px-3 py-2 text-content disabled:opacity-50';
/** Source/token changes remount the memory-only projection and retire all image readers. */
export function FamilyPublicTripPage() {
  const { token = '' } = useParams<{ token: string }>();
  return <PublicPage key={getSupabaseUrl() + ':' + token} token={token} />;
}
function PublicPage({ token }: { token: string }) {
  const { t } = useTranslation(),
    { offline } = useNetworkMode();
  const [attempt, setAttempt] = useState(0),
    [loading, setLoading] = useState(true);
  const [value, setValue] = useState<{ reader: Reader; document: PublicTripDocument } | null>(null);
  const [error, setError] = useState<'expired' | 'changed' | 'unavailable' | null>(null);
  useEffect(() => {
    let live = true;
    let reader: Reader | undefined;
    setLoading(true);
    setValue(null);
    setError(null);
    void (async () => {
      try {
        reader = createPublicTripReader(token, () => live);
        const document = await reader.read();
        if (live) setValue({ reader, document });
      } catch (e) {
        if (live) setError(e instanceof PublicTripReadError ? e.kind : 'unavailable');
      } finally {
        if (live) setLoading(false);
      }
    })();
    return () => {
      live = false;
      reader?.retire();
    };
  }, [token, attempt, offline]);
  return (
    <main className="mx-auto min-h-screen max-w-6xl space-y-6 bg-surface-secondary px-5 py-8 text-content">
      {loading && <p role="status">{t('common.loading')}</p>}
      {error && (
        <section role="alert">
          <p>{t('share.public.' + error)}</p>
          <button
            type="button"
            className={button}
            disabled={loading || offline}
            onClick={() => setAttempt((n) => n + 1)}
          >
            {t('share.public.retry')}
          </button>
        </section>
      )}
      {value && !offline && <PublicDocument document={value.document} reader={value.reader} />}
    </main>
  );
}
function Media({ reader, media, title }: { reader: Reader; media: PublicMedia; title: string }) {
  const { t } = useTranslation();
  const [attempt, setAttempt] = useState(0),
    [url, setUrl] = useState<string | null>(null),
    [failed, setFailed] = useState(false);
  useEffect(() => {
    if (!attempt) return;
    let live = true,
      owned: string | undefined;
    setUrl(null);
    setFailed(false);
    void reader
      .image(media)
      .then((blob) => {
        if (!live) return;
        owned = URL.createObjectURL(blob);
        setUrl(owned);
      })
      .catch(() => {
        if (live) setFailed(true);
      });
    return () => {
      live = false;
      if (owned) URL.revokeObjectURL(owned);
    };
  }, [reader, media.kind, media.id, attempt]);
  return (
    <div>
      {url ? (
        <img src={url} alt={title} className="max-h-96 max-w-full rounded-xl" referrerPolicy="no-referrer" />
      ) : (
        <button type="button" className={button} onClick={() => setAttempt((n) => n + 1)}>
          {t('share.public.loadImage')}
        </button>
      )}
      {failed && <p role="status">{t('share.public.imageUnavailable')}</p>}
    </div>
  );
}
const fields: Record<Section, string[]> = {
  days: ['title', 'civil_day'],
  locations: ['name', 'description', 'address', 'website', 'phone'],
  visits: ['activity', 'day_id', 'location_id', 'notes', 'starts_at', 'ends_at', 'time_zone', 'duration_minutes'],
  day_notes: ['day_id', 'body', 'detail'],
  bookings: [
    'title',
    'type',
    'status',
    'start_day_id',
    'end_day_id',
    'starts_at',
    'ends_at',
    'start_date',
    'end_date',
    'time_zone',
    'notes',
  ],
  booking_endpoints: ['reservation_id', 'role', 'sequence', 'name', 'code', 'local_date', 'local_time', 'time_zone'],
  booking_events: [
    'reservation_id',
    'event_kind',
    'date_kind',
    'day_id',
    'local_time',
    'utc_offset_seconds',
    'time_zone',
  ],
  stays: [
    'name',
    'address',
    'location_id',
    'arrival_date',
    'departure_date',
    'arrival_day_id',
    'departure_day_id',
    'check_in_time',
    'check_in_window_end',
    'check_in_window_end_day_offset',
    'check_out_time',
    'time_zone',
  ],
  packing: ['name', 'quantity', 'packed_quantity', 'checked', 'category'],
  budget: ['name', 'category', 'exchange_rate'],
  discussion: ['author_name', 'body', 'created_at'],
};
/** Integer decimal formatting preserves values above Number.MAX_SAFE_INTEGER. */
export function publicMinorAmount(row: PublicRow) {
  const raw = String(row.total_minor),
    unit = Number(row.currency_minor_unit),
    negative = raw.startsWith('-');
  const digits = (negative ? raw.slice(1) : raw).padStart(unit + 1, '0');
  return (
    (negative ? '-' : '') +
    (unit ? digits.slice(0, -unit) + '.' + digits.slice(-unit) : digits) +
    ' ' +
    String(row.currency_code)
  );
}
function safeWebsite(raw: unknown) {
  try {
    const u = new URL(String(raw));
    return ['https:', 'http:'].includes(u.protocol) && !u.username && !u.password ? u.href : null;
  } catch {
    return null;
  }
}
function PublicDocument({ document: d, reader }: { document: PublicTripDocument; reader: Reader }) {
  const { t } = useTranslation();
  const sections = Object.keys(fields) as Section[];
  const scalar = (key: string, value: unknown): string => {
    if (value === null || value === undefined) return '';
    if (key === 'checked') return t(value ? 'share.public.packed' : 'share.public.unpacked');
    if (['day_id', 'start_day_id', 'end_day_id', 'arrival_day_id', 'departure_day_id'].includes(key)) {
      const day = d.sections.days.find((v) => v.id === value);
      return day ? t('share.public.dayNumber', { n: Number(day.day_index) }) : '';
    }
    if (key === 'location_id') return String(d.sections.locations.find((v) => v.id === value)?.name ?? '');
    if (key === 'reservation_id') return String(d.sections.bookings.find((v) => v.id === value)?.title ?? '');
    return String(value);
  };
  const places = d.sections.locations.flatMap((p, i) =>
    p.latitude === null
      ? []
      : [
          {
            id: i + 1,
            name: String(p.name),
            lat: Number(p.latitude),
            lng: Number(p.longitude),
            category: p.category as { color: string | null; icon: string | null } | null,
          },
        ]
  );
  return (
    <>
      <header>
        <h1 className="break-words text-3xl font-bold">{d.trip.title}</h1>
        <p>{t('share.public.readOnly')}</p>
        {(d.trip.start_at || d.trip.end_at) && (
          <p>
            {d.trip.start_at} – {d.trip.end_at}
          </p>
        )}
      </header>
      <PublicTripExternalCover document={d} />
      {d.trip.cover_media && <Media reader={reader} media={d.trip.cover_media} title={d.trip.title} />}
      {d.permissions.share_map && places.length > 0 && (
        <Suspense fallback={<p>{t('common.loading')}</p>}>
          <PublicMap places={places} line={[]} orderByPlace={{}} days={[]} selectedDay={null} onSelectDay={() => {}} />
        </Suspense>
      )}
      {sections
        .filter((section) => d.sections[section].length > 0)
        .map((section) => (
          <section key={section} aria-label={t('share.public.' + section)} className="space-y-3">
            <h2 className="text-xl font-semibold">{t('share.public.' + section)}</h2>
            {d.sections[section].map((row, index) => (
              <article
                className="break-words rounded-xl border border-edge-secondary bg-surface-card p-4"
                key={String(row.id ?? index)}
              >
                {section === 'days' && (
                  <h3 className="font-semibold">{t('share.public.dayNumber', { n: Number(row.day_index) })}</h3>
                )}
                <dl className="grid grid-cols-[minmax(0,1fr)_minmax(0,3fr)] gap-2">
                  {fields[section]
                    .filter((key) => scalar(key, row[key]) !== '')
                    .map((key) => (
                      <div className="contents" key={key}>
                        <dt className="text-content-muted">{t('share.public.field.' + key)}</dt>
                        <dd className="m-0 whitespace-pre-wrap">
                          {key === 'website' && safeWebsite(row[key]) ? (
                            <a href={safeWebsite(row[key])!} target="_blank" rel="noopener noreferrer">
                              {scalar(key, row[key])}
                            </a>
                          ) : (
                            scalar(key, row[key])
                          )}
                        </dd>
                      </div>
                    ))}
                  {section === 'budget' && (
                    <>
                      <dt>{t('share.public.amount')}</dt>
                      <dd className="m-0">{publicMinorAmount(row)}</dd>
                    </>
                  )}
                </dl>
                {section === 'locations' && row.media && (
                  <Media reader={reader} media={row.media as PublicMedia} title={String(row.name)} />
                )}
              </article>
            ))}
          </section>
        ))}
    </>
  );
}
