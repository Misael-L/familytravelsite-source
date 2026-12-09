import { filesApi } from '../../api/client'

/** A transport failure is not evidence that an upload or expense was rejected.
 * Keep known file IDs as diagnostic data; only an authoritative recovery flow
 * may decide what was saved or whether a file is eligible for explicit cleanup. */
export class ReceiptSaveUnconfirmed extends Error {
  readonly uploadedReceiptIds: readonly number[]
  constructor(readonly stage: 'upload' | 'save', ids: readonly number[], readonly cause: unknown) {
    super('The expense or receipt upload result could not be confirmed.')
    this.name = 'ReceiptSaveUnconfirmed'
    this.uploadedReceiptIds = Object.freeze([...ids])
  }
}

/** Every selected file needs a confirmed identity before the expense is sent. */
export async function uploadReceipts(
  tripId: number | string,
  files: readonly File[],
  budgetItemId: number | null,
): Promise<number[]> {
  const ids: number[] = []
  for (const file of [...files]) {
    const fd = new FormData()
    fd.append('file', file)
    if (budgetItemId != null) fd.append('budget_item_id', String(budgetItemId))
    const res = await filesApi.upload(tripId, fd)
    const id = res?.file?.id
    if (typeof id !== 'number' || !Number.isSafeInteger(id) || id === 0)
      throw new Error('The receipt upload did not return a confirmed file identity.')
    ids.push(id)
  }
  return ids
}

/** No compensation or automatic retry: a lost reply can follow a real commit.
 * Upload and expense requests are independent; this is not an atomic save.
 * Full durable Family orchestration owns authoritative original reconciliation. */
export async function saveWithReceipts<T>(
  tripId: number | string,
  files: readonly File[],
  budgetItemId: number | null,
  save: (uploadedIds: number[]) => Promise<T>,
): Promise<{ result: T; stuckIds: number[] }> {
  const selected = [...files]
  const uploaded: number[] = []
  let stage: 'upload' | 'save' = 'upload'
  try {
    for (const file of selected) {
      const [id] = await uploadReceipts(tripId, [file], budgetItemId)
      uploaded.push(id)
    }
    stage = 'save'
    const result = await save([...uploaded])
    return { result, stuckIds: [] }
  } catch (cause) {
    throw new ReceiptSaveUnconfirmed(stage, uploaded, cause)
  }
}
