import { Bell, Camera, Image as ImageIcon, Search, Type } from 'lucide-react';
import { useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { unsplashImageUrlValid } from '../../../../supabase/functions/_shared/externalPhoto';
import Modal from '../../components/shared/Modal';
import { INPUT, PANEL, TEXTAREA } from '../../components/shared/dialogParts';
import { useNetworkMode } from '../../hooks/useNetworkMode';
import { useTranslation } from '../../i18n';
import MSheet from '../../mobile/components/MSheet';
import { FormSheetBody, FormSheetHeader } from '../../mobile/screens/trip/sheets/PlSheetChrome';
import { searchUnsplash, type UnsplashPhoto } from './legacy/data/supabase/unsplash';
import { familyFrontend, type FamilyFrontendRepository } from './repository';
import { tripMetadataEditorQualified, tripMetadataEditorSelected } from './tripMetadataCommandQualification';
import { metadataRemoteUrlValid } from './tripMetadataExportSchema';
import { useTripMetadataEditor } from './useTripMetadataEditor';

const button = 'min-h-[44px] rounded-[10px] border border-edge px-3 py-2 font-medium disabled:opacity-50';
const primary = button + ' bg-accent text-accent-text';
type Props = {
  tripId: number;
  phone?: boolean;
  repo?: FamilyFrontendRepository;
  onConfirmed?: (current: () => boolean) => Promise<void> | void;
};
const repositories = new WeakMap<FamilyFrontendRepository, number>();
let sequence = 0;
function repositoryKey(repo: FamilyFrontendRepository) {
  let id = repositories.get(repo);
  if (id === undefined) {
    id = ++sequence;
    repositories.set(repo, id);
  }
  return id;
}
export function FamilyTripMetadataEditor(props: Props) {
  const repo = props.repo ?? familyFrontend;
  return <Editor key={repositoryKey(repo) + ':' + props.tripId} {...props} repo={repo} />;
}
function Heading({ icon, title, hint }: { icon: ReactNode; title: string; hint?: string }) {
  return (
    <div className="mb-2 flex items-start gap-3">
      <span className="rounded-xl bg-surface-tertiary p-2" aria-hidden>
        {icon}
      </span>
      <div className="min-w-0">
        <h3 className="m-0 font-semibold">{title}</h3>
        {hint && <p className="m-0 mt-1 text-content-muted">{hint}</p>}
      </div>
    </div>
  );
}
function useImagePreview(bytes: ArrayBuffer | undefined, mime: string | undefined) {
  const [preview, setPreview] = useState<{ bytes: ArrayBuffer; mime: string; url: string }>();
  useEffect(() => {
    if (!bytes || !mime) return;
    const url = URL.createObjectURL(new Blob([bytes], { type: mime }));
    setPreview({ bytes, mime, url });
    return () => URL.revokeObjectURL(url);
  }, [bytes, mime]);
  return preview && preview.bytes === bytes && preview.mime === mime ? preview.url : undefined;
}
type State = ReturnType<typeof useTripMetadataEditor>;
function Editor({ tripId, phone = false, repo, onConfirmed }: Props & { repo: FamilyFrontendRepository }) {
  const { t } = useTranslation(),
    { offline } = useNetworkMode();
  const state = useTripMetadataEditor(repo, tripId, async (current) => {
    if (current()) await onConfirmed?.(current);
  });
  const k = (s: string) => t('trip.metadata.' + s),
    a = (s: string) => t('members.family.' + s);
  const disabled = state.loading || state.busy || state.expired,
    onlineDisabled = disabled || offline || !tripMetadataEditorQualified(),
    editDisabled = onlineDisabled || state.pending || state.armed || !!state.review;
  if (state.expired) return <p role="status">{k('expired')}</p>;
  return (
    <div
      className="min-w-0 space-y-4 text-sm text-content"
      data-trip-metadata-editor={phone ? 'phone' : 'desktop'}
      aria-busy={state.loading || state.busy}
      onPaste={(e) => {
        if (editDisabled || !state.view?.cover.admission.edit) return;
        const image = Array.from(e.clipboardData.items)
          .find((i) => i.kind === 'file' && i.type.startsWith('image/'))
          ?.getAsFile();
        if (image) {
          e.preventDefault();
          void state.pickImage(image);
        }
      }}
    >
      {state.loading && <p role="status">{t('common.loading')}</p>}
      {state.error && (
        <p role="alert" className="text-danger">
          {a('error')}
        </p>
      )}
      {state.notice && <p role="status">{state.notice === 'saved' ? k('saved') : a('unknown')}</p>}
      {offline && <p role="status">{t('common.needsConnection')}</p>}
      {!tripMetadataEditorQualified() && <p role="status">{k('readOnly')}</p>}
      <button
        type="button"
        className={button}
        disabled={onlineDisabled || state.armed || !!state.review}
        onClick={() => void state.refresh()}
      >
        {k('refresh')}
      </button>
      <MetadataFields state={state} phone={phone} editDisabled={editDisabled} />
      {state.review && !state.item && (
        <section className={PANEL} aria-label={a('change')}>
          <p role="status">{a('reviewHint')}</p>
          <MetadataDesired desired={state.review.desired} />
          {state.review.desired.kind === 'cover' &&
            state.review.desired.desired.kind === 'external' &&
            state.verifiedPhoto &&
            state.verifiedPhoto.fact_id === state.review.desired.desired.fact_id &&
            state.verifiedPhoto.fact_sha256 === state.review.desired.desired.fact_sha256 && (
              <ProviderCredit
                name={state.verifiedPhoto.author.name}
                profile={state.verifiedPhoto.author.profile_url}
                photo={state.verifiedPhoto.photo_url}
              />
            )}
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              className={button}
              disabled={onlineDisabled || state.armed}
              onClick={() => state.edit()}
            >
              {a('edit')}
            </button>
            <button type="button" className={primary} disabled={onlineDisabled} onClick={() => void state.save()}>
              {a('save')}
            </button>
          </div>
        </section>
      )}
      <MetadataRecovery state={state} disabled={disabled} onlineDisabled={onlineDisabled} />
    </div>
  );
}
function MetadataFields({ state, phone, editDisabled }: { state: State; phone: boolean; editDisabled: boolean }) {
  return (
    <div className={'grid min-w-0 items-start gap-4 ' + (phone ? '' : 'md:grid-cols-2')}>
      <div className="min-w-0 space-y-4">
        <MetadataCoverFields state={state} editDisabled={editDisabled} />
        <MetadataNameFields state={state} editDisabled={editDisabled} />
      </div>
      <MetadataPreferences state={state} editDisabled={editDisabled} />
    </div>
  );
}
function MetadataCoverFields({ state, editDisabled }: { state: State; editDisabled: boolean }) {
  const { t } = useTranslation(),
    k = (s: string) => t('trip.metadata.' + s),
    file = useRef<HTMLInputElement>(null),
    [drag, setDrag] = useState(false);
  const desired = state.cover?.kind === 'cover' ? state.cover.desired : null,
    preview = useImagePreview(state.image, desired?.kind === 'upload' ? desired.mime_type : undefined),
    currentCover = state.view?.cover.cover,
    remote =
      desired?.kind === 'remote'
        ? desired.url
        : !desired && currentCover?.kind === 'remote' && metadataRemoteUrlValid(currentCover.url)
          ? currentCover.url
          : undefined;
  const picked =
    desired?.kind === 'external' &&
    state.verifiedPhoto?.fact_id === desired.fact_id &&
    state.verifiedPhoto.fact_sha256 === desired.fact_sha256
      ? state.verifiedPhoto
      : undefined;
  const credit = picked
    ? { url: picked.image_url, name: picked.author.name, profile: picked.author.profile_url, photo: picked.photo_url }
    : !desired && currentCover?.kind === 'external'
      ? {
          url: currentCover.url,
          name: currentCover.author.name,
          profile:
            'https://unsplash.com/@' +
            currentCover.author.username +
            '?utm_source=familytravelsite&utm_medium=referral',
          photo:
            'https://unsplash.com/photos/' + currentCover.photo_id + '?utm_source=familytravelsite&utm_medium=referral',
        }
      : undefined;
  if (!state.view || !state.draft) return null;
  return (
    <section className={PANEL} data-cover-fields>
      <Heading
        icon={<ImageIcon size={18} />}
        title={t('dashboard.coverImage')}
        hint={t('dashboard.propose.coverHint')}
      />
      {(preview || credit || remote) && (
        <img
          src={preview || credit?.url || remote}
          alt={t('dashboard.coverImage')}
          referrerPolicy="no-referrer"
          className="h-40 w-full rounded-xl object-cover"
        />
      )}
      {credit && <ProviderCredit name={credit.name} profile={credit.profile} photo={credit.photo} />}
      {!preview && !remote && currentCover?.kind === 'private' && !desired && <p>{k('privateCover')}</p>}
      {desired?.kind === 'clear' && <p role="status">{k('clearCover')}</p>}
      <input
        ref={file}
        type="file"
        className="hidden"
        aria-label={t('dashboard.addCoverImage')}
        accept="image/jpeg,image/png,image/webp,image/gif,image/avif,image/heic,image/heif,.heic,.heif"
        disabled={editDisabled || !state.view.cover.admission.edit}
        onChange={(e) => {
          const pick = e.currentTarget.files?.[0];
          e.currentTarget.value = '';
          if (pick) void state.pickImage(pick);
        }}
      />
      <button
        type="button"
        className={
          button +
          ' flex items-center justify-center gap-2 border-dashed ' +
          (drag ? 'border-accent bg-accent-subtle' : '')
        }
        disabled={editDisabled || !state.view.cover.admission.edit}
        data-drag-active={drag}
        onClick={() => file.current?.click()}
        onDragOver={(e) => {
          if (!editDisabled && state.view?.cover.admission.edit && e.dataTransfer.types.includes('Files')) {
            e.preventDefault();
            setDrag(true);
          }
        }}
        onDragLeave={() => setDrag(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDrag(false);
          const pick = e.dataTransfer.files[0];
          if (pick && !editDisabled && state.view?.cover.admission.edit) void state.pickImage(pick);
        }}
      >
        <Camera size={16} aria-hidden />
        {t(
          preview || credit || remote || currentCover?.kind === 'private' ? 'common.change' : 'dashboard.addCoverImage'
        )}
      </button>
      <p className="m-0 text-content-muted">{t('dashboard.propose.coverFileInvalid')}</p>
      <button
        type="button"
        className={button}
        disabled={editDisabled || !state.view.cover.admission.edit}
        onClick={() => state.chooseCover({ kind: 'cover', desired: { kind: 'clear' } })}
      >
        {k('clearCover')}
      </button>
      <CoverSearch
        key={state.expired ? 'ended' : 'current'}
        disabled={editDisabled || !state.view.cover.admission.edit}
        current={() => state.current() && !state.expired && !!state.view}
        verified={state.coverV2}
        title={state.draft.name}
        select={(photo) =>
          state.coverV2
            ? state.verifyPhoto(photo.id)
            : state.chooseCover({ kind: 'cover', desired: { kind: 'remote', url: photo.url } })
        }
      />
      <button
        type="button"
        className={button}
        disabled={editDisabled || !desired || !state.view.cover.admission.edit}
        onClick={() => void state.reviewChange('cover')}
      >
        {k('reviewCover')}
      </button>
    </section>
  );
}
function MetadataNameFields({ state, editDisabled }: { state: State; editDisabled: boolean }) {
  const { t } = useTranslation(),
    uid = useId();
  if (!state.view || !state.draft) return null;
  return (
    <section className={PANEL}>
      <Heading
        icon={<Type size={18} />}
        title={t('dashboard.propose.nameAndDescription')}
        hint={t('dashboard.propose.aboutHint')}
      />
      <label htmlFor={uid + '-title'}>{t('dashboard.tripTitle')}</label>
      <input
        id={uid + '-title'}
        className={INPUT}
        value={state.draft.name}
        disabled={editDisabled || !state.view.header.admission.edit}
        onChange={(e) => state.changeHeader({ name: e.target.value })}
      />
      <label htmlFor={uid + '-notes'}>{t('dashboard.tripDescription')}</label>
      <textarea
        id={uid + '-notes'}
        rows={6}
        className={TEXTAREA}
        value={state.draft.notes ?? ''}
        disabled={editDisabled || !state.view.header.admission.edit}
        onChange={(e) => state.changeHeader({ notes: e.target.value })}
      />
    </section>
  );
}
function MetadataPreferences({ state, editDisabled }: { state: State; editDisabled: boolean }) {
  const { t } = useTranslation(),
    k = (s: string) => t('trip.metadata.' + s),
    uid = useId();
  if (!state.view || !state.draft) return null;
  return (
    <section className={PANEL}>
      <Heading icon={<Bell size={18} />} title={t('dashboard.propose.occasion') + ' · ' + t('trips.reminder')} />
      <label htmlFor={uid + '-occasion'}>{t('dashboard.propose.occasion')}</label>
      <select
        id={uid + '-occasion'}
        className={INPUT}
        value={state.draft.occasion}
        disabled={editDisabled || !state.view.header.admission.edit}
        onChange={(e) => state.changeHeader({ occasion: e.target.value as NonNullable<State['draft']>['occasion'] })}
      >
        {(['trip', 'vacation', 'weekend', 'other'] as const).map((value) => (
          <option key={value} value={value}>
            {t('dashboard.propose.occasion.' + value)}
          </option>
        ))}
      </select>
      <label htmlFor={uid + '-reminder'}>{t('trips.reminder')}</label>
      <input
        id={uid + '-reminder'}
        type="number"
        min={0}
        max={30}
        step={1}
        className={INPUT}
        value={state.draft.reminder_days}
        disabled={editDisabled || !state.view.header.admission.edit}
        onChange={(e) => state.changeHeader({ reminder_days: e.currentTarget.valueAsNumber })}
      />
      <p className="m-0 text-content-muted">{t('trips.reminderDaysBefore')}</p>
      <button
        type="button"
        className={button}
        disabled={editDisabled || !state.view.header.admission.edit || !state.draft.name}
        onClick={() => void state.reviewChange('header')}
      >
        {k('reviewHeader')}
      </button>
    </section>
  );
}
function MetadataRecovery({
  state,
  disabled,
  onlineDisabled,
}: {
  state: State;
  disabled: boolean;
  onlineDisabled: boolean;
}) {
  const { t } = useTranslation(),
    a = (s: string) => t('members.family.' + s),
    savedCommand = state.item?.original.command,
    savedPreview = useImagePreview(
      state.savedImage,
      savedCommand && savedCommand.format !== 'family.trip-header-command.v1' && savedCommand.desired.kind === 'upload'
        ? savedCommand.desired.mime_type
        : undefined
    );
  return (
    <section aria-label={a('savedRequests')} className="space-y-3">
      {state.rows.length > 0 && (
        <label>
          {a('savedRequests')}
          <select
            className={INPUT}
            value={state.selected ?? ''}
            disabled={disabled}
            onChange={(e) => state.select(e.target.value)}
          >
            <option value="" disabled={state.pending}>
              {a('chooseRequest')}
            </option>
            {state.rows.map((row) => (
              <option key={row.entry.id} value={row.entry.id}>
                {t(
                  row.original.command.format === 'family.trip-header-command.v1'
                    ? 'dashboard.propose.nameAndDescription'
                    : 'dashboard.coverImage'
                )}{' '}
                · {a(row.phase)} · {row.entry.id}
              </option>
            ))}
          </select>
        </label>
      )}
      {state.item && (
        <>
          {savedPreview && (
            <img src={savedPreview} alt={t('dashboard.coverImage')} className="h-40 w-full rounded-xl object-cover" />
          )}
          <MetadataDesired
            desired={
              state.item.original.command.format === 'family.trip-header-command.v1'
                ? { kind: 'header', fields: state.item.original.command.fields }
                : { kind: 'cover', desired: state.item.original.command.desired }
            }
          />
          <p role="status">{a(state.item.phase)}</p>
          <div className="flex flex-wrap gap-2">
            {state.item.phase === 'prepared' && (
              <>
                <button
                  type="button"
                  className={button}
                  disabled={
                    onlineDisabled ||
                    state.view?.header.scope.session_id !== state.item.original.command.scope.session_id
                  }
                  onClick={() => void state.action('submit')}
                >
                  {a('send')}
                </button>
                <button
                  type="button"
                  className={button}
                  disabled={disabled}
                  onClick={() => void state.action('withdraw')}
                >
                  {a('withdraw')}
                </button>
              </>
            )}
            {(state.item.phase === 'attempted' || state.item.phase === 'cancellation_pending') && (
              <>
                <button
                  type="button"
                  className={button}
                  disabled={onlineDisabled}
                  onClick={() => void state.action('inspect')}
                >
                  {a('inspect')}
                </button>
                <button
                  type="button"
                  className={button}
                  disabled={onlineDisabled}
                  onClick={() => void state.action('cancel')}
                >
                  {a('cancelRequest')}
                </button>
                {state.item.phase === 'attempted' && (
                  <button
                    type="button"
                    className={button}
                    disabled={
                      onlineDisabled ||
                      state.view?.header.scope.session_id !== state.item.original.command.scope.session_id
                    }
                    onClick={() => void state.action('retry')}
                  >
                    {a('retry')}
                  </button>
                )}
              </>
            )}
          </div>
        </>
      )}
    </section>
  );
}

function MetadataDesired({ desired }: { desired: NonNullable<State['cover']> }) {
  const { t } = useTranslation(),
    k = (s: string) => t('trip.metadata.' + s);
  return desired.kind === 'header' ? (
    <dl className="m-0 space-y-2 break-words">
      <dt>{t('dashboard.tripTitle')}</dt>
      <dd className="m-0 font-semibold">{desired.fields.name}</dd>
      <dt>{t('dashboard.tripDescription')}</dt>
      <dd className="m-0 whitespace-pre-wrap">{desired.fields.notes ?? t('common.none')}</dd>
      <dt>{t('dashboard.propose.occasion')}</dt>
      <dd className="m-0">{t('dashboard.propose.occasion.' + desired.fields.occasion)}</dd>
      <dt>{t('trips.reminder')}</dt>
      <dd className="m-0">
        {desired.fields.reminder_days} {t('trips.reminderDaysBefore')}
      </dd>
    </dl>
  ) : (
    <p className="break-words">
      {desired.desired.kind === 'clear'
        ? k('clearCover')
        : desired.desired.kind === 'upload' || desired.desired.kind === 'external'
          ? k('selectedPhoto')
          : desired.desired.url}
    </p>
  );
}
function ProviderCredit({ name, profile, photo }: { name: string; profile: string; photo: string }) {
  return (
    <p className="m-0 text-content-muted" data-cover-credit>
      <a href={profile} target="_blank" rel="noopener noreferrer">
        {name}
      </a>
      {' · '}
      <a href={photo} target="_blank" rel="noopener noreferrer">
        Unsplash
      </a>
    </p>
  );
}
function CoverSearch({
  disabled,
  current,
  title,
  select,
  verified,
}: {
  disabled: boolean;
  current: () => boolean;
  title: string;
  verified: boolean;
  select: (photo: UnsplashPhoto) => void | Promise<void>;
}) {
  const { t } = useTranslation(),
    [query, setQuery] = useState(''),
    [photos, setPhotos] = useState<UnsplashPhoto[]>([]),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(false),
    owner = useRef({ live: true, sequence: 0, current });
  useLayoutEffect(() => {
    owner.current.current = current;
    if (disabled) {
      owner.current.sequence++;
      setBusy(false);
    }
  }, [current, disabled]);
  useEffect(() => {
    const state = owner.current;
    state.live = true;
    return () => {
      state.live = false;
      state.sequence++;
    };
  }, []);
  const search = async () => {
    const state = owner.current;
    if (disabled || busy || !state.current()) return;
    const seq = ++state.sequence;
    setBusy(true);
    setError(false);
    const valid = () => state.live && state.current() && state.sequence === seq;
    try {
      const results = await searchUnsplash(query.trim() || title.trim());
      if (valid())
        setPhotos(
          results.filter((p) =>
            verified
              ? typeof p.id === 'string' &&
                /^[A-Za-z0-9_-]{1,64}$/.test(p.id) &&
                unsplashImageUrlValid(p.url) &&
                unsplashImageUrlValid(p.thumb)
              : metadataRemoteUrlValid(p.url) && metadataRemoteUrlValid(p.thumb)
          )
        );
    } catch {
      if (valid()) setError(true);
    } finally {
      if (valid()) setBusy(false);
    }
  };
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap gap-2">
        <input
          className={INPUT + ' min-w-[10rem] flex-1'}
          placeholder={t('dashboard.unsplashSearchPlaceholder')}
          aria-label={t('dashboard.unsplashSearchPlaceholder')}
          value={query}
          disabled={disabled || busy}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              void search();
            }
          }}
        />
        <button
          type="button"
          className={primary + ' flex items-center justify-center gap-2'}
          disabled={disabled || busy || (!query.trim() && !title.trim())}
          onClick={() => void search()}
        >
          <Search size={16} aria-hidden />
          {t('dashboard.searchUnsplash')}
        </button>
      </div>
      {error && <p role="alert">{t('dashboard.coverSearchError')}</p>}
      <div className="grid grid-cols-3 gap-2">
        {photos.map((photo) => (
          <button
            key={photo.id}
            type="button"
            disabled={disabled}
            onClick={() => void select(photo)}
            aria-label={t('dashboard.useUnsplashPhoto', { photographer: photo.photographer || 'Unsplash' })}
            className="overflow-hidden rounded-xl"
          >
            <img
              src={photo.thumb}
              alt={photo.description || ''}
              referrerPolicy="no-referrer"
              className="h-20 w-full object-cover"
            />
            <span className="block truncate text-content-muted">{photo.photographer || 'Unsplash'}</span>
          </button>
        ))}
      </div>
    </div>
  );
}
export function FamilyTripMetadataDialog({
  tripId,
  phone = false,
  onClose,
}: {
  tripId: number;
  phone?: boolean;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const confirmed = (current: () => boolean) => {
    if (current()) window.dispatchEvent(new CustomEvent('family:trips-changed'));
  };
  const editor = <FamilyTripMetadataEditor tripId={tripId} phone={phone} onConfirmed={confirmed} />;
  return phone ? (
    <MSheet open onClose={onClose} form ariaLabel={t('dashboard.editTrip')}>
      <FormSheetHeader icon={Type} title={t('dashboard.editTrip')} onClose={onClose} closeLabel={t('common.close')} />
      <FormSheetBody>{editor}</FormSheetBody>
    </MSheet>
  ) : (
    <Modal isOpen onClose={onClose} title={t('dashboard.editTrip')} size="3xl">
      {editor}
    </Modal>
  );
}

/** A settings entry point does not widen trip_edit or admit legacy raw mutations.
 * Closing the parent unmounts the whole private editor generation. */
export function FamilyTripMetadataLauncher({
  tripId,
  phone = false,
  open = true,
  repo,
}: {
  tripId: number;
  phone?: boolean;
  open?: boolean;
  repo?: FamilyFrontendRepository;
}) {
  return open && tripMetadataEditorSelected() ? (
    <MetadataLauncher key={tripId} tripId={tripId} phone={phone} repo={repo} />
  ) : null;
}
function MetadataLauncher({
  tripId,
  phone,
  repo,
}: {
  tripId: number;
  phone: boolean;
  repo?: FamilyFrontendRepository;
}) {
  const { t } = useTranslation(),
    [open, setOpen] = useState(false);
  return (
    <section className="mb-4 space-y-3">
      <button type="button" className={button} onClick={() => setOpen(!open)} aria-expanded={open}>
        {t(open ? 'common.close' : 'dashboard.editTrip')}
      </button>
      {open && <FamilyTripMetadataEditor tripId={tripId} phone={phone} repo={repo} />}
    </section>
  );
}
