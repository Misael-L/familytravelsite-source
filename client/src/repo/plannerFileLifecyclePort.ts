import type { TripFile } from '../types';
export type FileSelectionSummary = {
  operationId: string;
  action: 'trash' | 'restore' | 'purge';
  files: { name: string; status: 'committed' | 'refused'; reason: string | null }[];
};
export type PlannerFileLifecyclePort = {
  results: (trip: number | string) => Promise<FileSelectionSummary | null>;
  prepareChange: (
    trip: number | string,
    ids: number[],
    action: 'trash' | 'restore' | 'purge'
  ) => Promise<() => Promise<void>>;
  listTrash: (trip: number | string) => Promise<{ files: TripFile[] }>;
  change: (trip: number | string, ids: number[], action: 'trash' | 'restore' | 'purge') => Promise<void>;
  emptyTrash: (trip: number | string) => Promise<void>;
};
let port: PlannerFileLifecyclePort | null = null;
export const currentPlannerFileLifecyclePort = () => port;
export function installPlannerFileLifecyclePort(next: PlannerFileLifecyclePort) {
  if (port) throw Error('A retained Files lifecycle port is already installed.');
  port = next;
  return () => {
    if (port === next) port = null;
  };
}
