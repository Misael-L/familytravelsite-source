import { Blob, File } from 'node:buffer'
import { webcrypto } from 'node:crypto'
import { createClient } from '@supabase/supabase-js'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { getSupabaseBrowserClient } from './client'
import { installFamilyOperationContext } from './operationContext'
import { PrivateUploadFinalizationError } from './privateUploads'
import { uploadTripFile } from './tripFiles'
import {
  checkTripFileUploadAttempt,
  prepareTripFileUpload,
  resumeTripFileUpload,
  type TripFileUploadAttempt
} from './tripFileUploadAttempt'

vi.mock('./client', () => ({ getSupabaseBrowserClient: vi.fn() }))
const { normalize } = vi.hoisted(() => ({ normalize: vi.fn() }))
vi.mock('../../utils/convertHeic', () => ({ normalizeImageFile: normalize }))

const owner = {
  source: 'https://family-site.invalid',
  userId: '11111111-1111-4111-8111-111111111111',
  familyId: '22222222-2222-4222-8222-222222222222',
  personId: '33333333-3333-4333-8333-333333333333',
  tripId: '44444444-4444-4444-8444-444444444444'
}
const fileId = '55555555-5555-4555-8555-555555555555'
const localFile = (body = '%PDF-private-fixture', name = 'ticket.pdf', type = 'application/pdf') =>
  new File([body], name, { type }) as unknown as globalThis.File
const reply = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' }
  })
const missing = () => reply({ error: 'object_missing' }, 404)
const registered = () => reply({ ok: true, result: { ok: true, id: fileId } })

describe('retained Trip file upload attempts with the real SDK and closed transport', () => {
  let requests: { path: string; init: RequestInit }[]
  let fetchClosed: typeof fetch
  let responses: (() => Promise<Response> | Response)[]

  beforeEach(() => {
    vi.stubGlobal('Blob', Blob)
    vi.stubGlobal('File', File)
    vi.stubGlobal('crypto', webcrypto)
    normalize.mockReset().mockImplementation(async (file) => file)
    requests = []
    responses = []
    fetchClosed = vi.fn(async (input: string | URL | Request, init: RequestInit = {}) => {
      const url = new URL(String(input))
      if (url.hostname !== 'trip-files.invalid') throw new Error('Unexpected external request')
      requests.push({ path: url.pathname, init })
      const next = responses.shift()
      if (!next) throw new Error('Unexpected request')
      return next()
    })
    vi.mocked(getSupabaseBrowserClient).mockReturnValue(
      createClient('https://trip-files.invalid', 'public-local-fixture', {
        auth: {
          persistSession: false,
          autoRefreshToken: false,
          detectSessionInUrl: false
        },
        global: { fetch: fetchClosed }
      })
    )
  })

  const prepare = () => prepareTripFileUpload(owner, localFile())
  const uploads = () => requests.filter((r) => r.path.startsWith('/storage/v1/object/'))

  it('reproduces the legacy wrapper generating two paths after lost registration replies', async () => {
    for (let i = 0; i < 2; i++) {
      responses.push(
        () => reply({ Key: 'local-fixture' }),
        () => {
          throw new TypeError('reply lost')
        }
      )
      await expect(
        uploadTripFile({
          familyId: owner.familyId,
          tripId: owner.tripId,
          uploadedBy: owner.personId,
          file: localFile()
        })
      ).rejects.toThrow()
    }
    expect(uploads()).toHaveLength(2)
    expect(uploads()[0].path).not.toBe(uploads()[1].path)
  })

  it('prepares immutable normalized bytes and a stable owner/path without a request', async () => {
    const original = await prepare()
    expect(original.owner).toEqual(owner)
    expect(Object.isFrozen(original)).toBe(true)
    expect(Object.isFrozen(original.owner)).toBe(true)
    expect(original.storagePath).toBe(`${owner.familyId}/${owner.tripId}/${original.id}_ticket.pdf`)
    expect(original.sha256).toHaveLength(64)
    expect(await original.blob.text()).toBe('%PDF-private-fixture')
    expect(requests).toHaveLength(0)
  })

  it('asks the finalizer first, then uploads only an explicitly missing original, without upsert', async () => {
    const original = await prepare()
    responses.push(missing, () => reply({ Key: original.storagePath }), registered)
    await expect(resumeTripFileUpload(owner, original)).resolves.toEqual({
      fileId,
      storagePath: original.storagePath
    })
    expect(requests.map((r) => r.path)).toEqual([
      '/functions/v1/finalize-private-upload',
      `/storage/v1/object/trip-files/${original.storagePath}`,
      '/functions/v1/finalize-private-upload'
    ])
    expect(new Headers(uploads()[0].init.headers).get('x-upsert')).toBe('false')
    expect(requests.every((r) => r.init.method === 'POST')).toBe(true)
    const body = JSON.parse(String(requests[2].init.body))
    expect(body).toMatchObject({
      kind: 'trip_file',
      path: original.storagePath,
      trip_id: owner.tripId,
      original_name: 'ticket.pdf'
    })
  })

  it('recovers a lost registration reply using the same reloaded original and no second upload', async () => {
    const original = await prepare()
    responses.push(
      missing,
      () => reply({ Key: original.storagePath }),
      () => {
        throw new TypeError('reply lost')
      }
    )
    await expect(resumeTripFileUpload(owner, original)).rejects.toThrow()
    // Simulate structured cloning by a durable host, including Blob restoration.
    const reloaded = {
      ...JSON.parse(JSON.stringify(original)),
      blob: new Blob([await original.blob.arrayBuffer()], {
        type: original.mimeType
      })
    }
    responses.push(registered)
    await expect(resumeTripFileUpload(owner, reloaded)).resolves.toMatchObject({
      fileId
    })
    expect(uploads()).toHaveLength(1)
    expect(normalize).toHaveBeenCalledTimes(1)
    expect(original.sha256).toBe(reloaded.sha256)
  })

  it('recovers a lost Storage reply by finalizing before any resend', async () => {
    const original = await prepare()
    responses.push(missing, () => {
      throw new TypeError('upload reply lost')
    })
    await expect(resumeTripFileUpload(owner, original)).rejects.toThrow()
    responses.push(registered)
    await expect(resumeTripFileUpload(owner, original)).resolves.toMatchObject({
      fileId
    })
    expect(uploads()).toHaveLength(1)
  })

  it('preserves a same-path conflict and lets explicit retry reconcile it', async () => {
    const original = await prepare()
    responses.push(missing, () =>
      reply({ statusCode: '409', error: 'Duplicate', message: 'Already exists' }, 409)
    )
    await expect(resumeTripFileUpload(owner, original)).rejects.toBeDefined()
    responses.push(registered)
    await expect(resumeTripFileUpload(owner, original)).resolves.toMatchObject({
      fileId
    })
    expect(uploads()).toHaveLength(1)
    expect(uploads()[0].path.endsWith(original.storagePath)).toBe(true)
  })

  it.each([
    [403, 'private_session_required'],
    [403, 'owner_mismatch'],
    [400, 'register_failed'],
    [400, 'object_missing'],
    [500, 'object_missing'],
    [404, 'object_stat_failed'],
    [400, 'size_or_mime_rejected'],
    [404, 'not_found']
  ])('never sends or deletes bytes after finalizer %i/%s', async (status, error) => {
    const original = await prepare()
    responses.push(() => reply({ error }, status))
    await expect(resumeTripFileUpload(owner, original)).rejects.toMatchObject({
      code: error,
      status
    })
    expect(uploads()).toHaveLength(0)
    expect(requests).toHaveLength(1)
  })

  it('does not confuse an unconfirmed success-body error with an explicit missing-object response', async () => {
    const original = await prepare()
    responses.push(() => reply({ error: 'object_missing' }))
    await expect(resumeTripFileUpload(owner, original)).rejects.toBeInstanceOf(
      PrivateUploadFinalizationError
    )
    expect(uploads()).toHaveLength(0)
  })

  it.each([{}, { ok: true, id: 'not-a-file-id' }, { id: fileId }, { ok: false, id: fileId }])(
    'keeps malformed registration replies unconfirmed: %j',
    async (result) => {
      const original = await prepare()
      responses.push(() => reply({ ok: true, result }))
      await expect(resumeTripFileUpload(owner, original)).rejects.toThrow(
        'registration_unconfirmed'
      )
      expect(uploads()).toHaveLength(0)
    }
  )

  it.each(['userId', 'familyId', 'personId', 'tripId'] as const)(
    'refuses a different %s before requests',
    async (key) => {
      const original = await prepare()
      await expect(resumeTripFileUpload({ ...owner, [key]: fileId }, original)).rejects.toThrow(
        'owner_changed'
      )
      expect(requests).toHaveLength(0)
    }
  )

  it('refuses a different source even when every identity UUID matches', async () => {
    const original = await prepare()
    await expect(
      resumeTripFileUpload({ ...owner, source: 'https://other-family-site.invalid' }, original)
    ).rejects.toThrow('owner_changed')
    expect(requests).toHaveLength(0)
  })

  it.each([
    'https://user:password@family-site.invalid',
    'http://public-site.invalid',
    'https://family-site.invalid?token=x',
    'https://family-site.invalid#fragment',
    'invalid-url'
  ])('rejects an invalid source binding before a request: %s', async (source) => {
    await expect(prepareTripFileUpload({ ...owner, source }, localFile())).rejects.toThrow(
      'original_invalid'
    )
    expect(requests).toHaveLength(0)
  })

  it.each([
    { format: 'family.trip-file-upload.v2' },
    { storagePath: '../ticket.pdf' },
    { id: fileId },
    { sizeBytes: 0 },
    { sizeBytes: 50 * 1024 * 1024 + 1 },
    { mimeType: 'text/plain' },
    { originalName: 'other.pdf' },
    { extra: true },
    { sha256: '0'.repeat(64) },
    { blob: 'not-a-blob' }
  ])('refuses changed or unsupported retained data before requests: %j', async (patch) => {
    const original = await prepare()
    await expect(
      resumeTripFileUpload(owner, {
        ...original,
        ...patch
      } as TripFileUploadAttempt)
    ).rejects.toThrow('original_invalid')
    expect(requests).toHaveLength(0)
  })

  it('checks same-sized byte corruption before a request', async () => {
    const original = await prepare()
    const blob = new Blob(['x'.repeat(original.sizeBytes)], {
      type: original.mimeType
    })
    await expect(
      resumeTripFileUpload(owner, {
        ...original,
        blob
      } as TripFileUploadAttempt)
    ).rejects.toThrow('original_invalid')
    expect(requests).toHaveLength(0)
  })

  it('normalizes HEIC once and resumes only its retained JPEG bytes', async () => {
    normalize.mockResolvedValueOnce(localFile('jpeg-fixture', 'photo.jpg', 'image/jpeg'))
    const original = await prepareTripFileUpload(
      owner,
      localFile('heic-fixture', 'photo.heic', 'image/heic')
    )
    expect(original.originalName).toBe('photo.jpg')
    expect(original.mimeType).toBe('image/jpeg')
    expect(await original.blob.text()).toBe('jpeg-fixture')
    responses.push(registered, registered)
    await resumeTripFileUpload(owner, original)
    await resumeTripFileUpload(owner, original)
    expect(normalize).toHaveBeenCalledTimes(1)
    expect(uploads()).toHaveLength(0)
  })

  it.each([
    ['', 'ticket.pdf', 'application/pdf'],
    ['x', ' '.repeat(2), 'application/pdf'],
    ['x', 'a'.repeat(181), 'application/pdf'],
    ['x', 'secret.bin', 'application/octet-stream']
  ])('rejects invalid source input before any request', async (body, name, type) => {
    await expect(prepareTripFileUpload(owner, localFile(body, name, type))).rejects.toThrow()
    expect(requests).toHaveLength(0)
  })

  it('does not follow a mutable caller object after asynchronous byte validation starts', async () => {
    const original = await prepare(),
      mutable = { ...original }
    const validating = checkTripFileUploadAttempt(owner, mutable)
    mutable.storagePath = 'changed'
    expect((await validating).storagePath).toBe(original.storagePath)
    expect(requests).toHaveLength(0)
  })

  it('stops if the captured host context retires during the missing-object response', async () => {
    const original = await prepare()
    let active = true
    const dispose = installFamilyOperationContext(() => ({
      assertCurrent() {
        if (!active) throw new Error('retired-context')
      }
    }))
    try {
      responses.push(() => {
        active = false
        return missing()
      })
      await expect(resumeTripFileUpload(owner, original)).rejects.toThrow('retired-context')
      expect(uploads()).toHaveLength(0)
    } finally {
      dispose()
    }
  })

  it.each(['upload', 'registration'] as const)(
    'does not continue or publish after context retirement during %s',
    async (stage) => {
      const original = await prepare()
      let active = true
      const dispose = installFamilyOperationContext(() => ({
        assertCurrent() {
          if (!active) throw new Error('retired-context')
        }
      }))
      try {
        if (stage === 'upload') responses.push(missing)
        responses.push(() => {
          active = false
          return stage === 'upload' ? reply({ Key: original.storagePath }) : registered()
        })
        await expect(resumeTripFileUpload(owner, original)).rejects.toThrow('retired-context')
        expect(requests).toHaveLength(stage === 'upload' ? 2 : 1)
      } finally {
        dispose()
      }
    }
  )

  it('takes an owner snapshot before image conversion awaits', async () => {
    const mutable = { ...owner }
    normalize.mockImplementationOnce(async (file) => {
      mutable.tripId = fileId
      return file
    })
    const original = await prepareTripFileUpload(mutable, localFile())
    expect(original.owner).toEqual(owner)
    expect(original.storagePath.startsWith(`${owner.familyId}/${owner.tripId}/`)).toBe(true)
    expect(requests).toHaveLength(0)
  })

  it('awaits the compound fence around every individual request', async () => {
    const original = await prepare(), order: number[] = []
    responses.push(missing, () => reply({ Key: original.storagePath }), registered)
    await resumeTripFileUpload(owner, original, async () => { order.push(requests.length) })
    expect(order).toEqual([0, 1, 1, 2, 2, 3])
    expect(new Headers(uploads()[0].init.headers).get('x-upsert')).toBe('false')
  })

  it.each([1, 2, 3, 4, 5, 6])('stops compound registration when request fence %s fails', async (failAt) => {
    const original = await prepare()
    responses.push(missing, () => reply({ Key: original.storagePath }), registered)
    let calls = 0
    await expect(resumeTripFileUpload(owner, original, async () => {
      if (++calls === failAt) throw Error('changed-compound-owner')
    })).rejects.toThrow('trip_file_upload_request_fence_changed')
    expect(requests).toHaveLength(Math.floor(failAt / 2))
    expect(requests.every((r) => r.init.method === 'POST')).toBe(true)
  })

  it('rejects an invalid request fence before any remote request', async () => {
    const original = await prepare()
    await expect(resumeTripFileUpload(owner, original, true as never)).rejects.toThrow('original_invalid')
    expect(requests).toHaveLength(0)
  })

  it.each([1, 2])('a host-fence object_missing error at fence %s cannot authorize an upload', async (failAt) => {
    const original = await prepare()
    responses.push(missing)
    let calls = 0
    await expect(resumeTripFileUpload(owner, original, async () => {
      if (++calls === failAt) throw new PrivateUploadFinalizationError('object_missing', 404)
    })).rejects.toThrow('trip_file_upload_request_fence_changed')
    expect(uploads()).toHaveLength(0)
    expect(requests).toHaveLength(failAt - 1)
  })
})
