import {
  parseTripInvitationAcknowledgement,
  parseTripInvitationCommand,
  parseTripInvitationOutcome,
  type TripInvitationCommand,
} from './tripInvitationCommand';
import {
  parseTripLinkAcknowledgement,
  parseTripLinkCommand,
  parseTripLinkOutcome,
  type TripLinkCommand,
} from './tripLinkLifecycleContract';
import { parseTripMetadataScope, type TripMetadataScope } from './tripMetadataCommandContract';
export type TripSharingCommand = (TripLinkCommand | TripInvitationCommand) & { scope: TripMetadataScope };
export type TripSharingScope = TripMetadataScope;
export const parseTripSharingScope = parseTripMetadataScope;
export type TripSharingOutcome =
  ReturnType<typeof parseTripLinkOutcome> | ReturnType<typeof parseTripInvitationOutcome>;
export function parseTripSharingCommand(raw: unknown): TripSharingCommand {
  const command =
    (raw as { format?: unknown } | null)?.format === 'family.trip-link-command.v1'
      ? parseTripLinkCommand(raw)
      : parseTripInvitationCommand(raw);
  const scope = Object.freeze(parseTripMetadataScope(command.scope));
  return Object.freeze({ ...command, scope });
}
export function tripSharingKind(c: TripSharingCommand) {
  return c.format === 'family.trip-link-command.v1' ? 'link' : 'invitation';
}
export function parseTripSharingAck(raw: unknown, c: TripSharingCommand) {
  return c.format === 'family.trip-link-command.v1'
    ? parseTripLinkAcknowledgement(raw, c)
    : parseTripInvitationAcknowledgement(raw, c);
}
export function parseTripSharingOutcome(
  raw: unknown,
  c: TripSharingCommand,
  current: TripSharingScope
): TripSharingOutcome {
  return c.format === 'family.trip-link-command.v1'
    ? parseTripLinkOutcome(raw, c, current)
    : parseTripInvitationOutcome(raw, c, current);
}
