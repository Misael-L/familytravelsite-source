import { useParams } from 'react-router';
import { INPUT, PANEL } from '../../components/shared/dialogParts';
import { useNetworkMode } from '../../hooks/useNetworkMode';
import { useTranslation } from '../../i18n';
import { familyFrontend, type FamilyFrontendRepository } from './repository';
import { checkedTripSharingEntry } from './tripSharingJournal';
import { tripSharingCommandsQualified } from './tripSharingQualification';
import { useTripInvitationEditor } from './useTripInvitationEditor';
const button =
  'min-h-[44px] rounded-lg border border-edge-secondary bg-surface-card px-4 py-2 font-medium text-content disabled:opacity-50';
const keys = new WeakMap<FamilyFrontendRepository, number>();
let sequence = 0;
export function FamilyTripInvitationPage({ repo = familyFrontend }: { repo?: FamilyFrontendRepository }) {
  const { token = '' } = useParams<{ token: string }>();
  if (!keys.has(repo)) keys.set(repo, ++sequence);
  return <Invitation key={keys.get(repo) + ':' + token} repo={repo} token={token} />;
}
function Invitation({ repo, token }: { repo: FamilyFrontendRepository; token: string }) {
  const { t } = useTranslation(),
    { offline } = useNetworkMode();
  const k = (s: string) => t('trip.familyInvite.' + s),
    a = (s: string) => t('members.family.' + s);
  const s = useTripInvitationEditor(repo, token);
  const disabled = s.loading || s.busy || s.expired,
    online = disabled || offline || !tripSharingCommandsQualified();
  if (s.expired)
    return (
      <main className={PANEL}>
        <p role="status">{a('expired')}</p>
      </main>
    );
  return (
    <main className="mx-auto max-w-xl space-y-4 px-5 py-8 text-content" aria-busy={s.loading || s.busy}>
      <h1 className="text-2xl font-semibold">{k('title')}</h1>
      <p>{k('hint')}</p>
      {s.loading && <p role="status">{t('common.loading')}</p>}
      {s.error && <p role="alert">{k('error')}</p>}
      {!tripSharingCommandsQualified() && <p role="status">{k('closed')}</p>}
      {offline && <p role="status">{t('common.needsConnection')}</p>}
      {s.notice && <p role="status">{s.notice === 'saved' ? k('confirmed') : a('unknown')}</p>}
      <button type="button" className={button} disabled={online} onClick={() => void s.refresh()}>
        {k('refresh')}
      </button>
      {s.view && (
        <section className={PANEL}>
          <h2 className="break-words text-xl font-semibold">{s.view.trip.name}</h2>
          <p>{k(s.view.admission.already_attending ? 'attending' : 'selfOnly')}</p>
          <p>
            {t('share.family.expires')} {s.view.link.expires_at}
          </p>
          {!s.view.admission.already_attending && !s.review && (
            <button
              type="button"
              className={button}
              disabled={online || s.pending || s.armed}
              onClick={() => void s.reviewChange()}
            >
              {k('review')}
            </button>
          )}
        </section>
      )}
      {s.review && !s.entry && (
        <section className={PANEL} aria-label={k('reviewTitle')}>
          <p>{k('reviewHint')}</p>
          <div className="flex flex-wrap gap-2">
            <button type="button" className={button} disabled={online || s.armed} onClick={s.edit}>
              {a('edit')}
            </button>
            <button type="button" className={button} disabled={online} onClick={() => void s.save()}>
              {k('confirm')}
            </button>
          </div>
        </section>
      )}
      {s.entries.length > 0 && (
        <label>
          {a('savedRequests')}
          <select
            className={INPUT}
            value={s.selected ?? ''}
            disabled={disabled}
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
        <section className={PANEL}>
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
                <button type="button" className={button} disabled={disabled} onClick={() => void s.action('withdraw')}>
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
        </section>
      )}
      {(s.view?.admission.already_attending || s.phase === 'committed') && (
        <button type="button" className={button} disabled={online} onClick={() => void s.openTrip()}>
          {k('open')}
        </button>
      )}
    </main>
  );
}
