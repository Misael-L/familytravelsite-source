import { beforeEach, describe, expect, it, vi } from 'vitest'
import { getSupabaseBrowserClient } from './client'
import { duplicateTrip } from './tripProposals'

vi.mock('./client', () => ({ getSupabaseBrowserClient: vi.fn() }))

beforeEach(() => { vi.clearAllMocks() })

describe('retired proposal-only duplicate compatibility', () => {
  it('requires review through Copy Trip without opening a client or minting a replacement operation', async () => {
    await expect(duplicateTrip('10000000-0000-4000-8000-000000000001')).rejects.toMatchObject({
      name: 'TripCopyOriginalRequiredError',
      message: 'Open Copy Trip and review the plan before saving a copy.',
    })
    expect(getSupabaseBrowserClient).not.toHaveBeenCalled()
  })
})
