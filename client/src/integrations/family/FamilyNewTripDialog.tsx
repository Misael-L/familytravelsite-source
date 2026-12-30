import { CalendarDays, Camera, Image as ImageIcon, Plane, Search, Type, X } from 'lucide-react';
import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { unsplashImageUrlValid } from '../../../../supabase/functions/_shared/externalPhoto';
import { CustomDatePicker } from '../../components/shared/CustomDateTimePicker';
import CustomSelect from '../../components/shared/CustomSelect';
import { INPUT, LABEL, PANEL, TEXTAREA } from '../../components/shared/dialogParts';
import {
  DialogButton,
  DialogFooter,
  DialogHeader,
  DialogShell,
  DialogTile,
  NEUTRAL_TINT,
} from '../../components/shared/DialogShell';
import type { NewTripDraftRevision } from '../../db/newTripDraftRows';
import { useNetworkMode } from '../../hooks/useNetworkMode';
import { useSettingsStore } from '../../store/settingsStore';
import { OCCASION_KEYS } from './legacy/components/Trips/FamilyProposalFields';
import FamilyProposalHintChips from './legacy/components/Trips/FamilyProposalHintChips';
import type { CatalogCountryHit } from './legacy/data/supabase/catalogCountries';
import type { CatalogPlaceHit } from './legacy/data/supabase/catalogPlaces';

import type { FamilyPerson, TravelerPreset } from './legacy/data/supabase/familyRoster';
import { searchUnsplash, type UnsplashPhoto } from './legacy/data/supabase/unsplash';
import { useTranslation } from './legacy/i18n';
import { newTripDialogQualified } from './newTripCommandQualification';
import type { NewTripDraft } from './newTripDraftContract';
import { familyFrontend, type FamilyFrontendRepository } from './repository';
import { useNewTripCatalogues } from './useNewTripCatalogues';
import { useNewTripDialog } from './useNewTripDialog';
const steps = ['basics', 'countries', 'cities', 'notes', 'review'] as const;
type State = ReturnType<typeof useNewTripDialog>;
const pill = (on: boolean) =>
  `min-h-9 rounded-full border border-edge px-3 py-1.5 text-caption ${on ? 'bg-inverse text-inverse-text' : 'bg-surface-card text-content-muted'}`;
function Heading({ icon, title, hint }: { icon: ReactNode; title: string; hint: string }) {
  return (
    <div className="mb-3 flex items-start gap-3">
      <span aria-hidden className="rounded-xl bg-surface-tertiary p-2">
        {icon}
      </span>
      <div>
        <h3 className="m-0 font-semibold">{title}</h3>
        <p className="m-0 mt-1 text-caption text-content-muted">{hint}</p>
      </div>
    </div>
  );
}
function usePreview(image: State['image']) {
  const [value, setValue] = useState<{ image: State['image']; url: string }>();
  useEffect(() => {
    if (!image) return;
    const url = URL.createObjectURL(new Blob([image.bytes], { type: image.mime }));
    // A Blob URL is an external browser resource, created and revoked with this image.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setValue({ image, url });
    return () => URL.revokeObjectURL(url);
  }, [image]);
  return value?.image === image ? value.url : null;
}
export function FamilyNewTripDialog({
  onClose,
  onSubmitted,
  repo = familyFrontend,
}: {
  onClose: () => void;
  onSubmitted: (id: string) => void;
  repo?: FamilyFrontendRepository;
}) {
  const { t } = useTranslation(),
    defaultCurrency = useSettingsStore((s) => s.settings.default_currency) || 'USD',
    state = useNewTripDialog(repo, defaultCurrency),
    id = useId();
  const {
    hints,
    presets,
    roster,
    currencies,
    countries,
    places,
    placeCountries,
    setPlaceCountries,
    catalogError,
    setCatalogError,
    retryCatalog,
  } = useNewTripCatalogues(state);
  const d = state.draft,
    f = d?.fields;
  const k = (key: string) => t('dashboard.newTrip.' + key),
    disabled = newTripFormDisabled(state);
  const close = () => {
    if (state.expired) onClose();
    else void state.close(onClose);
  };
  const edit = (fields: Partial<NonNullable<typeof f>>) => {
    if (d) state.update({ ...d, fields: { ...d.fields, ...fields } });
  };
  const query = (key: 'cover' | 'country' | 'place', value: string) => {
    if (d) state.update({ ...d, queries: { ...d.queries, [key]: value } });
  };
  const go = (offset: number) => {
    if (d) {
      const next = steps[steps.indexOf(d.step) + offset];
      if (next) state.update({ ...d, step: next });
    }
  };
  const primaryCountry = (hit: CatalogCountryHit) => {
    if (!d) return;
    const next = newTripCountrySelection(d, hit, placeCountries);
    if (next) state.update(next);
    else setCatalogError(true);
  };
  const togglePlace = (hit: CatalogPlaceHit) => {
    if (!d) return;
    const on = d.fields.place_ids.includes(hit.id);
    state.update({
      ...d,
      fields: {
        ...d.fields,
        place_ids: on ? d.fields.place_ids.filter((x) => x !== hit.id) : [...d.fields.place_ids, hit.id],
      },
      labels: { ...d.labels, places: { ...d.labels.places, [hit.id]: hit.name } },
    });
    setPlaceCountries((m) => ({ ...m, [hit.id]: hit.countryId }));
  };
  const canContinue = newTripCanContinue(d);
  const footer = (
    <NewTripFooter
      state={state}
      close={close}
      go={go}
      canContinue={canContinue}
      catalogError={catalogError}
      currencies={currencies}
      onSubmitted={onSubmitted}
    />
  );
  return (
    <DialogShell
      labelledBy={id}
      width="wide"
      align="top"
      blocked={false}
      onClose={close}
      header={
        <DialogHeader
          labelId={id}
          tint={NEUTRAL_TINT}
          title={t('dashboard.propose.step.' + (d?.step ?? 'basics'))}
          onClose={close}
          tile={
            <DialogTile>
              <Plane size={18} />
            </DialogTile>
          }
        />
      }
      footer={footer}
      onPaste={(e) => {
        if (disabled) return;
        const file = Array.from(e.clipboardData.items)
          .find((i) => i.kind === 'file' && i.type.startsWith('image/'))
          ?.getAsFile();
        if (file) {
          e.preventDefault();
          void state.pickImage(file);
        }
      }}
    >
      <div className="min-w-0 space-y-4" data-new-trip-dialog="retained">
        {state.expired ? (
          <p role="status">{k('expired')}</p>
        ) : !newTripDialogQualified() ? (
          <p role="status">{k('unavailable')}</p>
        ) : (
          <>
            <NewTripNotices state={state} catalogError={catalogError} retryCatalog={retryCatalog} />
            {d && f && (
              <>
                <fieldset disabled={disabled} className="m-0 min-w-0 space-y-4 border-0 p-0">
                  {d.step === 'basics' && (
                    <NewTripBasics
                      state={state}
                      id={id}
                      roster={roster}
                      presets={presets}
                      currencies={currencies}
                      edit={edit}
                    />
                  )}
                  {d.step === 'countries' && (
                    <NewTripCountries
                      draft={d}
                      id={id}
                      countries={countries}
                      query={query}
                      primaryCountry={primaryCountry}
                      edit={edit}
                    />
                  )}
                  {d.step === 'cities' && (
                    <NewTripCities draft={d} id={id} places={places} query={query} togglePlace={togglePlace} />
                  )}
                  {d.step === 'notes' && (
                    <>
                      <label className={LABEL} htmlFor={id + '-notes'}>
                        {t('dashboard.propose.step.notes')}
                      </label>
                      <textarea
                        id={id + '-notes'}
                        rows={6}
                        className={TEXTAREA}
                        value={f.notes}
                        onChange={(e) => edit({ notes: e.target.value })}
                      />
                    </>
                  )}
                  {d.step === 'review' && <NewTripReview state={state} roster={roster} />}
                  {['countries', 'notes', 'review'].includes(d.step) && (
                    <FamilyProposalHintChips
                      hints={hints.filter((h) => h.countryId && f.country_ids.includes(h.countryId))}
                      selectedPlaceIds={f.place_ids}
                      onPlaceTap={(h) => {
                        if (h.kind === 'place' && h.countryId && f.country_ids.includes(h.countryId))
                          togglePlace({ id: h.entityId, name: h.name, countryId: h.countryId });
                      }}
                    />
                  )}
                </fieldset>
                {state.item && <NewTripRecovery state={state} onSubmitted={onSubmitted} />}
              </>
            )}
          </>
        )}
      </div>
    </DialogShell>
  );
}
function NewTripCover({ state, reviewOnly = false }: { state: State; reviewOnly?: boolean }) {
  const { t } = useTranslation(),
    { offline } = useNetworkMode(),
    input = useRef<HTMLInputElement>(null),
    [results, setResults] = useState<UnsplashPhoto[]>([]),
    [searching, setSearching] = useState(false),
    [failed, setFailed] = useState(false),
    [drag, setDrag] = useState(false),
    seq = useRef(0),
    d = state.draft,
    b = state.binding,
    local = usePreview(state.image);
  useEffect(
    () => () => {
      seq.current++;
    },
    [b, state.saved?.head.id]
  );
  if (!d) return null;
  const preview = d.cover.kind === 'external' ? d.cover.selection.image_url : d.cover.kind === 'upload' ? local : null;
  const search = async () => {
    if (!b || state.busy || offline) return;
    const n = ++seq.current;
    setSearching(true);
    setFailed(false);
    try {
      const rows = await b.read(() => searchUnsplash(d.queries.cover.trim() || d.fields.name.trim()));
      if (n === seq.current && b.current())
        setResults(
          rows.filter(
            (p) =>
              typeof p.id === 'string' &&
              /^[A-Za-z0-9_-]{1,64}$/.test(p.id) &&
              unsplashImageUrlValid(p.url) &&
              unsplashImageUrlValid(p.thumb)
          )
        );
    } catch {
      if (n === seq.current && b.current()) setFailed(true);
    } finally {
      if (n === seq.current && b.current()) setSearching(false);
    }
  };
  return (
    <div className="space-y-3">
      {preview && (
        <div className="relative h-[110px] overflow-hidden rounded-xl">
          <img src={preview} alt="" className="h-full w-full object-cover" />
          {!reviewOnly && !state.locked && (
            <div className="absolute bottom-2 end-2 flex gap-2">
              <button className={pill(false)} onClick={() => input.current?.click()}>
                {t('common.change')}
              </button>
              <button
                className={pill(false)}
                aria-label={t('common.clear')}
                onClick={() => state.update({ ...d, cover: { kind: 'none' } })}
              >
                <X size={14} />
              </button>
            </div>
          )}
        </div>
      )}
      {d.cover.kind === 'external' && (
        <p className="text-caption text-content-muted">
          <a href={d.cover.selection.author.profile_url} target="_blank" rel="noopener noreferrer">
            {d.cover.selection.author.name}
          </a>
          {' · '}
          <a href={d.cover.selection.photo_url} target="_blank" rel="noopener noreferrer">
            Unsplash
          </a>
        </p>
      )}
      {!reviewOnly && (
        <>
          <input
            ref={input}
            className="hidden"
            type="file"
            accept="image/jpeg,image/png,image/webp,image/gif,image/avif,image/heic,image/heif,.heic,.heif"
            aria-label={t('dashboard.addCoverImage')}
            onChange={(e) => {
              const file = e.target.files?.[0];
              e.target.value = '';
              if (file) void state.pickImage(file);
            }}
          />
          {!preview && (
            <button
              type="button"
              className={`flex min-h-11 w-full items-center justify-center gap-2 rounded-[10px] border-[1.5px] border-dashed px-3 text-caption ${drag ? 'border-accent bg-accent-subtle' : 'border-edge text-content-muted'}`}
              onClick={() => input.current?.click()}
              onDragOver={(e) => {
                if (e.dataTransfer.types.includes('Files')) {
                  e.preventDefault();
                  setDrag(true);
                }
              }}
              onDragLeave={() => setDrag(false)}
              onDrop={(e) => {
                e.preventDefault();
                setDrag(false);
                const file = e.dataTransfer.files[0];
                if (file) void state.pickImage(file);
              }}
            >
              <Camera size={14} />
              {t('dashboard.addCoverImage')}
            </button>
          )}
          <div className="grid grid-cols-[minmax(0,1fr)_auto] gap-2 max-[419px]:grid-cols-1">
            <input
              className={INPUT}
              aria-label={t('dashboard.unsplashSearchPlaceholder')}
              value={d.queries.cover}
              onChange={(e) => state.update({ ...d, queries: { ...d.queries, cover: e.target.value } })}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  void search();
                }
              }}
              placeholder={t('dashboard.unsplashSearchPlaceholder')}
            />
            <DialogButton
              variant="primary"
              icon={<Search size={14} />}
              disabled={offline || searching || (!d.queries.cover.trim() && !d.fields.name.trim())}
              onClick={() => void search()}
            >
              {t('dashboard.searchUnsplash')}
            </DialogButton>
          </div>
          {failed && <p role="alert">{t('dashboard.newTrip.photoError')}</p>}
          <div className="grid grid-cols-3 gap-2">
            {results.map((p) => (
              <button
                key={p.id}
                className="relative h-20 overflow-hidden rounded-lg border border-edge"
                aria-label={t('dashboard.useUnsplashPhoto', { photographer: p.photographer || 'Unsplash' })}
                onClick={() => {
                  setResults([]);
                  void state.pickPhoto(p.id);
                }}
              >
                <img src={p.thumb} alt={p.description || ''} className="h-full w-full object-cover" />
                <span className="absolute inset-x-0 bottom-0 truncate bg-photo-overlay px-1 py-1 text-caption text-photo-overlay-text">
                  {p.photographer}
                </span>
              </button>
            ))}
          </div>
        </>
      )}
    </div>
  );
}
function NewTripRecovery({ state, onSubmitted }: { state: State; onSubmitted: (id: string) => void }) {
  const { t } = useTranslation(),
    { offline } = useNetworkMode(),
    v = state.item;
  if (!v) return null;
  const k = (s: string) => t('dashboard.newTrip.' + s),
    c = v.state.creation,
    sameSession = v.original.command.scope.session_id === state.binding?.scope.session_id,
    disabled = state.busy || state.saving || offline;
  return (
    <section className={PANEL} aria-label={t('dashboard.propose.step.review')}>
      <p role="status">{k(c.status)}</p>
      <NewTripOriginalReview state={state} />
      {!sameSession && <p role="status">{k('oldSession')}</p>}
      <div className="mt-3 flex flex-wrap gap-2">
        {['prepared', 'unconfirmed'].includes(c.status) && (
          <>
            <DialogButton
              disabled={disabled || !sameSession || c.stopRequested || (c.attempted && !c.retryReady)}
              onClick={() => void state.recover('sendCreation')}
            >
              {k('retry')}
            </DialogButton>
            <DialogButton disabled={disabled} onClick={() => void state.recover('inspectCreation')}>
              {k('inspect')}
            </DialogButton>
            <DialogButton disabled={disabled} onClick={() => void state.recover('cancelCreation')}>
              {k('stop')}
            </DialogButton>
            {v.tip.sequence === 0 && (
              <DialogButton disabled={state.busy || state.saving} onClick={() => void state.recover('withdraw')}>
                {k('withdraw')}
              </DialogButton>
            )}
          </>
        )}
        <NewTripCoverRecovery state={state} />
        {c.status === 'committed' &&
          (v.original.command.cover.kind !== 'upload' || ['applied', 'cancelled'].includes(v.state.cover.status)) && (
            <DialogButton
              variant="primary"
              disabled={state.busy || state.saving}
              onClick={() => void state.finish(onSubmitted)}
            >
              {k('finish')}
            </DialogButton>
          )}
      </div>
    </section>
  );
}

function NewTripBasics({
  state,
  id,
  roster,
  presets,
  currencies,
  edit,
}: {
  state: State;
  id: string;
  roster: FamilyPerson[];
  presets: TravelerPreset[];
  currencies: string[];
  edit: (fields: Partial<NewTripDraft['fields']>) => void;
}) {
  const { t } = useTranslation();
  const d = state.draft,
    b = state.binding;
  if (!d) return null;
  const f = d.fields;
  return (
    <div className="grid min-w-0 items-start gap-4 md:grid-cols-2">
      <div className="min-w-0 space-y-4">
        <section className={PANEL}>
          <Heading
            icon={<ImageIcon size={16} />}
            title={t('dashboard.coverImage')}
            hint={t('dashboard.propose.coverHint')}
          />
          <NewTripCover state={state} />
        </section>
        <section className={PANEL}>
          <Heading
            icon={<Type size={16} />}
            title={t('dashboard.propose.nameAndDescription')}
            hint={t('dashboard.propose.aboutHint')}
          />
          <label className={LABEL} htmlFor={id + '-name'}>
            {t('dashboard.tripTitle')} *
          </label>
          <input
            id={id + '-name'}
            className={INPUT}
            value={f.name}
            onChange={(e) => edit({ name: e.target.value })}
            placeholder={t('dashboard.tripTitlePlaceholder')}
          />
          <label className={LABEL} htmlFor={id + '-description'}>
            {t('dashboard.tripDescription')}
          </label>
          <textarea
            id={id + '-description'}
            className={TEXTAREA}
            rows={3}
            value={f.notes}
            onChange={(e) => edit({ notes: e.target.value })}
            placeholder={t('dashboard.tripDescriptionPlaceholder')}
          />
        </section>
      </div>
      <section className={PANEL}>
        <Heading
          icon={<CalendarDays size={16} />}
          title={t('dashboard.hero.tripDates')}
          hint={t('dashboard.propose.whenHint')}
        />
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className={LABEL}>{t('dashboard.startDate')}</label>
            <CustomDatePicker
              value={f.start_date}
              onChange={(start_date) => edit({ start_date })}
              ariaLabel={t('dashboard.startDate')}
              placeholder={t('dashboard.startDate')}
            />
          </div>
          <div>
            <label className={LABEL}>{t('dashboard.endDate')}</label>
            <CustomDatePicker
              value={f.end_date}
              onChange={(end_date) => edit({ end_date })}
              ariaLabel={t('dashboard.endDate')}
              placeholder={t('dashboard.endDate')}
            />
          </div>
        </div>
        {(!f.start_date || !f.end_date) && (
          <>
            <label className={LABEL} htmlFor={id + '-days'}>
              {t('dashboard.dayCount')}
            </label>
            <input
              id={id + '-days'}
              className={INPUT}
              type="number"
              min={1}
              max={3660}
              value={f.day_count}
              onChange={(e) => edit({ day_count: e.target.value === '' ? '' : Number(e.target.value) })}
            />
            <p className="text-caption text-content-muted">{t('dashboard.dayCountHint')}</p>
          </>
        )}
        <label className={LABEL}>{t('dashboard.currency')}</label>
        <CustomSelect
          ariaLabel={t('dashboard.currency')}
          searchable
          value={f.currency_code ?? ''}
          options={currencies.map((code) => ({ value: code, label: code }))}
          onChange={(code) => edit({ currency_code: String(code) })}
          disabled={!currencies.length}
        />
        <label className={LABEL}>{t('dashboard.propose.occasion')}</label>
        <div className="flex flex-wrap gap-2">
          {(['trip', 'vacation', 'weekend', 'other'] as const).map((value) => (
            <button
              key={value}
              className={pill(f.occasion === value)}
              aria-pressed={f.occasion === value}
              onClick={() => edit({ occasion: value })}
            >
              {t(OCCASION_KEYS[value])}
            </button>
          ))}
        </div>
        <label className={LABEL}>{t('trips.reminder')}</label>
        <div className="flex flex-wrap gap-2">
          {[0, 1, 3, 9].map((n) => (
            <button
              key={n}
              className={pill(!d.custom_reminder && f.reminder_days === n)}
              onClick={() => state.update({ ...d, custom_reminder: false, fields: { ...f, reminder_days: n } })}
            >
              {n === 0 ? t('trips.reminderNone') : `${n} ${t(n === 1 ? 'trips.reminderDay' : 'trips.reminderDays')}`}
            </button>
          ))}
          <button className={pill(d.custom_reminder)} onClick={() => state.update({ ...d, custom_reminder: true })}>
            {t('trips.reminderCustom')}
          </button>
        </div>
        {d.custom_reminder && (
          <input
            aria-label={t('trips.reminderDaysBefore')}
            className={INPUT}
            type="number"
            min={0}
            max={30}
            value={f.reminder_days}
            onChange={(e) => edit({ reminder_days: e.target.value === '' ? '' : Number(e.target.value) })}
          />
        )}
        <label className={LABEL}>{t('dashboard.propose.travelers')}</label>
        {presets.length > 0 && (
          <div className="flex flex-wrap gap-2">
            {presets.map((group) => (
              <button
                key={group.id}
                className={pill(false)}
                onClick={() =>
                  edit({
                    traveler_person_ids: [
                      ...new Set([...f.traveler_person_ids, ...group.personIds, b?.scope.person_id ?? '']),
                    ].filter(Boolean),
                  })
                }
              >
                {group.name}
              </button>
            ))}
          </div>
        )}
        <div className="flex flex-wrap gap-2">
          {Array.from(new Set([...f.traveler_person_ids, ...roster.map((p) => p.personId)])).map((person) => {
            const on = f.traveler_person_ids.includes(person),
              label =
                person === b?.scope.person_id
                  ? t('dashboard.propose.you')
                  : (roster.find((p) => p.personId === person)?.displayName ?? d.labels.travelers[person] ?? person);
            return (
              <button
                key={person}
                className={pill(on)}
                aria-pressed={on}
                disabled={person === b?.scope.person_id}
                onClick={() =>
                  state.update({
                    ...d,
                    fields: {
                      ...f,
                      traveler_person_ids: on
                        ? f.traveler_person_ids.filter((p) => p !== person)
                        : [...f.traveler_person_ids, person],
                    },
                    labels: { ...d.labels, travelers: { ...d.labels.travelers, [person]: label } },
                  })
                }
              >
                {label}
              </button>
            );
          })}
        </div>
      </section>
    </div>
  );
}

function NewTripCountries({
  draft: d,
  id,
  countries,
  query,
  primaryCountry,
  edit,
}: {
  draft: NewTripDraft;
  id: string;
  countries: CatalogCountryHit[];
  query: (key: 'cover' | 'country' | 'place', value: string) => void;
  primaryCountry: (hit: CatalogCountryHit) => void;
  edit: (fields: Partial<NewTripDraft['fields']>) => void;
}) {
  const { t } = useTranslation(),
    f = d.fields;
  return (
    <>
      <label className={LABEL} htmlFor={id + '-countries'}>
        {t('dashboard.propose.searchCountries')}
      </label>
      <input
        id={id + '-countries'}
        className={INPUT}
        value={d.queries.country}
        onChange={(e) => query('country', e.target.value)}
      />
      <ul className="space-y-2">
        {[
          ...f.country_ids.map(
            (key) =>
              countries.find((c) => c.id === key) ?? {
                id: key,
                name: d.labels.countries[key] ?? key,
                iso2: null,
              }
          ),
          ...countries.filter((c) => !f.country_ids.includes(c.id)),
        ].map((c) => (
          <li key={c.id} className="flex gap-2">
            <button
              className={pill(f.country_ids.includes(c.id))}
              aria-pressed={f.country_ids.includes(c.id)}
              onClick={() => primaryCountry(c)}
            >
              {c.name}
            </button>
            {f.country_ids.includes(c.id) && (
              <button
                className={pill(f.primary_country_id === c.id)}
                onClick={() => edit({ primary_country_id: c.id })}
              >
                {t(f.primary_country_id === c.id ? 'dashboard.propose.primary' : 'dashboard.propose.makePrimary')}
              </button>
            )}
          </li>
        ))}
      </ul>
    </>
  );
}

function NewTripCities({
  draft: d,
  id,
  places,
  query,
  togglePlace,
}: {
  draft: NewTripDraft;
  id: string;
  places: CatalogPlaceHit[];
  query: (key: 'cover' | 'country' | 'place', value: string) => void;
  togglePlace: (hit: CatalogPlaceHit) => void;
}) {
  const { t } = useTranslation(),
    f = d.fields;
  return (
    <>
      <label className={LABEL} htmlFor={id + '-cities'}>
        {t('dashboard.propose.searchCities')}
      </label>
      <input
        id={id + '-cities'}
        className={INPUT}
        value={d.queries.place}
        onChange={(e) => query('place', e.target.value)}
      />
      <ul className="space-y-2">
        {[
          ...f.place_ids.map(
            (key) =>
              places.find((p) => p.id === key) ?? {
                id: key,
                name: d.labels.places[key] ?? key,
                countryId: null,
              }
          ),
          ...places.filter((p) => !f.place_ids.includes(p.id)),
        ].map((p) => (
          <li key={p.id}>
            <button
              className={pill(f.place_ids.includes(p.id))}
              aria-pressed={f.place_ids.includes(p.id)}
              onClick={() => togglePlace(p)}
            >
              {p.name}
            </button>
          </li>
        ))}
      </ul>
    </>
  );
}

function NewTripReview({ state, roster }: { state: State; roster: FamilyPerson[] }) {
  const { t } = useTranslation(),
    d = state.draft;
  if (!d) return null;
  const f = d.fields;
  const k = (s: string) => t('dashboard.newTrip.' + s);
  return (
    <>
      <dl className="space-y-3">
        <dt className={LABEL}>{t('dashboard.tripTitle')}</dt>
        <dd>{f.name}</dd>
        <dt className={LABEL}>{t('dashboard.hero.tripDates')}</dt>
        <dd>
          {f.start_date || f.end_date
            ? `${f.start_date || '…'} – ${f.end_date || '…'}`
            : `${f.day_count} ${t('trips.reminderDays')}`}
        </dd>
        <dt className={LABEL}>{t('dashboard.currency')}</dt>
        <dd>{f.currency_code}</dd>
        <dt className={LABEL}>{t('dashboard.propose.step.countries')}</dt>
        <dd>{f.country_ids.map((c) => d.labels.countries[c] ?? c).join(', ')}</dd>
        <dt className={LABEL}>{t('dashboard.propose.step.cities')}</dt>
        <dd>{f.place_ids.map((p) => d.labels.places[p] ?? p).join(', ')}</dd>
        <dt className={LABEL}>{t('dashboard.propose.travelers')}</dt>
        <dd>
          {f.traveler_person_ids
            .map((p) => roster.find((r) => r.personId === p)?.displayName ?? d.labels.travelers[p] ?? p)
            .join(', ')}
        </dd>
        <dt className={LABEL}>{t('dashboard.tripDescription')}</dt>
        <dd className="whitespace-pre-wrap">{f.notes}</dd>
      </dl>
      <NewTripCover state={state} reviewOnly />
      {!state.canReview() && <p role="status">{k('invalidReview')}</p>}
    </>
  );
}

function NewTripFooter({
  state,
  close,
  go,
  canContinue,
  catalogError,
  currencies,
  onSubmitted,
}: {
  state: State;
  close: () => void;
  go: (offset: number) => void;
  canContinue: boolean;
  catalogError: boolean;
  currencies: string[];
  onSubmitted: (id: string) => void;
}) {
  const { t } = useTranslation(),
    { offline } = useNetworkMode(),
    d = state.draft,
    f = d?.fields,
    k = (s: string) => t('dashboard.newTrip.' + s),
    disabled = newTripFormDisabled(state);
  return (
    <DialogFooter>
      <div className="flex w-full flex-wrap items-center gap-2">
        <p role="status" className="me-auto basis-full text-caption text-content-muted sm:basis-auto">
          {d && t('dashboard.propose.stepOf', { current: steps.indexOf(d.step) + 1, total: steps.length })}
          {' · '}
          {state.busy
            ? t('common.saving')
            : state.saving
              ? k('savingDraft')
              : state.saved
                ? k('savedDraft')
                : t('common.loading')}
        </p>
        <DialogButton onClick={close}>{t('common.close')}</DialogButton>
        {d && !state.locked && (
          <>
            <DialogButton onClick={() => go(-1)} disabled={disabled || d.step === 'basics'}>
              {t('common.back')}
            </DialogButton>
            {d.step === 'review' ? (
              <DialogButton
                variant="primary"
                disabled={
                  disabled ||
                  offline ||
                  !state.canReview() ||
                  catalogError ||
                  !currencies.includes(f?.currency_code ?? '')
                }
                onClick={() => void state.submit(onSubmitted)}
              >
                {t('dashboard.propose.submit')}
              </DialogButton>
            ) : (
              <DialogButton variant="primary" disabled={disabled || !canContinue} onClick={() => go(1)}>
                {t('dashboard.propose.continue')}
              </DialogButton>
            )}
          </>
        )}
      </div>
    </DialogFooter>
  );
}

function NewTripOriginalReview({ state }: { state: State }) {
  const { t } = useTranslation(),
    v = state.item,
    b = state.binding,
    original = v?.original;
  const [details, setDetails] = useState<{ key: string; revision: NewTripDraftRevision; image: State['image'] } | null>(
      null
    ),
    [failed, setFailed] = useState(false);
  const id = original?.id,
    draftId = original?.draftId,
    revision = original?.draftRevision,
    digest = original?.draftSha256,
    hash = original?.command.cover.kind === 'upload' ? original.command.cover.sha256 : null;
  const preview = usePreview(details?.image ?? null);
  useEffect(() => {
    if (!b || !id || !draftId || !revision || !digest) return;
    let alive = true;
    void (async () => {
      try {
        const row = await b.revision(draftId, revision);
        b.check();
        if (row.sha256 !== digest) throw Error('Original reference changed');
        const image =
          hash && row.draft.cover.kind === 'upload'
            ? { bytes: await b.image(draftId, hash), mime: row.draft.cover.mime_type }
            : null;
        b.check();
        if (alive) {
          setDetails({ key: id, revision: row, image });
          setFailed(false);
        }
      } catch {
        if (alive && b.current()) setFailed(true);
      }
    })();
    return () => {
      alive = false;
    };
  }, [b, id, draftId, revision, digest, hash]);
  if (!v) return null;
  const f = v.original.command.fields,
    row = details?.key === id ? details.revision : undefined;
  const photo = row?.draft.cover.kind === 'external' ? row.draft.cover.selection : null;
  const values = newTripOriginalValues(f, row, b?.scope.person_id, t);
  return (
    <div className="space-y-3">
      <dl className="space-y-2">
        {values.map(([key, value]) => (
          <div key={key}>
            <dt className={LABEL}>{t(key)}</dt>
            <dd className="whitespace-pre-wrap break-words">{value}</dd>
          </div>
        ))}
      </dl>
      {photo && (
        <>
          <img className="h-24 w-full rounded-xl object-cover" src={photo.image_url} alt="" />
          <p>
            <a href={photo.author.profile_url} target="_blank" rel="noopener noreferrer">
              {photo.author.name}
            </a>
            {' · '}
            <a href={photo.photo_url} target="_blank" rel="noopener noreferrer">
              Unsplash
            </a>
          </p>
        </>
      )}
      {preview && hash && <img className="h-24 w-full rounded-xl object-cover" src={preview} alt="" />}
      {failed && <p role="status">{t('dashboard.newTrip.actionError')}</p>}
    </div>
  );
}

function NewTripDraftChooser({ state }: { state: State }) {
  const { t } = useTranslation(),
    k = (key: string) => t('dashboard.newTrip.' + key);
  return (
    <div className="flex flex-wrap gap-2">
      <label className={LABEL}>
        {k('savedDrafts')}
        <select
          className={INPUT}
          disabled={state.busy || state.saving}
          value={state.saved?.head.id ?? ''}
          onChange={(e) => void state.choose(e.target.value)}
        >
          {state.choices
            .filter((c) => !c.head.archived)
            .map((c) => (
              <option key={c.head.id} value={c.head.id}>
                {c.revision.draft.fields.name || k('untitled')}
              </option>
            ))}
        </select>
      </label>
      <DialogButton onClick={() => void state.start()} disabled={state.busy || state.saving}>
        {k('newDraft')}
      </DialogButton>
    </div>
  );
}

function newTripCanContinue(d: State['draft']) {
  const f = d?.fields;
  return (
    !!d &&
    (d.step === 'basics'
      ? !!f?.name.trim() &&
        !!f.currency_code &&
        (!!f.start_date && !!f.end_date
          ? f.start_date <= f.end_date
          : typeof f.day_count === 'number' && f.day_count >= 1 && f.day_count <= 3660)
      : d.step === 'countries'
        ? !!f?.country_ids.length
        : true)
  );
}

function newTripCountrySelection(
  d: NewTripDraft,
  hit: CatalogCountryHit,
  placeCountries: Record<string, string | null>
) {
  const on = d.fields.country_ids.includes(hit.id);
  if (on && d.fields.place_ids.some((p) => !Object.prototype.hasOwnProperty.call(placeCountries, p))) {
    return null;
  }
  const ids = on ? d.fields.country_ids.filter((x) => x !== hit.id) : [...d.fields.country_ids, hit.id],
    selectedPlaces = on ? d.fields.place_ids.filter((p) => placeCountries[p] !== hit.id) : d.fields.place_ids;
  return {
    ...d,
    fields: {
      ...d.fields,
      country_ids: ids,
      place_ids: selectedPlaces,
      primary_country_id:
        d.fields.primary_country_id && ids.includes(d.fields.primary_country_id)
          ? d.fields.primary_country_id
          : (ids[0] ?? null),
    },
    labels: { ...d.labels, countries: { ...d.labels.countries, [hit.id]: hit.name } },
  };
}

function newTripFormDisabled(state: State) {
  return state.busy || state.locked || state.expired || !state.loaded;
}

function NewTripCoverRecovery({ state }: { state: State }) {
  const { t } = useTranslation(),
    { offline } = useNetworkMode(),
    v = state.item;
  if (!v || v.state.creation.status !== 'committed' || v.original.command.cover.kind !== 'upload') return null;
  const image = v.state.cover,
    sameSession = v.original.command.scope.session_id === state.binding?.scope.session_id,
    disabled = state.busy || state.saving || offline,
    k = (key: string) => t('dashboard.newTrip.' + key);
  return (
    <>
      <p role="status">
        {k(
          image.status === 'applied'
            ? 'coverApplied'
            : image.status === 'cancelled'
              ? 'coverCancelled'
              : image.status === 'ready'
                ? 'coverReady'
                : 'coverUnknown'
        )}
      </p>
      {['ready', 'unconfirmed'].includes(image.status) && (
        <>
          <DialogButton
            disabled={disabled || !sameSession || image.stopRequested || (image.attempted && !image.retryReady)}
            onClick={() => void state.recover('sendCover')}
          >
            {k('upload')}
          </DialogButton>
          <DialogButton disabled={disabled} onClick={() => void state.recover('inspectCover')}>
            {k('inspectCover')}
          </DialogButton>
          <DialogButton disabled={disabled} onClick={() => void state.recover('cancelCover')}>
            {k('stopCover')}
          </DialogButton>
        </>
      )}
    </>
  );
}

function newTripOriginalValues(
  f: NonNullable<State['item']>['original']['command']['fields'],
  row: NewTripDraftRevision | undefined,
  person: string | undefined,
  t: ReturnType<typeof useTranslation>['t']
) {
  return [
    ['dashboard.tripTitle', f.name],
    ['dashboard.propose.occasion', t(OCCASION_KEYS[f.occasion])],
    ['dashboard.hero.tripDates', `${f.start_date ?? '…'} – ${f.end_date ?? '…'}`],
    ['dashboard.dayCount', String(f.day_count)],
    ['dashboard.currency', f.currency_code],
    ['trips.reminder', String(f.reminder_days)],
    ['dashboard.propose.step.countries', f.country_ids.map((x) => row?.draft.labels.countries[x] ?? x).join(', ')],
    ['dashboard.propose.step.cities', f.place_ids.map((x) => row?.draft.labels.places[x] ?? x).join(', ')],
    [
      'dashboard.propose.travelers',
      f.traveler_person_ids
        .map((x) => (x === person ? t('dashboard.propose.you') : (row?.draft.labels.travelers[x] ?? x)))
        .join(', '),
    ],
    ['dashboard.tripDescription', f.notes ?? ''],
  ];
}

function NewTripNotices({
  state,
  catalogError,
  retryCatalog,
}: {
  state: State;
  catalogError: boolean;
  retryCatalog: () => void;
}) {
  const { t } = useTranslation(),
    k = (key: string) => t('dashboard.newTrip.' + key);
  return (
    <>
      {' '}
      {!state.loaded && <p role="status">{t('common.loading')}</p>}
      {state.error && (
        <div role="alert">
          <p>{k(state.saveError ? 'saveError' : 'actionError')}</p>
          {state.saveError && (
            <DialogButton onClick={state.retrySave} disabled={state.busy}>
              {k('retrySave')}
            </DialogButton>
          )}
        </div>
      )}
      {catalogError && (
        <div role="alert">
          <p>{k('catalogError')}</p>
          <DialogButton onClick={retryCatalog}>{t('common.retry')}</DialogButton>
        </div>
      )}
      {state.loaded && <NewTripDraftChooser state={state} />}
    </>
  );
}
