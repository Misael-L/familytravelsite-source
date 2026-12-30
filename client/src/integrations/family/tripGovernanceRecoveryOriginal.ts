import type { OriginalCommandDomain, OriginalCommandEntry } from '../../db/originalCommandArchive';
import { parseGuestCopyOutcome } from './guestCopyContract';
import { checkedGuestCopyEntry } from './guestCopyJournal';
import { parseNewTripCoverOutcome, parseNewTripOutcome } from './newTripCommandContract';
import type { NewTripSubmissionView } from './newTripSubmissionJournal';
import { parseTripCoverOutcomeV2 } from './tripCoverCommandContract';
import { metadataCommandKind, parseTripMetadataOutcome } from './tripMetadataCommandContract';
import { checkedRetainedTripMetadataEntry } from './tripMetadataJournal';
import { tripMetadataRpcNames } from './tripMetadataRpcContract';
import { tripPeopleKind } from './tripPeopleCommandContract';
import { checkedTripPeopleEntry } from './tripPeopleJournal';
import { checkedTripPeopleOutcome } from './tripPeopleOriginal';
import { tripPeopleRpcNames } from './tripPeopleRpcContract';
import { tripSharingKind } from './tripSharingCommandContract';
import { checkedTripSharingEntry } from './tripSharingJournal';
import { checkedTripSharingOutcome } from './tripSharingOriginal';
import { tripSharingRpcNames } from './tripSharingRpcContract';

export type RecoveryOriginal = {
  id: string;
  label: string;
  phase: string;
  source: string;
  command: {
    operation_id: string;
    scope: { user_id: string; family_id: string; person_id: string; session_id: string };
  };
  rpc: string;
  result(raw: unknown, session: string): Promise<string>;
};
function status(raw: unknown, session: string): string {
  const p = raw as { status?: unknown; current_scope?: { session_id?: unknown } } | null;
  if (
    !p ||
    p.current_scope?.session_id !== session ||
    !['unknown', 'pending', 'committed', 'cancelled', 'applied'].includes(String(p.status))
  )
    throw Error('The original result or sign-in changed.');
  return String(p.status);
}
/** Pure codecs only. Nothing here opens a writer, settles a journal or queues work. */
export async function recoveryArchiveOriginal(
  domain: OriginalCommandDomain,
  e: OriginalCommandEntry
): Promise<RecoveryOriginal | null> {
  if (domain === 'trip_sharing') {
    const { original: p, phase } = checkedTripSharingEntry(e);
    return {
      id: e.id,
      label: 'Sharing or invitation request',
      phase,
      source: p.source_url,
      command: p.command,
      rpc: tripSharingRpcNames[tripSharingKind(p.command)][2],
      result: async (raw, session) =>
        status(checkedTripSharingOutcome(raw, p, { ...p.command.scope, session_id: session }), session),
    };
  }
  if (domain === 'trip_people') {
    const { original: p, phase } = checkedTripPeopleEntry(e);
    return {
      id: e.id,
      label: 'Trip people request',
      phase,
      source: p.source_url,
      command: p.command,
      rpc: tripPeopleRpcNames[tripPeopleKind(p.command)][2],
      result: async (raw, session) =>
        status(checkedTripPeopleOutcome(raw, p, { ...p.command.scope, session_id: session }), session),
    };
  }
  if (domain === 'trip_metadata') {
    const { original: p, phase } = await checkedRetainedTripMetadataEntry(e);
    return {
      id: e.id,
      label: 'Trip details or cover request',
      phase,
      source: p.source_url,
      command: p.command,
      rpc:
        p.command.format === 'family.trip-cover-command.v2'
          ? 'get_family_trip_cover_outcome_v2'
          : tripMetadataRpcNames[metadataCommandKind(p.command)][2],
      result: async (raw, session) =>
        status(
          await (p.command.format === 'family.trip-cover-command.v2'
            ? parseTripCoverOutcomeV2(raw, p.command, { ...p.command.scope, session_id: session })
            : parseTripMetadataOutcome(raw, p.command, { ...p.command.scope, session_id: session })),
          session
        ),
    };
  }
  if (domain === 'guest_copies') {
    const { original: p, phase } = checkedGuestCopyEntry(e);
    return {
      id: e.id,
      label: 'Trip copy request',
      phase,
      source: p.source_url,
      command: p.command,
      rpc: 'get_family_trip_guest_copy_outcome_v3',
      result: async (raw, session) => status(parseGuestCopyOutcome(raw, p), session),
    };
  }
  return null;
}
export function recoveryNewTripOriginals(view: NewTripSubmissionView): RecoveryOriginal[] {
  const c = view.original.command;
  const base = { source: view.original.owner.source, command: c, id: c.operation_id };
  const creation: RecoveryOriginal = {
    ...base,
    label: 'New trip request',
    phase: view.state.creation.status,
    rpc: 'get_family_new_trip_outcome_v1',
    result: async (raw, session) => status(parseNewTripOutcome(raw, c, { ...c.scope, session_id: session }), session),
  };
  const parent = view.state.creation.acknowledgement;
  if (!parent || parent.status !== 'committed' || c.cover.kind !== 'upload') return [creation];
  return [
    creation,
    {
      ...base,
      id: c.operation_id + '/cover',
      label: 'New trip cover request',
      phase: view.state.cover.status,
      rpc: 'get_family_new_trip_cover_outcome_v2',
      result: async (raw, session) =>
        status(parseNewTripCoverOutcome(raw, c, parent, { ...c.scope, session_id: session }), session),
    },
  ];
}
