import { captureFamilyOperation } from './operationContext'
import { getSupabaseBrowserClient } from './client'

export type PrivateUploadKind = 'trip_file' | 'person_avatar' | 'list_cover' | 'journey_image'

/** Preserve the transport status without retaining response bodies or credentials. */
export class PrivateUploadFinalizationError extends Error {
  constructor(
    readonly code: string,
    readonly status: number | null
  ) {
    super(code)
    this.name = 'PrivateUploadFinalizationError'
  }
}

function functionsErrorStatus(error: unknown): number | null {
  const context = error && typeof error === 'object' && 'context' in error ? error.context : null
  const status =
    context && typeof context === 'object' && 'status' in context ? context.status : null
  return typeof status === 'number' && Number.isInteger(status) && status >= 400 && status <= 599
    ? status
    : null
}

/** Prefer the Edge Function's stable `error` code; never dump response bodies. */
export async function readFunctionsErrorMessage(
  error: unknown,
  data?: { error?: string } | null
): Promise<string> {
  const operationContext = captureFamilyOperation()
  if (typeof data?.error === 'string' && data.error.trim()) return data.error.trim()
  const ctx =
    error && typeof error === 'object' && 'context' in error
      ? (error as { context?: { json?: () => Promise<unknown> } }).context
      : undefined
  if (ctx && typeof ctx.json === 'function') {
    try {
      const body = await operationContext.perform(ctx.json.bind(ctx))
      if (
        body &&
        typeof body === 'object' &&
        typeof (body as { error?: unknown }).error === 'string'
      ) {
        const code = (body as { error: string }).error.trim()
        if (code) return code
      }
    } catch {
      operationContext.assertCurrent() /* ignore non-JSON bodies */
    }
  }
  if (error instanceof Error && error.message.trim()) return error.message.trim()
  return 'finalize_failed'
}

export async function finalizePrivateUpload(body: {
  kind: PrivateUploadKind
  path: string
  tripId?: string
  personId?: string
  listId?: string
  journeyId?: string
  entryId?: string
  expectedRevision?: number
  originalName?: string
  filename?: string
}): Promise<Record<string, unknown>> {
  const operationContext = captureFamilyOperation()
  const { data, error } = await operationContext.perform(async () =>
    getSupabaseBrowserClient().functions.invoke<{
      ok?: boolean
      error?: string
      result?: Record<string, unknown>
    }>('finalize-private-upload', {
      body: {
        kind: body.kind,
        path: body.path,
        trip_id: body.tripId,
        person_id: body.personId,
        list_id: body.listId,
        journey_id: body.journeyId,
        entry_id: body.entryId,
        expected_revision: body.expectedRevision,
        original_name: body.originalName,
        filename: body.filename
      }
    })
  )
  if (error || data?.error) {
    throw new PrivateUploadFinalizationError(
      await operationContext.perform(async () => readFunctionsErrorMessage(error, data)),
      functionsErrorStatus(error)
    )
  }
  return (data?.result ?? data ?? {}) as Record<string, unknown>
}
