import { useId } from 'react';
import { INPUT, PANEL } from '../../components/shared/dialogParts';
import { DialogSection } from '../../components/shared/DialogShell';
import { TripMemberAvatar } from '../../components/Trips/TripMemberAvatar';
import { useNetworkMode } from '../../hooks/useNetworkMode';
import { useTranslation } from '../../i18n';
import { familyFrontend, type FamilyFrontendRepository } from './repository';
import { type TripPeopleCommand, type TripPeopleDesired } from './tripPeopleCommandContract';
import { tripPeopleCommandsQualified } from './tripPeopleCommandQualification';
import type { TripPeopleView } from './tripPeopleContract';
import { checkedTripPeopleEntry } from './tripPeopleJournal';
import { useTripPeopleEditor } from './useTripPeopleEditor';
type Props = {
  tripId: number;
  phone?: boolean;
  onMembersChanged?: () => Promise<void> | void;
  repo?: FamilyFrontendRepository;
};
const repositories = new WeakMap<FamilyFrontendRepository, number>();
let sequence = 0;
function repositoryKey(repo: FamilyFrontendRepository) {
  let n = repositories.get(repo);
  if (n === undefined) {
    n = ++sequence;
    repositories.set(repo, n);
  }
  return n;
}
export function FamilyTripPeopleEditor(props: Props) {
  const repo = props.repo ?? familyFrontend;
  return <PeopleEditor key={repositoryKey(repo) + ':' + props.tripId} {...props} repo={repo} />;
}
type State = ReturnType<typeof useTripPeopleEditor>;
const button =
  'min-h-[42px] rounded-lg border border-edge-secondary bg-surface-card px-3 py-2 text-sm font-medium text-content disabled:opacity-50';
function peopleCommandLabel(command: TripPeopleCommand, k: (key: string) => string, view: TripPeopleView | null) {
  if (command.format === 'family.trip-guest-command.v1')
    return k(command.action === 'create' ? 'addGuest' : 'renameGuest') + ' · ' + command.name;
  const target = command.format === 'family.trip-membership-command.v1' ? command.person_id : command.target_person_id;
  const person = [...(view?.roster ?? []), ...(view?.directory ?? []), ...(view?.owner ? [view.owner] : [])].find(
    (p) => p.person_id === target
  );
  const action =
    command.format === 'family.trip-membership-command.v1' ? k(command.is_active ? 'join' : 'retire') : k('ownership');
  return action + (person ? ' · ' + person.display_name : '');
}
function PeopleEditor({ tripId, phone = false, onMembersChanged, repo }: Props & { repo: FamilyFrontendRepository }) {
  const { t } = useTranslation(),
    { offline } = useNetworkMode(),
    uid = useId();
  const k = (key: string) => t('members.family.' + key);
  const state = useTripPeopleEditor(repo, tripId, async (current) => {
    if (current()) await onMembersChanged?.();
  });
  const disabled = state.loading || state.busy || state.expired;
  const onlineDisabled = disabled || offline || !tripPeopleCommandsQualified();
  const editDisabled = onlineDisabled || state.pending || state.armed || !state.view?.authority.manage;
  if (state.expired) return <p role="status">{k('expired')}</p>;
  return (
    <div
      className="flex min-w-0 flex-col gap-5 text-sm text-content"
      data-trip-people-editor={phone ? 'phone' : 'desktop'}
      aria-busy={state.loading || state.busy}
    >
      {state.loading && <p role="status">{k('loading')}</p>}
      {state.error && (
        <p role="alert" className="break-words text-danger">
          {k('error')}
        </p>
      )}
      {state.notice && <p role="status">{k(state.notice)}</p>}
      {offline && <p role="status">{t('common.needsConnection')}</p>}
      {!tripPeopleCommandsQualified() && <p role="status">{k('readOnly')}</p>}
      <div>
        <button type="button" className={button} disabled={disabled || offline} onClick={() => void state.refresh()}>
          {k('refresh')}
        </button>
      </div>
      {state.view && (
        <>
          <DialogSection label={k('travelers')}>
            <p className="m-0 text-content-muted">{k('historyHint')}</p>
            {state.view.roster.length === 0 && <p>{k('noTravelers')}</p>}
            <ul className="m-0 list-none space-y-2 p-0">
              {state.view.roster.map((person) => (
                <li key={person.person_id} className={PANEL} data-person-id={person.person_id}>
                  <div className="flex min-w-0 items-center gap-2">
                    <TripMemberAvatar username={person.display_name} avatarUrl={null} />
                    <span className="min-w-0 break-words font-semibold">{person.display_name}</span>
                  </div>
                  <span className="text-content-muted">
                    {k(person.kind === 'trip_guest' ? 'guest' : 'familyMember')} ·{' '}
                    {k(person.archived ? 'archived' : person.is_active ? 'traveling' : 'notTraveling')}
                  </span>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      className={button}
                      disabled={editDisabled || (!person.is_active && person.archived)}
                      onClick={() =>
                        state.begin({ kind: 'membership', person_id: person.person_id, is_active: !person.is_active })
                      }
                    >
                      {k(person.is_active ? 'retire' : 'rejoin')}
                    </button>
                    {person.kind === 'trip_guest' && !person.archived && (
                      <button
                        type="button"
                        className={button}
                        disabled={editDisabled}
                        onClick={() =>
                          state.begin({ kind: 'guest', guest_person_id: person.person_id, name: person.display_name })
                        }
                      >
                        {k('renameGuest')}
                      </button>
                    )}
                  </div>
                </li>
              ))}
            </ul>
            <label htmlFor={uid + '-traveler'} className="mt-3 block font-semibold">
              {k('addTraveler')}
            </label>
            <select
              id={uid + '-traveler'}
              className={INPUT}
              value={state.draft?.kind === 'membership' && state.draft.is_active ? state.draft.person_id : ''}
              disabled={editDisabled}
              onChange={(e) => {
                if (e.target.value) state.begin({ kind: 'membership', person_id: e.target.value, is_active: true });
              }}
            >
              <option value="">{k('choosePerson')}</option>
              {state.view.directory
                .filter((p) => !p.is_active && !p.archived)
                .map((p) => (
                  <option key={p.person_id} value={p.person_id}>
                    {p.display_name}
                  </option>
                ))}
            </select>
            <button
              type="button"
              className={button + ' mt-2'}
              disabled={editDisabled}
              onClick={() => state.begin({ kind: 'guest', guest_person_id: null, name: '' })}
            >
              {k('addGuest')}
            </button>
          </DialogSection>
          <DialogSection label={k('ownership')}>
            <p className="m-0 break-words font-semibold">{state.view.owner?.display_name ?? k('unassigned')}</p>
            <p className="text-content-muted">{k('ownershipHint')}</p>
            <label htmlFor={uid + '-owner'} className="block font-semibold">
              {k('chooseOwner')}
            </label>
            <select
              id={uid + '-owner'}
              className={INPUT}
              value={state.draft?.kind === 'owner' ? state.draft.target_person_id : ''}
              disabled={editDisabled}
              onChange={(e) => {
                if (e.target.value) state.begin({ kind: 'owner', target_person_id: e.target.value });
              }}
            >
              <option value="">{k('choosePerson')}</option>
              {state.view.directory
                .filter((p) => p.owner_eligible)
                .map((p) => (
                  <option key={p.person_id} value={p.person_id}>
                    {p.display_name}
                  </option>
                ))}
            </select>
          </DialogSection>
        </>
      )}
      {state.draft && !state.entry && <PeopleDraft state={state} disabled={onlineDisabled} uid={uid} k={k} />}
      <PeopleRecovery state={state} disabled={disabled} onlineDisabled={onlineDisabled} k={k} />
    </div>
  );
}
function desiredLabel(desired: TripPeopleDesired, state: State, k: (key: string) => string) {
  if (desired.kind === 'guest')
    return k(desired.guest_person_id === null ? 'addGuest' : 'renameGuest') + ' · ' + desired.name;
  const context = state.review?.context;
  const name =
    context && 'subject' in context
      ? context.subject?.display_name
      : context && 'target' in context
        ? context.target.display_name
        : '';
  return k(desired.kind === 'owner' ? 'ownership' : desired.is_active ? 'join' : 'retire') + (name ? ' · ' + name : '');
}
function PeopleDraft({
  state,
  disabled,
  uid,
  k,
}: {
  state: State;
  disabled: boolean;
  uid: string;
  k: (key: string) => string;
}) {
  if (!state.draft) return null;
  return (
    <section aria-label={k('change')} className={PANEL}>
      <h3 className="m-0 font-semibold">{k('change')}</h3>
      <p className="break-words">{desiredLabel(state.draft, state, k)}</p>
      {state.draft.kind === 'guest' && (
        <label htmlFor={uid + '-guest'}>
          {k('guestName')}
          <input
            id={uid + '-guest'}
            className={INPUT}
            value={state.draft.name}
            disabled={disabled || !!state.review || state.armed}
            onChange={(e) => state.changeName(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                if (!state.review && !state.armed) void state.reviewChange();
              }
            }}
          />
        </label>
      )}
      {state.review && <p role="status">{k('reviewHint')}</p>}
      <div className="flex flex-wrap gap-2">
        {state.review ? (
          <>
            <button type="button" className={button} disabled={disabled || state.armed} onClick={() => state.edit()}>
              {k('edit')}
            </button>
            <button
              type="button"
              className={button + ' bg-content !text-surface-card'}
              disabled={disabled}
              onClick={() => void state.save()}
            >
              {k('save')}
            </button>
          </>
        ) : (
          <button
            type="button"
            className={button}
            disabled={disabled || state.armed || (state.draft.kind === 'guest' && !state.draft.name.trim())}
            onClick={() => void state.reviewChange()}
          >
            {k('review')}
          </button>
        )}
      </div>
    </section>
  );
}
function PeopleRecovery({
  state,
  disabled,
  onlineDisabled,
  k,
}: {
  state: State;
  disabled: boolean;
  onlineDisabled: boolean;
  k: (key: string) => string;
}) {
  return (
    <section aria-label={k('savedRequests')} className="flex flex-col gap-3">
      {state.entries.length > 0 && (
        <label>
          {k('savedRequests')}
          <select
            className={INPUT}
            value={state.selected ?? ''}
            disabled={disabled}
            onChange={(e) => state.select(e.target.value)}
          >
            <option value="" disabled={state.pending}>
              {k('chooseRequest')}
            </option>
            {state.entries.map((e) => {
              const p = checkedTripPeopleEntry(e);
              return (
                <option key={e.id} value={e.id}>
                  {peopleCommandLabel(p.original.command, k, state.view)} · {k(p.phase)}
                </option>
              );
            })}
          </select>
        </label>
      )}
      {state.entry && (
        <>
          <p className="break-words font-semibold">
            {peopleCommandLabel(checkedTripPeopleEntry(state.entry).original.command, k, state.view)}
          </p>
          <p role="status">{k(state.phase ?? 'unknown')}</p>
          <div className="flex flex-wrap gap-2">
            {state.phase === 'prepared' && (
              <>
                <button
                  type="button"
                  className={button}
                  disabled={
                    onlineDisabled ||
                    state.view?.scope.session_id !==
                      checkedTripPeopleEntry(state.entry).original.command.scope.session_id
                  }
                  onClick={() => void state.action('submit')}
                >
                  {k('send')}
                </button>
                <button
                  type="button"
                  className={button}
                  disabled={disabled}
                  onClick={() => void state.action('withdraw')}
                >
                  {k('withdraw')}
                </button>
              </>
            )}
            {(state.phase === 'attempted' || state.phase === 'cancellation_pending') && (
              <>
                <button
                  type="button"
                  className={button}
                  disabled={onlineDisabled}
                  onClick={() => void state.action('inspect')}
                >
                  {k('inspect')}
                </button>
                <button
                  type="button"
                  className={button}
                  disabled={onlineDisabled}
                  onClick={() => void state.action('cancel')}
                >
                  {k('cancelRequest')}
                </button>
                {state.phase === 'attempted' && (
                  <button
                    type="button"
                    className={button}
                    disabled={
                      onlineDisabled ||
                      state.view?.scope.session_id !==
                        checkedTripPeopleEntry(state.entry).original.command.scope.session_id
                    }
                    onClick={() => void state.action('retry')}
                  >
                    {k('retry')}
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
