import { afterEach, expect, it, vi } from 'vitest'
import { getSupabaseBrowserClient } from './client'
import { installFamilyOperationContext } from './operationContext'
import { listActiveTrips, listArchivedTrips, listFamilyTrips } from './trips'
vi.mock('./client', () => ({ getSupabaseBrowserClient: vi.fn() }))
vi.mock('./tripCovers', () => ({ readTripCoverUrls: async () => new Map() }))
vi.mock('./tripTravelers', () => ({ listHubTripTravelers: async () => [] }))
vi.mock('./tripPlaces', () => ({ listHubTripPlaces: async () => [] }))
const row = (n: number, archived = false) => ({ id: String(n).padStart(6, '0'), family_id: 'f', name: 'Trip', archived_at: archived ? '2026-01-01' : null, start_at: null, end_at: null })
let dispose = () => {}
afterEach(() => dispose())
function source(total = 1001, cap = 100, alter?: (result: { data: ReturnType<typeof row>[]; count: number | null; error: unknown }, page: number) => void) {
  let calls = 0
  const client = { from: vi.fn(() => {
    let archived = false, offset = 0
    const q = {
      select: vi.fn(() => q), eq: vi.fn(() => q), is: vi.fn(() => q),
      not: vi.fn(() => { archived = true; return q }), order: vi.fn(() => q),
      range: vi.fn((start: number, end: number) => { expect(end - start).toBe(99); offset = start; return q }),
      then: (resolve: (v: unknown) => unknown) => {
        const result = { data: Array.from({ length: Math.min(cap, Math.max(0, total - offset)) }, (_, i) => row(offset + i, archived)), count: total as number | null, error: null as unknown }
        alter?.(result, calls++)
        return Promise.resolve(result).then(resolve)
      },
    }
    return q
  }) }
  vi.mocked(getSupabaseBrowserClient).mockReturnValue(client as never)
  return client
}
it.each([100, 37])('reads all 1001 Trips even when the server page cap is %s', async cap => {
  const client = source(1001, cap)
  const all = await listActiveTrips('f')
  expect(all).toHaveLength(1001)
  expect(new Set(all.map(t => t.id)).size).toBe(1001)
  expect(client.from).toHaveBeenCalledTimes(Math.ceil(1001 / cap))
  const q = client.from.mock.results[0].value
  expect(q.select).toHaveBeenCalledWith(expect.any(String), { count: 'exact' })
  expect(q.order).toHaveBeenCalledWith('id', { ascending: true })
})
it('keeps the archive partition and accepts a counted empty result', async () => {
  source(2); expect((await listArchivedTrips('f'))[0].is_archived).toBe(1)
  source(0); expect(await listActiveTrips('f')).toEqual([])
})
it.each(['count', 'missing-count', 'duplicate', 'wrong-family', 'wrong-partition', 'empty', 'oversize', 'error'])(
  'refuses %s without publishing a truncated list', async kind => {
    source(101, 100, (r, page) => {
      if (kind === 'oversize') r.count = 10001
      if (kind === 'missing-count') r.count = null
      if (!page) return
      if (kind === 'count') r.count = 102
      if (kind === 'duplicate') r.data[0] = row(0)
      if (kind === 'wrong-family') r.data[0].family_id = 'foreign'
      if (kind === 'wrong-partition') r.data[0].archived_at = '2026-01-01'
      if (kind === 'empty') r.data = []
      if (kind === 'error') r.error = Error('Page failed')
    })
    await expect(listActiveTrips('f')).rejects.toThrow()
  }
)
it('discards a page after its original private actor ends', async () => {
  let current = true
  dispose = installFamilyOperationContext(() => ({ assertCurrent() { if (!current) throw Error('Original actor ended') } }))
  source(101, 100, (_r, page) => { if (page === 1) current = false })
  await expect(listActiveTrips('f')).rejects.toThrow('Original actor ended')
})
it('refuses a Trip appearing in both concurrently changing partitions', async () => {
  source(1)
  await expect(listFamilyTrips('f')).rejects.toThrow('complete Family Trip list changed')
})
