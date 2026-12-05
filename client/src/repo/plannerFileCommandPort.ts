import type { FileLink, FileLinkRequest, FileUpdateRequest } from '@trek/shared';
import type { TripFile } from '../types';
export type ObservedFileLinkRequest = FileLinkRequest & { day_id?: number };
export type ObservedFileLink = FileLink & { day_id?: number | null };
export type PlannerFileCommandPort = {
  update: (trip: number | string, id: number, data: FileUpdateRequest) => Promise<{ file: TripFile }>;
  star: (trip: number | string, id: number) => Promise<{ file: TripFile }>;
  addLink: (trip: number | string, id: number, link: ObservedFileLinkRequest) => Promise<void>;
  removeLinkTo: (trip: number | string, id: number, matches: (link: ObservedFileLink) => boolean) => Promise<void>;
};
let port: PlannerFileCommandPort | null = null;
export const currentPlannerFileCommandPort = () => port;
export function installPlannerFileCommandPort(next: PlannerFileCommandPort) {
  if (port) throw Error('A retained file command port is already installed.');
  port = next;
  return () => {
    if (port === next) port = null;
  };
}
