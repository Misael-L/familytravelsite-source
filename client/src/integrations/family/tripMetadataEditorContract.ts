import {
  prepareTripCoverCommandV2,
  type TripCoverContextV2,
  type TripCoverDesiredV2,
} from './tripCoverCommandContract';
import {
  prepareTripMetadataCommand,
  type TripHeaderFields,
  type TripMetadataContext,
  type TripMetadataDesired,
} from './tripMetadataCommandContract';
import { tripMetadataFailure } from './tripMetadataOriginal';
export type TripMetadataEditorDesired =
  { kind: 'header'; fields: TripHeaderFields } | { kind: 'cover'; desired: TripCoverDesiredV2 };
export type TripMetadataEditorContext = TripMetadataContext | TripCoverContextV2;
export type TripMetadataEditorReview = {
  operation_id: string;
  context: TripMetadataEditorContext;
  desired: TripMetadataEditorDesired;
  image?: ArrayBuffer;
};
/** A legacy command is never widened to represent provider-fact selection. */
export function legacyTripMetadataEditorDesired(value: TripMetadataEditorDesired): TripMetadataDesired {
  if (value.kind === 'header') return { kind: 'header', fields: structuredClone(value.fields) };
  if (value.desired.kind === 'external') throw tripMetadataFailure();
  return { kind: 'cover', desired: structuredClone(value.desired) };
}
export function prepareTripMetadataEditorCommand(
  context: TripMetadataEditorContext,
  desired: TripMetadataEditorDesired,
  operation: string
) {
  if (context.format === 'family.trip-cover-context.v2') {
    if (desired.kind !== 'cover') throw tripMetadataFailure();
    return prepareTripCoverCommandV2(context, desired.desired, operation, context.scope);
  }
  return prepareTripMetadataCommand(context, legacyTripMetadataEditorDesired(desired), operation, context.scope);
}
