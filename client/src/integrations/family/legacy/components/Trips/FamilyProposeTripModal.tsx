import { TRIP_COVER_LIMIT, TRIP_COVER_MIME, uploadNewTripCover } from '@family/backend/supabase/tripCovers';
import { Check, Plane } from 'lucide-react';
import { useEffect, useId, useRef, useState } from 'react';
import { DialogHeader, DialogTile, NEUTRAL_TINT } from '../../../../../components/shared/DialogShell';
import { useSettingsStore } from '../../../../../store/settingsStore';
import { primaryCoreMode } from '../../../corePrimaryProfile';
import { buildFlexibleTripProposal, flexibleProposalCalendar } from '../../../flexibleTripProposal';
import { listTripCurrencies } from '../../../tripCurrencies';
import { createTripProposalWithReceipt, prepareTripProposal, TripProposalRejected } from '../../../tripProposalReceipt';
import { listCountriesByIds, searchCountries, type CatalogCountryHit } from '../../data/supabase/catalogCountries';
import { listPlacesByIds, searchCatalogPlaces, type CatalogPlaceHit } from '../../data/supabase/catalogPlaces';
import { listMyCatalogSavesInCountries, type CatalogSaveHint } from '../../data/supabase/catalogSaves';
import {
  listFamilyPeople,
  listTravelerPresets,
  type FamilyPerson,
  type TravelerPreset,
} from '../../data/supabase/familyRoster';
import {
  buildCreateTripProposalRpcArgs,
  buildUpdateTripProposalRpcArgs,
  canAdvanceFromBasics,
  createTripProposal,
  fetchTripProposalEditSource,
  inclusiveDayCount,
  resolveProposalDates,
  updateTripProposal,
  type CreateTripProposalResult,
  type TripOccasion,
} from '../../data/supabase/tripProposals';
import { searchUnsplash, type UnsplashPhoto } from '../../data/supabase/unsplash';
import { useTranslation } from '../../i18n';
import { normalizeImageFile } from '../../utils/convertHeic';
import Modal from '../shared/Modal';
import { useToast } from '../shared/Toast';
import { OCCASION_KEYS, renderFamilyProposalFields } from './FamilyProposalFields';
import FamilyProposalHintChips from './FamilyProposalHintChips';

type ProposeStep = 'basics' | 'countries' | 'cities' | 'notes' | 'review';
const STEPS: ProposeStep[] = ['basics', 'countries', 'cities', 'notes', 'review'];

const STEP_KEYS: Record<ProposeStep, string> = {
  basics: 'dashboard.propose.step.basics',
  countries: 'dashboard.propose.step.countries',
  cities: 'dashboard.propose.step.cities',
  notes: 'dashboard.propose.step.notes',
  review: 'dashboard.propose.step.review',
};

type FamilyProposeTripModalProps = {
  isOpen: boolean;
  familyId: string | null;
  personId: string | null;
  editingProposalId?: string | null;
  editingTripId?: string | null;
  wideCreate?: boolean;
  onClose: () => void;
  onSubmitted: (tripId: string, edited: boolean) => void;
};

type ProposalSubmission = {
  inFlight: boolean;
  pending?: ReturnType<typeof prepareTripProposal>;
  created?: CreateTripProposalResult;
};

function mergeHits<T extends { id: string }>(named: T[], existing: T[]): T[] {
  const seen = new Set(named.map((h) => h.id));
  return [...named, ...existing.filter((h) => !seen.has(h.id))];
}

const inputCls =
  'w-full px-3 py-2.5 border border-edge rounded-lg text-content placeholder-content-muted focus:outline-none focus:ring-2 focus:ring-accent focus:border-transparent text-body';

export default function FamilyProposeTripModal({
  isOpen,
  familyId,
  personId,
  editingProposalId = null,
  editingTripId = null,
  wideCreate = false,
  onClose,
  onSubmitted,
}: FamilyProposeTripModalProps) {
  const { t } = useTranslation();
  const toast = useToast();
  const fieldId = useId();
  const restoreTo = useRef(document.activeElement instanceof HTMLElement ? document.activeElement : null);
  const suppressRestoreRef = useRef(false);
  const coverSearchSeq = useRef(0);
  const coverPickSeq = useRef(0);
  const coverInput = useRef<HTMLInputElement>(null);
  const placeCountries = useRef(new Map<string, string>());
  const submission = useRef<ProposalSubmission>({ inFlight: false });

  const [step, setStep] = useState<ProposeStep>('basics');
  const [title, setTitle] = useState('');
  const defaultCurrency = useSettingsStore((s) => s.settings.default_currency) || 'USD';
  const [currencyChoice, setCurrencyChoice] = useState<string | null>(null);
  const currency = currencyChoice ?? defaultCurrency;
  const [supportedCurrencies, setSupportedCurrencies] = useState<string[]>([]);
  const [currencyError, setCurrencyError] = useState(false);
  useEffect(() => {
    if (!isOpen || editingProposalId || primaryCoreMode() !== 'write') return;
    let current = true;
    setCurrencyError(false);
    void listTripCurrencies()
      .then((rows) => {
        if (current) setSupportedCurrencies(rows);
      })
      .catch(() => {
        if (current) setCurrencyError(true);
      });
    return () => {
      current = false;
    };
  }, [isOpen, editingProposalId, familyId]);
  const [notes, setNotes] = useState('');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [dayCount, setDayCount] = useState<number | ''>(7);
  const [occasion, setOccasion] = useState<TripOccasion>('trip');
  const [reminderDays, setReminderDays] = useState(3);
  const [customReminder, setCustomReminder] = useState(false);
  const [coverUrl, setCoverUrl] = useState<string | null>(null);
  const [deviceCover, setDeviceCover] = useState<{ file: File; preview: string } | null>(null);
  const [convertingCover, setConvertingCover] = useState(false);
  const [coverDragActive, setCoverDragActive] = useState(false);
  const [coverSearchQuery, setCoverSearchQuery] = useState('');
  const [coverSearchResults, setCoverSearchResults] = useState<UnsplashPhoto[]>([]);
  const [coverSearchError, setCoverSearchError] = useState('');
  const [searchingCover, setSearchingCover] = useState(false);

  const [roster, setRoster] = useState<FamilyPerson[]>([]);
  const [presets, setPresets] = useState<TravelerPreset[]>([]);
  const [selectedTravelerIds, setSelectedTravelerIds] = useState<string[]>([]);
  const [travelerSelect, setTravelerSelect] = useState('');

  const [countryQuery, setCountryQuery] = useState('');
  const [countries, setCountries] = useState<CatalogCountryHit[]>([]);
  const [selectedCountryIds, setSelectedCountryIds] = useState<string[]>([]);
  const [primaryCountryId, setPrimaryCountryId] = useState<string | null>(null);
  const [selectedCountryNames, setSelectedCountryNames] = useState<Record<string, string>>({});

  const [placeQuery, setPlaceQuery] = useState('');
  const [places, setPlaces] = useState<CatalogPlaceHit[]>([]);
  const [selectedPlaceIds, setSelectedPlaceIds] = useState<string[]>([]);
  const [selectedPlaceNames, setSelectedPlaceNames] = useState<Record<string, string>>({});
  const [savedHints, setSavedHints] = useState<CatalogSaveHint[]>([]);

  const [error, setError] = useState('');
  const [loadingCountries, setLoadingCountries] = useState(false);
  const [loadingCities, setLoadingCities] = useState(false);
  const [countrySearchFailed, setCountrySearchFailed] = useState(false);
  const [citySearchFailed, setCitySearchFailed] = useState(false);
  const [loadingSource, setLoadingSource] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [retryPending, setRetryPending] = useState(false);
  const isEditing = Boolean(editingProposalId && editingTripId);
  const compactBasics = wideCreate && step === 'basics';
  const coreMode = primaryCoreMode();
  const canPickDeviceCover = !isEditing && (coreMode === 'write' || coreMode === undefined);
  const coverPreview = deviceCover?.preview ?? coverUrl;

  useEffect(() => {
    if (deviceCover) return () => URL.revokeObjectURL(deviceCover.preview);
  }, [deviceCover]);

  useEffect(
    () => () => {
      coverPickSeq.current++;
    },
    [isOpen, familyId, personId]
  );

  useEffect(() => {
    if (!isOpen) return;
    setStep('basics');
    setTitle('');
    setCurrencyChoice(null);
    setNotes('');
    setStartDate('');
    setEndDate('');
    setDayCount(7);
    setOccasion('trip');
    setReminderDays(3);
    setCustomReminder(false);
    setCoverUrl(null);
    setDeviceCover(null);
    setConvertingCover(false);
    setCoverDragActive(false);
    setCoverSearchQuery('');
    setCoverSearchResults([]);
    setCoverSearchError('');
    setCountryQuery('');
    setCountries([]);
    setSelectedCountryIds([]);
    setPrimaryCountryId(null);
    setSelectedCountryNames({});
    setPlaceQuery('');
    setPlaces([]);
    setSelectedPlaceIds([]);
    setSelectedPlaceNames({});
    setSavedHints([]);
    placeCountries.current.clear();
    setCountrySearchFailed(false);
    setCitySearchFailed(false);
    setError('');
    setSubmitting(false);
    setRetryPending(false);
    setLoadingSource(false);
    setSelectedTravelerIds(personId ? [personId] : []);
    if (!familyId) return;
    let cancelled = false;
    const boot = async () => {
      try {
        const [people, travelerPresets, countryHits] = await Promise.all([
          listFamilyPeople(familyId),
          personId
            ? listTravelerPresets(familyId, personId).catch(() => [] as TravelerPreset[])
            : Promise.resolve([] as TravelerPreset[]),
          searchCountries({ limit: 80 }),
        ]);
        if (cancelled) return;
        setRoster(people);
        setPresets(travelerPresets);
        setCountries(countryHits);
        if (!editingProposalId || !editingTripId) return;
        setLoadingSource(true);
        const source = await fetchTripProposalEditSource(editingTripId);
        if (cancelled) return;
        if (!source) {
          setError(t('dashboard.toast.proposeError'));
          return;
        }
        setTitle(source.title);
        setNotes(source.notes ?? '');
        setStartDate(source.startDate);
        setEndDate(source.endDate);
        setDayCount(source.startDate && source.endDate ? inclusiveDayCount(source.startDate, source.endDate) : 7);
        setOccasion(source.occasion);
        setReminderDays(source.reminderDays);
        setCustomReminder(![0, 1, 3, 9].includes(source.reminderDays));
        setCoverUrl(source.coverUrl);
        setSelectedCountryIds(source.countryIds);
        setPrimaryCountryId(source.primaryCountryId || source.countryIds[0] || null);
        setSelectedPlaceIds(source.placeIds);
        const travelers = source.travelerPersonIds.length > 0 ? source.travelerPersonIds : personId ? [personId] : [];
        setSelectedTravelerIds(
          personId && travelers.length > 0 && !travelers.includes(personId) ? [personId, ...travelers] : travelers
        );
        const [namedCountries, namedPlaces] = await Promise.all([
          listCountriesByIds(source.countryIds),
          listPlacesByIds(source.placeIds),
        ]);
        if (cancelled) return;
        setSelectedCountryNames(Object.fromEntries(namedCountries.map((c) => [c.id, c.name])));
        setSelectedPlaceNames(Object.fromEntries(namedPlaces.map((p) => [p.id, p.name])));
        setCountries((prev) => mergeHits(namedCountries, prev));
        for (const place of namedPlaces) {
          if (place.countryId) placeCountries.current.set(place.id, place.countryId);
        }
        setPlaces((prev) => mergeHits(namedPlaces, prev));
      } catch (err: unknown) {
        if (cancelled) return;
        const message = err instanceof Error && err.message ? err.message : t('dashboard.toast.proposeError');
        setError(message);
      } finally {
        if (!cancelled) setLoadingSource(false);
      }
    };
    void boot();
    return () => {
      cancelled = true;
    };
  }, [isOpen, familyId, personId, editingProposalId, editingTripId]);

  useEffect(() => {
    return () => {
      submission.current = { inFlight: false };
    };
  }, [isOpen, familyId, personId, editingProposalId, editingTripId]);

  useEffect(() => {
    if (!isOpen || step !== 'countries') return;
    let cancelled = false;
    setLoadingCountries(true);
    setCountrySearchFailed(false);
    const handle = window.setTimeout(() => {
      searchCountries({ query: countryQuery, limit: 80 })
        .then((rows) => {
          if (!cancelled) setCountries(rows);
        })
        .catch(() => {
          if (!cancelled) {
            setCountries([]);
            setCountrySearchFailed(true);
          }
        })
        .finally(() => {
          if (!cancelled) setLoadingCountries(false);
        });
    }, 250);
    return () => {
      cancelled = true;
      window.clearTimeout(handle);
    };
  }, [isOpen, step, countryQuery]);

  useEffect(() => {
    if (!isOpen || step !== 'cities') return;
    setCitySearchFailed(false);
    if (selectedCountryIds.length === 0) {
      setPlaces([]);
      setLoadingCities(false);
      return;
    }
    let cancelled = false;
    setLoadingCities(true);
    const handle = window.setTimeout(() => {
      searchCatalogPlaces({ query: placeQuery, countryIds: selectedCountryIds, limit: 120 })
        .then((rows) => {
          if (!cancelled) setPlaces(rows);
        })
        .catch(() => {
          if (!cancelled) {
            setPlaces([]);
            setCitySearchFailed(true);
          }
        })
        .finally(() => {
          if (!cancelled) setLoadingCities(false);
        });
    }, 250);
    return () => {
      cancelled = true;
      window.clearTimeout(handle);
    };
  }, [isOpen, step, placeQuery, selectedCountryIds]);

  useEffect(() => {
    if (!isOpen || !familyId || selectedCountryIds.length === 0) {
      setSavedHints([]);
      return;
    }
    let cancelled = false;
    listMyCatalogSavesInCountries({ familyId, countryIds: selectedCountryIds })
      .then((rows) => {
        if (!cancelled) setSavedHints(rows);
      })
      .catch(() => {
        if (!cancelled) setSavedHints([]);
      });
    return () => {
      cancelled = true;
    };
  }, [isOpen, familyId, selectedCountryIds]);

  const flexibleDates = flexibleProposalCalendar(startDate, endDate, typeof dayCount === 'number' ? dayCount : 0);
  const dates = resolveProposalDates({
    startDate,
    endDate,
    dayCount: typeof dayCount === 'number' ? dayCount : 0,
  });
  const stepIndex = STEPS.indexOf(step);
  const canContinue =
    !convertingCover &&
    (step === 'basics'
      ? coreMode === 'write' && !isEditing
        ? Boolean(title.trim() && flexibleDates)
        : canAdvanceFromBasics(title, dates)
      : step === 'countries'
        ? selectedCountryIds.length > 0
        : true);

  const updateStart = (value: string) => {
    setStartDate(value);
    if (!value) return;
    if (!endDate || endDate < value) setEndDate(value);
  };

  const handleCoverSearch = async () => {
    const query = coverSearchQuery.trim() || title.trim();
    if (!query) {
      setCoverSearchError(t('dashboard.unsplashQueryRequired'));
      return;
    }
    const seq = ++coverSearchSeq.current;
    setSearchingCover(true);
    setCoverSearchError('');
    try {
      const photos = await searchUnsplash(query);
      if (seq !== coverSearchSeq.current) return;
      setCoverSearchResults(photos);
      if (photos.length === 0) setCoverSearchError(t('dashboard.unsplashNoResults'));
    } catch (err: unknown) {
      if (seq !== coverSearchSeq.current) return;
      setCoverSearchError(err instanceof Error ? err.message : t('dashboard.coverSearchError'));
    } finally {
      if (seq === coverSearchSeq.current) setSearchingCover(false);
    }
  };

  const selectDeviceCover = async (file: File | undefined) => {
    if (!file || !canPickDeviceCover) return;
    const sequence = ++coverPickSeq.current;
    const heic = /\.(heic|heif)$/i.test(file.name) || ['image/heic', 'image/heif'].includes(file.type);
    setConvertingCover(false);
    if ((!heic && !TRIP_COVER_MIME.includes(file.type)) || file.size < 1 || file.size > TRIP_COVER_LIMIT) {
      setCoverSearchError(t('dashboard.propose.coverFileInvalid'));
      return;
    }
    coverSearchSeq.current++;
    setSearchingCover(false);
    setCoverSearchResults([]);
    setCoverSearchError('');
    setConvertingCover(true);
    try {
      const normalized = await normalizeImageFile(file);
      if (sequence !== coverPickSeq.current) return;
      if (!TRIP_COVER_MIME.includes(normalized.type) || normalized.size < 1 || normalized.size > TRIP_COVER_LIMIT) {
        setCoverSearchError(t('dashboard.propose.coverFileInvalid'));
        return;
      }
      setCoverUrl(null);
      setDeviceCover({ file: normalized, preview: URL.createObjectURL(normalized) });
    } catch {
      if (sequence === coverPickSeq.current) setCoverSearchError(t('dashboard.propose.coverConversionFailed'));
    } finally {
      if (sequence === coverPickSeq.current) setConvertingCover(false);
    }
  };

  const goNext = () => {
    setError('');
    if (
      step === 'basics' &&
      !(coreMode === 'write' && !isEditing
        ? Boolean(title.trim() && flexibleDates)
        : canAdvanceFromBasics(title, dates))
    ) {
      setError(title.trim() ? t('dashboard.propose.datesRequired') : t('dashboard.titleRequired'));
      return;
    }
    if (step === 'countries' && selectedCountryIds.length === 0) {
      setError(t('dashboard.propose.countryRequired'));
      return;
    }
    const next = STEPS[stepIndex + 1];
    if (next) setStep(next);
  };

  const goBack = () => {
    setError('');
    const prev = STEPS[stepIndex - 1];
    if (prev) setStep(prev);
  };

  const toggleCountry = (hit: CatalogCountryHit) => {
    const removing = selectedCountryIds.includes(hit.id);
    const next = removing ? selectedCountryIds.filter((id) => id !== hit.id) : [...selectedCountryIds, hit.id];
    setSelectedCountryIds(next);
    if (removing) {
      setPrimaryCountryId((current) => (current === hit.id ? (next[0] ?? null) : current));
      setSelectedPlaceIds((ids) => ids.filter((id) => placeCountries.current.get(id) !== hit.id));
      setPlaces([]);
    } else {
      setPrimaryCountryId((current) => current ?? hit.id);
      setSelectedCountryNames((prev) => ({ ...prev, [hit.id]: hit.name }));
    }
  };

  const togglePlace = (hit: Pick<CatalogPlaceHit, 'id' | 'name' | 'countryId'>) => {
    if (hit.countryId) placeCountries.current.set(hit.id, hit.countryId);
    setSelectedPlaceIds((prev) => (prev.includes(hit.id) ? prev.filter((id) => id !== hit.id) : [...prev, hit.id]));
    setSelectedPlaceNames((prev) => ({ ...prev, [hit.id]: hit.name }));
  };

  const toggleHintPlace = (hint: CatalogSaveHint) => {
    if (hint.kind === 'place' && hint.countryId && selectedCountryIds.includes(hint.countryId)) {
      togglePlace({ id: hint.entityId, name: hint.name, countryId: hint.countryId });
    }
  };

  const handleSubmit = async () => {
    const attempt = submission.current;
    if (attempt.inFlight || convertingCover) return;
    if (!isEditing && coreMode === 'write' && !supportedCurrencies.includes(currency)) {
      setError('Choose a supported trip currency before submitting.');
      return;
    }
    if (!personId || (!isEditing && !familyId)) {
      toast.error(t('dashboard.propose.missingPerson'));
      return;
    }
    const travelers = selectedTravelerIds.includes(personId) ? selectedTravelerIds : [personId, ...selectedTravelerIds];
    const fields = {
      title,
      notes,
      startDate,
      endDate,
      dayCount: typeof dayCount === 'number' ? dayCount : 7,
      countryIds: selectedCountryIds,
      placeIds: selectedPlaceIds,
      travelerPersonIds: travelers,
      primaryCountryId,
      occasion,
      coverUrl,
      reminderDays,
      currencyCode: currency,
    };
    const previous = attempt.pending;
    const built = previous
      ? { ok: true as const, args: previous.args }
      : isEditing && editingProposalId
        ? buildUpdateTripProposalRpcArgs({ ...fields, proposalId: editingProposalId })
        : coreMode === 'write' || deviceCover
          ? buildFlexibleTripProposal({ ...fields, familyId: familyId as string })
          : buildCreateTripProposalRpcArgs({ ...fields, familyId: familyId as string });
    if (built.ok === false) {
      setError(
        built.error === 'title'
          ? t('dashboard.titleRequired')
          : built.error === 'countries'
            ? t('dashboard.propose.countryRequired')
            : t('dashboard.propose.datesRequired')
      );
      return;
    }
    attempt.inFlight = true;
    setSubmitting(true);
    setError('');
    try {
      let result: CreateTripProposalResult;
      if ('p_day_count' in built.args) {
        const pending = previous ?? prepareTripProposal(built.args, personId);
        attempt.pending = pending;
        setCurrencyChoice(pending.args.p_currency_code);
        result =
          attempt.created ??
          (await pending.actor.perform(() => createTripProposalWithReceipt(pending.operationId, pending.args)));
        if (deviceCover) {
          attempt.created = result;
          const tripId = result.tripId;
          await pending.actor.perform(() => uploadNewTripCover(pending.operationId, tripId, deviceCover.file));
        }
        attempt.pending = undefined;
      } else {
        result =
          isEditing && editingProposalId
            ? await updateTripProposal({ ...fields, proposalId: editingProposalId })
            : await createTripProposal({ ...fields, familyId: familyId as string });
      }
      if (submission.current === attempt) onSubmitted(result.tripId, isEditing);
    } catch (err: unknown) {
      if (submission.current !== attempt) return;
      if (!previous && err instanceof TripProposalRejected) attempt.pending = undefined;
      setRetryPending(Boolean(attempt.pending));
      const message = attempt.created
        ? t('dashboard.propose.coverSaveFailed')
        : attempt.pending && !(err instanceof TripProposalRejected) && attempt.pending.actor.current()
          ? t('dashboard.propose.submissionUnconfirmed')
          : err instanceof Error && err.message
            ? err.message
            : t('dashboard.toast.proposeError');
      setError(message);
      toast.error(message);
    } finally {
      attempt.inFlight = false;
      if (submission.current === attempt) setSubmitting(false);
    }
  };

  const { coverFields, nameFields, scheduleFields, travelerFields, createBasics, footer, chipCls, nameForPerson } =
    renderFamilyProposalFields({
      t,
      inputCls,
      compactBasics,
      isEditing,
      wideCreate,
      fieldId,
      personId,
      familyId,
      roster,
      presets,
      selectedTravelerIds,
      setSelectedTravelerIds,
      travelerSelect,
      setTravelerSelect,
      step,
      stepIndex,
      stepCount: STEPS.length,
      canContinue,
      loadingSource,
      submitting,
      retryPending,
      coverRetry: Boolean(submission.current.created),
      onClose,
      goNext,
      goBack,
      handleSubmit,
      coverPreview,
      coverUrl,
      setCoverUrl,
      canPickDeviceCover,
      convertingCover,
      setConvertingCover,
      coverDragActive,
      setCoverDragActive,
      coverSearchQuery,
      setCoverSearchQuery,
      coverSearchResults,
      setCoverSearchResults,
      coverSearchError,
      setCoverSearchError,
      searchingCover,
      coverInput,
      coverPickSeq,
      selectDeviceCover,
      setDeviceCover,
      handleCoverSearch,
      title,
      setTitle,
      notes,
      setNotes,
      startDate,
      endDate,
      updateStart,
      setEndDate,
      dayCount,
      setDayCount,
      coreMode,
      currency,
      setCurrencyChoice,
      supportedCurrencies,
      currencyError,
      occasion,
      setOccasion,
      reminderDays,
      setReminderDays,
      customReminder,
      setCustomReminder,
    });

  const countryFields = (
    <>
      <input
        type="text"
        aria-label={t('dashboard.propose.searchCountries')}
        value={countryQuery}
        onKeyDown={(e) => {
          if (e.key === 'Enter') e.preventDefault();
        }}
        onChange={(e) => setCountryQuery(e.target.value)}
        placeholder={t('dashboard.propose.searchCountries')}
        className={inputCls}
      />
      {loadingCountries && <p className="text-caption text-content-muted">{t('common.loading')}</p>}
      {!loadingCountries && countries.length === 0 && (
        <p role="status" className="text-caption text-content-muted">
          {t(countrySearchFailed ? 'dashboard.propose.catalogUnavailable' : 'dashboard.propose.noCountries')}
        </p>
      )}
      <ul className="max-h-72 space-y-1 overflow-y-auto">
        {mergeHits(
          selectedCountryIds.map(
            (id) =>
              countries.find((country) => country.id === id) ?? { id, name: selectedCountryNames[id] ?? id, iso2: null }
          ),
          countries
        ).map((hit) => {
          const on = selectedCountryIds.includes(hit.id);
          const primary = primaryCountryId === hit.id;
          return (
            <li key={hit.id} className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => toggleCountry(hit)}
                aria-pressed={on}
                className={`flex min-w-0 flex-1 items-center justify-between gap-2 rounded-lg border px-3 py-2 text-start text-body ${on ? 'border-accent bg-surface-card' : 'border-edge hover:bg-surface-hover'}`}
              >
                <span>
                  {hit.name}
                  {hit.iso2 ? ` (${hit.iso2})` : ''}
                </span>
                {on && <Check size={14} className="shrink-0" aria-hidden />}
              </button>
              {on && (
                <button
                  type="button"
                  onClick={() => setPrimaryCountryId(hit.id)}
                  aria-pressed={primary}
                  className={chipCls(primary)}
                >
                  {primary ? t('dashboard.propose.primary') : t('dashboard.propose.makePrimary')}
                </button>
              )}
            </li>
          );
        })}
      </ul>
    </>
  );

  const cityFields = (
    <>
      <input
        type="text"
        aria-label={t('dashboard.propose.searchCities')}
        value={placeQuery}
        onKeyDown={(e) => {
          if (e.key === 'Enter') e.preventDefault();
        }}
        onChange={(e) => setPlaceQuery(e.target.value)}
        placeholder={t('dashboard.propose.searchCities')}
        className={inputCls}
      />
      {loadingCities && <p className="text-caption text-content-muted">{t('common.loading')}</p>}
      {!loadingCities && places.length === 0 && placeQuery.trim() && (
        <p role="status" className="text-caption text-content-muted">
          {t(citySearchFailed ? 'dashboard.propose.catalogUnavailable' : 'dashboard.propose.noCities')}
        </p>
      )}
      <ul className="max-h-72 space-y-1 overflow-y-auto">
        {mergeHits(
          selectedPlaceIds.map(
            (id) =>
              places.find((place) => place.id === id) ?? { id, name: selectedPlaceNames[id] ?? id, countryId: null }
          ),
          places
        ).map((hit) => {
          const on = selectedPlaceIds.includes(hit.id);
          return (
            <li key={hit.id}>
              <button
                type="button"
                onClick={() => togglePlace(hit)}
                aria-pressed={on}
                className={`flex w-full items-center justify-between gap-2 rounded-lg border px-3 py-2 text-start text-body ${on ? 'border-accent bg-surface-card' : 'border-edge hover:bg-surface-hover'}`}
              >
                <span>{hit.name}</span>
                {on && <Check size={14} className="shrink-0" aria-hidden />}
              </button>
            </li>
          );
        })}
      </ul>
    </>
  );

  const hintFields = (
    <FamilyProposalHintChips hints={savedHints} selectedPlaceIds={selectedPlaceIds} onPlaceTap={toggleHintPlace} />
  );

  const submissionError = error && (
    <p role="alert" className="rounded-lg border border-edge bg-danger-soft p-3 text-body text-danger">
      {error}
    </p>
  );

  const dialogTitle = t(step === 'basics' && isEditing ? 'dashboard.editTrip' : STEP_KEYS[step]);
  const close = () => {
    if (!submission.current.inFlight) onClose();
  };
  return (
    <Modal
      isOpen={isOpen}
      onClose={close}
      title={dialogTitle}
      size={compactBasics ? 'wide' : 'lg'}
      header={
        compactBasics
          ? (labelId) => (
              <DialogHeader
                labelId={labelId}
                onClose={close}
                title={dialogTitle}
                tint={NEUTRAL_TINT}
                tile={
                  <DialogTile>
                    <Plane size={18} className="text-content-muted" aria-hidden />
                  </DialogTile>
                }
              />
            )
          : undefined
      }
      focusScope={{ restoreTo: restoreTo.current, suppressRestoreRef }}
      footer={footer}
    >
      <div
        className="space-y-4"
        onPaste={(e) => {
          if (!canPickDeviceCover) return;
          const image = Array.from(e.clipboardData.items).find((item) => item.type.startsWith('image/'));
          if (!image) return;
          e.preventDefault();
          void selectDeviceCover(image.getAsFile() ?? undefined);
        }}
      >
        {submissionError}

        {loadingSource && <p className="text-caption text-content-muted">{t('common.loading')}</p>}

        {step === 'basics' &&
          (isEditing ? (
            <>
              {coverFields}
              {nameFields}
              {scheduleFields}
              {travelerFields}
            </>
          ) : (
            createBasics
          ))}
        {step === 'countries' && countryFields}
        {step === 'cities' && cityFields}

        {step === 'notes' && (
          <div>
            <label className="mb-1.5 block text-body font-medium text-content">
              {t('dashboard.propose.step.notes')}
            </label>
            <textarea
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder={t('dashboard.propose.notesHint')}
              rows={6}
              className={`${inputCls} resize-none`}
            />
          </div>
        )}

        {step === 'review' && (
          <dl className="space-y-3 text-body">
            <div>
              <dt className="text-content-muted">{t('dashboard.tripTitle')}</dt>
              <dd className="font-medium text-content">{title.trim() || t('dashboard.propose.none')}</dd>
            </div>
            <div>
              <dt className="text-content-muted">{t('dashboard.propose.occasion')}</dt>
              <dd>{t(OCCASION_KEYS[occasion])}</dd>
            </div>
            <div>
              <dt className="text-content-muted">{t('dashboard.hero.tripDates')}</dt>
              <dd>
                {!startDate && !endDate
                  ? `${dayCount} ${t('trips.reminderDays')}`
                  : dates
                    ? `${dates.startAt.slice(0, 10)} – ${dates.endAt.slice(0, 10)}`
                    : t('dashboard.propose.none')}
              </dd>
            </div>
            <div>
              <dt className="text-content-muted">{t('dashboard.propose.step.countries')}</dt>
              <dd>
                {selectedCountryIds.map((id) => selectedCountryNames[id] ?? id).join(', ') ||
                  t('dashboard.propose.none')}
              </dd>
            </div>
            <div>
              <dt className="text-content-muted">{t('dashboard.propose.step.cities')}</dt>
              <dd>
                {selectedPlaceIds.map((id) => selectedPlaceNames[id] ?? id).join(', ') || t('dashboard.propose.none')}
              </dd>
            </div>
            <div>
              <dt className="text-content-muted">{t('dashboard.propose.travelers')}</dt>
              <dd>{selectedTravelerIds.map(nameForPerson).join(', ') || t('dashboard.propose.none')}</dd>
            </div>
            <div>
              <dt className="text-content-muted">{t('dashboard.propose.reviewCover')}</dt>
              <dd>
                {coverPreview ? (
                  <img src={coverPreview} alt="" className="mt-1 h-20 w-full rounded-lg object-cover" />
                ) : (
                  t('dashboard.propose.none')
                )}
              </dd>
            </div>
            <div>
              <dt className="text-content-muted">{t('dashboard.propose.step.notes')}</dt>
              <dd className="whitespace-pre-wrap">{notes.trim() || t('dashboard.propose.none')}</dd>
            </div>
          </dl>
        )}

        {(step === 'countries' || step === 'notes' || step === 'review') && hintFields}
      </div>
    </Modal>
  );
}
