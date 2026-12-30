import 'fake-indexeddb/auto';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { familyImportFixture, importOwner, importTrip } from '../../../tests/helpers/familyImport';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '../../../tests/helpers/render';
import { selectionFixture } from '../../../tests/helpers/tripCoverSelection';
import { metadataId } from '../../../tests/helpers/tripMetadataCommand';
import { installTestLocks } from '../../../tests/helpers/webLocks';
import { detachOfflineDatabase, offlineDb, reopenForUser } from '../../db/offlineDb';
import { notifyPrivateSessionEnd } from '../../db/privateSessionEvents';
import { installPlannerReadPort } from '../../repo/plannerReadPort';
import { useTripStore } from '../../store/tripStore';
import { _resetNetworkMode, setForcedOffline } from '../../sync/networkMode';
import { captureWriteSession } from '../../sync/writeSession';
import { notifyFamilyActorChange } from './actorEvents';
import { createAuthenticatedTripCoverWorkspaceV2 } from './authenticatedTripCoverWorkspace';
import { createAuthenticatedTripMetadataWorkspace } from './authenticatedTripMetadataWorkspace';
import { FamilyTripMetadataEditor, FamilyTripMetadataLauncher } from './FamilyTripMetadataEditor';
import { PlannerBoundaryOwner, installPlannerBoundaryOwner } from './plannerBoundaryOwner';
import { activateFamilyFrontend } from './runtime';
import type { TripCoverCommandV2, TripCoverContextV2 } from './tripCoverCommandContract';
import { parseTripCoverPhotoSelection } from './tripCoverSelectionContract';
import {
  metadataBytesDigest,
  metadataValueDigest,
  type TripHeaderFields,
  type TripMetadataCommand,
  type TripMetadataScope,
} from './tripMetadataCommandContract';
import { tripMetadataEditorBinding } from './tripMetadataEditorBinding';
import { checkedRetainedTripMetadataEntry, readTripMetadataJournal } from './tripMetadataJournal';

const remote = vi.hoisted(() => ({
  source: 'http://127.0.0.1:58071',
  identity: { user_id: '', session_id: '' },
  factory: vi.fn(),
  modernFactory: vi.fn(),
  modernContext: vi.fn(),
  verify: vi.fn(),
  context: vi.fn(),
  save: vi.fn(),
  upload: vi.fn(),
  outcome: vi.fn(),
  search: vi.fn(),
  normalize: vi.fn(),
}));
vi.mock('./legacy/data/supabase/env', () => ({ getSupabaseUrl: () => remote.source }));
vi.mock('@family/backend/supabase/stayRpc', () => ({ stayAuthIdentity: async () => structuredClone(remote.identity) }));
vi.mock('./tripCoverSelectionRpc', () => ({
  createTripCoverPhotoSelectionPort: () => ({ select: (id: string) => remote.verify(id) }),
}));
vi.mock('./tripCoverRpc', () => ({ createTripCoverPortV2: () => remote.modernFactory() }));
vi.mock('./tripMetadataRpc', () => ({ createTripMetadataPort: () => remote.factory() }));
vi.mock('./legacy/data/supabase/unsplash', () => ({ searchUnsplash: (query: string) => remote.search(query) }));
vi.mock('../../utils/convertHeic', () => ({ normalizeImageFile: (f: File) => remote.normalize(f) }));
const source = { ...importOwner, source: remote.source };
const png = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);
let f: Awaited<ReturnType<typeof familyImportFixture>>,
  native: number,
  revision: number,
  header: TripHeaderFields,
  cover: TripCoverContextV2['cover'],
  edit: boolean,
  lost: boolean,
  before: boolean,
  cancelLost: boolean;
const results = new Map<string, Record<string, unknown>>(),
  confirmed = vi.fn();
const scope = (): TripMetadataScope => ({
  version: 1,
  layer: 'published',
  trip_id: importTrip,
  family_id: source.family_id,
  user_id: source.user_id,
  person_id: source.person_id,
  session_id: remote.identity.session_id,
});
const journal = () => readTripMetadataJournal(captureWriteSession());
async function commit(c: TripMetadataCommand | TripCoverCommandV2) {
  const e = (await journal()).entries.find((e) => e.id === c.operation_id)!;
  expect((await checkedRetainedTripMetadataEntry(e)).phase).toBe('attempted');
  if (before) {
    before = false;
    throw Error('Interrupted before request');
  }
  let ack = results.get(c.operation_id);
  if (!ack) {
    const next =
      c.format === 'family.trip-header-command.v1'
        ? c.fields
        : c.desired.kind === 'clear'
          ? { kind: 'none' }
          : c.desired.kind === 'external'
            ? externalCover()
            : c.desired.kind === 'remote'
              ? c.desired
              : { ...c.desired, kind: 'private', file_id: metadataId(51) };
    const changed =
      (await metadataValueDigest(next)) !==
      (c.format === 'family.trip-header-command.v1' ? c.header_sha256 : c.cover_sha256);
    ack = {
      format: c.format.replace('command', 'ack'),
      operation_id: c.operation_id,
      trip_id: c.scope.trip_id,
      status: 'committed',
      changed,
      revision_before: c.expected_revision,
      revision_after: c.expected_revision + (changed ? 1 : 0),
      original_session_id: c.scope.session_id,
      read_current_required: true,
      ...(c.format !== 'family.trip-header-command.v1'
        ? { file_id: c.desired.kind === 'upload' ? metadataId(51) : null }
        : {}),
    };
    if (c.format === 'family.trip-cover-command.v2')
      ack.fact_id = c.desired.kind === 'external' ? c.desired.fact_id : null;
    results.set(c.operation_id, ack);
    revision = Number(ack.revision_after);
    if (c.format === 'family.trip-header-command.v1') header = structuredClone(c.fields);
    else cover = next as typeof cover;
  }
  if (lost) {
    lost = false;
    throw Error('Lost committed reply');
  }
  return structuredClone(ack);
}
beforeEach(async () => {
  activateFamilyFrontend();
  installTestLocks();
  _resetNetworkMode();
  useTripStore.setState({ trip: null });
  remote.source = source.source;
  remote.identity = { user_id: source.user_id, session_id: metadataId(1) };
  edit = true;
  lost = false;
  before = false;
  cancelLost = false;
  revision = 1;
  results.clear();
  confirmed.mockReset();
  header = { name: 'Original trip', notes: null, occasion: 'trip', reminder_days: 3 };
  cover = { kind: 'none' };
  vi.stubEnv('VITE_FAMILY_TRIP_PEOPLE_QUALIFICATION', 'local-read-v1');
  vi.stubEnv('VITE_FAMILY_TRIP_METADATA_COMMAND_QUALIFICATION', 'local-original-v1');
  vi.stubEnv('VITE_FAMILY_TRIP_METADATA_EXPORT_QUALIFICATION', 'local-preserve-v20');
  vi.stubEnv('VITE_FAMILY_TRIP_METADATA_EDITOR_QUALIFICATION', 'local-reviewed-v1');
  vi.stubEnv('VITE_FAMILY_TRIP_COVER_COMMAND_QUALIFICATION', 'local-original-v2');
  vi.stubEnv('VITE_FAMILY_TRIP_EXTERNAL_COVER_EXPORT_QUALIFICATION', 'local-preserve-v22');
  vi.stubEnv('VITE_FAMILY_TRIP_COVER_UPLOAD_QUALIFICATION', 'local-inspected-v2');
  vi.stubEnv('VITE_FAMILY_TRIP_COVER_SELECTION_QUALIFICATION', 'local-verified-v1');
  vi.stubEnv('VITE_FAMILY_TRIP_COVER_EDITOR_QUALIFICATION', 'local-reviewed-v2');
  f = await familyImportFixture(source);
  await f.repo.session();
  native = (await f.repo.views()).ids.register('trip', importTrip);
  vi.spyOn(f.repo, 'tripHeader').mockRejectedValue(Error('Active-only read forbidden'));
  remote.context.mockReset().mockImplementation(async (kind) =>
    kind === 'header'
      ? {
          format: 'family.trip-header-context.v1',
          scope: scope(),
          expected_revision: revision,
          header: structuredClone(header),
          header_sha256: await metadataValueDigest(header),
          admission: { edit, website_controls: false },
        }
      : {
          format: 'family.trip-cover-context.v1',
          scope: scope(),
          expected_revision: revision,
          cover: structuredClone(cover.kind === 'external' ? { kind: 'remote', url: cover.url } : cover),
          cover_sha256: await metadataValueDigest(
            cover.kind === 'external' ? { kind: 'remote', url: cover.url } : cover
          ),
          admission: { edit, website_controls: false, upload_edge_qualified: false },
        }
  );
  remote.save.mockReset().mockImplementation(commit);
  remote.upload
    .mockReset()
    .mockImplementation(async (c: TripMetadataCommand | TripCoverCommandV2, bytes: ArrayBuffer) => {
      expect(c).toMatchObject({
        desired: { kind: 'upload', sha256: await metadataBytesDigest(bytes), byte_size: bytes.byteLength },
      });
      expect(new Uint8Array(bytes)).toEqual(png);
      return commit(c);
    });
  remote.outcome
    .mockReset()
    .mockImplementation(async (c: TripMetadataCommand | TripCoverCommandV2, cancel: boolean) => {
      if (cancel) {
        const e = (await journal()).entries.find((e) => e.id === c.operation_id)!;
        expect((await checkedRetainedTripMetadataEntry(e)).phase).toBe('cancellation_pending');
        if (!results.has(c.operation_id))
          results.set(c.operation_id, {
            format: c.format.replace('command', 'ack'),
            operation_id: c.operation_id,
            trip_id: c.scope.trip_id,
            status: 'cancelled',
            changed: null,
            revision_before: c.expected_revision,
            revision_after: null,
            original_session_id: c.scope.session_id,
            read_current_required: true,
            ...(c.format !== 'family.trip-header-command.v1' ? { file_id: null } : {}),
          });
        if (c.format === 'family.trip-cover-command.v2')
          results.get(c.operation_id)!.fact_id = c.desired.kind === 'external' ? c.desired.fact_id : null;
        if (cancelLost) {
          cancelLost = false;
          throw Error('Lost cancellation reply');
        }
      }
      const ack = results.get(c.operation_id);
      return {
        format: c.format.replace('command', 'outcome'),
        operation_id: c.operation_id,
        current_scope: scope(),
        status: ack?.status ?? 'unknown',
        acknowledgement: ack ?? null,
      };
    });
  remote.factory
    .mockReset()
    .mockReturnValue({ context: remote.context, save: remote.save, upload: remote.upload, outcome: remote.outcome });
  remote.modernContext.mockReset().mockImplementation(async () => ({
    format: 'family.trip-cover-context.v2',
    scope: scope(),
    expected_revision: revision,
    cover: structuredClone(cover),
    cover_sha256: await metadataValueDigest(cover),
    admission: { edit, website_controls: false, upload_edge_qualified: false },
  }));
  remote.modernFactory.mockReset().mockReturnValue({
    context: remote.modernContext,
    save: remote.save,
    upload: remote.upload,
    outcome: remote.outcome,
  });
  remote.verify
    .mockReset()
    .mockImplementation(async (id: string) =>
      parseTripCoverPhotoSelection(
        { ...selectionFixture(), trip_id: importTrip },
        { trip_id: importTrip, photo_id: id }
      )
    );
  remote.search.mockReset().mockResolvedValue([searchPhoto()]);
  remote.normalize.mockReset().mockImplementation(async (file: File) => file);
  vi.stubGlobal('URL', URL);
  vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:owned-preview');
  vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
});
afterEach(async () => {
  cleanup();
  await f.close();
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  _resetNetworkMode();
});
const mount = (phone = false) =>
  render(<FamilyTripMetadataEditor tripId={native} phone={phone} repo={f.repo} onConfirmed={confirmed} />);
const sends = () => remote.save.mock.calls.length + remote.upload.mock.calls.length;
async function ready() {
  await waitFor(() => expect(screen.getByRole('button', { name: 'Review trip details' })).toBeEnabled());
}
async function review(kind: 'header' | 'cover' = 'header') {
  fireEvent.click(
    screen.getByRole('button', { name: kind === 'header' ? 'Review trip details' : 'Review cover change' })
  );
  await waitFor(() => expect(screen.getByRole('button', { name: 'Save change' })).toBeEnabled());
}
async function save() {
  fireEvent.click(screen.getByRole('button', { name: 'Save change' }));
  await screen.findByText('Saved. The current trip details have been refreshed.');
}
const image = () => new File([png], 'cover.png', { type: 'image/png' });
const choose = () =>
  fireEvent.change(screen.getByLabelText('Add cover image (or drag & drop)'), { target: { files: [image()] } });
for (const phone of [false, true])
  it(`reviewed header and cover controls on phone=${phone}`, async () => {
    const r = mount(phone);
    await ready();
    expect(r.container.querySelector('[data-trip-metadata-editor]')).toHaveAttribute(
      'data-trip-metadata-editor',
      phone ? 'phone' : 'desktop'
    );
    expect(sends()).toBe(0);
    fireEvent.change(screen.getByLabelText('Title'), { target: { value: 'Family proposal accepted' } });
    fireEvent.change(screen.getByLabelText('Description'), {
      target: { value: 'Keep exact notes\nwith a second line' },
    });
    fireEvent.change(screen.getByLabelText('Occasion'), { target: { value: 'vacation' } });
    fireEvent.change(screen.getByLabelText('Reminder'), { target: { value: '9' } });
    fireEvent.blur(screen.getByLabelText('Title'));
    expect(sends()).toBe(0);
    await review();
    expect(await offlineDb.mutationQueue.count()).toBe(0);
    expect(
      within(screen.getByRole('region', { name: 'Your change' })).getByText('Family proposal accepted')
    ).toBeInTheDocument();
    expect(screen.getByLabelText('Title')).toBeDisabled();
    await save();
    expect(header).toEqual({
      name: 'Family proposal accepted',
      notes: 'Keep exact notes\nwith a second line',
      occasion: 'vacation',
      reminder_days: 9,
    });
    await ready();
    choose();
    await waitFor(() => expect(screen.getByRole('button', { name: 'Review cover change' })).toBeEnabled());
    expect(remote.upload).not.toHaveBeenCalled();
    await review('cover');
    await save();
    expect(cover.kind).toBe('private');
    expect(await offlineDb.familyTripMetadataImages.count()).toBe(1);
    expect(confirmed).toHaveBeenCalledTimes(2);
    expect(f.repo.tripHeader).not.toHaveBeenCalled();
  });
it('reopens exact saved image and resolves a lost commit without sending it again', async () => {
  let r = mount();
  await ready();
  choose();
  await waitFor(() => expect(screen.getByRole('button', { name: 'Review cover change' })).toBeEnabled());
  await review('cover');
  lost = true;
  fireEvent.click(screen.getByRole('button', { name: 'Save change' }));
  await waitFor(() => expect(screen.getByRole('button', { name: 'Check outcome' })).toBeEnabled());
  const original = structuredClone((await journal()).entries[0]);
  expect(sends()).toBe(1);
  r.unmount();
  detachOfflineDatabase();
  await reopenForUser(source.native_user);
  r = mount(true);
  await waitFor(() => expect(screen.getByRole('button', { name: 'Check outcome' })).toBeEnabled());
  await waitFor(() =>
    expect(screen.getAllByAltText('Cover Image').some((e) => e.getAttribute('src') === 'blob:owned-preview')).toBe(true)
  );
  expect(sends()).toBe(1);
  fireEvent.click(screen.getByRole('button', { name: 'Check outcome' }));
  await screen.findByText('Saved. The current trip details have been refreshed.');
  expect((await journal()).entries[0].row).toEqual(original.row);
  expect(sends()).toBe(1);
});
it('later sign-in cannot retry and a lost cancellation remains inspectable', async () => {
  let r = mount();
  await ready();
  fireEvent.change(screen.getByLabelText('Title'), { target: { value: 'Not committed' } });
  await review();
  before = true;
  fireEvent.click(screen.getByRole('button', { name: 'Save change' }));
  await waitFor(() => expect(screen.getByRole('button', { name: 'Check outcome' })).toBeEnabled());
  const original = structuredClone((await journal()).entries[0]);
  r.unmount();
  remote.identity.session_id = metadataId(52);
  r = mount(true);
  await waitFor(() => expect(screen.getByRole('button', { name: 'Cancel saved request' })).toBeEnabled());
  expect(screen.getByRole('button', { name: 'Retry exact saved request' })).toBeDisabled();
  cancelLost = true;
  fireEvent.click(screen.getByRole('button', { name: 'Cancel saved request' }));
  await screen.findByText('Cancellation not confirmed');
  await waitFor(() => expect(screen.getByRole('button', { name: 'Check outcome' })).toBeEnabled());
  expect(screen.queryByRole('button', { name: 'Retry exact saved request' })).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Check outcome' }));
  await screen.findByText('Cancelled');
  expect((await journal()).entries[0].row).toEqual(original.row);
  expect(sends()).toBe(1);
  expect(await offlineDb.mutationQueue.count()).toBe(0);
});
it('withdraws a prepared original offline without authenticating or dispatching', async () => {
  const w = await createAuthenticatedTripMetadataWorkspace(
    f.repo,
    { source: () => remote.source, disposed: () => false, canDispatch: () => true },
    importTrip
  );
  const context = await w.observe('header');
  await w.prepare({
    operation_id: metadataId(31),
    context,
    desired: { kind: 'header', fields: { ...header, name: 'Unsent' } },
  });
  remote.factory.mockClear();
  remote.context.mockClear();
  setForcedOffline(true);
  mount(true);
  await waitFor(() => expect(screen.getByRole('button', { name: 'Withdraw unsent request' })).toBeEnabled());
  expect(screen.getByRole('button', { name: 'Send saved change' })).toBeDisabled();
  fireEvent.click(screen.getByRole('button', { name: 'Withdraw unsent request' }));
  await screen.findByText('Withdrawn before sending');
  expect(remote.factory).not.toHaveBeenCalled();
  expect(remote.modernFactory).not.toHaveBeenCalled();
  expect(remote.context).not.toHaveBeenCalled();
  expect(sends()).toBe(0);
});
it.each(['layer', 'trip', 'session', 'actor'] as const)(
  'clears private draft and previews when %s ends',
  async (kind) => {
    mount();
    await ready();
    fireEvent.change(screen.getByLabelText('Title'), { target: { value: 'Private unsaved title' } });
    choose();
    await waitFor(() => expect(screen.getByRole('button', { name: 'Review cover change' })).toBeEnabled());
    act(() => {
      if (kind === 'layer') f.repo.setLayer(importTrip, 'myDraft');
      if (kind === 'trip') useTripStore.setState({ trip: { id: 991 } as never });
      if (kind === 'session') notifyPrivateSessionEnd();
      if (kind === 'actor') {
        remote.source = 'https://changed.invalid';
        notifyFamilyActorChange();
      }
    });
    await screen.findByText('This trip editor has ended. Close and reopen it to continue.');
    expect(screen.queryByDisplayValue('Private unsaved title')).not.toBeInTheDocument();
    expect(URL.revokeObjectURL).toHaveBeenCalled();
    expect(sends()).toBe(0);
  }
);
it('late committed reply cannot settle or publish after closing', async () => {
  let release!: () => void;
  const gate = new Promise<void>((r) => {
    release = r;
  });
  remote.save.mockImplementation(async (c) => {
    const ack = await commit(c);
    await gate;
    return ack;
  });
  const r = mount();
  await ready();
  fireEvent.change(screen.getByLabelText('Title'), { target: { value: 'Delayed reply' } });
  await review();
  fireEvent.click(screen.getByRole('button', { name: 'Save change' }));
  await waitFor(() => expect(results.size).toBe(1));
  r.unmount();
  await act(async () => release());
  expect(confirmed).not.toHaveBeenCalled();
  expect((await checkedRetainedTripMetadataEntry((await journal()).entries[0])).phase).toBe('attempted');
  mount(true);
  await waitFor(() => expect(screen.getByRole('button', { name: 'Check outcome' })).toBeEnabled());
  fireEvent.click(screen.getByRole('button', { name: 'Check outcome' }));
  await screen.findByText('Saved. The current trip details have been refreshed.');
  expect(sends()).toBe(1);
});
for (const phone of [false, true])
  it(`verifies photo identity and attribution before explicit v2 review/save, phone=${phone}`, async () => {
    const r = mount(phone);
    await ready();
    await selectPhoto();
    expect(remote.verify).toHaveBeenCalledExactlyOnceWith('SyntheticPhoto1');
    expect(await offlineDb.mutationQueue.count()).toBe(0);
    expect(sends()).toBe(0);
    expect(cover.kind).toBe('none');
    const credit = within(r.container.querySelector('[data-cover-credit]') as HTMLElement);
    expect(credit.getByRole('link', { name: 'Synthetic Créatrice 東京' })).toHaveAttribute(
      'href',
      selectionFixture().author.profile_url
    );
    expect(credit.getByRole('link', { name: 'Unsplash' })).toHaveAttribute('href', selectionFixture().photo_url);
    await review('cover');
    await save();
    expect(remote.save.mock.calls[0][0]).toMatchObject({
      format: 'family.trip-cover-command.v2',
      desired: { kind: 'external', fact_id: selectionFixture().fact_id, fact_sha256: selectionFixture().fact_sha256 },
    });
    expect(cover).toEqual(externalCover());
    expect(remote.upload).not.toHaveBeenCalled();
  });
it('handles drag highlighting, clipboard paste and HEIC conversion without uploading on selection', async () => {
  mount(true);
  await ready();
  const drop = screen.getByRole('button', { name: 'Add cover image (or drag & drop)' });
  fireEvent.dragOver(drop, { dataTransfer: { types: ['Files'] } });
  expect(drop).toHaveAttribute('data-drag-active', 'true');
  fireEvent.drop(drop, { dataTransfer: { files: [image()] } });
  await waitFor(() => expect(screen.getByRole('button', { name: 'Change' })).toBeEnabled());
  expect(drop).toHaveAttribute('data-drag-active', 'false');
  remote.normalize.mockResolvedValue(image());
  const heic = new File(['heic'], 'photo.heic', { type: 'image/heic' });
  fireEvent.paste(screen.getByLabelText('Title'), {
    clipboardData: { items: [{ kind: 'file', type: 'image/heic', getAsFile: () => heic }] },
  });
  await waitFor(() => expect(remote.normalize).toHaveBeenCalledWith(heic));
  await waitFor(() => expect(screen.getByRole('button', { name: 'Review cover change' })).toBeEnabled());
  expect(sends()).toBe(0);
  await review('cover');
  await save();
  expect(remote.upload).toHaveBeenCalledTimes(1);
});
it('clear is reviewed and keeps the registered local image bytes', async () => {
  mount();
  await ready();
  choose();
  await waitFor(() => expect(screen.getByRole('button', { name: 'Review cover change' })).toBeEnabled());
  await review('cover');
  await save();
  await ready();
  fireEvent.click(screen.getByRole('button', { name: 'Remove cover image' }));
  expect(cover.kind).toBe('private');
  await review('cover');
  await save();
  expect(cover).toEqual({ kind: 'none' });
  expect(await offlineDb.familyTripMetadataImages.count()).toBe(1);
});
it.each(['Header padding', 'Invalid reminder', 'Unsafe cover', 'Invalid image'] as const)(
  'refuses invalid review: %s',
  async (kind) => {
    mount();
    await ready();
    if (kind === 'Header padding') fireEvent.change(screen.getByLabelText('Title'), { target: { value: ' padded' } });
    if (kind === 'Invalid reminder') fireEvent.change(screen.getByLabelText('Reminder'), { target: { value: '31' } });
    if (kind === 'Unsafe cover') {
      remote.search.mockResolvedValue([{ id: 'bad', url: 'http://unsafe.invalid/x', thumb: 'https://safe.invalid/x' }]);
      fireEvent.click(screen.getByRole('button', { name: 'Search Unsplash' }));
      await waitFor(() => expect(remote.search).toHaveBeenCalled());
      expect(screen.queryByRole('button', { name: 'Use Unsplash photo by Unsplash' })).not.toBeInTheDocument();
      return;
    }
    if (kind === 'Invalid image')
      fireEvent.change(screen.getByLabelText('Add cover image (or drag & drop)'), {
        target: { files: [new File(['x'], 'bad.svg', { type: 'image/svg+xml' })] },
      });
    else fireEvent.click(screen.getByRole('button', { name: 'Review trip details' }));
    await screen.findByRole('alert');
    expect(await offlineDb.mutationQueue.count()).toBe(0);
    expect(sends()).toBe(0);
  }
);
it.each(['unsupported', 'readOnly'] as const)('holds mutation controls for %s', async (kind) => {
  if (kind === 'unsupported') vi.stubEnv('VITE_FAMILY_TRIP_METADATA_EDITOR_QUALIFICATION', 'future');
  else edit = false;
  mount();
  if (kind === 'unsupported') {
    await screen.findByText('Trip details are read only here.');
    expect(remote.factory).not.toHaveBeenCalled();
    expect(remote.modernFactory).not.toHaveBeenCalled();
  } else {
    await screen.findByLabelText('Title');
    expect(screen.getByRole('button', { name: 'Review trip details' })).toBeDisabled();
    expect(screen.getByLabelText('Title')).toBeDisabled();
  }
  expect(sends()).toBe(0);
});
it('localization includes every new phrase in all Family locales', () => {
  const modules = import.meta.glob('../../../../family-shared/src/i18n/*/trip.ts', {
    eager: true,
    import: 'default',
  }) as Record<string, Record<string, string>>;
  expect(Object.keys(modules)).toHaveLength(23);
  for (const [locale, strings] of Object.entries(modules))
    for (const key of [
      'expired',
      'saved',
      'readOnly',
      'refresh',
      'reviewCover',
      'reviewHeader',
      'clearCover',
      'privateCover',
      'selectedPhoto',
    ]) {
      expect(strings['trip.metadata.' + key], locale + '/' + key).toBeTypeOf('string');
      expect(strings['trip.metadata.' + key].trim()).not.toBe('');
    }
});

it.each([false, true])(
  'settings launcher is passive before opening and clears on parent close, phone=%s',
  async (phone) => {
    const r = render(<FamilyTripMetadataLauncher tripId={native} phone={phone} repo={f.repo} />);
    expect(remote.context).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Edit Trip' }));
    await ready();
    fireEvent.change(screen.getByLabelText('Title'), { target: { value: 'Unsent private change' } });
    r.rerender(<FamilyTripMetadataLauncher tripId={native} phone={phone} repo={f.repo} open={false} />);
    expect(screen.queryByLabelText('Title')).not.toBeInTheDocument();
    r.rerender(<FamilyTripMetadataLauncher tripId={native} phone={phone} repo={f.repo} />);
    expect(screen.getByRole('button', { name: 'Edit Trip' })).toHaveAttribute('aria-expanded', 'false');
    expect(sends()).toBe(0);
    expect(await offlineDb.mutationQueue.count()).toBe(0);
  }
);
it('refreshes the actual owned planner only after a checked committed current read', async () => {
  const owner = new PlannerBoundaryOwner(f.repo, {} as never),
    stopOwner = installPlannerBoundaryOwner(owner),
    refresh = vi.fn(async () => {
      expect((await checkedRetainedTripMetadataEntry((await journal()).entries[0])).phase).toBe('committed');
      expect(remote.context.mock.calls.filter((c) => c[0] === 'header').length).toBeGreaterThanOrEqual(4);
    });
  const stopPort = installPlannerReadPort({ places: vi.fn(), days: vi.fn(), refreshPlanner: refresh });
  try {
    useTripStore.setState({ trip: { id: native } as never });
    mount();
    await ready();
    fireEvent.change(screen.getByLabelText('Title'), { target: { value: 'Refresh owned trip' } });
    await review();
    expect(refresh).not.toHaveBeenCalled();
    await save();
    await waitFor(() => expect(refresh).toHaveBeenCalledExactlyOnceWith(native));
    expect(sends()).toBe(1);
  } finally {
    stopPort();
    stopOwner();
  }
});
it('cannot retain a delayed image conversion after the editor ends', async () => {
  let release!: (file: File) => void;
  remote.normalize.mockImplementation(
    () =>
      new Promise<File>((r) => {
        release = r;
      })
  );
  const r = mount();
  await ready();
  choose();
  await waitFor(() => expect(remote.normalize).toHaveBeenCalled());
  r.unmount();
  await act(async () => release(image()));
  expect(sends()).toBe(0);
  expect(await offlineDb.familyTripMetadataImages.count()).toBe(0);
  expect(await offlineDb.mutationQueue.count()).toBe(0);
});
it('refuses an obsolete reviewed header rather than silently observing a new one for the save', async () => {
  mount();
  await ready();
  fireEvent.change(screen.getByLabelText('Title'), { target: { value: 'Reviewed original' } });
  await review();
  header = { ...header, name: 'Changed elsewhere' };
  revision++;
  fireEvent.click(screen.getByRole('button', { name: 'Save change' }));
  await screen.findByRole('alert');
  expect(sends()).toBe(0);
  expect(await offlineDb.mutationQueue.count()).toBe(0);
});
it('repeated Save clicks coalesce into one retained original and dispatch', async () => {
  mount();
  await ready();
  fireEvent.change(screen.getByLabelText('Title'), { target: { value: 'Exactly once' } });
  await review();
  const save = screen.getByRole('button', { name: 'Save change' });
  fireEvent.click(save);
  fireEvent.click(save);
  await screen.findByText('Saved. The current trip details have been refreshed.');
  expect(sends()).toBe(1);
  expect((await journal()).entries).toHaveLength(1);
});

const searchPhoto = () => ({
  id: 'SyntheticPhoto1',
  url: selectionFixture().image_url,
  thumb: selectionFixture().thumb_url,
  photographer: 'Unverified search credit',
  description: 'Synthetic coast',
});
const externalCover = (): TripCoverContextV2['cover'] => ({
  kind: 'external',
  fact_id: selectionFixture().fact_id,
  fact_sha256: selectionFixture().fact_sha256,
  provider: 'unsplash',
  photo_id: 'SyntheticPhoto1',
  url: selectionFixture().image_url,
  thumb_url: selectionFixture().thumb_url,
  author: { name: selectionFixture().author.name, username: 'synthetic_creator' },
});
async function selectPhoto() {
  fireEvent.click(screen.getByRole('button', { name: 'Search Unsplash' }));
  fireEvent.click(await screen.findByRole('button', { name: 'Use Unsplash photo by Unverified search credit' }));
  await waitFor(() => expect(screen.getByRole('button', { name: 'Review cover change' })).toBeEnabled());
}
it('loads saved provider cover and preserves v2 credit after a legacy header change', async () => {
  cover = externalCover();
  const r = mount();
  await ready();
  expect(r.container.querySelector('[data-cover-credit]')).toHaveTextContent('Synthetic Créatrice 東京');
  expect(remote.verify).not.toHaveBeenCalled();
  expect(sends()).toBe(0);
  fireEvent.change(screen.getByLabelText('Title'), { target: { value: 'New title' } });
  await review();
  await save();
  expect(remote.save.mock.calls[0][0].format).toBe('family.trip-header-command.v1');
  expect(r.container.querySelector('[data-cover-credit]')).toHaveTextContent('Synthetic Créatrice 東京');
  expect(cover.kind).toBe('external');
});
it('refuses failed or mismatched verification without replacing an earlier verified choice', async () => {
  const r = mount();
  await ready();
  await selectPhoto();
  remote.verify.mockRejectedValueOnce(Error('Selection unavailable'));
  fireEvent.click(screen.getByRole('button', { name: 'Use Unsplash photo by Unverified search credit' }));
  await screen.findByRole('alert');
  expect(r.container.querySelector('[data-cover-credit]')).toHaveTextContent('Synthetic Créatrice 東京');
  await waitFor(() => expect(screen.getByRole('button', { name: 'Review cover change' })).toBeEnabled());
  remote.verify.mockResolvedValueOnce({ ...selectionFixture(), trip_id: metadataId(99) });
  fireEvent.click(screen.getByRole('button', { name: 'Use Unsplash photo by Unverified search credit' }));
  await waitFor(() => expect(remote.verify).toHaveBeenCalledTimes(3));
  await waitFor(() => expect(screen.getByRole('button', { name: 'Review cover change' })).toBeEnabled());
  expect(await offlineDb.mutationQueue.count()).toBe(0);
  expect(sends()).toBe(0);
  await review('cover');
  await save();
  expect(cover).toEqual(externalCover());
});
it.each(['close', 'layer', 'session', 'actor', 'trip'] as const)(
  'discards late verified selection on %s',
  async (kind) => {
    let release!: (v: unknown) => void;
    remote.verify.mockImplementation(
      () =>
        new Promise((r) => {
          release = r;
        })
    );
    const r = mount();
    await ready();
    fireEvent.click(screen.getByRole('button', { name: 'Search Unsplash' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Use Unsplash photo by Unverified search credit' }));
    await waitFor(() => expect(remote.verify).toHaveBeenCalledTimes(1));
    act(() => {
      if (kind === 'close') r.unmount();
      if (kind === 'layer') f.repo.setLayer(importTrip, 'myDraft');
      if (kind === 'session') notifyPrivateSessionEnd();
      if (kind === 'actor') {
        remote.source = 'https://changed.invalid';
        notifyFamilyActorChange();
      }
      if (kind === 'trip') useTripStore.setState({ trip: { id: 991 } as never });
    });
    await act(async () => release({ ...selectionFixture(), trip_id: importTrip }));
    expect(sends()).toBe(0);
    expect(confirmed).not.toHaveBeenCalled();
    expect(await offlineDb.mutationQueue.count()).toBe(0);
    expect(r.container.querySelector('[data-cover-credit]')).toBeNull();
  }
);
it.each([
  'VITE_FAMILY_TRIP_COVER_EDITOR_QUALIFICATION',
  'VITE_FAMILY_TRIP_COVER_SELECTION_QUALIFICATION',
  'VITE_FAMILY_TRIP_COVER_UPLOAD_QUALIFICATION',
  'VITE_FAMILY_TRIP_COVER_COMMAND_QUALIFICATION',
  'VITE_FAMILY_TRIP_EXTERNAL_COVER_EXPORT_QUALIFICATION',
])('selected unsupported cohort %s cannot fallback to v1', async (flag) => {
  vi.stubEnv(flag, 'future');
  mount();
  await screen.findByText('Trip details are read only here.');
  expect(remote.factory).not.toHaveBeenCalled();
  expect(remote.modernFactory).not.toHaveBeenCalled();
  expect(remote.verify).not.toHaveBeenCalled();
  expect(sends()).toBe(0);
});
it('recovers a known legacy cover original but rereads modern attribution for current display', async () => {
  const w = await createAuthenticatedTripMetadataWorkspace(
    f.repo,
    { source: () => remote.source, disposed: () => false, canDispatch: () => true },
    importTrip
  );
  const e = await w.prepare({
    operation_id: metadataId(33),
    context: await w.observe('cover'),
    desired: { kind: 'cover', desired: { kind: 'remote', url: 'https://images.unsplash.com/legacy' } },
  });
  const committed = await w.submit(e);
  cover = externalCover();
  revision++;
  const b = await tripMetadataEditorBinding(f.repo, native, () => true);
  const v = await b.confirm(committed);
  expect(v.cover.format).toBe('family.trip-cover-context.v2');
  expect(v.cover.cover).toEqual(externalCover());
  expect((await b.read())[0].original.command.format).toBe('family.trip-cover-command.v1');
});
it('withdraws a prepared v2 upload offline without opening either workspace', async () => {
  const w = await createAuthenticatedTripCoverWorkspaceV2(
    f.repo,
    { source: () => remote.source, disposed: () => false, canDispatch: () => true },
    importTrip
  );
  const bytes = png.slice().buffer;
  await w.prepare({
    operation_id: metadataId(35),
    context: await w.observe(),
    desired: {
      kind: 'upload',
      sha256: await metadataBytesDigest(bytes),
      mime_type: 'image/png',
      byte_size: bytes.byteLength,
    },
    image: bytes,
  });
  remote.factory.mockClear();
  remote.modernFactory.mockClear();
  remote.context.mockClear();
  remote.modernContext.mockClear();
  setForcedOffline(true);
  mount(true);
  await waitFor(() => expect(screen.getByRole('button', { name: 'Withdraw unsent request' })).toBeEnabled());
  fireEvent.click(screen.getByRole('button', { name: 'Withdraw unsent request' }));
  await screen.findByText('Withdrawn before sending');
  expect(remote.factory).not.toHaveBeenCalled();
  expect(remote.modernFactory).not.toHaveBeenCalled();
  expect(sends()).toBe(0);
  expect(await offlineDb.familyTripMetadataImages.count()).toBe(1);
});
it('filters unsafe photo URLs and absent identities before the verifier', async () => {
  remote.search.mockResolvedValue([
    { ...searchPhoto(), id: undefined },
    { ...searchPhoto(), id: 'bad', url: 'https://evil.invalid/image' },
  ]);
  mount();
  await ready();
  fireEvent.click(screen.getByRole('button', { name: 'Search Unsplash' }));
  await waitFor(() => expect(remote.search).toHaveBeenCalled());
  expect(screen.queryByRole('button', { name: 'Use Unsplash photo by Unverified search credit' })).toBeNull();
  expect(remote.verify).not.toHaveBeenCalled();
});
it('late search cannot populate after review disables the picker', async () => {
  let release!: (v: unknown) => void;
  remote.search.mockImplementation(
    () =>
      new Promise((r) => {
        release = r;
      })
  );
  mount();
  await ready();
  fireEvent.click(screen.getByRole('button', { name: 'Search Unsplash' }));
  fireEvent.change(screen.getByLabelText('Title'), { target: { value: 'Header under review' } });
  await review();
  await act(async () => release([searchPhoto()]));
  expect(screen.queryByRole('button', { name: 'Use Unsplash photo by Unverified search credit' })).toBeNull();
  expect(sends()).toBe(0);
});
