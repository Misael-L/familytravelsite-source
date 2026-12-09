import { parseExpenseScope } from '@family/backend/lib/costs/expenseContract';
import { parseExpenseFxApiAccess } from '@family/backend/lib/costs/expenseFxClient';
import { parseExpenseFxContext } from '@family/backend/lib/costs/expenseFxObservation';
import { vi } from 'vitest';
import actual from '../../../family-backend/tests/expenseFxSessionSqlFixture.json';
import { offlineDb } from '../../src/db/offlineDb';
import { fileWorkspace } from '../../src/integrations/family/fileWorkspaceContract';
import { useTripStore } from '../../src/store/tripStore';
import { buildTrip } from './factories';
import { familyImportFixture, importOwner, importTrip } from './familyImport';
import fileWire from './fixtures/fileWorkspaceWire.json';
import { installTestLocks } from './webLocks';
const seed = parseExpenseFxApiAccess(actual.records.direct_save_access, parseExpenseFxContext);
export type FxUploadHop = 'missing' | 'upload' | 'finalize';
/** Actual durable upload protocol with a controlled Storage/finalizer and
 * current SQL-derived read envelopes. No real Auth/Storage/SQL service acceptance. */
export async function familyExpenseFxUploadFixture() {
  const owner = { ...importOwner, source: 'http://127.0.0.1:58071' };
  const base = await familyImportFixture(owner);
  await base.repo.session();
  await base.repo.views();
  installTestLocks();
  let live = true,
    selected = importTrip,
    revision = seed.payload.money.observation.trip_revision;
  let scope = parseExpenseScope({
    ...seed.payload.money.scope,
    user_id: owner.user_id,
    person_id: owner.person_id,
    family_id: owner.family_id,
    trip_id: importTrip,
  });
  const native = base.repo.knownViews()!.ids.register('trip', importTrip);
  useTripStore.setState({ trip: buildTrip({ id: native, currency: 'USD' }), files: [] });
  const objects = new Map<string, Blob>(),
    registrations = new Map<string, string>();
  const logs: Array<{ hop: FxUploadHop; path: string; upsert?: boolean }> = [];
  let cut: ((hop: FxUploadHop, path: string) => Promise<void>) | undefined;
  const preflight = vi.fn(async (q: any) => ({
    format: 'family.expense-bundle-upload-preflight.v1',
    scope: structuredClone(scope),
    expense_id: q.expense_id,
    publication: q.publication,
    targets: { currency_code: q.currency_code, reservation_id: q.reservation_id },
    observation: { ...structuredClone(seed.payload.money.observation), trip_revision: revision },
    authority: { costs: true, files_metadata: true, upload: true },
    admission: { uploads: true, commands: true, native_controls: false },
  }));
  const fxContext = vi.fn(async (q: any) => {
    const a = structuredClone(seed);
    a.payload.money.scope = structuredClone(scope);
    a.payload.money.expense_id = q.expense_id;
    a.payload.money.observation.trip_revision = revision;
    a.payload.desired = structuredClone(q.desired);
    a.payload.selection = structuredClone(q.selection);
    a.payload.receipt_files = [...(q.file_ids ?? [])]
      .sort()
      .map((file_id) => ({ file_id, state_sha256: 'b'.repeat(64) }));
    return a;
  });
  const environment = () => {
    const opening = structuredClone(scope);
    const check = () => {
      if (!live || selected !== importTrip) throw Error('Ended FX upload workspace');
    };
    return {
      source: owner.source,
      scope: opening,
      check,
      fence: async () => {
        check();
        if (JSON.stringify(scope) !== JSON.stringify(opening)) throw Error('FX upload sign-in changed');
      },
      preflight,
      fxContext,
    };
  };
  const input = () => ({
    selection_id: crypto.randomUUID(),
    query: {
      trip_id: importTrip,
      expense_id: crypto.randomUUID(),
      currency_code: 'EUR',
      reservation_id: null,
      publication: 'direct' as 'direct' | 'propose',
    },
    desired: structuredClone(seed.payload.desired),
    fx_selection: structuredClone(seed.payload.selection),
    files: [
      new File(['%PDF-one'], 'one.pdf', { type: 'application/pdf' }),
      new File(['%PDF-two'], 'two.pdf', { type: 'application/pdf' }),
    ],
  });
  const filesWorkspace = vi.fn(async () => {
    const w = structuredClone(fileWire.active);
    w.scope = structuredClone(scope);
    w.trip_revision = revision;
    for (const key of ['active', 'lifecycle', 'trash'] as const) {
      w[key].scope = structuredClone(scope);
      w[key].trip_revision = revision;
    }
    w.trash.files = [];
    const rows = (await offlineDb.familyFileUploads.toArray()).filter((r) => r.tripId === importTrip && r.result);
    w.active.files = rows.map((r) => {
      const v = structuredClone(fileWire.active.active.files[0]),
        c = v.context;
      c.scope = structuredClone(scope);
      c.file_id = r.result!.fileId;
      c.observation = { trip_revision: revision, file_sha256: 'a'.repeat(64) };
      Object.assign(c.state, {
        id: c.file_id,
        trip_id: importTrip,
        storage_path: r.original.storagePath,
        original_name: r.original.originalName,
        size_bytes: r.original.sizeBytes,
        mime_type: r.original.mimeType,
        uploaded_by: scope.person_id,
      });
      return v;
    });
    w.lifecycle.files = w.active.files.map((r) => {
      const value = structuredClone(fileWire.active.lifecycle.files[0]);
      value.scope = structuredClone(scope);
      value.file_id = r.context.file_id;
      value.observation = { trip_revision: revision, state_sha256: 'b'.repeat(64) };
      Object.assign(value.state.file, r.context.state);
      return value;
    });
    return fileWorkspace.parse(w);
  });
  const rpc = vi.fn<(name: string, args: any) => Promise<{ data: unknown; error: null }>>(async (name, args) => {
    if (name === 'get_family_expense_bundle_upload_preflight_v1')
      return {
        data: await preflight({
          trip_id: args.p_trip_id,
          expense_id: args.p_expense_id,
          currency_code: args.p_currency_code,
          reservation_id: args.p_reservation_id,
          publication: args.p_publication,
        }),
        error: null,
      };
    if (name === 'get_family_expense_fx_context_v1')
      return {
        data: await fxContext({
          trip_id: args.p_trip_id,
          expense_id: args.p_expense_id,
          desired: args.p_desired,
          selection: args.p_selection,
          file_ids: args.p_file_ids,
        }),
        error: null,
      };
    if (name === 'get_family_trip_files_workspace_v1') return { data: await filesWorkspace(), error: null };
    if (name === 'get_family_expense_fx_outcome_v1')
      return {
        data: {
          format: 'family.expense-fx-outcome.v1',
          operation_id: args.p_command.operation_id,
          expense_id: args.p_command.expense_id,
          current_scope: structuredClone(scope),
          status: 'unknown',
          acknowledgement: null,
        },
        error: null,
      };
    throw Error('Unexpected FX upload RPC: ' + name);
  });
  const client = {
    rpc,
    functions: {
      invoke: async (name: string, { body }: { body: { path: string; trip_id: string; kind: string } }) => {
        if (name !== 'finalize-private-upload' || body.trip_id !== importTrip || body.kind !== 'trip_file')
          throw Error('Wrong upload route');
        const path = body.path;
        if (!objects.has(path)) {
          logs.push({ hop: 'missing', path });
          await cut?.('missing', path);
          return { data: { error: 'object_missing' }, error: { context: { status: 404 } } };
        }
        let id = registrations.get(path);
        if (!id) {
          id = crypto.randomUUID();
          registrations.set(path, id);
          revision++;
        }
        logs.push({ hop: 'finalize', path });
        await cut?.('finalize', path);
        return { data: { result: { ok: true, id } }, error: null };
      },
    },
    storage: {
      from: (bucket: string) => ({
        upload: async (path: string, blob: Blob, options: { upsert: boolean; contentType: string }) => {
          if (bucket !== 'trip-files' || options.upsert !== false || options.contentType !== blob.type)
            throw Error('Unsafe upload shape');
          logs.push({ hop: 'upload', path, upsert: options.upsert });
          if (objects.has(path)) return { error: Error('conflict') };
          objects.set(path, blob);
          await cut?.('upload', path);
          return { data: { path }, error: null };
        },
      }),
    },
  };
  return {
    ...base,
    owner,
    native,
    environment,
    input,
    preflight,
    fxContext,
    client,
    rpc,
    filesWorkspace,
    objects,
    registrations,
    logs,
    get scope() {
      return scope;
    },
    setScope: (next: typeof scope) => {
      scope = next;
    },
    get live() {
      return live;
    },
    end: () => {
      live = false;
    },
    select: (trip: string) => {
      selected = trip;
    },
    setCut: (value: typeof cut) => {
      cut = value;
    },
  };
}
