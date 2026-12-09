import { getSupabaseBrowserClient } from './client'
import { captureFamilyOperation } from './operationContext'
import { finalizePrivateUpload, PrivateUploadFinalizationError } from './privateUploads'
import { resolvedTripFileMime, TRIP_FILE_MAX_BYTES, TRIP_FILES_BUCKET } from './tripFiles'
import { normalizeImageFile } from '../../utils/convertHeic'

export type TripFileUploadOwner = Readonly<{
  source: string
  userId: string
  familyId: string
  personId: string
  tripId: string
}>

/** Structured-cloneable original. The host must durably retain it before resume. */
export type TripFileUploadAttempt = Readonly<{
  format: 'family.trip-file-upload.v1'
  id: string
  owner: TripFileUploadOwner
  storagePath: string
  originalName: string
  mimeType: string
  sizeBytes: number
  sha256: string
  blob: Blob
}>

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/
const identityKeys = ['userId', 'familyId', 'personId', 'tripId'] as const
const ownerKeys = ['source', ...identityKeys] as const
const attemptKeys = [
  'format',
  'id',
  'owner',
  'storagePath',
  'originalName',
  'mimeType',
  'sizeBytes',
  'sha256',
  'blob'
]
const fail = () => {
  throw new Error('trip_file_upload_original_invalid')
}
export class TripFileUploadRequestFenceError extends Error {
  constructor(readonly cause: unknown) {
    super('trip_file_upload_request_fence_changed')
  }
}
const sameKeys = (value: object, keys: readonly string[]) =>
  Object.keys(value).length === keys.length &&
  keys.every((key) => Object.prototype.hasOwnProperty.call(value, key))

function checkedOwner(value: TripFileUploadOwner): TripFileUploadOwner {
  if (
    !value ||
    !sameKeys(value, ownerKeys) ||
    identityKeys.some((key) => typeof value[key] !== 'string' || !uuid.test(value[key])) ||
    typeof value.source !== 'string'
  )
    fail()
  let url: URL
  try {
    url = new URL(value.source)
  } catch {
    return fail()
  }
  if (
    (url.protocol !== 'https:' &&
      !(url.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(url.hostname))) ||
    url.username ||
    url.password ||
    url.search ||
    url.hash ||
    url.href.replace(/\/+$/, '') !== value.source
  )
    fail()
  return Object.freeze(
    Object.fromEntries(ownerKeys.map((key) => [key, value[key]]))
  ) as TripFileUploadOwner
}

function storageName(name: string): string {
  const base = name.split(/[/\\]/).pop() || 'file'
  return base.replace(/[^a-zA-Z0-9._-]+/g, '_').slice(0, 80) || 'file'
}

async function digest(blob: Blob): Promise<string> {
  const bytes = await blob.arrayBuffer()
  return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)), (b) =>
    b.toString(16).padStart(2, '0')
  ).join('')
}

/** Normalize once. Recovery reuses these exact bytes, including converted HEIC images. */
export async function prepareTripFileUpload(
  owner: TripFileUploadOwner,
  source: File
): Promise<TripFileUploadAttempt> {
  const operation = captureFamilyOperation(),
    captured = checkedOwner(owner)
  const file = await operation.perform(() => normalizeImageFile(source))
  if (!file.size || file.size > TRIP_FILE_MAX_BYTES) throw new Error('invalid_trip_file_size')
  if (!file.name.trim() || file.name.length > 180) throw new Error('invalid_trip_file_name')
  const mimeType = resolvedTripFileMime(file),
    id = crypto.randomUUID()
  const blob = file.slice(0, file.size, mimeType)
  const sha256 = await operation.perform(() => digest(blob))
  return Object.freeze({
    format: 'family.trip-file-upload.v1',
    id,
    owner: captured,
    storagePath: `${captured.familyId}/${captured.tripId}/${id}_${storageName(file.name)}`,
    originalName: file.name,
    mimeType,
    sizeBytes: blob.size,
    sha256,
    blob
  })
}

/** Validate a reloaded original before any request; caller data remains untouched. */
export async function checkTripFileUploadAttempt(
  owner: TripFileUploadOwner,
  value: TripFileUploadAttempt
): Promise<TripFileUploadAttempt> {
  const operation = captureFamilyOperation(),
    current = checkedOwner(owner)
  if (!value || !sameKeys(value, attemptKeys)) fail()
  // Snapshot primitives and the immutable Blob before the first await.
  const original = Object.freeze({
    ...value,
    owner: checkedOwner(value.owner)
  })
  if (ownerKeys.some((key) => original.owner[key] !== current[key]))
    throw new Error('trip_file_upload_owner_changed')
  if (
    original.format !== 'family.trip-file-upload.v1' ||
    !uuid.test(original.id) ||
    typeof original.originalName !== 'string' ||
    !original.originalName.trim() ||
    original.originalName.length > 180 ||
    typeof original.mimeType !== 'string' ||
    original.storagePath !==
      `${current.familyId}/${current.tripId}/${original.id}_${storageName(original.originalName)}` ||
    !Number.isSafeInteger(original.sizeBytes) ||
    original.sizeBytes < 1 ||
    original.sizeBytes > TRIP_FILE_MAX_BYTES ||
    !(original.blob instanceof Blob) ||
    original.blob.size !== original.sizeBytes ||
    original.blob.type !== original.mimeType ||
    !/^[a-f0-9]{64}$/.test(original.sha256)
  )
    fail()
  if (
    resolvedTripFileMime({
      name: original.originalName,
      type: original.mimeType
    }) !== original.mimeType
  )
    fail()
  if ((await operation.perform(() => digest(original.blob))) !== original.sha256) fail()
  return original
}

/**
 * Recover registration first. Only a finalizer's explicit object_missing/404
 * permits sending the retained bytes. Every retry uses the same write-once path.
 * No compensation delete, overwrite, automatic retry or local receipt is made.
 */
export async function resumeTripFileUpload(
  owner: TripFileUploadOwner,
  value: TripFileUploadAttempt,
  requestFence?: () => Promise<void>
): Promise<{ fileId: string; storagePath: string }> {
  const operation = captureFamilyOperation()
  if (requestFence !== undefined && typeof requestFence !== 'function') fail()
  const fence = async () => {
    if (!requestFence) return
    try {
      await operation.perform(requestFence)
    } catch (error) {
      // A failed host check is never the finalizer's object_missing response.
      throw new TripFileUploadRequestFenceError(error)
    }
  }
  // A compound host can recheck its exact source/sign-in and retained selection
  // around each individual network request, including unsuccessful replies.
  const request = async <T>(send: () => PromiseLike<T> | T): Promise<T> => {
    if (requestFence) await fence()
    try {
      return await operation.perform(send)
    } finally {
      if (requestFence) await fence()
    }
  }
  const original = await operation.perform(() => checkTripFileUploadAttempt(owner, value))
  const finalize = () =>
    request(() =>
      finalizePrivateUpload({
        kind: 'trip_file',
        path: original.storagePath,
        tripId: original.owner.tripId,
        originalName: original.originalName
      })
    )
  let result: Record<string, unknown>
  try {
    result = await finalize()
  } catch (error) {
    if (
      !(error instanceof PrivateUploadFinalizationError) ||
      error.code !== 'object_missing' ||
      error.status !== 404
    )
      throw error
    const { error: uploadError } = await request(() =>
      getSupabaseBrowserClient().storage.from(TRIP_FILES_BUCKET).upload(original.storagePath, original.blob, {
        contentType: original.mimeType,
        upsert: false
      })
    )
    // A conflict, timeout or lost response may describe a completed upload. Keep
    // the original; explicit retry will ask the finalizer again before sending.
    if (uploadError) throw uploadError
    result = await finalize()
  }
  if (result.ok !== true || typeof result.id !== 'string' || !uuid.test(result.id))
    throw new Error('trip_file_upload_registration_unconfirmed')
  return { fileId: result.id, storagePath: original.storagePath }
}
