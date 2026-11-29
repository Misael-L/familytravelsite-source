import type { TourListItem } from '@trek/shared';
import { apiClient } from '../api/client';
import { requireOnline } from './onlineOnly';

type StationCommand = {
  expectedRevision: number;
  operationId: string;
  action?: 'add' | 'move' | 'remove';
  stationKey?: string;
  pointIndex?: number;
  name?: string;
  stayMinutes?: number;
};
type TrackCommand = {
  expectedRevision: number;
  pointIndex: number;
  action?: 'move' | 'insert' | 'remove';
  point?: number[];
  operationId?: string;
};

/** Exact Family editor commands, with no stock tour cache or offline replay. */
export const familyTourEditorRepo = {
  async saveStation(tripId: number | string, placeId: number, command: StationCommand, signal?: AbortSignal) {
    requireOnline();
    return (
      await apiClient.put<{ tour: TourListItem }>(`/trips/${tripId}/family/tours/${placeId}/station`, command, {
        signal,
      })
    ).data;
  },
  async saveTrackPoint(tripId: number | string, placeId: number, command: TrackCommand, signal?: AbortSignal) {
    requireOnline();
    return (
      await apiClient.put<{ tour: TourListItem }>(`/trips/${tripId}/family/tours/${placeId}/track-point`, command, {
        signal,
      })
    ).data;
  },
};
