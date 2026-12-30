import { useId, useState } from 'react';
import { INPUT, PANEL } from '../../components/shared/dialogParts';
import { DialogSection } from '../../components/shared/DialogShell';
import { DEFAULT_PERMS, type SharePerm } from '../../components/Trips/tripLinkContract';
import { useNetworkMode } from '../../hooks/useNetworkMode';
import { useTranslation } from '../../i18n';
import { familyFrontend, type FamilyFrontendRepository } from './repository';
import type { TripLinkPurpose } from './tripLinkLifecycleContract';
import { checkedTripSharingEntry } from './tripSharingJournal';
import { tripSharingCommandsQualified } from './tripSharingQualification';
import { useTripSharingEditor } from './useTripSharingEditor';
const button =
  'min-h-[44px] rounded-lg border border-edge-secondary bg-surface-card px-3 py-2 font-medium text-content disabled:opacity-50';
type Props = { tripId: number; purpose?: TripLinkPurpose; phone?: boolean; repo?: FamilyFrontendRepository };
const keys = new WeakMap<FamilyFrontendRepository, number>();
let seq = 0;
export function FamilyTripSharingEditor(props: Props) {
  const repo = props.repo ?? familyFrontend;
  if (!keys.has(repo)) keys.set(repo, ++seq);
  return (
    <Editor key={keys.get(repo) + ':' + props.tripId + ':' + (props.purpose ?? 'public_read')} {...props} repo={repo} />
  );
}
const choices: { key: SharePerm; label: string }[] = [
  { key: 'share_map', label: 'share.permMap' },
  { key: 'share_bookings', label: 'share.permBookings' },
  { key: 'share_packing', label: 'share.permPacking' },
  { key: 'share_budget', label: 'share.permBudget' },
  { key: 'share_collab', label: 'share.permCollab' },
  { key: 'share_travel_only', label: 'share.family.travelOnly' },
  { key: 'share_hide_images', label: 'share.family.hideImages' },
];
function Editor({ tripId, phone, repo, purpose = 'public_read' }: Props & { repo: FamilyFrontendRepository }) {
  const { t } = useTranslation(),
    { offline } = useNetworkMode(),
    id = useId();
  const inviting = purpose === 'trip_invite';
  const inviteWords = new Set([
    'active',
    'disabled',
    'linkExpired',
    'lostLink',
    'url',
    'rotate',
    'create',
    'revoke',
    'rotateHint',
    'revokeHint',
    'saved',
  ]);
  const k = (s: string) => t((inviting && inviteWords.has(s) ? 'share.invitation.' : 'share.family.') + s),
    a = (s: string) => t('members.family.' + s);
  const s = useTripSharingEditor(repo, tripId, purpose);
  const [perms, setPerms] = useState({ ...DEFAULT_PERMS }),
    [days, setDays] = useState(7);
  const disabled = s.loading || s.busy || s.expired,
    online = disabled || offline || !tripSharingCommandsQualified();
  const edit = online || s.pending || s.armed || !!s.review;
  const current = s.view?.state.current;
  const reviewed = s.review?.command;
  const desired = reviewed?.format === 'family.trip-link-command.v1' ? reviewed.desired : null;
  if (s.expired) return <p role="status">{a('expired')}</p>;
  return (
    <section
      className="flex min-w-0 flex-col gap-4 text-sm text-content"
      data-trip-sharing-purpose={purpose}
      data-trip-sharing-editor={phone ? 'phone' : 'desktop'}
      aria-busy={s.loading || s.busy}
    >
      <DialogSection label={t(inviting ? 'trip.invite.linkTitle' : 'share.linkTitle')}>
        <p>{t(inviting ? 'share.invitation.hint' : 'share.linkHint')}</p>
        {s.loading && <p role="status">{t('common.loading')}</p>}
        {s.error && <p role="alert">{k('error')}</p>}
        {s.notice && <p role="status">{s.notice === 'saved' ? k('saved') : a('unknown')}</p>}
        {s.pending && !s.entry && <p role="status">{k('pendingOther')}</p>}
        {offline && <p role="status">{t('common.needsConnection')}</p>}
        {!tripSharingCommandsQualified() && <p role="status">{k('readOnly')}</p>}
        <button type="button" className={button} disabled={online} onClick={() => void s.refresh()}>
          {k('refresh')}
        </button>
        {s.view && (
          <>
            <p role="status">{k(current ? (current.expired ? 'linkExpired' : 'active') : 'disabled')}</p>
            {current && (
              <p>
                {k('expires')} <time dateTime={current.expires_at}>{current.expires_at}</time>
              </p>
            )}
            {current?.permissions && (
              <p>
                {!inviting && (
                  <>
                    {k('visible')}{' '}
                    {choices
                      .filter((c) => current.permissions?.[c.key])
                      .map((c) => t(c.label))
                      .join(' · ') || k('none')}
                  </>
                )}
              </p>
            )}
            {current && !current.expired && !s.url && <p>{k('lostLink')}</p>}
            {s.url && (
              <div className="flex min-w-0 flex-wrap gap-2">
                <input className={INPUT} aria-label={k('url')} readOnly value={s.url} />
                <button type="button" className={button} disabled={online} onClick={() => void s.copy()}>
                  {s.copied ? t('common.copied') : t('common.copy')}
                </button>
              </div>
            )}
            <fieldset disabled={edit} className="min-w-0 space-y-2">
              {!inviting && <legend className="font-semibold">{k('visible')}</legend>}
              {!inviting &&
                choices.map((c) => (
                  <label key={c.key} className="flex min-h-[44px] items-center gap-2">
                    <input
                      type="checkbox"
                      checked={perms[c.key]}
                      onChange={(e) => setPerms({ ...perms, [c.key]: e.target.checked })}
                    />
                    {t(c.label)}
                  </label>
                ))}
              <label htmlFor={id + '-expiry'}>{k('duration')}</label>
              <select
                id={id + '-expiry'}
                className={INPUT}
                value={days}
                onChange={(e) => setDays(Number(e.target.value))}
              >
                {[1, 7, 30].map((n) => (
                  <option key={n} value={n}>
                    {t('dashboard.days', { count: n })}
                  </option>
                ))}
              </select>
            </fieldset>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                className={button}
                disabled={edit || !s.view.admission.issue}
                onClick={() => s.begin({ kind: 'issue', permissions: perms, days })}
              >
                {k(current ? 'rotate' : 'create')}
              </button>
              {current && (
                <button type="button" className={button} disabled={edit} onClick={() => s.begin({ kind: 'revoke' })}>
                  {k('revoke')}
                </button>
              )}
            </div>
          </>
        )}
      </DialogSection>
      {s.draft && !s.entry && (
        <section className={PANEL} aria-label={a('change')}>
          <p>{k(s.draft.kind === 'revoke' ? 'revokeHint' : 'rotateHint')}</p>
          {desired?.kind === 'issue' && (
            <>
              <p>
                {!inviting && (
                  <>
                    {k('visible')}{' '}
                    {choices
                      .filter((c) => desired.permissions?.[c.key])
                      .map((c) => t(c.label))
                      .join(' · ') || k('none')}
                  </>
                )}
              </p>
              <p>
                {k('expires')} {desired.expires_at}
              </p>
            </>
          )}
          {s.review ? (
            <>
              <p role="status">{a('reviewHint')}</p>
              <div className="flex flex-wrap gap-2">
                <button type="button" className={button} disabled={online || s.armed} onClick={s.edit}>
                  {a('edit')}
                </button>
                <button type="button" className={button} disabled={online} onClick={() => void s.save()}>
                  {a('save')}
                </button>
              </div>
            </>
          ) : (
            <button type="button" className={button} disabled={online || s.armed} onClick={() => void s.reviewChange()}>
              {a('review')}
            </button>
          )}
        </section>
      )}
      <section aria-label={a('savedRequests')} className="space-y-2">
        {s.entries.length > 0 && (
          <label>
            {a('savedRequests')}
            <select
              className={INPUT}
              disabled={disabled}
              value={s.selected ?? ''}
              onChange={(e) => s.select(e.target.value)}
            >
              <option value="" disabled={s.pending}>
                {a('chooseRequest')}
              </option>
              {s.entries.map((e) => (
                <option key={e.id} value={e.id}>
                  {e.id} · {a(checkedTripSharingEntry(e).phase)}
                </option>
              ))}
            </select>
          </label>
        )}
        {s.entry && (
          <>
            <p role="status">{a(s.phase ?? 'unknown')}</p>
            <div className="flex flex-wrap gap-2">
              {s.phase === 'prepared' && (
                <>
                  <button
                    type="button"
                    className={button}
                    disabled={
                      online ||
                      s.view?.scope.session_id !== checkedTripSharingEntry(s.entry).original.command.scope.session_id
                    }
                    onClick={() => void s.action('submit')}
                  >
                    {a('send')}
                  </button>
                  <button
                    type="button"
                    className={button}
                    disabled={disabled}
                    onClick={() => void s.action('withdraw')}
                  >
                    {a('withdraw')}
                  </button>
                </>
              )}
              {(s.phase === 'attempted' || s.phase === 'cancellation_pending') && (
                <>
                  <button type="button" className={button} disabled={online} onClick={() => void s.action('inspect')}>
                    {a('inspect')}
                  </button>
                  <button type="button" className={button} disabled={online} onClick={() => void s.action('cancel')}>
                    {a('cancelRequest')}
                  </button>
                  {s.phase === 'attempted' && (
                    <button
                      type="button"
                      className={button}
                      disabled={
                        online ||
                        s.view?.scope.session_id !== checkedTripSharingEntry(s.entry).original.command.scope.session_id
                      }
                      onClick={() => void s.action('retry')}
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
    </section>
  );
}
