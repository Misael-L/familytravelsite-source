import { listFamilyExportJobs, type FamilyExportJob } from '@family/backend/supabase/familyExport';
import { withFamilyOperationContext } from '@family/backend/supabase/operationContext';
import { stayAuthIdentity } from '@family/backend/supabase/stayRpc';
import { offlineSourceOwner } from '../../db/offlineDb';
import {
  ORIGINAL_COMMAND_ARCHIVE_KEY,
  originalCommandDomains,
  type OriginalCommandDomain,
} from '../../db/originalCommandArchive';
import { isEffectivelyOffline } from '../../sync/networkMode';
import { prepareOriginalWorkExport } from '../../sync/originalWorkExport';
import { captureReadSession } from '../../sync/readSession';
import { downloadBlob } from '../../utils/fileDownload';
import { captureFamilyActor } from './actorContext';
import * as exports from './familyRemovalExport';
import { getSupabaseBrowserClient } from './legacy/data/supabase/client';
import { getSupabaseUrl } from './legacy/data/supabase/env';
import { readNewTripSubmissions } from './newTripSubmissionJournal';
import { sameOriginalStayRow as same } from './originalStayIntentQueue';
import { packingDependencyHash } from './packingBagDependencyContract';
import { familyAuthStore } from './repository';
import { allowsTripGovernanceFallbackRpc } from './tripGovernanceFallbackBoundary';
import { tripGovernanceFallbackQualified } from './tripGovernanceFallbackProfile';
import {
  recoveryArchiveOriginal,
  recoveryNewTripOriginals,
  type RecoveryOriginal,
} from './tripGovernanceRecoveryOriginal';

export type RecoveryItem = { key: string; label: string; phase: string; canCheck: boolean };
export type RecoverySnapshot = { items: RecoveryItem[]; otherSaved: number; drafts: number };
type Slot = { original: RecoveryOriginal; exact(): Promise<void> };
const fail = () => Error('Recovery access changed. Reopen this page; your saved originals remain intact.');
const pending = new Set(['prepared', 'attempted', 'cancellation_pending', 'unconfirmed', 'ready']);
const readers: Record<number, (family: string, job: FamilyExportJob, current: () => boolean) => Promise<void>> = {
  14: exports.downloadFamilyRemovalExport,
  15: exports.downloadFamilyRemovalCopyExport,
  16: exports.downloadFamilyRemovalCopyCancellationExport,
  17: exports.downloadFamilyBookingLifecycleExport,
  18: exports.downloadFamilyTripLifecycleExport,
  19: exports.downloadFamilyTripIdentityExport,
  20: exports.downloadFamilyTripMetadataExport,
  21: exports.downloadFamilyTripLinkExport,
  22: exports.downloadFamilyTripExternalCoverExport,
  23: exports.downloadFamilyNewTripExport,
  24: exports.downloadFamilyPhotoTrackingExport,
  25: exports.downloadFamilyTripInvitationExport,
};
export const recoveryExportDownloadSupported = (job: Pick<FamilyExportJob, 'schemaVersion'>) =>
  Boolean(readers[job.schemaVersion]);
/** No write-session capability, journal settlement, local deletion or automatic
 * result checking. Every network action is an explicit current-owner read. */
function createRecoveryFrame(visible: () => boolean) {
  if (!tripGovernanceFallbackQualified()) throw fail();
  const session = captureReadSession(),
    actor = captureFamilyActor(),
    foundOwner = offlineSourceOwner();
  if (!foundOwner) throw fail();
  const owner = foundOwner;
  const openingState = familyAuthStore.getState();
  if (
    openingState.isLoading ||
    openingState.authCheckFailed ||
    openingState.authGate !== 'ok' ||
    !openingState.isAuthenticated
  )
    throw fail();
  const client = getSupabaseBrowserClient(),
    role = familyAuthStore.getState().membershipRole;
  const superAdmin = familyAuthStore.getState().isSuperAdmin;
  let retired = false,
    busy = false;
  const check = () => {
    session.assertCurrent();
    actor.assertCurrent();
    const state = familyAuthStore.getState();
    if (
      retired ||
      !visible() ||
      !tripGovernanceFallbackQualified() ||
      !owner ||
      getSupabaseUrl() !== owner.source ||
      getSupabaseBrowserClient() !== client ||
      !state.isAuthenticated ||
      state.isLoading ||
      state.authCheckFailed ||
      state.authGate !== 'ok' ||
      state.authUserId !== owner.user_id ||
      state.familyId !== owner.family_id ||
      state.personId !== owner.person_id ||
      state.membershipRole !== role ||
      state.isSuperAdmin !== superAdmin
    )
      throw fail();
  };
  check();
  const current = () => {
    try {
      check();
      return true;
    } catch {
      return false;
    }
  };
  const operation = async <T>(run: () => Promise<T>): Promise<T> => {
    check();
    if (busy) throw Error('A recovery action is already running.');
    busy = true;
    try {
      const result = await run();
      check();
      return result;
    } finally {
      busy = false;
    }
  };
  const online = () => {
    check();
    if (isEffectivelyOffline()) throw Error('Reconnect to check a saved result. Your originals remain saved.');
  };
  const owned = (p: RecoveryOriginal) => {
    check();
    const s = p.command.scope;
    if (
      !owner ||
      p.source !== owner.source ||
      s.user_id !== owner.user_id ||
      s.family_id !== owner.family_id ||
      s.person_id !== owner.person_id
    )
      throw fail();
  };
  return {
    session,
    owner,
    client,
    check,
    current,
    operation,
    online,
    owned,
    retire() {
      retired = true;
    },
  };
}

async function readRecoverySnapshot(frame: ReturnType<typeof createRecoveryFrame>) {
  const { session, check, owned } = frame;
  check();
  const before = await session.db.transaction(
    'r',
    session.db.syncMeta,
    session.db.mutationQueue,
    session.db.familyNewTripDrafts,
    session.db.familyNewTripSubmissions,
    async () => ({
      meta: await session.db.syncMeta.get(ORIGINAL_COMMAND_ARCHIVE_KEY),
      rows: await session.db.mutationQueue.toArray(),
      drafts: await session.db.familyNewTripDrafts.count(),
      submissions: await session.db.familyNewTripSubmissions.count(),
    })
  );
  check();
  const domains = originalCommandDomains(before.meta),
    next = new Map<string, Slot>();
  let otherSaved = domains ? 0 : before.meta ? 1 : 0;
  const covered = new Set<string>();
  const archived = Object.entries(domains ?? {}).flatMap(([domain, entries]) =>
    entries.map((entry) => ({ domain, entry }))
  );
  for (const { domain, entry } of archived) {
    covered.add(entry.id);
    try {
      const p = await recoveryArchiveOriginal(domain as OriginalCommandDomain, entry);
      check();
      if (!p) {
        if (entry.state === 'pending') otherSaved++;
        continue;
      }
      owned(p);
      if (entry.row_sha256 !== (await packingDependencyHash(entry.row, true))) throw fail();
      if (
        entry.state === 'pending' &&
        !same(
          before.rows.find((row) => row.id === entry.id),
          entry.row
        )
      )
        throw fail();
      const expected = structuredClone(entry);
      next.set(domain + ':' + p.id, {
        original: p,
        async exact() {
          check();
          const meta = await session.db.syncMeta.get(ORIGINAL_COMMAND_ARCHIVE_KEY);
          const saved = originalCommandDomains(meta)?.[domain as OriginalCommandDomain].find(
            (e) => e.id === expected.id
          );
          const row = await session.db.mutationQueue.get(expected.id);
          check();
          if (!same(saved, expected) || (expected.state === 'pending' && !same(row, expected.row))) throw fail();
        },
      });
    } catch {
      check();
      otherSaved++;
    }
  }
  otherSaved += before.rows.filter((row) => !covered.has(row.id)).length;
  try {
    for (const view of await readNewTripSubmissions(session))
      for (const p of recoveryNewTripOriginals(view)) {
        owned(p);
        const expected = structuredClone(view);
        next.set('new_trip:' + p.id, {
          original: p,
          async exact() {
            check();
            const found = (await readNewTripSubmissions(session)).find((v) => v.original.id === expected.original.id);
            check();
            if (!same(found, expected)) throw fail();
          },
        });
      }
  } catch {
    check();
    otherSaved += before.submissions;
  }
  check();
  return {
    slots: next,
    value: {
      items: [...next].map(([key, { original: p }]) => ({
        key,
        label: p.label,
        phase: p.phase,
        canCheck: pending.has(p.phase),
      })),
      otherSaved,
      drafts: before.drafts,
    },
  };
}

export function createTripGovernanceRecovery(visible: () => boolean) {
  const frame = createRecoveryFrame(visible);
  const { owner, client, check, current, operation, online, owned } = frame;
  let slots = new Map<string, Slot>();
  async function jobs() {
    online();
    try {
      const result = await withFamilyOperationContext({ assertCurrent: check }, () =>
        listFamilyExportJobs(owner.family_id)
      );
      check();
      if (result.familyId !== owner.family_id) throw fail();
      return result;
    } catch (error) {
      check();
      // The history RPC is reviewer-only. A current private-session/permission
      // denial is not an outage and must not expose cached jobs or issue a signer.
      if (error && typeof error === 'object' && 'code' in error && error.code === '42501')
        return { familyId: owner.family_id, canManage: false, jobs: [] };
      throw error;
    }
  }
  return {
    current,
    retire() {
      frame.retire();
      slots.clear();
    },
    snapshot: () =>
      operation(async () => {
        const result = await readRecoverySnapshot(frame);
        slots = result.slots;
        return result.value;
      }),
    jobs: () => operation(jobs),
    inspect: (key: string) =>
      operation(async () => {
        online();
        const slot = slots.get(key);
        if (!slot || !pending.has(slot.original.phase)) throw fail();
        const p = slot.original;
        owned(p);
        await slot.exact();
        const identity = await withFamilyOperationContext({ assertCurrent: check }, () => stayAuthIdentity());
        check();
        if (identity.user_id !== owner.user_id) throw fail();
        const fence = async () => {
          online();
          const now = await withFamilyOperationContext({ assertCurrent: check }, () => stayAuthIdentity());
          check();
          if (!same(now, identity)) throw fail();
          await slot.exact();
          check();
        };
        const args = { p_command: p.command, p_cancel: false };
        if (!allowsTripGovernanceFallbackRpc(p.rpc, JSON.stringify(args))) throw fail();
        await fence();
        let response;
        try {
          response = await withFamilyOperationContext({ assertCurrent: check }, () => client.rpc(p.rpc, args));
        } finally {
          await fence();
        }
        if (response.error)
          throw Error('This result cannot be checked right now. Keep or download your original work.');
        let status: string;
        try {
          status = await p.result(response.data, identity.session_id);
        } catch {
          throw Error('The result could not be verified. Your original request remains saved.');
        }
        await fence();
        return status;
      }),
    archive: () =>
      operation(async () => {
        const packet = await prepareOriginalWorkExport();
        try {
          check();
          packet.assertCurrent();
          downloadBlob(packet.blob, packet.filename);
        } finally {
          packet.dispose();
        }
      }),
    download: (jobId: string) =>
      operation(async () => {
        const listed = await jobs(),
          job = listed.jobs.find((j) => j.id === jobId);
        if (!listed.canManage || !job || job.status !== 'completed') throw fail();
        if (readers[job.schemaVersion]) await readers[job.schemaVersion](owner.family_id, job, current);
        else throw Error('This saved export needs the full editor. It has not been changed.');
        check();
      }),
  };
}
export type TripGovernanceRecovery = ReturnType<typeof createTripGovernanceRecovery>;
