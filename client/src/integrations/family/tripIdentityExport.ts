import { expenseIdentity } from '@family/backend/lib/costs/expenseContract';
import { exportTripIndex, type ExportGraphReferences } from '@family/backend/lib/exports/exportReferences';
import { parseFamilyTripLifecycleExport } from '@family/backend/lib/exports/tripLifecycleExport';
import { guestCopyLegacyValidationCommand, parseGuestCopyCommand } from './guestCopyContract';
import { TRIP_IDENTITY_EXPORT_TABLES } from './tripIdentityExportSchema';
import { parseTripIdentityExportSection } from './tripIdentityExportSection';
type Row = Record<string, any>;
const MAX_BYTES = 8 * 1024 * 1024;
function check(ok: unknown): asserts ok {
  if (!ok) throw Error('Invalid preserve-only Trip identity export');
}
function freeze<T>(value: T): T {
  if (value && typeof value === 'object') {
    Object.values(value).forEach(freeze);
    Object.freeze(value);
  }
  return value;
}
function exactNumbers(value: unknown) {
  if (typeof value === 'number')
    check(Number.isFinite(value) && (!Number.isInteger(value) || Number.isSafeInteger(value)));
  else if (value && typeof value === 'object') Object.values(value).forEach(exactNumbers);
}
const identityPolicy = {
  trip_guests: 'fresh_destination_person_and_roster',
  family_people: 'shared_canonical_person',
  participation: 'preserve_retained_state_without_reactivation',
  booking_travelers: 'map_to_destination_identity',
  ownership: 'new_proposal_author_without_source_permission_grant',
  management_history: 'source_lineage_without_replay',
};
/** These detached views adapt only already-validated V3 grammar for predecessor
 * business checks. The returned artifact retains the exact version19 data. */
function legacyReceipt(r: Row) {
  check(r.copy_format === 'family.trip-planning-copy.v3');
  const { identities: _identity, ...rest } = r;
  return { ...rest, copy_format: 'family.trip-planning-copy.v2' };
}
function legacyAck(a: Row) {
  check(a.format === 'family.trip-planning-copy-ack.v3');
  return { ...a, format: 'family.trip-planning-copy-ack.v2', receipt: legacyReceipt(a.receipt) };
}
export function parseFamilyTripIdentityExport(raw: unknown) {
  check(new TextEncoder().encode(JSON.stringify(raw)).length <= MAX_BYTES);
  exactNumbers(raw);
  const identityEvidence = parseTripIdentityExportSection(raw),
    snapshot = structuredClone(raw) as Row,
    view = structuredClone(snapshot),
    t = view.tables;
  const source = snapshot.tables,
    own = new Map<string, ReturnType<typeof parseGuestCopyCommand>>(
      source.removal_copy_operations_v2
        .filter((o: Row) => o.command.format === 'family.trip-planning-copy-command.v3')
        .map((o: Row) => [o.id, parseGuestCopyCommand(o.command)])
    ),
    copies: Record<string, string[]> = {};
  for (const b of source.trip_copy_identity_batches_v3) {
    const command = own.get(b.copy_id),
      required = new Set<string>();
    if (command) {
      command.context.people.roster.forEach((r) => required.add(r.person_id));
      Object.values(command.context.people.ownership).forEach((id) => {
        if (id) required.add(id);
      });
    } else {
      // Published copies contain no peer command/Auth original. Use only typed,
      // frozen source identity/history links, never destination guest identities.
      source.trip_copy_person_mappings_v3
        .filter((m: Row) => m.copy_id === b.copy_id)
        .forEach((m: Row) => required.add(m.source_person_id));
      const trip = source.trip_identity_trip_references_v1.find((r: Row) => r.id === b.source_trip_id);
      if (trip.created_by_person_id) required.add(trip.created_by_person_id);
      const links = new Set(
        source.trip_copy_owner_history_v3
          .filter((h: Row) => h.copy_id === b.copy_id)
          .map((h: Row) => h.source_history_ref)
      );
      const history = [...source.trip_owner_operations_v1, ...source.trip_owner_operation_references_v1]
        .filter((h: Row) => links.has(h.history_ref) && h.status === 'committed')
        .sort((a: Row, b: Row) => (BigInt(a.resulting_revision) < BigInt(b.resulting_revision) ? 1 : -1));
      if (history.length) required.add(history[0].target_person_id);
      else {
        // Legacy imported ownership has no operation journal. Preserve its
        // explicit reference without treating it as a permission grant.
        const effect = source.removal_copy_effects_v2.find((e: Row) => e.id === b.copy_id);
        const atCopy = BigInt(effect.source_business.observation.trip_revision);
        const later = [...source.trip_owner_operations_v1, ...source.trip_owner_operation_references_v1]
          .filter(
            (h: Row) =>
              h.trip_id === b.source_trip_id && h.status === 'committed' && BigInt(h.resulting_revision) > atCopy
          )
          .sort((a: Row, b: Row) => (BigInt(a.resulting_revision) > BigInt(b.resulting_revision) ? 1 : -1));
        // The earliest later change records the preceding effective owner.
        // Current responsibility alone cannot rewrite this frozen source set.
        if (later.length) {
          if (later[0].previous_owner_person_id) required.add(later[0].previous_owner_person_id);
        } else {
          const owner = source.trip_owners.find((o: Row) => o.trip_id === b.source_trip_id);
          if (owner) required.add(owner.owner_person_id);
        }
      }
    }
    copies[b.copy_id] = [...required];
  }
  const references: ExportGraphReferences = {
    sourceVersion: 19,
    familyId: identityEvidence.familyId,
    requesterUserId: identityEvidence.requesterUserId,
    requesterPersonId: identityEvidence.requesterPersonId,
    trips: identityEvidence.tables.trip_identity_trip_references_v1,
    copyPeople: copies,
  };
  exportTripIndex(snapshot, references);
  view.schema_version = 18;
  view.financial_format = 'family.financial-export.v15';
  delete view.trip_identity_restore_policy;
  for (const name of TRIP_IDENTITY_EXPORT_TABLES) {
    delete t[name];
    delete view.row_counts[name];
  }
  for (const o of t.removal_copy_operations_v2) {
    if (o.command.format === 'family.trip-planning-copy-command.v3')
      o.command = guestCopyLegacyValidationCommand(o.command);
  }
  for (const e of t.removal_copy_effects_v2) {
    if (e.acknowledgement.format !== 'family.trip-planning-copy-ack.v3') continue;
    const b = source.trip_copy_identity_batches_v3.find((b: Row) => b.copy_id === e.id);
    check(b && e.source_business.observation.people_sha256 === b.source_people_sha256);
    for (const [name, value] of Object.entries(identityPolicy)) {
      check(e.source_business.policy[name] === value);
      delete e.source_business.policy[name];
    }
    delete e.source_business.observation.people_sha256;
    e.acknowledgement = legacyAck(e.acknowledgement);
  }
  for (const r of t.removal_copy_results_v2)
    if (r.acknowledgement.format === 'family.trip-planning-copy-ack.v3')
      r.acknowledgement = legacyAck(r.acknowledgement);
  for (const r of t.expense_copy_operations_v1)
    if (r.result.copy_format === 'family.trip-planning-copy.v3') r.result = legacyReceipt(r.result);
  const previous = parseFamilyTripLifecycleExport(view, references);
  check(expenseIdentity(snapshot) === expenseIdentity(raw));
  return freeze({
    ...previous,
    schemaVersion: 19 as const,
    snapshot,
    identityEvidence,
    retentionEvidence: {
      format: 'family.trip-identity-retention-evidence.v1' as const,
      mode: 'preserve_only' as const,
      replayAllowed: false as const,
      retainedFxFacts: source.expense_fx_facts_v1.filter(
        (f: Row) => !source.trip_expenses.some((e: Row) => e.id === f.expense_id)
      ).length,
    },
  });
}
export function readFamilyTripIdentityExportDocument(text: string) {
  check(typeof text === 'string' && new TextEncoder().encode(text).length <= MAX_BYTES);
  return parseFamilyTripIdentityExport(JSON.parse(text));
}
