import type { StayDayTimes } from '../../components/Planner/stayDayTimes';
import type { Accommodation } from '../../types';
import type { CompleteAccommodation } from './completePlannerProjection';
export function completeLodgingRow(value: Accommodation) {
  return 'family_lodging' in value ? (value as CompleteAccommodation).family_lodging : null;
}
export function legacyLodgingTimes(value: Accommodation, times: StayDayTimes): StayDayTimes {
  return completeLodgingRow(value) ? { checkIn: false, checkOut: false } : times;
}
