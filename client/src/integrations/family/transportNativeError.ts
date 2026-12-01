import { ZodError } from 'zod';
export const transportNativeError = (error: unknown) =>
  error instanceof ZodError
    ? 'Check the transport fields, dates, sources and clock offsets.'
    : error instanceof Error
      ? error.message
      : 'The transport request could not be completed. Original work is preserved.';

export const transportNativeTitle = (conversion: boolean, existing: boolean) =>
  conversion ? 'Convert transport booking' : existing ? 'Edit transport' : 'Add transport';
export const transportNativeSaveLabel = (busy: boolean, locked: boolean, conversion: boolean) =>
  busy
    ? 'Saving…'
    : locked
      ? 'Retry original transport save'
      : conversion
        ? 'Convert original booking'
        : 'Save transport';
