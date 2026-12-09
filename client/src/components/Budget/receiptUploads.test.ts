import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ReceiptSaveUnconfirmed, uploadReceipts, saveWithReceipts } from './receiptUploads'

const files = vi.hoisted(() => ({ upload: vi.fn(), delete: vi.fn(), permanentDelete: vi.fn() }))
vi.mock('../../api/client', () => ({ filesApi: files }))
const file = (name: string) => new File(['receipt'], name, { type: 'image/jpeg' })
beforeEach(() => {
  files.upload.mockReset().mockResolvedValue({ file: { id: 7 } })
  files.delete.mockReset()
  files.permanentDelete.mockReset()
})
const kept = () => {
  expect(files.delete).not.toHaveBeenCalled()
  expect(files.permanentDelete).not.toHaveBeenCalled()
}

describe('confirmed upload identities', () => {
  it('names an existing expense, but not a new one, in the upload form', async () => {
    await uploadReceipts(3, [file('bill.jpg')], 42)
    expect(files.upload.mock.calls[0][1].get('budget_item_id')).toBe('42')
    await uploadReceipts(3, [file('new.jpg')], null)
    expect(files.upload.mock.calls[1][1].get('budget_item_id')).toBeNull()
  })
  it('keeps the returned file order', async () => {
    files.upload.mockResolvedValueOnce({ file: { id: 11 } }).mockResolvedValueOnce({ file: { id: 13 } })
    expect(await uploadReceipts(3, [file('a'), file('b')], null)).toEqual([11, 13])
  })
  it.each([undefined, null, 0, '12', 1.5, Number.MAX_SAFE_INTEGER + 1])('refuses an unconfirmed identity: %s', async id => {
    files.upload.mockResolvedValue({ file: { id } })
    await expect(uploadReceipts(3, [file('a')], null)).rejects.toThrow('confirmed file identity')
    kept()
  })
})

describe('independent upload and expense outcomes', () => {
  it('sends every confirmed file ID to the expense exactly once', async () => {
    files.upload.mockResolvedValueOnce({ file: { id: 5 } }).mockResolvedValueOnce({ file: { id: 6 } })
    const save = vi.fn().mockResolvedValue('saved')
    expect(await saveWithReceipts(3, [file('a'), file('b')], null, save)).toEqual({ result: 'saved', stuckIds: [] })
    expect(save).toHaveBeenCalledExactlyOnceWith([5, 6])
    kept()
  })
  it('preserves receipts when the expense commits before its response is lost', async () => {
    const saved: number[][] = []
    const save = vi.fn(async (ids: number[]) => { saved.push([...ids]); throw new Error('response lost') })
    const error = await saveWithReceipts(3, [file('a')], null, save).catch(e => e)
    expect(error).toBeInstanceOf(ReceiptSaveUnconfirmed)
    expect(error.stage).toBe('save')
    expect(error.uploadedReceiptIds).toEqual([7])
    expect(saved).toEqual([[7]])
    expect(save).toHaveBeenCalledTimes(1)
    kept()
  })
  it('preserves earlier uploads and never sends the expense after an unknown upload', async () => {
    const remoteFiles = [5]
    files.upload.mockResolvedValueOnce({ file: { id: 5 } }).mockImplementationOnce(async () => {
      remoteFiles.push(6)
      throw new Error('second registration response lost')
    })
    const save = vi.fn()
    const error = await saveWithReceipts(3, [file('a'), file('b')], 42, save).catch(e => e)
    expect(error.stage).toBe('upload')
    expect(error.uploadedReceiptIds).toEqual([5])
    expect(remoteFiles).toEqual([5, 6])
    expect(save).not.toHaveBeenCalled()
    kept()
  })
  it('does not silently save a partial receipt set when an upload response lacks its ID', async () => {
    files.upload.mockResolvedValueOnce({ file: { id: 5 } }).mockResolvedValueOnce({})
    const save = vi.fn()
    const error = await saveWithReceipts(3, [file('a'), file('b')], null, save).catch(e => e)
    expect(error.stage).toBe('upload')
    expect(error.uploadedReceiptIds).toEqual([5])
    expect(save).not.toHaveBeenCalled()
    kept()
  })
  it.each([Object.freeze(new Error('frozen')), 'offline', null])('preserves the original cause without mutating it: %s', async cause => {
    const save = vi.fn().mockRejectedValue(cause)
    const error = await saveWithReceipts(3, [file('a')], null, save).catch(e => e)
    expect(error.cause).toBe(cause)
    expect(error.uploadedReceiptIds).toEqual([7])
    expect(Object.isFrozen(error.uploadedReceiptIds)).toBe(true)
    kept()
  })
  it('keeps confirmed IDs even if the save callback mutates its argument before failing', async () => {
    const error = await saveWithReceipts(3, [file('a')], null, async ids => {
      ids.length = 0
      throw new Error('lost')
    }).catch(e => e)
    expect(error.uploadedReceiptIds).toEqual([7])
    kept()
  })
  it('captures the selected files before an upload can change the caller array', async () => {
    const selected = [file('a'), file('b')]
    files.upload.mockImplementationOnce(async () => { selected.pop(); return { file: { id: 5 } } })
      .mockResolvedValueOnce({ file: { id: 6 } })
    const save = vi.fn().mockResolvedValue('saved')
    await saveWithReceipts(3, selected, null, save)
    expect(save).toHaveBeenCalledExactlyOnceWith([5, 6])
    kept()
  })
  it('also distinguishes an unconfirmed expense without new receipt files', async () => {
    const error = await saveWithReceipts(3, [], 42, vi.fn().mockRejectedValue(new Error('lost'))).catch(e => e)
    expect(error.stage).toBe('save')
    expect(error.uploadedReceiptIds).toEqual([])
    expect(files.upload).not.toHaveBeenCalled()
    kept()
  })
})
