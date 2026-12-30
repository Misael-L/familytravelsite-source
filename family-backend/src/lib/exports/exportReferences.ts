import { expenseId } from "../costs/expenseContract";
type Row = Record<string, any>;
/** Validated version19 identity references, for preservation checks only.
 * Never supply these as current Trip/business observations or replay authority. */
export type ExportGraphReferences = Readonly<{
  sourceVersion: 19;
  familyId: string;
  requesterUserId: string;
  requesterPersonId: string;
  trips: readonly Row[];
  copyPeople: Readonly<Record<string, readonly string[]>>;
}>;
export function exportTripIndex(
  snapshot: Row,
  references?: ExportGraphReferences,
) {
  const index = new Map<string, Row>();
  const fail = () => {
    throw Error("Invalid preserve-only export references");
  };
  for (const row of snapshot.tables.trips) {
    const id = expenseId(row.id);
    if (index.has(id) || row.family_id !== snapshot.family_id) fail();
    index.set(id, row);
  }
  if (!references) return index;
  const tripFields =
    "id name notes end_at status occasion revision start_at cover_url family_id created_at deleted_at updated_at airtable_id archived_at currency_code reminder_days primary_country_id created_by_person_id deleted_by_person_id"
      .split(" ")
      .sort()
      .join(",");
  for (const row of index.values()) {
    if (
      Object.keys(row).sort().join(",") !== tripFields ||
      typeof row.name !== "string" ||
      row.deleted_at !== null
    )
      fail();
  }
  if (
    references.sourceVersion !== 19 ||
    references.familyId !== snapshot.family_id ||
    references.requesterUserId !== snapshot.requester_user_id ||
    references.requesterPersonId !== snapshot.requester_person_id
  )
    fail();
  const seen = new Set<string>();
  for (const row of references.trips) {
    const id = expenseId(row.id);
    if (seen.has(id) || row.family_id !== snapshot.family_id) fail();
    seen.add(id);
    if (row.deleted_at === null) {
      if (!index.has(id)) fail();
    } else {
      if (index.has(id) || typeof row.deleted_at !== "string") fail();
      // Minimal identity evidence only. No fabricated name, dates, currency or payload.
      index.set(id, row);
    }
  }
  if ([...index.keys()].some((id) => !seen.has(id))) fail();
  return index;
}
export function exportDeletedTripIds(
  snapshot: Row,
  references?: ExportGraphReferences,
) {
  exportTripIndex(snapshot, references);
  return new Set(
    references?.trips
      .filter((row) => row.deleted_at !== null)
      .map((row) => expenseId(row.id)) ?? [],
  );
}
