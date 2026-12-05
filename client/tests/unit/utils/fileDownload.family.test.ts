import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { downloadFile, openFile } from '../../../src/utils/fileDownload';

const io = vi.hoisted(() => ({ port: {} as object | null, acquire: vi.fn(), cached: vi.fn(), offline: false }));
vi.mock('../../../src/repo/filePreview', () => ({
  currentFilePreviewPort: () => io.port, acquireFilePreview: io.acquire,
}));
vi.mock('../../../src/db/offlineDb', () => ({ getCachedBlob: io.cached }));
vi.mock('../../../src/sync/networkMode', () => ({ isEffectivelyOffline: () => io.offline }));
vi.mock('../../../src/native/platform', () => ({ isNativeApp: () => false }));
let current: boolean, lease: { url: string; current: () => boolean; release: ReturnType<typeof vi.fn> };
let network: ReturnType<typeof vi.fn>, click: ReturnType<typeof vi.spyOn>, made: Blob[];
beforeEach(() => {
  vi.useFakeTimers();
  io.port = {}; io.offline = false; current = true; made = [];
  lease = { url: 'blob:owned-original', current: () => current, release: vi.fn() };
  io.acquire.mockReset().mockResolvedValue(lease);
  io.cached.mockReset().mockResolvedValue(new Blob(['different cached data']));
  network = vi.fn(async (url: string) => {
    if (url !== lease.url) throw new Error('Native file route must not replace the private preview provider');
    return { ok: true, blob: async () => new Blob(['Original PDF bytes'], { type: 'application/pdf' }) };
  });
  vi.stubGlobal('fetch', network);
  vi.spyOn(URL, 'createObjectURL').mockImplementation(blob => { made.push(blob as Blob); return 'blob:browser-handoff'; });
  vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
  click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
});
afterEach(() => { vi.runOnlyPendingTimers(); vi.useRealTimers(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });
it.each([["download", downloadFile], ["open", openFile]] as const)('uses the installed private provider for %s without native cache fallback', async (_label, method) => {
  await method('/api/family/files/7/open', 'Original.pdf');
  expect(io.acquire).toHaveBeenCalledExactlyOnceWith('/api/family/files/7/open');
  expect(network).toHaveBeenCalledExactlyOnceWith(lease.url, { credentials: 'omit', redirect: 'error' });
  expect(io.cached).not.toHaveBeenCalled();
  expect(made).toHaveLength(1);
  expect(await made[0].text()).toBe('Original PDF bytes');
  expect(click).toHaveBeenCalledOnce(); expect(lease.release).toHaveBeenCalledOnce();
});
it.each([["download", downloadFile], ["open", openFile]] as const)('does not replace a private denial with cached bytes for %s', async (_label, method) => {
  io.acquire.mockRejectedValueOnce(new Error('Membership denied'));
  await expect(method('/api/family/files/7/open', 'Original.pdf')).rejects.toThrow('Membership denied');
  expect(network).not.toHaveBeenCalled(); expect(io.cached).not.toHaveBeenCalled(); expect(click).not.toHaveBeenCalled();
});
it.each([["download", downloadFile], ["open", openFile]] as const)('refuses a retired owner before %s can hand off bytes', async (_label, method) => {
  network.mockResolvedValueOnce({ ok: true, blob: async () => { current = false; return new Blob(['late bytes']); } });
  await expect(method('/api/family/files/7/open', 'Original.pdf')).rejects.toBeDefined();
  expect(click).not.toHaveBeenCalled(); expect(made).toHaveLength(0); expect(io.cached).not.toHaveBeenCalled();
  expect(lease.release).toHaveBeenCalledOnce();
});
it('refuses a replaced provider after body delivery', async () => {
  network.mockResolvedValueOnce({ ok: true, blob: async () => { io.port = {}; return new Blob(['late bytes']); } });
  await expect(downloadFile('/api/family/files/7/open', 'Original.pdf')).rejects.toBeDefined();
  expect(click).not.toHaveBeenCalled(); expect(lease.release).toHaveBeenCalledOnce();
});
it('keeps unsafe document MIME types on the download path', async () => {
  network.mockResolvedValueOnce({ ok: true, blob: async () => new Blob(['# Notes'], { type: 'text/markdown' }) });
  await openFile('/api/family/files/7/open', 'Notes.md');
  const a = click.mock.instances[0] as HTMLAnchorElement;
  expect(a.download).toBe('Notes.md'); expect(a.target).toBe('');
});
it('preserves ordinary standalone network-failure cache behavior without a private provider', async () => {
  io.port = null; network.mockRejectedValueOnce(new TypeError('Network unavailable'));
  await downloadFile('/uploads/ordinary.pdf', 'ordinary.pdf');
  expect(io.acquire).not.toHaveBeenCalled(); expect(io.cached).toHaveBeenCalledWith('/uploads/ordinary.pdf');
  expect(click).toHaveBeenCalledOnce();
});
it('cannot hand a native response to a private provider installed during its body read', async () => {
  io.port = null;
  network.mockResolvedValueOnce({ ok: true, blob: async () => { io.port = {}; return new Blob(['previous provider']); } });
  await expect(downloadFile('/uploads/ordinary.pdf', 'ordinary.pdf')).rejects.toBeDefined();
  expect(click).not.toHaveBeenCalled(); expect(io.cached).not.toHaveBeenCalled();
});
