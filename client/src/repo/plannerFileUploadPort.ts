import type { TripFile } from '../types';

export type FileUploadRecoveryItem = { id: string; name: string; bytes: number; state: 'retained' | 'registered' };
export type PlannerFileUploadPort = {
  subscribe: (listener: () => void) => () => void;
  upload: (trip: number | string, body: FormData) => Promise<{ file: TripFile }>;
  list: (trip: number | string) => Promise<FileUploadRecoveryItem[]>;
  retry: (trip: number | string, id: string) => Promise<{ file: TripFile }>;
};
let port: PlannerFileUploadPort | null = null;
export function currentPlannerFileUploadPort() {
  return port;
}
export function installPlannerFileUploadPort(next: PlannerFileUploadPort) {
  if (port) throw new Error('A retained file upload port is already installed.');
  port = next;
  return () => {
    if (port === next) port = null;
  };
}
