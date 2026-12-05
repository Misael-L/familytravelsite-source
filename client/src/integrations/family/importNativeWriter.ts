import type { QueuedMutation } from '../../db/offlineDb';
import type { captureWriteSession } from '../../sync/writeSession';

export type NativeImportRetention = (
  owner: ReturnType<typeof captureWriteSession>,
  original: unknown,
  nativeTrip: number
) => Promise<QueuedMutation>;
/** The admission returned by preflight belongs to one frozen original, never a later UI revision. */
export type NativeImportWriter = {
  prepare: (nativeContext: unknown, desired: unknown) => Promise<NativeImportRetention>;
};
