import { TRIP_COVER_MIME } from '@family/backend/supabase/tripCovers';
import { Bell, Calendar, CalendarDays, Camera, Image as ImageIcon, Search, Type, UserPlus, X } from 'lucide-react';
import type { Dispatch, RefObject, SetStateAction } from 'react';
import { SYMBOLS } from '../../../../../components/Budget/BudgetPanel.constants';
import { CustomDatePicker } from '../../../../../components/shared/CustomDateTimePicker';
import { INPUT, LABEL, PANEL } from '../../../../../components/shared/dialogParts';
import { DialogButton, fs } from '../../../../../components/shared/DialogShell';
import type { primaryCoreMode } from '../../../corePrimaryProfile';
import type { FamilyPerson, TravelerPreset } from '../../data/supabase/familyRoster';
import { TRIP_OCCASIONS, type TripOccasion } from '../../data/supabase/tripProposals';
import type { UnsplashPhoto } from '../../data/supabase/unsplash';
import type { useTranslation } from '../../i18n';
import CustomSelect from '../shared/CustomSelect';
import { NumericInput } from '../shared/NumericInput';
import SectionHeading from './FamilyProposalSectionHeading';

type Setter<T> = Dispatch<SetStateAction<T>>;

export const OCCASION_KEYS: Record<TripOccasion, string> = {
  trip: 'dashboard.propose.occasion.trip',
  vacation: 'dashboard.propose.occasion.vacation',
  weekend: 'dashboard.propose.occasion.weekend',
  other: 'dashboard.propose.occasion.other',
};

type ProposalFieldsProps = {
  t: ReturnType<typeof useTranslation>['t'];
  inputCls: string;
  compactBasics: boolean;
  isEditing: boolean;
  wideCreate: boolean;
  fieldId: string;
  personId: string | null;
  familyId: string | null;
  roster: FamilyPerson[];
  presets: TravelerPreset[];
  selectedTravelerIds: string[];
  setSelectedTravelerIds: Setter<string[]>;
  travelerSelect: string;
  setTravelerSelect: Setter<string>;
  step: 'basics' | 'countries' | 'cities' | 'notes' | 'review';
  stepIndex: number;
  stepCount: number;
  canContinue: boolean;
  loadingSource: boolean;
  submitting: boolean;
  retryPending: boolean;
  coverRetry: boolean;
  onClose: () => void;
  goNext: () => void;
  goBack: () => void;
  handleSubmit: () => Promise<void>;
  coverPreview: string | null;
  coverUrl: string | null;
  setCoverUrl: Setter<string | null>;
  canPickDeviceCover: boolean;
  convertingCover: boolean;
  setConvertingCover: Setter<boolean>;
  coverDragActive: boolean;
  setCoverDragActive: Setter<boolean>;
  coverSearchQuery: string;
  setCoverSearchQuery: Setter<string>;
  coverSearchResults: UnsplashPhoto[];
  setCoverSearchResults: Setter<UnsplashPhoto[]>;
  coverSearchError: string;
  setCoverSearchError: Setter<string>;
  searchingCover: boolean;
  coverInput: RefObject<HTMLInputElement | null>;
  coverPickSeq: RefObject<number>;
  selectDeviceCover: (file: File | undefined) => Promise<void>;
  setDeviceCover: Setter<{ file: File; preview: string } | null>;
  handleCoverSearch: () => Promise<void>;
  title: string;
  setTitle: Setter<string>;
  notes: string;
  setNotes: Setter<string>;
  startDate: string;
  endDate: string;
  updateStart: (value: string) => void;
  setEndDate: Setter<string>;
  dayCount: number | '';
  setDayCount: Setter<number | ''>;
  coreMode: ReturnType<typeof primaryCoreMode>;
  currency: string;
  setCurrencyChoice: Setter<string | null>;
  supportedCurrencies: string[];
  currencyError: boolean;
  occasion: TripOccasion;
  setOccasion: Setter<TripOccasion>;
  reminderDays: number;
  setReminderDays: Setter<number>;
  customReminder: boolean;
  setCustomReminder: Setter<boolean>;
};

type FieldViewProps = ProposalFieldsProps & {
  fieldInputCls: string;
  fieldLabelCls: string;
  chipCls: (on: boolean) => string;
  nameForPerson: (id: string) => string;
  travelerOptions: { value: string; label: string }[];
  stepLabel: string;
};

/** Pure view composition: the modal retains lifecycle, session and retry ownership. */
export function renderFamilyProposalFields(props: ProposalFieldsProps) {
  const { compactBasics, inputCls, t, personId, roster, selectedTravelerIds, stepIndex, stepCount } = props;
  const fieldInputCls = compactBasics ? INPUT : inputCls;
  const fieldLabelCls = compactBasics ? LABEL : 'mb-1.5 block text-body font-medium text-content';
  const pillCls = compactBasics ? 'rounded-full' : 'rounded-lg';
  const chipCls = (on: boolean) =>
    `px-3 py-1.5 text-caption font-medium ${pillCls} border transition-colors ${
      on
        ? 'bg-inverse text-inverse-text border-edge'
        : 'bg-surface-card text-content-muted border-edge hover:border-edge'
    }`;

  const nameForPerson = (id: string) => {
    if (id === personId) return t('dashboard.propose.you');
    return roster.find((p) => p.personId === id)?.displayName ?? id;
  };

  const travelerOptions = roster
    .filter((p) => p.personId !== personId && !selectedTravelerIds.includes(p.personId))
    .map((p) => ({ value: p.personId, label: p.displayName }));

  const stepLabel = t('dashboard.propose.stepOf', { current: stepIndex + 1, total: stepCount });
  const viewProps = { ...props, fieldInputCls, fieldLabelCls, chipCls, nameForPerson, travelerOptions, stepLabel };
  const footer = renderFooter(viewProps);

  const coverFields = renderCoverFields(viewProps);

  const nameFields = renderNameFields(viewProps);

  const scheduleFields = renderScheduleFields(viewProps);

  const travelerFields = renderTravelerFields(viewProps);

  const section = `min-w-0 ${PANEL}`;
  const createBasics = (
    <div className={`grid min-w-0 items-start gap-x-6 gap-y-4 ${compactBasics ? 'md:grid-cols-2' : ''}`}>
      <div className="min-w-0 space-y-4">
        <section className={section}>{coverFields}</section>
        <section className={section}>
          <SectionHeading icon={<Type size={16} />} hint={t('dashboard.propose.aboutHint')}>
            {t('dashboard.propose.nameAndDescription')}
          </SectionHeading>
          {nameFields}
        </section>
      </div>
      <section className={section}>
        <SectionHeading icon={<CalendarDays size={16} />} hint={t('dashboard.propose.whenHint')}>
          {t('dashboard.hero.tripDates')}
        </SectionHeading>
        {scheduleFields}
        {travelerFields}
      </section>
    </div>
  );

  return { coverFields, nameFields, scheduleFields, travelerFields, createBasics, footer, chipCls, nameForPerson };
}

function renderFooter({
  compactBasics,
  stepLabel,
  onClose,
  t,
  goNext,
  canContinue,
  loadingSource,
  stepIndex,
  goBack,
  submitting,
  retryPending,
  step,
  handleSubmit,
  convertingCover,
  personId,
  isEditing,
  familyId,
  coverRetry,
}: FieldViewProps) {
  return compactBasics ? (
    <>
      <p className="m-0 flex-1 text-content-muted" style={fs(11)}>
        {stepLabel}
      </p>
      <DialogButton onClick={onClose}>{t('common.cancel')}</DialogButton>
      <DialogButton variant="primary" onClick={goNext} disabled={!canContinue || loadingSource}>
        {t('dashboard.propose.continue')}
      </DialogButton>
    </>
  ) : (
    <div className="flex w-full items-center justify-between gap-3">
      <p className="text-caption text-content-muted">{stepLabel}</p>
      <div className="flex gap-3">
        {stepIndex === 0 ? (
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-edge px-4 py-2 text-body text-content-muted hover:bg-surface-secondary hover:text-content"
          >
            {t('common.cancel')}
          </button>
        ) : (
          <button
            type="button"
            onClick={goBack}
            disabled={submitting || retryPending}
            className="rounded-lg border border-edge px-4 py-2 text-body text-content-muted hover:bg-surface-secondary hover:text-content"
          >
            {t('common.back')}
          </button>
        )}
        {step === 'review' ? (
          <button
            type="button"
            onClick={() => void handleSubmit()}
            disabled={submitting || convertingCover || loadingSource || !personId || (!isEditing && !familyId)}
            className="flex items-center gap-2 rounded-lg bg-inverse px-4 py-2 text-body text-inverse-text hover:bg-inverse disabled:bg-surface-tertiary"
          >
            {submitting ? (
              <>
                <div className="h-4 w-4 animate-spin rounded-full border-2 border-edge border-t-edge" />
                {t('common.saving')}
              </>
            ) : isEditing ? (
              t('common.update')
            ) : (
              t(
                coverRetry
                  ? 'dashboard.propose.retryCover'
                  : retryPending
                    ? 'dashboard.propose.retrySubmission'
                    : 'dashboard.propose.submit'
              )
            )}
          </button>
        ) : (
          <button
            type="button"
            onClick={goNext}
            disabled={!canContinue || loadingSource}
            className="rounded-lg bg-inverse px-4 py-2 text-body text-inverse-text hover:bg-inverse disabled:bg-surface-tertiary"
          >
            {t('dashboard.propose.continue')}
          </button>
        )}
      </div>
    </div>
  );
}

function renderCoverFields({
  isEditing,
  t,
  fieldId,
  fieldLabelCls,
  coverPreview,
  canPickDeviceCover,
  coverInput,
  convertingCover,
  coverPickSeq,
  setConvertingCover,
  setCoverUrl,
  setDeviceCover,
  selectDeviceCover,
  setCoverDragActive,
  coverDragActive,
  compactBasics,
  coverSearchQuery,
  setCoverSearchQuery,
  handleCoverSearch,
  fieldInputCls,
  searchingCover,
  title,
  coverSearchError,
  coverSearchResults,
  wideCreate,
  setCoverSearchResults,
  coverUrl,
  setCoverSearchError,
}: FieldViewProps) {
  return (
    <div>
      {!isEditing ? (
        <SectionHeading icon={<ImageIcon size={16} />} hint={t('dashboard.propose.coverHint')}>
          <label htmlFor={`${fieldId}-cover`}>{t('dashboard.coverImage')}</label>
        </SectionHeading>
      ) : (
        <label htmlFor={`${fieldId}-cover`} className={fieldLabelCls}>
          {t('dashboard.coverImage')}
        </label>
      )}
      {coverPreview ? (
        <div className="relative mt-3 h-[110px] overflow-hidden rounded-xl">
          <img src={coverPreview} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
          <div className="absolute bottom-2 end-2 flex gap-1.5">
            {canPickDeviceCover && (
              <button
                type="button"
                onClick={() => coverInput.current?.click()}
                disabled={convertingCover}
                className="flex items-center gap-1 rounded-lg bg-photo-overlay px-2.5 py-[5px] text-caption font-semibold text-photo-overlay-text backdrop-blur-sm"
              >
                <Camera size={12} aria-hidden />
                {t(convertingCover ? 'common.uploading' : 'common.change')}
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                coverPickSeq.current++;
                setConvertingCover(false);
                setCoverUrl(null);
                setDeviceCover(null);
                setCoverSearchError('');
              }}
              className="rounded-lg bg-photo-overlay p-1.5 text-photo-overlay-text backdrop-blur-sm"
              aria-label={t('common.clear')}
            >
              <X size={12} />
            </button>
          </div>
        </div>
      ) : null}
      {canPickDeviceCover && (
        <>
          <input
            ref={coverInput}
            type="file"
            accept={[...TRIP_COVER_MIME, 'image/heic', 'image/heif', '.heic', '.heif'].join(',')}
            aria-label={t('dashboard.addCoverImage')}
            className="hidden"
            onChange={(e) => {
              void selectDeviceCover(e.currentTarget.files?.[0]);
              e.currentTarget.value = '';
            }}
          />
          {!coverPreview && (
            <button
              type="button"
              onClick={() => coverInput.current?.click()}
              onDragOver={(e) => {
                if (e.dataTransfer.types.includes('Files')) {
                  e.preventDefault();
                  setCoverDragActive(true);
                }
              }}
              onDragLeave={() => setCoverDragActive(false)}
              onDrop={(e) => {
                e.preventDefault();
                setCoverDragActive(false);
                void selectDeviceCover(e.dataTransfer.files[0]);
              }}
              className={`mt-3 flex h-11 w-full items-center justify-center gap-1.5 rounded-[10px] border-[1.5px] border-dashed px-4 transition-colors ${coverDragActive ? 'border-accent bg-accent-subtle text-content' : 'border-edge text-content-faint hover:border-edge-secondary hover:text-content-muted'}`}
              style={fs(13, 'body')}
            >
              <Camera size={14} aria-hidden />
              {t(convertingCover ? 'common.uploading' : 'dashboard.addCoverImage')}
            </button>
          )}
        </>
      )}
      <div
        className={
          compactBasics
            ? 'mt-2 grid grid-cols-[minmax(0,1fr)_auto] gap-2 max-[419px]:grid-cols-1'
            : 'mt-2 flex flex-wrap gap-2'
        }
      >
        <input
          type="text"
          id={`${fieldId}-cover`}
          value={coverSearchQuery}
          onChange={(e) => setCoverSearchQuery(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              void handleCoverSearch();
            }
          }}
          placeholder={t('dashboard.unsplashSearchPlaceholder')}
          className={compactBasics ? fieldInputCls : `${fieldInputCls} min-w-[10rem] flex-1`}
        />
        <button
          type="button"
          onClick={() => void handleCoverSearch()}
          disabled={searchingCover || (!coverSearchQuery.trim() && !title.trim())}
          className={`flex items-center justify-center gap-1.5 whitespace-nowrap rounded-[10px] bg-accent px-4 py-2 font-medium text-accent-text hover:opacity-90 disabled:cursor-default disabled:opacity-50 ${compactBasics ? 'text-[length:calc(13px*var(--fs-scale-body,1))]' : 'text-body'}`}
        >
          {searchingCover ? (
            <div className="h-4 w-4 animate-spin rounded-full border-2 border-edge border-t-edge" />
          ) : (
            <Search size={14} />
          )}
          {t('dashboard.searchUnsplash')}
        </button>
      </div>
      {coverSearchError && <p className="mt-1.5 text-caption text-danger">{coverSearchError}</p>}
      {coverSearchResults.length > 0 && (
        <div className="mt-2 grid grid-cols-3 gap-2">
          {coverSearchResults.map((photo) => (
            <button
              type="button"
              key={photo.id}
              onClick={() => {
                coverPickSeq.current++;
                setConvertingCover(false);
                setDeviceCover(null);
                setCoverUrl(photo.url);
                if (wideCreate) setCoverSearchResults([]);
              }}
              aria-pressed={coverUrl === photo.url}
              aria-label={t('dashboard.useUnsplashPhoto', { photographer: photo.photographer || 'Unsplash' })}
              className={`relative h-20 overflow-hidden rounded-lg border ${coverUrl === photo.url ? 'border-edge ring-2 ring-accent' : 'border-edge hover:border-edge'}`}
            >
              <img
                src={photo.thumb}
                alt={photo.description || ''}
                loading="lazy"
                className="h-full w-full object-cover"
              />
              {photo.photographer && (
                <span className="absolute inset-x-0 bottom-0 truncate bg-photo-overlay px-1.5 py-1 text-caption text-photo-overlay-text">
                  {photo.photographer}
                </span>
              )}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function renderNameFields({
  fieldId,
  fieldLabelCls,
  t,
  title,
  setTitle,
  fieldInputCls,
  notes,
  setNotes,
}: FieldViewProps) {
  return (
    <>
      <div>
        <label htmlFor={`${fieldId}-title`} className={fieldLabelCls}>
          {t('dashboard.tripTitle')}{' '}
          <span className="text-danger" aria-hidden>
            *
          </span>
        </label>
        <input
          type="text"
          id={`${fieldId}-title`}
          required
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder={t('dashboard.tripTitlePlaceholder')}
          className={fieldInputCls}
        />
      </div>
      <div>
        <label htmlFor={`${fieldId}-description`} className={fieldLabelCls}>
          {t('dashboard.tripDescription')}
        </label>
        <textarea
          id={`${fieldId}-description`}
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          placeholder={t('dashboard.tripDescriptionPlaceholder')}
          rows={3}
          className={`${fieldInputCls} resize-none`}
        />
      </div>
    </>
  );
}

function renderScheduleFields({
  compactBasics,
  fieldLabelCls,
  t,
  startDate,
  updateStart,
  endDate,
  setEndDate,
  wideCreate,
  fieldId,
  dayCount,
  setDayCount,
  fieldInputCls,
  isEditing,
  coreMode,
  currency,
  setCurrencyChoice,
  supportedCurrencies,
  currencyError,
  setOccasion,
  occasion,
  chipCls,
  setReminderDays,
  setCustomReminder,
  customReminder,
  reminderDays,
}: FieldViewProps) {
  return (
    <>
      <div className={`grid grid-cols-2 ${compactBasics ? 'gap-3' : 'gap-4'}`}>
        <div className="min-w-0">
          <label className={fieldLabelCls}>
            {!compactBasics && <Calendar className="me-1 inline h-4 w-4" />}
            {t('dashboard.startDate')}
          </label>
          <CustomDatePicker
            value={startDate}
            onChange={updateStart}
            placeholder={t('dashboard.startDate')}
            ariaLabel={t('dashboard.startDate')}
          />
        </div>
        <div className="min-w-0">
          <label className={fieldLabelCls}>
            {!compactBasics && <Calendar className="me-1 inline h-4 w-4" />}
            {t('dashboard.endDate')}
          </label>
          <CustomDatePicker
            value={endDate}
            onChange={setEndDate}
            placeholder={t('dashboard.endDate')}
            ariaLabel={t('dashboard.endDate')}
          />
        </div>
      </div>
      {wideCreate && startDate && endDate && endDate < startDate && (
        <p className="text-caption text-danger" role="status">
          {t('dashboard.endDateError')}
        </p>
      )}
      {!startDate && !endDate && (
        <div>
          <label htmlFor={`${fieldId}-duration`} className={fieldLabelCls}>
            {t('dashboard.dayCount')}
          </label>
          <NumericInput
            id={`${fieldId}-duration`}
            min={1}
            max={3660}
            value={dayCount}
            onValueChange={(raw) => {
              if (raw === '') {
                setDayCount('');
                return;
              }
              const n = Math.floor(Number(raw));
              if (Number.isFinite(n)) setDayCount(Math.min(3660, Math.max(1, n)));
            }}
            className={fieldInputCls}
          />
          <p className="mt-1.5 text-caption text-content-muted">{t('dashboard.dayCountHint')}</p>
        </div>
      )}

      {!isEditing && coreMode === 'write' && (
        <div>
          <label className={fieldLabelCls}>{t('dashboard.currency')}</label>
          <CustomSelect
            value={currency}
            onChange={(value) => setCurrencyChoice(String(value))}
            searchable
            ariaLabel={t('dashboard.currency')}
            disabled={!supportedCurrencies.length}
            options={supportedCurrencies.map((code) => ({ value: code, label: `${code} (${SYMBOLS[code] || code})` }))}
          />
          {currencyError && (
            <p role="alert" className="text-caption text-danger">
              Could not load trip currencies. Reopen New Trip to retry.
            </p>
          )}
        </div>
      )}
      <div>
        <label className={fieldLabelCls}>{t('dashboard.propose.occasion')}</label>
        <div className="flex flex-wrap gap-2">
          {TRIP_OCCASIONS.map((value) => (
            <button
              key={value}
              type="button"
              onClick={() => setOccasion(value)}
              aria-pressed={occasion === value}
              className={chipCls(occasion === value)}
            >
              {t(OCCASION_KEYS[value])}
            </button>
          ))}
        </div>
      </div>

      <div>
        <label className={fieldLabelCls}>
          {!compactBasics && <Bell className="me-1 inline h-4 w-4" />}
          {t('trips.reminder')}
        </label>
        <div className="flex flex-wrap gap-2">
          {[
            { value: 0, label: t('trips.reminderNone') },
            { value: 1, label: `1 ${t('trips.reminderDay')}` },
            { value: 3, label: `3 ${t('trips.reminderDays')}` },
            { value: 9, label: `9 ${t('trips.reminderDays')}` },
          ].map((opt) => (
            <button
              key={opt.value}
              type="button"
              onClick={() => {
                setReminderDays(opt.value);
                setCustomReminder(false);
              }}
              aria-pressed={!customReminder && reminderDays === opt.value}
              className={chipCls(!customReminder && reminderDays === opt.value)}
            >
              {opt.label}
            </button>
          ))}
          <button
            type="button"
            onClick={() => {
              setCustomReminder(true);
              if ([0, 1, 3, 9].includes(reminderDays)) setReminderDays(7);
            }}
            aria-pressed={customReminder}
            className={chipCls(customReminder)}
          >
            {t('trips.reminderCustom')}
          </button>
        </div>
        {customReminder && (
          <div className="mt-2 flex items-center gap-2">
            <NumericInput
              min={1}
              max={30}
              aria-label={t('trips.reminderDaysBefore')}
              value={reminderDays}
              onValueChange={(raw) => setReminderDays(Math.max(1, Math.min(30, Number(raw) || 1)))}
              className="w-20 rounded-lg border border-edge px-3 py-1.5 text-body text-content focus:outline-none focus:ring-2 focus:ring-accent"
            />
            <span className="text-caption text-content-muted">{t('trips.reminderDaysBefore')}</span>
          </div>
        )}
      </div>
    </>
  );
}

function renderTravelerFields({
  fieldLabelCls,
  compactBasics,
  t,
  presets,
  setSelectedTravelerIds,
  personId,
  selectedTravelerIds,
  nameForPerson,
  travelerOptions,
  travelerSelect,
  setTravelerSelect,
}: FieldViewProps) {
  return (
    <div>
      <label className={fieldLabelCls}>
        {!compactBasics && <UserPlus className="me-1 inline h-4 w-4" />}
        {t('dashboard.propose.travelers')}
      </label>
      {presets.length > 0 && (
        <div className="mb-2 flex flex-wrap gap-2">
          {presets.map((preset) => (
            <button
              key={preset.id}
              type="button"
              onClick={() => {
                setSelectedTravelerIds((prev) => {
                  const next = new Set(prev);
                  for (const id of preset.personIds) next.add(id);
                  if (personId) next.add(personId);
                  return [...next];
                });
              }}
              className="rounded-lg border border-edge px-3 py-1.5 text-caption font-medium text-content-muted hover:border-edge"
            >
              {preset.name}
            </button>
          ))}
        </div>
      )}
      {selectedTravelerIds.length > 0 && (
        <div className="mb-2 flex flex-wrap gap-1.5">
          {selectedTravelerIds.map((id) => (
            <span
              key={id}
              className="inline-flex items-center gap-1 rounded-full border border-edge bg-surface-secondary px-2.5 py-1 text-caption font-medium text-content"
            >
              {nameForPerson(id)}
              {id !== personId && (
                <button
                  type="button"
                  onClick={() => setSelectedTravelerIds((prev) => prev.filter((x) => x !== id))}
                  aria-label={t('common.clear')}
                >
                  <X size={11} className="text-content-faint" />
                </button>
              )}
            </span>
          ))}
        </div>
      )}
      {travelerOptions.length > 0 && (
        <CustomSelect
          value={travelerSelect}
          onChange={(value) => {
            if (!value) return;
            const id = String(value);
            setSelectedTravelerIds((prev) => (prev.includes(id) ? prev : [...prev, id]));
            setTravelerSelect('');
          }}
          placeholder={t('dashboard.propose.addTraveler')}
          options={travelerOptions}
          searchable
          size="sm"
        />
      )}
    </div>
  );
}
