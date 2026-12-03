import { dependencyIdentity } from './packingBagDependencyContract';
export { bookingUnitFailure, bookingUnitUrl } from './bookingUnitContract';
export {
  bookingUnitOriginal as bookingUnitIntent,
  checkedBookingUnitOriginalOutcome as checkedBookingUnitOutcome,
  type BookingUnitOriginal as BookingUnitIntent,
} from './bookingUnitVersions';
export const bookingUnitOriginalIdentity = (value: unknown) => dependencyIdentity(value, true);
