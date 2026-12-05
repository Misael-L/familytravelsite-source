import type { TripFile } from '../../types';
import type { FamilyIdentityRegistry } from './identity';
import { FileMetadataRecoverySession,type MetadataRecoveryEnvironment } from './fileMetadataRecoverySession';
import { stayAuthIdentity } from '@family/backend/supabase/stayRpc';
import type { FileUpdateRequest } from '@trek/shared';
import type { ObservedFileLink, ObservedFileLinkRequest, PlannerFileCommandPort } from '../../repo/plannerFileCommandPort';
import { useTripStore } from '../../store/tripStore';
import { captureWriteSession } from '../../sync/writeSession';
import { fileFailure, fileOriginal, matchesNativeFile, type FileOriginal } from './fileCommandOriginal';
import { FileCommandSession, type FileCommandEnvironment } from './fileCommandSession';
import { fileChanges, prepareFileCommand, type FileChanges, type FileCommandContext } from './fileCommandV2Contract';
import type { ObservedFile } from './fileCommandView';
import { sameOriginalStayRow } from './originalStayIntentQueue';
import type { FamilyFrontendRepository } from './repository';
import { openTripFileUploadStore } from './tripFileUploadStore';

type Options = FileCommandEnvironment & { fileLifecycle?:boolean; confirmRecovery?:MetadataRecoveryEnvironment['confirmCurrent']; allowed: () => boolean; block: (trip: string) => Promise<void> };
/** One explicit native attempt, one observed packet and one durable original. Never calls the legacy writer. */
export class RetainedFileCommandPort implements PlannerFileCommandPort {
  private epoch = 0;
  private flights = new Map<
    string,
    { before: ObservedFile; intent: unknown; promise: Promise<{ file: TripFile }> }
  >();
  constructor(
    private repo: FamilyFrontendRepository,
    private options: Options
  ) {}
  reset() {
    this.epoch++;
    this.flights.clear();
  }
  private change(
    trip: number | string,
    id: number,
    intent: unknown,
    build: (c: FileCommandContext) => FileChanges
  ): Promise<{ file: TripFile }> {
    const before = useTripStore.getState().files.find((f) => f.id === id) as ObservedFile | undefined,
      key = `${trip}:${id}`,
      prior = this.flights.get(key);
    if (!before) return Promise.reject(fileFailure('Reopen the file in the current Trip before editing it.'));
    if (prior) {
      if (
        prior.before === before &&
        (typeof intent === 'function' ? intent === prior.intent : sameOriginalStayRow(intent, prior.intent))
      )
        return prior.promise;
      return Promise.reject(fileFailure('Wait for the original file change before another edit.'));
    }
    const promise = this.run(trip, before, build),
      slot = { before, intent, promise };
    this.flights.set(key, slot);
    const release = () => {
      if (this.flights.get(key) === slot) this.flights.delete(key);
    };
    void promise.then(release, release);
    return promise;
  }
  private async run(selector: number | string, before: ObservedFile, build: (c: FileCommandContext) => FileChanges) {
    const owner = captureWriteSession(),
      epoch = this.epoch,
      source = this.options.source(),
      root = this.repo.captureContext(undefined, { revision: false });
    let trip = String(selector);
    let tripCheck = () => {};
    let ids = this.repo.knownViews()?.ids;
    const check = () => {
      owner.assertCurrent();
      root.assertCurrent();
      tripCheck();
      if (
        this.options.disposed() ||
        epoch !== this.epoch ||
        this.options.source() !== source ||
        !ids ||
        this.repo.knownViews()?.ids !== ids ||
        this.repo.getLayer(trip) !== 'published' ||
        String(useTripStore.getState().trip?.id) !== String(ids.register('trip', trip))
      )
        throw fileFailure();
    };
    owner.assertCurrent();
    root.assertCurrent();
    trip = await this.repo.tripUuid(selector);
    owner.assertCurrent();
    root.assertCurrent();
    ids = (await this.repo.views()).ids;
    tripCheck = this.repo.captureContext(trip, { revision: false }).assertCurrent;
    check();
    const current = () => {
      check();
      if (!this.options.allowed() || useTripStore.getState().files.find((f) => f.id === before.id) !== before)
        throw fileFailure();
    };
    current();
    const actor = await this.repo.session();
    current();
    const auth = await stayAuthIdentity();
    current();
    const context = before.family_file_context;
    if (
      !context ||
      context.scope.trip_id !== trip ||
      context.scope.family_id !== actor.familyId ||
      context.scope.person_id !== actor.personId ||
      context.scope.user_id !== actor.userId ||
      auth.user_id !== actor.userId ||
      context.scope.session_id !== auth.session_id ||
      context.observation.trip_revision !==
        (useTripStore.getState().trip as { family_calendar?: { trip_revision?: number } } | null)?.family_calendar
          ?.trip_revision ||
      !matchesNativeFile(context, before, ids)
    )
      throw fileFailure('Reload this file before editing its observed metadata or attachments.');
    const changes = fileChanges.parse(build(context));
    current();
    const original = fileOriginal.parse({
      format: 'family.trip-file-intent.v2',
      source_url: source,
      file_name: before.original_name,
      command: prepareFileCommand(context, changes),
    }) as FileOriginal;
    const beforeRetain = async () => {
      current();
      const uploads = await openTripFileUploadStore(this.repo, trip);
      current();
      await uploads.assertSettled();
      current();
    };
    const session = this.options.fileLifecycle ? new FileMetadataRecoverySession(this.repo,{source:this.options.source,disposed:this.options.disposed,beforeRetain,confirmCurrent:this.options.confirmRecovery},original) : new FileCommandSession(this.repo, { ...this.options, beforeRetain }, original);
    try {
      const result = await session.submit();
      check();
      if (result.status !== 'committed') throw fileFailure('The original file change is not confirmed.');
      return {file:confirmedFileFromStore(original.command.file_id,ids)};
    } catch (error) {
      try {
        check();
        if (await owner.db.mutationQueue.get(original.command.operation_id)) {
          check();
          await this.options.block(trip);
        }
      } catch {
        /* The reader owns its recovery problem; never erase the original on read failure. */
      }
      throw error;
    }
  }
  update(trip: number | string, id: number, data: FileUpdateRequest) {
    return this.change(trip, id, data, () => {
      if (Object.keys(data).some((k) => k !== 'description'))
        throw fileFailure('Use the explicit attachment controls. Other file companions remain held.');
      return { metadata: data, links: [] };
    });
  }
  star(trip: number | string, id: number) {
    const before = useTripStore.getState().files.find((f) => f.id === id);
    const value = !before?.starred;
    return this.change(trip, id, { starred: value }, () => ({ metadata: { starred: value }, links: [] }));
  }
  async addLink(trip: number | string, id: number, input: ObservedFileLinkRequest) {
    await this.change(trip, id, input, () => ({ metadata: {}, links: [this.target(input, true)] }));
  }
  async removeLinkTo(trip: number | string, id: number, matches: (link: ObservedFileLink) => boolean) {
    await this.change(trip, id, matches, (c) => {
      const ids = this.repo.knownViews()?.ids;
      if (!ids) throw fileFailure();
      // Legacy global-place references are deliberately distinct and read only in the saved-location picker.
      const links = c.state.links.filter((l) => l.kind !== 'place');
      const selected = links.filter((l) =>
        matches({
          id: ids.register('fileLink', l.id),
          file_id: id,
          place_id: l.kind === 'location' ? ids.register('place', l.target_id) : null,
          reservation_id: l.kind === 'reservation' ? ids.register('reservation', l.target_id) : null,
          day_id: l.kind === 'day' ? ids.register('day', l.target_id) : null,
          assignment_id: null,
          budget_item_id: null,
          created_at: null,
          reservation_title: null,
        } as ObservedFileLink)
      );
      if (selected.length !== 1) throw fileFailure('Select exactly one current attachment before removing it.');
      return { metadata: {}, links: [{ kind: selected[0].kind, target_id: selected[0].target_id, present: false }] };
    });
  }
  private target(input: ObservedFileLinkRequest, present: boolean) {
    const value = input as Record<string, unknown>;
    if (Object.keys(value).some((k) => !['place_id', 'reservation_id', 'day_id'].includes(k)))
      throw fileFailure('This attachment companion is not qualified.');
    const choices = Object.entries(value).filter(([, v]) => v !== null && v !== undefined);
    if (choices.length !== 1) throw fileFailure('Select one explicit attachment target.');
    const [key, native] = choices[0],
      ids = this.repo.knownViews()?.ids;
    if (!ids || typeof native !== 'number' || !Number.isSafeInteger(native)) throw fileFailure();
    const state = useTripStore.getState(),
      kind = key === 'place_id' ? 'location' : key === 'reservation_id' ? 'reservation' : 'day';
    const rows = kind === 'location' ? state.places : kind === 'reservation' ? state.reservations : state.days;
    if (!rows.some((r) => r.id === native)) throw fileFailure('The selected attachment is not in this Trip.');
    return { kind, target_id: ids.uuid(kind === 'location' ? 'place' : kind, native), present } as const;
  }
}

function confirmedFileFromStore(fileId:string,ids:FamilyIdentityRegistry):TripFile{
 const state=useTripStore.getState(),file=state.files.find(f=>ids.uuid('file',f.id)===fileId)??state.familyFileWorkspace?.trash.find(f=>ids.uuid('file',f.id)===fileId);
 if(!file)throw fileFailure('The original change is confirmed. Its file has since been removed from the active view.');return file;
}
