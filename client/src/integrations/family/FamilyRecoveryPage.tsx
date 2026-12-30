import type { FamilyExportJobs } from '@family/backend/supabase/familyExport';
import { Download, LifeBuoy, LogOut, RefreshCw } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { onPrivateSessionEnd } from '../../db/privateSessionEvents';
import { useNetworkMode } from '../../hooks/useNetworkMode';
import { useAuthStore } from '../../store/authStore';
import { onFamilyActorChange } from './actorContext';
import {
  createTripGovernanceRecovery,
  recoveryExportDownloadSupported,
  type RecoverySnapshot,
  type TripGovernanceRecovery,
} from './tripGovernanceRecovery';

const button =
  'inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border border-edge px-4 py-2 text-sm font-semibold text-content disabled:opacity-50';
const resultMessage = (status: string) =>
  status === 'committed' || status === 'applied'
    ? 'Result confirmed. Your original request is still retained.'
    : status === 'cancelled'
      ? 'The request was stopped. Your original is still retained.'
      : 'No confirmed result yet. Keep your original request.';
const phaseMessage = (phase: string) =>
  ['committed', 'applied'].includes(phase)
    ? 'Previously confirmed'
    : ['cancelled', 'withdrawn', 'not_applicable'].includes(phase)
      ? 'Previously stopped or completed'
      : 'Original request retained';

/** Mounted only inside the existing authenticated/MFA/member route boundary.
 * This page never mounts ordinary editors or starts a result check on its own. */
export default function FamilyRecoveryPage() {
  const [generation, setGeneration] = useState(0);
  return <RecoveryView key={generation} refresh={() => setGeneration((n) => n + 1)} />;
}
function RecoveryView({ refresh }: { refresh(): void }) {
  const { offline } = useNetworkMode();
  const [snapshot, setSnapshot] = useState<RecoverySnapshot | null>(null);
  const [jobs, setJobs] = useState<FamilyExportJobs | null>(null),
    [message, setMessage] = useState('');
  const [exportError, setExportError] = useState(''),
    [busy, setBusy] = useState(true);
  const [results, setResults] = useState<Record<string, string>>({});
  const mounted = useRef(false);
  const controller = useRef<TripGovernanceRecovery | null>(null),
    flight = useRef<{ kind: 'recovery' | 'logout' } | null>(null);
  useEffect(() => {
    let live = true;
    mounted.current = true;
    let recovery: TripGovernanceRecovery | null = null;
    const visible = () => live && document.visibilityState !== 'hidden';
    const retire = () => {
      recovery?.retire();
      if (live) {
        if (flight.current?.kind !== 'logout') {
          flight.current = null;
          setBusy(false);
        }
        setSnapshot(null);
        setJobs(null);
        setResults({});
        setMessage('Recovery access changed. Refresh this view; your originals remain saved.');
      }
    };
    const changedVisibility = () => {
      if (document.visibilityState === 'hidden') retire();
    };
    const actor = onFamilyActorChange(retire),
      privateSession = onPrivateSessionEnd(retire);
    document.addEventListener('visibilitychange', changedVisibility);
    void (async () => {
      try {
        recovery = createTripGovernanceRecovery(visible);
        controller.current = recovery;
        const value = await recovery.snapshot();
        if (recovery.current()) setSnapshot(value);
        try {
          const exported = await recovery.jobs();
          if (recovery.current()) setJobs(exported);
        } catch {
          if (recovery.current())
            setExportError('Saved exports are unavailable right now. Your local originals can still be downloaded.');
        }
      } catch {
        if (live)
          setMessage('Recovery needs the original signed-in account. Refresh this view; nothing has been removed.');
      } finally {
        if (live) setBusy(false);
      }
    })();
    return () => {
      live = false;
      mounted.current = false;
      recovery?.retire();
      if (controller.current === recovery) controller.current = null;
      actor();
      privateSession();
      document.removeEventListener('visibilitychange', changedVisibility);
    };
  }, []);
  const run = async (action: (c: TripGovernanceRecovery) => Promise<void>) => {
    const c = controller.current;
    if (!c || !c.current() || flight.current) return;
    const token = { kind: 'recovery' as const };
    flight.current = token;
    setBusy(true);
    setMessage('');
    try {
      await action(c);
    } catch (error) {
      if (c.current())
        setMessage(error instanceof Error ? error.message : 'Recovery could not finish. Your originals remain saved.');
    } finally {
      if (flight.current === token) {
        flight.current = null;
        if (c.current()) setBusy(false);
      }
    }
  };
  const signOut = async () => {
    if (flight.current) return;
    const token = { kind: 'logout' as const };
    flight.current = token;
    setBusy(true);
    setMessage('');
    try {
      await useAuthStore.getState().logout();
    } catch {
      if (mounted.current) setMessage('Sign out could not finish. Reconnect and try again.');
    } finally {
      if (flight.current === token) {
        flight.current = null;
        if (mounted.current) setBusy(false);
      }
    }
  };
  return (
    <main className="min-h-screen bg-surface px-4 py-8 text-content sm:px-8" data-family-recovery="true">
      <div className="mx-auto max-w-3xl space-y-6">
        <header className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <LifeBuoy aria-hidden="true" className="mb-3 h-8 w-8" />
            <h1 className="text-2xl font-bold">Recovery mode</h1>
            <p className="mt-2 max-w-xl text-sm text-content-muted">
              Changes are paused. Your saved requests and original images remain intact.
            </p>
          </div>
          <button
            className={button}
            disabled={busy}
            onClick={() => {
              void signOut();
            }}
          >
            <LogOut className="h-4 w-4" aria-hidden="true" />
            Sign out
          </button>
        </header>
        <div className="flex flex-wrap gap-3">
          <button
            className={button}
            disabled={busy}
            onClick={() => {
              if (!flight.current) refresh();
            }}
          >
            <RefreshCw className="h-4 w-4" aria-hidden="true" />
            Refresh recovery
          </button>
          <button
            className={button}
            disabled={busy || !snapshot}
            onClick={() => {
              void run(async (c) => c.archive());
            }}
          >
            <Download className="h-4 w-4" aria-hidden="true" />
            Download original work
          </button>
        </div>
        {offline && (
          <p role="status">You are offline. Reconnect to check server results or download a saved Family export.</p>
        )}
        {message && (
          <p role="alert" className="rounded-xl border border-edge p-4 text-sm">
            {message}
          </p>
        )}
        {busy && !snapshot && <p role="status">Opening saved work…</p>}
        {snapshot && (
          <section aria-labelledby="recovery-work-heading" className="space-y-3">
            <h2 id="recovery-work-heading" className="text-lg font-semibold">
              Saved requests
            </h2>
            <p className="text-sm text-content-muted">
              Checking a result does not retry, cancel or remove its original request.
            </p>
            {snapshot.items.length === 0 && (
              <p className="text-sm">No supported saved requests were found in this account.</p>
            )}
            <ul className="space-y-3">
              {snapshot.items.map((item) => (
                <li key={item.key} className="rounded-xl border border-edge bg-surface-card p-4">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <h3 className="font-medium">{item.label}</h3>
                      <p className="mt-1 text-sm text-content-muted">{phaseMessage(item.phase)}</p>
                    </div>
                    {item.canCheck && (
                      <button
                        className={button}
                        disabled={busy || offline}
                        onClick={() => {
                          void run(async (c) => {
                            const result = await c.inspect(item.key);
                            if (c.current()) setResults((old) => ({ ...old, [item.key]: resultMessage(result) }));
                          });
                        }}
                      >
                        Check result
                      </button>
                    )}
                  </div>
                  {results[item.key] && (
                    <p role="status" className="mt-3 text-sm">
                      {results[item.key]}
                    </p>
                  )}
                </li>
              ))}
            </ul>
            {!!snapshot.drafts && (
              <p className="text-sm">
                {snapshot.drafts} saved New Trip draft(s) are included in your original-work download.
              </p>
            )}
            {!!snapshot.otherSaved && (
              <p role="status" className="rounded-xl border border-edge p-4 text-sm">
                {snapshot.otherSaved} other saved item(s) need the full editor. Download original work to keep a copy;
                these items have not been removed.
              </p>
            )}
          </section>
        )}
        <section aria-labelledby="recovery-exports-heading" className="space-y-3">
          <h2 id="recovery-exports-heading" className="text-lg font-semibold">
            Saved Family exports
          </h2>
          <p className="text-sm text-content-muted">Family managers can download an existing completed export.</p>
          {exportError && (
            <p role="status" className="text-sm">
              {exportError}
            </p>
          )}
          {jobs && !jobs.canManage && <p className="text-sm">Your current access does not allow Family exports.</p>}
          {jobs?.canManage && (
            <ul className="space-y-3">
              {jobs.jobs.map((job) => (
                <li
                  key={job.id}
                  className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-edge p-4"
                >
                  <p className="text-sm">Family export · {job.status}</p>
                  {job.status === 'completed' && !recoveryExportDownloadSupported(job) && (
                    <p className="text-sm text-content-muted">This saved export is preserved for the full editor.</p>
                  )}
                  {job.status === 'completed' && recoveryExportDownloadSupported(job) && (
                    <button
                      className={button}
                      disabled={busy || offline}
                      onClick={() => {
                        void run(async (c) => c.download(job.id));
                      }}
                    >
                      Download saved export
                    </button>
                  )}
                </li>
              ))}
            </ul>
          )}
          {jobs?.canManage && jobs.jobs.length === 0 && <p className="text-sm">No saved exports are available.</p>}
        </section>
      </div>
    </main>
  );
}
