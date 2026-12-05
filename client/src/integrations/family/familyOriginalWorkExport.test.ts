import { afterEach, describe, expect, it, vi } from 'vitest';
import { downloadFamilyOriginalWork, prepareFamilyOriginalWorkExport } from './familyOriginalWorkExport';
const io = vi.hoisted(() => ({ active: true, legacy: vi.fn(async () => {}), archive: vi.fn(async () => {}),
  legacyPrepare: vi.fn(async () => 'legacy prepared'), archivePrepare: vi.fn(async () => 'complete prepared') }));
vi.mock('./runtime', () => ({ isFamilyFrontendActive: () => io.active }));
vi.mock('../../sync/retainedRecovery', () => ({ downloadRetainedWork: io.legacy, prepareRetainedWorkExport: io.legacyPrepare }));
vi.mock('../../sync/originalWorkExport', () => ({ downloadOriginalWork: io.archive, prepareOriginalWorkExport: io.archivePrepare }));
afterEach(() => {
  vi.unstubAllEnvs();
  io.legacy.mockClear();
  io.archive.mockClear();
  io.legacyPrepare.mockClear(); io.archivePrepare.mockClear();
});
describe('original-work export activation boundary', () => {
  it.each([
    { label: 'ordinary build', flag: '', source: 'http://127.0.0.1:55331', active: true, archive: false },
    { label: 'inactive Family', flag: 'local-v1', source: 'http://127.0.0.1:55331', active: false, archive: false },
    {
      label: 'hosted source',
      flag: 'local-v1',
      source: 'https://example.supabase.invalid',
      active: true,
      archive: false,
    },
    { label: 'unpinned alias', flag: 'local-v1', source: 'http://localhost:55331', active: true, archive: false },
    {
      label: 'explicit marked-loopback qualification',
      flag: 'local-v1',
      source: 'http://127.0.0.1:55331',
      active: true,
      archive: true,
    },
  ])('keeps $label on its qualified exporter', async (c) => {
    io.active = c.active;
    vi.stubEnv('VITE_FAMILY_OFFLINE_READ_QUALIFICATION', c.flag);
    vi.stubEnv('VITE_SUPABASE_URL', c.source);
    await downloadFamilyOriginalWork();
    expect(io.archive).toHaveBeenCalledTimes(c.archive ? 1 : 0);
    expect(io.legacy).toHaveBeenCalledTimes(c.archive ? 0 : 1);
    expect(await prepareFamilyOriginalWorkExport()).toBe(c.archive ? 'complete prepared' : 'legacy prepared');
    expect(io.archivePrepare).toHaveBeenCalledTimes(c.archive ? 1 : 0);
    expect(io.legacyPrepare).toHaveBeenCalledTimes(c.archive ? 0 : 1);
  });
});
