import 'fake-indexeddb/auto';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { familyImportFixture, importOwner } from '../../../tests/helpers/familyImport';
import { captureReadSession, type ReadSession } from '../../sync/readSession';
import { readCostsView, saveCostsView } from './costsViewPreference';
let fixture: Awaited<ReturnType<typeof familyImportFixture>>;
const key = () => 'family:costs-view:v1:' + captureReadSession().db.name;
beforeEach(async () => {
  for (const k of Object.keys(localStorage)) if (k.startsWith('family:costs-view:v1:')) localStorage.removeItem(k);
  fixture = await familyImportFixture();
});
afterEach(async () => {
  vi.restoreAllMocks();
  await fixture.close();
});
it('persists only a display choice across fresh read sessions, without adopting or deleting the global legacy choice', () => {
  localStorage.setItem('trek:costs-view', 'table');
  const session = captureReadSession();
  expect(readCostsView(session)).toBe('list');
  saveCostsView(session, 'table');
  expect(readCostsView(captureReadSession())).toBe('table');
  expect(localStorage.getItem(key())).toBe('table');
  saveCostsView(session, 'list');
  expect(localStorage.getItem(key())).toBe('list');
  expect(localStorage.getItem('trek:costs-view')).toBe('table');
});
it.each(['source', 'user_id', 'family_id', 'person_id', 'native_user'] as const)(
  'isolates %s without overwriting the previous source owner preference',
  async (field) => {
    const first = captureReadSession(),
      firstKey = key();
    saveCostsView(first, 'table');
    await fixture.switchTo({
      ...importOwner,
      [field]:
        field === 'source'
          ? 'http://127.0.0.1:58072'
          : field === 'native_user'
            ? importOwner.native_user + 1
            : 'e04e0000-0000-4000-8000-000000000088',
    });
    expect(key()).not.toBe(firstKey);
    expect(readCostsView(captureReadSession())).toBe('list');
    expect(() => saveCostsView(first, 'list')).toThrow();
    expect(localStorage.getItem(firstKey)).toBe('table');
    saveCostsView(captureReadSession(), 'list');
    await fixture.switchTo(importOwner);
    expect(readCostsView(captureReadSession())).toBe('table');
  }
);
it.each(['', 'TABLE', '{"view":"table"}', 'saved search text', '42'])(
  'ignores corrupt display preference %s',
  (value) => {
    localStorage.setItem(key(), value);
    expect(readCostsView(captureReadSession())).toBe('list');
  }
);
it('tolerates blocked reads and quota failures while retaining the session checks', () => {
  const session = captureReadSession();
  vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
    throw new DOMException('blocked', 'SecurityError');
  });
  vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
    throw new DOMException('full', 'QuotaExceededError');
  });
  expect(readCostsView(session)).toBe('list');
  expect(() => saveCostsView(session, 'table')).not.toThrow();
  fixture.end();
  expect(() => readCostsView(session)).toThrow();
  expect(() => saveCostsView(session, 'list')).toThrow();
});
it.each(['getItem', 'setItem'] as const)('does not swallow a session ending during %s', (method) => {
  const session = captureReadSession();
  vi.spyOn(Storage.prototype, method).mockImplementation(() => {
    fixture.end();
    throw Error('Storage failed too');
  });
  expect(() => (method === 'getItem' ? readCostsView(session) : saveCostsView(session, 'table'))).toThrow(
    'The original read session ended.'
  );
});
it('never touches Storage for unattributed databases', () => {
  const read = vi.spyOn(Storage.prototype, 'getItem'),
    write = vi.spyOn(Storage.prototype, 'setItem');
  const session = { assertCurrent: vi.fn(), db: { name: 'trek-offline-u7' } } as unknown as ReadSession;
  expect(readCostsView(session)).toBe('list');
  saveCostsView(session, 'table');
  expect(read).not.toHaveBeenCalled();
  expect(write).not.toHaveBeenCalled();
});
it('rejects unsupported choices rather than storing arbitrary text', () => {
  expect(() => saveCostsView(captureReadSession(), 'private text' as never)).toThrow('Invalid Costs view');
  expect(localStorage.getItem(key())).toBeNull();
});
