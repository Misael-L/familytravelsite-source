import 'fake-indexeddb/auto';
import { File as NativeFile } from 'node:buffer';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { ack, coverAck, id } from '../../../../supabase/tests/new_trip_protocol338_corpus.mjs';
import { familyImportFixture, importOwner } from '../../../tests/helpers/familyImport';
import { newTripPhoto } from '../../../tests/helpers/newTripPhoto';
import { act, cleanup, fireEvent, render, screen, waitFor } from '../../../tests/helpers/render';
import { selectionFixture } from '../../../tests/helpers/tripCoverSelection';
import { installTestLocks } from '../../../tests/helpers/webLocks';
import { detachOfflineDatabase, offlineDb, reopenForUser } from '../../db/offlineDb';
import { notifyPrivateSessionEnd } from '../../db/privateSessionEvents';
import { useSettingsStore } from '../../store/settingsStore';
import { _resetNetworkMode } from '../../sync/networkMode';
import { captureWriteSession } from '../../sync/writeSession';
import { FamilyNewTripDialog } from './FamilyNewTripDialog';
import { TranslationProvider } from './legacy/i18n';
import {
  parseNewTripAck,
  parseNewTripCoverAck,
  type NewTripCommand,
  type NewTripScope,
} from './newTripCommandContract';
import { saveNewTripDraft } from './newTripDraftStore';
import { readNewTripSubmissions } from './newTripSubmissionJournal';
import { activateFamilyFrontend } from './runtime';
import { emptyNewTripDraft } from './useNewTripDialog';
const remote = vi.hoisted(() => ({
  source: 'http://127.0.0.1:58071',
  identity: { user_id: '', session_id: '' },
  create: vi.fn(),
  outcome: vi.fn(),
  upload: vi.fn(),
  coverOutcome: vi.fn(),
  select: vi.fn(),
  search: vi.fn(),
  normalize: vi.fn(),
  scope: null as unknown,
}));
vi.mock('./legacy/data/supabase/env', () => ({ getSupabaseUrl: () => remote.source }));
vi.mock('@family/backend/supabase/stayRpc', () => ({ stayAuthIdentity: async () => structuredClone(remote.identity) }));
vi.mock('./newTripRpc', () => ({
  createNewTripPort: (scope: unknown) => {
    remote.scope = scope;
    return {
      context: async () => ({ scope }),
      create: (...a: unknown[]) => remote.create(...a),
      outcome: (...a: unknown[]) => remote.outcome(...a),
      upload: (...a: unknown[]) => remote.upload(...a),
      coverOutcome: (...a: unknown[]) => remote.coverOutcome(...a),
    };
  },
}));
vi.mock('./newTripPhotoSelectionRpc', () => ({
  createNewTripPhotoSelectionPort: (scope: unknown, draft: string) => ({
    select: (photo: string) => remote.select(scope, draft, photo),
  }),
}));
vi.mock('./legacy/data/supabase/catalogCountries', () => ({
  searchCountries: async () => [{ id: 'af339000-0000-4000-8000-000000000006', name: 'Japan', iso2: 'JP' }],
}));
vi.mock('./legacy/data/supabase/catalogPlaces', () => ({
  searchCatalogPlaces: async () => [
    { id: 'af339000-0000-4000-8000-000000000007', name: 'Tokyo', countryId: 'af339000-0000-4000-8000-000000000006' },
  ],
  listPlacesByIds: async () => [
    { id: 'af339000-0000-4000-8000-000000000007', name: 'Tokyo', countryId: 'af339000-0000-4000-8000-000000000006' },
  ],
}));
vi.mock('./legacy/data/supabase/familyRoster', () => ({
  listTravelerPresets: async () => [],
  listFamilyPeople: async () => [{ personId: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc', displayName: 'Owner' }],
}));
vi.mock('./legacy/data/supabase/catalogSaves', () => ({ listMyCatalogSavesInCountries: async () => [] }));
vi.mock('./tripCurrencies', () => ({ listTripCurrencies: async () => ['EUR', 'USD', 'JPY'] }));
vi.mock('./legacy/data/supabase/unsplash', () => ({ searchUnsplash: (query: string) => remote.search(query) }));
vi.mock('../../utils/convertHeic', () => ({ normalizeImageFile: (file: File) => remote.normalize(file) }));
let f: Awaited<ReturnType<typeof familyImportFixture>>;
const source = { ...importOwner, source: 'http://127.0.0.1:58071' },
  results = new Map<string, unknown>();
const png = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);
const done = vi.fn(),
  close = vi.fn();
function creation(c: NewTripCommand) {
  const f = c.fields,
    shift = (s: string, n: number) => new Date(Date.parse(s + 'T00:00:00Z') + n * 86400000).toISOString().slice(0, 10);
  return parseNewTripAck(
    {
      ...ack(c),
      calendar: {
        start_date: f.start_date ?? (f.end_date ? shift(f.end_date, 1 - f.day_count) : null),
        end_date: f.end_date ?? (f.start_date ? shift(f.start_date, f.day_count - 1) : null),
        day_count: f.day_count,
        currency_code: f.currency_code,
      },
    },
    c
  );
}
function reply(c: NewTripCommand, cancel = false) {
  const saved = results.get(c.operation_id);
  return {
    format: 'family.new-trip-outcome.v1',
    operation_id: c.operation_id,
    current_scope: remote.scope,
    status: saved ? 'committed' : cancel ? 'cancelled' : 'unknown',
    acknowledgement:
      saved ??
      (cancel
        ? { ...ack(c), status: 'cancelled', trip_id: null, proposal_id: null, revision_after: null, calendar: null }
        : null),
    cover_outcome: saved && c.cover.kind === 'upload' ? { status: 'pending', acknowledgement: null } : null,
  };
}
beforeEach(async () => {
  activateFamilyFrontend();
  installTestLocks();
  _resetNetworkMode();
  results.clear();
  done.mockReset();
  close.mockReset();
  remote.source = source.source;
  remote.identity = { user_id: source.user_id, session_id: id(1) };
  for (const [key, value] of Object.entries({
    VITE_FAMILY_TRIP_PEOPLE_QUALIFICATION: 'local-read-v1',
    VITE_FAMILY_NEW_TRIP_COMMAND_QUALIFICATION: 'local-original-v1',
    VITE_FAMILY_NEW_TRIP_EXPORT_QUALIFICATION: 'local-preserve-v23',
    VITE_FAMILY_NEW_TRIP_UPLOAD_QUALIFICATION: 'local-inspected-v1',
    VITE_FAMILY_NEW_TRIP_PHOTO_QUALIFICATION: 'local-verified-v1',
    VITE_FAMILY_NEW_TRIP_DIALOG_QUALIFICATION: 'local-retained-v1',
  }))
    vi.stubEnv(key, value);
  useSettingsStore.setState((s) => ({ settings: { ...s.settings, language: 'en', default_currency: 'EUR' } }));
  remote.create.mockReset().mockImplementation(async (c: NewTripCommand) => {
    const a = creation(c);
    results.set(c.operation_id, a);
    return a;
  });
  remote.outcome.mockReset().mockImplementation(async (c: NewTripCommand, cancel: boolean) => reply(c, cancel));
  remote.upload
    .mockReset()
    .mockImplementation(async (c: NewTripCommand, parent: unknown) =>
      parseNewTripCoverAck(coverAck(c), c, parent as never)
    );
  remote.coverOutcome
    .mockReset()
    .mockImplementation(async (c: NewTripCommand, parent: { trip_id: string }, cancel: boolean) => ({
      format: 'family.new-trip-cover-outcome.v2',
      operation_id: c.operation_id,
      trip_id: parent.trip_id,
      current_scope: remote.scope,
      status: cancel ? 'cancelled' : 'pending',
      acknowledgement: cancel ? { ...coverAck(c), status: 'cancelled', file_id: null, revision_after: null } : null,
    }));
  remote.select
    .mockReset()
    .mockImplementation(async (scope: NewTripScope, draft: string) => newTripPhoto(scope, draft));
  remote.search.mockReset().mockResolvedValue([
    {
      id: 'SyntheticPhoto1',
      url: selectionFixture().image_url,
      thumb: selectionFixture().thumb_url,
      photographer: 'Synthetic Créatrice 東京',
      description: 'Synthetic photo',
    },
  ]);
  remote.normalize.mockReset().mockImplementation(async (file: File) => file);
  f = await familyImportFixture(source);
  await f.repo.session();
  vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:owned-cover');
  vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
});
afterEach(async () => {
  cleanup();
  await act(async () => {
    await new Promise((r) => setTimeout(r, 20));
  });
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  await f.close();
});
function show() {
  return render(
    <TranslationProvider>
      <FamilyNewTripDialog repo={f.repo} onClose={close} onSubmitted={done} />
    </TranslationProvider>
  );
}
async function review() {
  const title = await screen.findByLabelText(/Title/);
  await waitFor(() => expect(title).not.toBeDisabled());
  fireEvent.change(title, { target: { value: 'Our proposed journey' } });
  fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
  fireEvent.click(await screen.findByRole('button', { name: 'Japan' }));
  fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
  await screen.findByLabelText('Search cities');
  fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
  await screen.findByRole('textbox', { name: 'Notes' });
  fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
  await screen.findByRole('button', { name: 'Propose trip' });
}
async function send() {
  const button = screen.getByRole('button', { name: 'Propose trip' });
  await waitFor(() => expect(button).not.toBeDisabled());
  fireEvent.click(button);
}
it('shows compact sections, all icons, the upload drop area and Occasion in the right column', async () => {
  show();
  const title = await screen.findByLabelText(/Title/);
  const left = title.closest('section'),
    right = screen.getByText('Occasion').closest('section');
  expect(left).not.toBe(right);
  expect(right?.parentElement?.children[1]).toBe(right);
  expect(left?.querySelector('svg')).toBeTruthy();
  expect(right?.querySelector('svg')).toBeTruthy();
  expect(screen.getByRole('button', { name: /Add cover image/ })).toBeVisible();
  expect(screen.getByText('Shown on the trip’s card and at the top of the planner.')).toBeVisible();
});
it('restores text, duration and currency after close and a cold database reopen', async () => {
  const app = show();
  fireEvent.change(await screen.findByLabelText(/Title/), { target: { value: 'Saved proposal' } });
  fireEvent.change(screen.getByLabelText('Number of Days'), { target: { value: '12' } });
  fireEvent.click(screen.getAllByRole('button', { name: 'Close' })[0]);
  await waitFor(() => expect(close).toHaveBeenCalledOnce());
  app.unmount();
  detachOfflineDatabase();
  await reopenForUser(source.native_user);
  show();
  expect(await screen.findByRole('textbox', { name: /Title/ })).toHaveValue('Saved proposal');
  expect(screen.getByDisplayValue('12')).toBeVisible();
  expect(screen.getByRole('button', { name: 'Currency' })).toHaveTextContent('EUR');
  expect(remote.create).not.toHaveBeenCalled();
});
it('submits a complete undated proposal through the retained command without fallback', async () => {
  show();
  await review();
  await send();
  await waitFor(() => expect(done).toHaveBeenCalledOnce());
  const original = (await readNewTripSubmissions(captureWriteSession()))[0];
  expect(original.original.command.fields).toMatchObject({
    start_date: null,
    end_date: null,
    day_count: 7,
    currency_code: 'EUR',
  });
  expect(remote.create).toHaveBeenCalledOnce();
  expect(remote.upload).not.toHaveBeenCalled();
});
it('persists an uploaded cover before creating the Trip and completes both receipts on the normal action', async () => {
  show();
  await screen.findByLabelText(/Title/);
  const file = new NativeFile([png], 'cover.png', { type: 'image/png' });
  fireEvent.change(screen.getByLabelText(/Add cover image/), { target: { files: [file] } });
  await waitFor(() => expect(offlineDb.familyNewTripDraftImages.count()).resolves.toBe(1));
  await review();
  await send();
  await waitFor(() => expect(done).toHaveBeenCalledOnce());
  expect(remote.upload).toHaveBeenCalledOnce();
  const v = (await readNewTripSubmissions(captureWriteSession()))[0];
  expect(v.state.cover.status).toBe('applied');
  expect(new Uint8Array(remote.upload.mock.calls[0][2])).toEqual(png);
});
it('verifies a search result before saving it and restores photographer credit after reopen', async () => {
  const app = show();
  await screen.findByLabelText(/Title/);
  fireEvent.change(screen.getByLabelText('Search destination photos'), { target: { value: 'Japan' } });
  fireEvent.click(screen.getByRole('button', { name: 'Search Unsplash' }));
  fireEvent.click(await screen.findByRole('button', { name: /Use.*Synthetic Créatrice/ }));
  await screen.findByRole('link', { name: 'Synthetic Créatrice 東京' });
  expect(remote.select).toHaveBeenCalledOnce();
  fireEvent.click(screen.getAllByRole('button', { name: 'Close' })[0]);
  await waitFor(() => expect(close).toHaveBeenCalledOnce());
  app.unmount();
  show();
  expect(await screen.findByRole('link', { name: 'Synthetic Créatrice 東京' })).toHaveAttribute(
    'href',
    selectionFixture().author.profile_url
  );
  expect(remote.select).toHaveBeenCalledOnce();
});
it('a lost creation reply is recoverable after reload without automatically repeating creation', async () => {
  const app = show();
  remote.create.mockImplementationOnce(async (c: NewTripCommand) => {
    results.set(c.operation_id, creation(c));
    throw Error('Lost committed response');
  });
  await review();
  await send();
  await screen.findByText(/result is not confirmed/);
  await waitFor(() => expect(remote.create).toHaveBeenCalledOnce());
  app.unmount();
  detachOfflineDatabase();
  await reopenForUser(source.native_user);
  show();
  await screen.findByRole('button', { name: 'Check outcome' });
  expect(remote.create).toHaveBeenCalledOnce();
  fireEvent.click(screen.getByRole('button', { name: 'Check outcome' }));
  await screen.findByText('Your trip was created.');
  fireEvent.click(screen.getByRole('button', { name: 'Return to trips' }));
  await waitFor(() => expect(done).toHaveBeenCalledOnce());
});
it('an image failure preserves the created trip and offers image-only recovery', async () => {
  show();
  await screen.findByLabelText(/Title/);
  fireEvent.change(screen.getByLabelText(/Add cover image/), {
    target: { files: [new NativeFile([png], 'cover.png', { type: 'image/png' })] },
  });
  await waitFor(() => expect(offlineDb.familyNewTripDraftImages.count()).resolves.toBe(1));
  await review();
  remote.upload.mockRejectedValueOnce(Error('Lost image response'));
  await send();
  await screen.findByText(/cover upload is not confirmed/);
  expect(remote.create).toHaveBeenCalledOnce();
  expect(done).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'Stop cover upload' }));
  await screen.findByText(/cover upload was stopped/);
  fireEvent.click(screen.getByRole('button', { name: 'Return to trips' }));
  await waitFor(() => expect(done).toHaveBeenCalledOnce());
  expect(remote.create).toHaveBeenCalledOnce();
});
it('a source/session retirement clears private form values and refuses late results', async () => {
  show();
  fireEvent.change(await screen.findByLabelText(/Title/), { target: { value: 'Private saved text' } });
  await waitFor(() => expect(offlineDb.familyNewTripDraftRevisions.count()).resolves.toBeGreaterThan(1));
  act(() => notifyPrivateSessionEnd());
  await screen.findByText(/Your account or sign-in changed/);
  expect(screen.queryByDisplayValue('Private saved text')).not.toBeInTheDocument();
  expect(remote.create).not.toHaveBeenCalled();
});
it('a selected but unqualified dialog refuses legacy fallback and shows no editable fields', async () => {
  vi.stubEnv('VITE_FAMILY_NEW_TRIP_DIALOG_QUALIFICATION', 'future');
  show();
  await screen.findByText('New Trip is unavailable in this release.');
  expect(screen.queryByLabelText(/Title/)).not.toBeInTheDocument();
  expect(remote.create).not.toHaveBeenCalled();
  fireEvent.click(screen.getAllByRole('button', { name: 'Close' })[0]);
  await waitFor(() => expect(close).toHaveBeenCalledOnce());
});
it('closing during creation retains the attempt and prevents a late automatic cover upload', async () => {
  const app = show();
  await screen.findByLabelText(/Title/);
  fireEvent.change(screen.getByLabelText(/Add cover image/), {
    target: { files: [new NativeFile([png], 'cover.png', { type: 'image/png' })] },
  });
  await review();
  let release: (() => void) | undefined, entered: (() => void) | undefined;
  const waiting = new Promise<void>((r) => {
      release = r;
    }),
    started = new Promise<void>((r) => {
      entered = r;
    });
  remote.create.mockImplementationOnce(async (c: NewTripCommand) => {
    results.set(c.operation_id, creation(c));
    entered?.();
    await waiting;
    return creation(c);
  });
  await send();
  await started;
  fireEvent.click(screen.getAllByRole('button', { name: 'Close' })[0]);
  await waitFor(() => expect(close).toHaveBeenCalledOnce());
  app.unmount();
  await act(async () => {
    release?.();
    await new Promise((r) => setTimeout(r, 30));
  });
  expect(remote.upload).not.toHaveBeenCalled();
  remote.identity.session_id = id(70);
  show();
  await screen.findByText(/belongs to an earlier sign-in/);
  fireEvent.click(screen.getByRole('button', { name: 'Check outcome' }));
  await screen.findByRole('button', { name: 'Stop cover upload' });
  expect(screen.getByRole('button', { name: 'Upload saved cover' })).toBeDisabled();
  expect(remote.create).toHaveBeenCalledOnce();
});
it('a failed local save preserves visible edits and blocks Close until a durable retry succeeds', async () => {
  const app = show();
  await screen.findByLabelText(/Title/);
  let refuse = true;
  const original = IDBObjectStore.prototype.put;
  vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementation(function (
    this: IDBObjectStore,
    value: unknown,
    key?: IDBValidKey
  ) {
    if (this.name === 'familyNewTripDrafts' && refuse)
      throw new DOMException('Owned quota refusal', 'QuotaExceededError');
    return key === undefined ? original.call(this, value) : original.call(this, value, key);
  });
  fireEvent.change(screen.getByLabelText(/Title/), { target: { value: 'Retain these edits' } });
  await screen.findByText(/latest changes could not be saved/);
  fireEvent.click(screen.getAllByRole('button', { name: 'Close' })[0]);
  await act(async () => {
    await new Promise((r) => setTimeout(r, 30));
  });
  expect(close).not.toHaveBeenCalled();
  expect(screen.getByRole('textbox', { name: /Title/ })).toHaveValue('Retain these edits');
  refuse = false;
  fireEvent.click(screen.getByRole('button', { name: 'Retry saving draft' }));
  await waitFor(() => expect(screen.queryByText(/latest changes could not be saved/)).not.toBeInTheDocument());
  fireEvent.click(screen.getAllByRole('button', { name: 'Close' })[0]);
  await waitFor(() => expect(close).toHaveBeenCalledOnce());
  app.unmount();
  show();
  expect(await screen.findByRole('textbox', { name: /Title/ })).toHaveValue('Retain these edits');
  expect(remote.create).not.toHaveBeenCalled();
});
it('clipboard paste and HEIC conversion persist the normalized image bytes', async () => {
  show();
  await screen.findByLabelText(/Title/);
  const jpeg = new Uint8Array([255, 216, 255, 224, 0, 16, 74, 70, 73, 70]);
  remote.normalize.mockResolvedValueOnce(new NativeFile([jpeg], 'converted.jpg', { type: 'image/jpeg' }));
  fireEvent.paste(screen.getByLabelText('Description'), {
    clipboardData: {
      items: [
        {
          kind: 'file',
          type: 'image/heic',
          getAsFile: () => new NativeFile([new Uint8Array([0, 0, 0, 1])], 'cover.heic', { type: 'image/heic' }),
        },
      ],
    },
  });
  await waitFor(() => expect(offlineDb.familyNewTripDraftImages.count()).resolves.toBe(1));
  const [row] = await offlineDb.familyNewTripDraftImages.toArray();
  expect(row.mime_type).toBe('image/jpeg');
  expect(new Uint8Array(row.bytes)).toEqual(jpeg);
  expect(remote.normalize).toHaveBeenCalledOnce();
});
it('refuses oversized HEIC before conversion while preserving the previous draft', async () => {
  show();
  await screen.findByLabelText(/Title/);
  fireEvent.change(screen.getByLabelText(/Add cover image/), {
    target: { files: [new NativeFile([new Uint8Array(8388609)], 'too-large.heic', { type: 'image/heic' })] },
  });
  await screen.findByRole('alert');
  expect(remote.normalize).not.toHaveBeenCalled();
  expect(await offlineDb.familyNewTripDraftImages.count()).toBe(0);
  expect(remote.create).not.toHaveBeenCalled();
});
it('restores an end-date-only draft and saves the range anchored to that end date', async () => {
  const value = emptyNewTripDraft(source.person_id, 'JPY');
  value.fields.name = 'Choose dates later';
  value.fields.country_ids = [id(6)];
  value.fields.primary_country_id = id(6);
  value.labels.countries = { [id(6)]: 'Japan' };
  value.fields.end_date = '2027-05-14';
  value.step = 'review';
  await saveNewTripDraft(captureWriteSession(), id(92), 0, value);
  show();
  await screen.findByRole('button', { name: 'Propose trip' });
  await send();
  await waitFor(() => expect(done).toHaveBeenCalledOnce());
  const [v] = await readNewTripSubmissions(captureWriteSession());
  expect(v.original.command.fields).toMatchObject({
    start_date: null,
    end_date: '2027-05-14',
    day_count: 7,
    currency_code: 'JPY',
  });
  expect(v.state.creation.acknowledgement?.calendar).toMatchObject({
    start_date: '2027-05-08',
    end_date: '2027-05-14',
  });
});
it('a failed verification keeps the previously selected cover unchanged', async () => {
  show();
  await screen.findByLabelText(/Title/);
  fireEvent.change(screen.getByLabelText(/Add cover image/), {
    target: { files: [new NativeFile([png], 'cover.png', { type: 'image/png' })] },
  });
  await waitFor(() => expect(offlineDb.familyNewTripDraftImages.count()).resolves.toBe(1));
  await waitFor(() => expect(screen.getByLabelText(/Title/)).not.toBeDisabled());
  fireEvent.change(screen.getByLabelText('Search destination photos'), { target: { value: 'Japan' } });
  await waitFor(() => expect(screen.getByRole('button', { name: 'Search Unsplash' })).not.toBeDisabled());
  fireEvent.click(screen.getByRole('button', { name: 'Search Unsplash' }));
  remote.select.mockRejectedValueOnce(Error('Verification refused'));
  fireEvent.click(await screen.findByRole('button', { name: /Use.*Synthetic Créatrice/ }));
  await screen.findByRole('alert');
  const rows = await offlineDb.familyNewTripDraftRevisions.toArray();
  expect(rows.sort((a, b) => b.revision - a.revision)[0].draft.cover.kind).toBe('upload');
});
it('unmounting before the autosave timer fires still retains the already-entered draft', async () => {
  const app = show();
  fireEvent.change(await screen.findByLabelText(/Title/), { target: { value: 'Before navigation' } });
  app.unmount();
  await waitFor(async () => {
    const rows = await offlineDb.familyNewTripDraftRevisions.toArray();
    expect(rows.some((r) => r.draft.fields.name === 'Before navigation')).toBe(true);
  });
  show();
  expect(await screen.findByRole('textbox', { name: /Title/ })).toHaveValue('Before navigation');
});

it('both dates permit Continue after a cleared duration without inventing a calendar', async () => {
  const value = emptyNewTripDraft(source.person_id, 'EUR');
  value.fields.name = 'Dated proposal';
  value.fields.start_date = '2027-05-08';
  value.fields.end_date = '2027-05-14';
  value.fields.day_count = '';
  await saveNewTripDraft(captureWriteSession(), id(92), 0, value);
  show();
  await screen.findByLabelText(/Title/);
  expect(screen.getByRole('button', { name: 'Continue' })).not.toBeDisabled();
  expect(remote.create).not.toHaveBeenCalled();
});
