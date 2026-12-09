import { stayAuthIdentity } from '@family/backend/supabase/stayRpc';
import { ORIGINAL_COMMAND_ARCHIVE_KEY, originalCommandDomains } from '../../db/originalCommandArchive';
import type { PlannerFileLifecyclePort } from '../../repo/plannerFileLifecyclePort';
import { useTripStore } from '../../store/tripStore';
import { captureWriteSession } from '../../sync/writeSession';
import { fileFailure } from './fileCommandOriginal';
import { requireFileReceiptActions } from './fileReceiptRetention';
import { bindFileSelectionReceipt, fileSelectionReceipt, prepareFileSelection } from './fileSelectionContract';
import { fileSelectionOriginal, fileSelectionQueue } from './fileSelectionOriginal';
import { FileSelectionSession, type FileSelectionEnvironment } from './fileSelectionSession';
import { packingDependencyHash } from './packingBagDependencyContract';
import type { FamilyFrontendRepository } from './repository';
import { openTripFileUploadStore } from './tripFileUploadStore';
export class RetainedFileLifecyclePort implements PlannerFileLifecyclePort {
  private flight: Promise<void> | null = null;
  constructor(
    private repo: FamilyFrontendRepository,
    private env: FileSelectionEnvironment & {
      receiptRetention?: boolean;
      allowed: () => boolean;
      refresh: (trip: string) => Promise<void>;
      block: (trip: string) => Promise<void>;
    }
  ) {}
  async results(selector: number | string) {
    const owner = captureWriteSession(),
      trip = await this.repo.tripUuid(selector),
      source = this.env.source();
    owner.assertCurrent();
    const actor = await this.repo.session();
    owner.assertCurrent();
    const domains = originalCommandDomains(await owner.db.syncMeta.get(ORIGINAL_COMMAND_ARCHIVE_KEY));
    owner.assertCurrent();
    if (!domains) throw fileFailure();
    const native = this.repo.knownViews()?.ids.register('trip', trip);
    if (native === undefined) throw fileFailure();
    const candidates = domains.file_selection
      .filter((e) => e.row.tripId === native)
      .sort((a, b) => b.row.createdAt - a.row.createdAt);
    for (const e of candidates) {
      const p = fileSelectionOriginal.parse(e.row.body);
      if (
        p.source_url !== source ||
        p.command.scope.trip_id !== trip ||
        p.command.scope.user_id !== actor.userId ||
        p.command.scope.family_id !== actor.familyId ||
        p.command.scope.person_id !== actor.personId
      )
        continue;
      if (
        !fileSelectionQueue.matches(e.row, p, native) ||
        e.state !== 'committed' ||
        e.row_sha256 !== (await packingDependencyHash(e.row, true))
      )
        throw fileFailure();
      owner.assertCurrent();
      const proof = e.proof as { format?: string; acknowledgement?: unknown };
      if (proof.format !== 'family.trip-file-selection-proof.v1') throw fileFailure();
      const r = bindFileSelectionReceipt(proof.acknowledgement, p.command);
      const now = await this.repo.session();
      owner.assertCurrent();
      if (
        this.env.disposed() ||
        this.env.source() !== source ||
        now.familyId !== actor.familyId ||
        now.personId !== actor.personId ||
        now.userId !== actor.userId
      )
        throw fileFailure();
      return {
        operationId: e.id,
        action: r.action,
        files: r.results.map((result, index) => ({
          name: p.file_names[index].name,
          status: result.status,
          reason: result.reason,
        })),
      };
    }
    return null;
  }
  async listTrash(selector: number | string) {
    const owner = captureWriteSession(),
      trip = await this.repo.tripUuid(selector);
    owner.assertCurrent();
    await this.env.refresh(trip);
    owner.assertCurrent();
    return { files: this.snapshot(trip).trash };
  }
  private snapshot(trip: string) {
    const ids = this.repo.knownViews()?.ids,
      s = useTripStore.getState();
    if (
      this.env.disposed() ||
      !ids ||
      String(s.trip?.id) !== String(ids.register('trip', trip)) ||
      !s.familyFileWorkspace ||
      s.familyFileWorkspace.view.scope.trip_id !== trip ||
      s.familyFileWorkspace.view.trip_revision !==
        (s.trip as { family_calendar?: { trip_revision?: number } }).family_calendar?.trip_revision
    )
      throw fileFailure('Reload the complete Files view before selecting files.');
    return s.familyFileWorkspace;
  }
  change(selector: number | string, selected: number[], action: 'trash' | 'restore' | 'purge') {
    return this.prepareChange(selector, selected, action).then((run) => run());
  }
  async emptyTrash(selector: number | string) {
    const trip = await this.repo.tripUuid(selector),
      ids = this.repo.knownViews()?.ids;
    if (!ids) throw fileFailure();
    const s = this.snapshot(trip);
    if (!s.trash.length) return;
    await this.change(
      selector,
      s.trash.map((f) => f.id),
      'purge'
    );
  }
  async prepareChange(selector: number | string, selected: number[], action: 'trash' | 'restore' | 'purge') {
    const opening = useTripStore.getState().familyFileWorkspace,
      owner = captureWriteSession(),
      root = this.repo.captureContext(undefined, { revision: false }),
      source = this.env.source();
    const trip = await this.repo.tripUuid(selector);
    owner.assertCurrent();
    root.assertCurrent();
    const before = this.snapshot(trip);
    if (before !== opening) throw fileFailure();
    const ids = this.repo.knownViews()?.ids;
    if (!ids) throw fileFailure();
    const context = this.repo.captureContext(trip, { revision: false });
    const check = () => {
      owner.assertCurrent();
      root.assertCurrent();
      context.assertCurrent();
      if (
        this.env.disposed() ||
        this.env.source() !== source ||
        this.repo.getLayer(trip) !== 'published' ||
        this.repo.knownViews()?.ids !== ids
      )
        throw fileFailure();
    };
    const stillOriginal = () => {
      check();
      if (!this.env.allowed() || this.snapshot(trip) !== before) throw fileFailure();
    };
    stillOriginal();
    if (!selected.length || selected.length > 50 || new Set(selected).size !== selected.length)
      throw fileFailure('Select one to 50 files. The selection was kept intact.');
    const all = [...before.view.lifecycle.files, ...before.view.trash.files];
    const contexts = selected.map((id) => {
      const c = all.find((f) => f.file_id === ids.uuid('file', id));
      if (!c) throw fileFailure();
      return c;
    });
    const actor = await this.repo.session();
    stillOriginal();
    const auth = await stayAuthIdentity();
    stillOriginal();
    const scope = before.view.scope;
    if (
      scope.family_id !== actor.familyId ||
      scope.person_id !== actor.personId ||
      scope.user_id !== actor.userId ||
      auth.user_id !== actor.userId ||
      scope.session_id !== auth.session_id
    )
      throw fileFailure();
    const preflight = receiptSelectionPreflight(contexts, action, auth, {
      enabled: () => this.env.receiptRetention === true,
      check: stillOriginal,
    });
    await preflight();
    const original = fileSelectionOriginal.parse({
      format: 'family.trip-file-selection-intent.v1',
      source_url: source,
      file_names: contexts.map((c) => ({ file_id: c.file_id, name: c.state.file?.original_name ?? '' })),
      command: prepareFileSelection(contexts, action),
    });
    const engine = new FileSelectionSession(
      this.repo,
      {
        ...this.env,
        beforeRetain: async () => {
          stillOriginal();
          const store = await openTripFileUploadStore(this.repo, trip);
          stillOriginal();
          await store.assertSettled();
          stillOriginal();
          await preflight();
          stillOriginal();
        },
      },
      original
    );
    const execute = async () => {
      try {
        const result = await engine.submit();
        check();
        if (result.status !== 'committed') throw fileFailure('The original file selection is not confirmed.');
        const archive = originalCommandDomains(await owner.db.syncMeta.get(ORIGINAL_COMMAND_ARCHIVE_KEY));
        check();
        const entry = archive?.file_selection.find((e) => e.id === original.command.operation_id);
        const proof = entry?.proof as { acknowledgement?: unknown } | undefined;
        const receipt = fileSelectionReceipt.parse(proof?.acknowledgement);
        const refused = receipt.results.filter((r) => r.status === 'refused');
        if (refused.length)
          throw fileFailure(
            `${receipt.results.length - refused.length} file request(s) completed; ${refused.length} file(s) remain unchanged. Review the original selection results before trying a new action.`
          );
      } catch (error) {
        try {
          check();
          if (await owner.db.mutationQueue.get(original.command.operation_id)) {
            check();
            await this.env.block(trip);
          }
        } catch {
          /* Complete original is retained on any read failure. */
        }
        throw error;
      }
    };
    return () => {
      if (this.flight !== null)
        return Promise.reject(fileFailure('Check the original selected files before another action.'));
      const promise = execute();
      this.flight = promise;
      const release = () => {
        if (this.flight === promise) this.flight = null;
      };
      void promise.then(release, release);
      return promise;
    };
  }
}

function receiptSelectionPreflight(
  contexts: Parameters<typeof requireFileReceiptActions>[0],
  action: 'trash' | 'restore' | 'purge',
  auth: Awaited<ReturnType<typeof stayAuthIdentity>>,
  controls: { enabled: () => boolean; check: () => void }
) {
  const checkAuth = async () => {
    const current = await stayAuthIdentity();
    controls.check();
    if (current.user_id !== auth.user_id || current.session_id !== auth.session_id) throw fileFailure();
  };
  return async () => {
    if (!controls.enabled()) return;
    try {
      await requireFileReceiptActions(contexts, action, controls.check);
    } finally {
      await checkAuth();
    }
  };
}
