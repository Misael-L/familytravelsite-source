import Dexie from 'dexie';
import { Blob as NativeBlob, File as NativeFile } from 'node:buffer';
import { vi } from 'vitest';
import { detachOfflineDatabase, reopenAnonymous, reopenForUser } from '../../src/db/offlineDb';
import { installSourcePolicy, sourceOwnerName, type SourceDatabaseOwner } from '../../src/db/sourceDatabase';
import { FamilyFrontendRepository, type FamilySession } from '../../src/integrations/family/repository';
import { setAuthed } from '../../src/sync/authGate';
import { importOwner } from './familyImportIdentity';
export { importOwner, importTrip } from './familyImportIdentity';
/** Real source-scoped IndexedDB and repository; only the remote Trip permission read is a fixture. */
export async function familyImportFixture(owner: SourceDatabaseOwner = importOwner) {
  vi.stubGlobal('Blob', NativeBlob);
  vi.stubGlobal('File', NativeFile);
  let current = owner,
    active = true;
  const names = new Set<string>();
  const binding = async () => {
    const selected = current,
      name = await sourceOwnerName(selected);
    names.add(name);
    return {
      name,
      owner: selected,
      current: () => active && current === selected,
      writable: () => active && current === selected,
      initialize: () => active && current === selected,
    };
  };
  await reopenAnonymous();
  const release = installSourcePolicy({ select: binding, read: binding });
  detachOfflineDatabase();
  setAuthed(true);
  await reopenForUser(current.native_user);
  const session = (): FamilySession => ({
    userId: current.user_id,
    familyId: current.family_id,
    personId: current.person_id,
    user: {
      username: 'fixture',
      email: 'fixture@example.invalid',
      avatar_url: null,
      created_at: '2026-12-04T00:00:00Z',
    },
  });
  const repo = new FamilyFrontendRepository(
    async () => session(),
    undefined,
    () => ({ ...session(), source: current.source })
  );
  vi.spyOn(repo, 'core').mockResolvedValue({} as never);
  const switchTo = async (owner: SourceDatabaseOwner) => {
    current = owner;
    await reopenForUser(current.native_user);
  };
  const close = async () => {
    active = false;
    release();
    detachOfflineDatabase();
    await reopenAnonymous();
    for (const name of names) await Dexie.delete(name);
    setAuthed(false);
    vi.unstubAllGlobals();
  };
  return {
    repo,
    switchTo,
    close,
    end: () => {
      active = false;
      repo.clear();
    },
  };
}
export function importDocument(name = 'booking.html', title = 'Original event') {
  return new NativeFile(
    [
      `<script type="application/ld+json">${JSON.stringify({ '@type': 'EventReservation', totalPrice: '52.7500', priceCurrency: 'EUR', reservationFor: { name: title, startDate: '2026-12-20T00:00:30+01:00' } })}</script>`,
    ],
    name,
    { type: 'text/html', lastModified: 123 }
  ) as unknown as File;
}
