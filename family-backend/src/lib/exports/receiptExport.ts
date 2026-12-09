import { expenseId } from '../costs/expenseContract';
import { boundedMinor } from '../costs/exactMoney';
import {
  parseReceiptAcknowledgement,
  parseReceiptCommand,
  parseReceiptReview,
  type ReceiptAck,
} from '../costs/receiptCommands';

type Row = Record<string, unknown>;
function requireValue(value: unknown): asserts value {
  if (!value) throw Error('Invalid receipt export evidence');
}
function object(value: unknown): Row {
  requireValue(value && typeof value === 'object' && !Array.isArray(value));
  return value as Row;
}
function rows(value: unknown) {
  requireValue(Array.isArray(value));
  return value.map(object);
}
function fields(value: unknown, keys: string) {
  const row = object(value);
  requireValue(Object.keys(row).sort().join(',') === keys);
  return row;
}
function hash(value: unknown) {
  requireValue(typeof value === 'string' && /^[a-f0-9]{64}$/.test(value));
}
function revision(value: unknown) {
  requireValue(typeof value === 'number' && Number.isSafeInteger(value) && value > 0);
}
function stamp(value: unknown) {
  requireValue(
    typeof value === 'string' &&
      /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,6})?(Z|[+-]\d{2}:\d{2})$/.test(value),
  );
  const local = value.slice(0, 19);
  requireValue(
    +value.slice(0, 4) > 0 &&
      Number.isFinite(Date.parse(value)) &&
      new Date(local + 'Z').toISOString().slice(0, 19) === local,
  );
}

export function isReceiptExportIntent(row: Row) {
  const format = object(row.command).format;
  return (
    format === 'family.expense-receipt-command.v1' || format === 'family.expense-receipt-review.v1'
  );
}
/** An absent private parent is not reconstructed. Validate the historical result's
 * own typed facts, then bind its target/hash through the reviewer's reference. */
function historicalAck(value: unknown): ReceiptAck {
  const a = fields(
    value,
    'action,changed,expense_id,expense_revision_after,expense_revision_before,file_id,format,operation_id,proposal_id,read_current_required,receipt_state_sha256_after,status,trip_id,trip_revision_after,trip_revision_before',
  );
  requireValue(a.format === 'family.expense-receipt-ack.v1' && a.read_current_required === true);
  for (const k of ['operation_id', 'expense_id', 'file_id', 'trip_id']) expenseId(a[k]);
  if (a.proposal_id !== null) expenseId(a.proposal_id);
  requireValue(['attach', 'detach'].includes(a.action as string) && typeof a.changed === 'boolean');
  requireValue(['committed', 'proposed', 'rejected', 'cancelled'].includes(a.status as string));
  revision(a.trip_revision_before);
  requireValue(boundedMinor(a.expense_revision_before) > 0n);
  if (a.status === 'committed') {
    revision(a.trip_revision_after);
    hash(a.receipt_state_sha256_after);
    const before = a.trip_revision_before as number,
      after = a.trip_revision_after as number;
    requireValue(after >= before && after <= before + 1);
    requireValue(
      a.changed
        ? boundedMinor(a.expense_revision_after) > boundedMinor(a.expense_revision_before)
        : a.expense_revision_after === a.expense_revision_before && after === before,
    );
  } else
    requireValue(
      a.changed === false &&
        a.trip_revision_after === null &&
        a.expense_revision_after === null &&
        a.receipt_state_sha256_after === null,
    );
  return a as ReceiptAck;
}
export function checkedReceiptExportIntent(row: Row, references: Map<unknown, Row>) {
  const review = object(row.command).format === 'family.expense-receipt-review.v1';
  requireValue(row.kind === (review ? 'review' : 'expense'));
  const command = review ? parseReceiptReview(row.command) : parseReceiptCommand(row.command),
    s = command.scope;
  requireValue(
    s.trip_id === row.trip_id &&
      s.family_id === row.family_id &&
      s.user_id === row.actor_user_id &&
      s.person_id === row.actor_person_id &&
      s.session_id === row.original_session_id &&
      command.operation_id === row.operation_id,
  );
  if (!review) {
    const c = parseReceiptCommand(command);
    requireValue(
      c.expense_id === row.expense_id &&
        row.proposal_id === null &&
        ['committed', 'proposed', 'cancelled'].includes(row.status as string),
    );
    if (row.status === 'cancelled') requireValue(row.acknowledgement === null);
    else requireValue(parseReceiptAcknowledgement(row.acknowledgement, c).status === row.status);
    return;
  }
  const c = parseReceiptReview(command),
    parent = references.get(c.proposal_id);
  requireValue(
    parent &&
      parent.trip_id === row.trip_id &&
      parent.expense_id === row.expense_id &&
      parent.command_sha256 === c.command_sha256 &&
      row.proposal_id === c.proposal_id,
  );
  requireValue(['committed', 'cancelled'].includes(row.status as string));
  if (row.status === 'cancelled') {
    requireValue(row.acknowledgement === null);
    return;
  }
  const a = fields(
      row.acknowledgement,
      'decision,format,operation_id,proposal_id,read_current_required,result',
    ),
    result = historicalAck(a.result);
  requireValue(
    a.format === 'family.expense-receipt-review-ack.v1' &&
      a.read_current_required === true &&
      a.operation_id === c.operation_id &&
      a.proposal_id === c.proposal_id &&
      a.decision === (c.accept ? 'approved' : 'rejected'),
  );
  requireValue(
    result.trip_id === row.trip_id &&
      result.expense_id === row.expense_id &&
      result.proposal_id === c.proposal_id &&
      result.status === (c.accept ? 'committed' : 'rejected'),
  );
}
function unique(rows: Row[], key: (r: Row) => string) {
  requireValue(new Set(rows.map(key)).size === rows.length);
}
function inventory(snapshot: Row, trips: Map<string, Row>) {
  const files = rows(snapshot.file_inventory);
  unique(files, (r) => expenseId(r.id));
  for (const raw of files) {
    const f = fields(
      raw,
      'created_at,description,id,mime_type,original_name,size_bytes,starred,trip_id,uploaded_by',
    );
    requireValue(
      trips.has(expenseId(f.trip_id)) &&
        typeof f.original_name === 'string' &&
        f.original_name.trim() &&
        f.original_name.length <= 180,
    );
    requireValue(
      (f.mime_type === null || typeof f.mime_type === 'string') &&
        (f.description === null || typeof f.description === 'string') &&
        typeof f.starred === 'boolean',
    );
    requireValue(
      typeof f.size_bytes === 'number' && Number.isSafeInteger(f.size_bytes) && f.size_bytes >= 0,
    );
    if (f.uploaded_by !== null) expenseId(f.uploaded_by);
    stamp(f.created_at);
  }
  return new Map(files.map((f) => [expenseId(f.id), f]));
}
/** Complete current graph and requester-owned historical proof data only. No replay. */
export function checkedReceiptExportGraph(snapshot: Row) {
  const tables = object(snapshot.tables),
    trips = new Map(rows(tables.trips).map((t) => [expenseId(t.id), t])),
    files = inventory(snapshot, trips);
  const expenses = new Map(rows(tables.trip_expenses).map((e) => [expenseId(e.id), e]));
  const intents = new Map(rows(tables.expense_command_intents_v1).map((i) => [expenseId(i.id), i]));
  unique(
    rows(tables.expense_command_intents_v1),
    (r) => expenseId(r.actor_user_id) + ':' + expenseId(r.operation_id),
  );
  const resolutions = new Map(
    rows(tables.expense_command_resolutions_v1).map((r) => [expenseId(r.proposal_id), r]),
  );
  const receipts = rows(tables.trip_expense_receipts),
    holds = rows(tables.receipt_proposal_file_holds_v1);

  unique(receipts, (r) => expenseId(r.expense_id) + ':' + expenseId(r.file_id));
  unique(holds, (r) => expenseId(r.proposal_id));
  const target = (r: Row) => {
    const trip = expenseId(r.trip_id),
      e = expenses.get(expenseId(r.expense_id)),
      f = files.get(expenseId(r.file_id));
    requireValue(e && f && e.trip_id === trip && f.trip_id === trip);
  };
  const counts = new Map<string, number>();
  for (const raw of receipts) {
    const r = fields(raw, 'attached_at,expense_id,file_id,trip_id');
    target(r);
    stamp(r.attached_at);
    const id = expenseId(r.expense_id),
      count = (counts.get(id) ?? 0) + 1;
    requireValue(count <= 128);
    counts.set(id, count);
  }
  for (const raw of holds) {
    const h = fields(raw, 'expense_id,file_id,proposal_id,trip_id');
    target(h);
    const row = intents.get(expenseId(h.proposal_id));
    requireValue(
      row &&
        row.kind === 'expense' &&
        row.status === 'proposed' &&
        !resolutions.has(row.id as string),
    );
    const c = parseReceiptCommand(row.command);
    requireValue(
      c.publication === 'propose' &&
        row.trip_id === h.trip_id &&
        c.expense_id === h.expense_id &&
        c.file_id === h.file_id,
    );
  }
  for (const row of intents.values()) {
    if (!isReceiptExportIntent(row)) continue;
    if (row.kind === 'expense' && row.status === 'proposed' && !resolutions.has(row.id as string))
      requireValue(holds.some((h) => h.proposal_id === row.id));
    if (row.kind === 'review' && row.status === 'committed') {
      const resolution = resolutions.get(expenseId(row.proposal_id)),
        c = parseReceiptReview(row.command);
      requireValue(
        resolution &&
          resolution.review_intent_id === row.id &&
          resolution.decision === (c.accept ? 'approved' : 'rejected'),
      );
    }
  }
  const referenced = new Set(
    [...intents.values()]
      .filter((r) => isReceiptExportIntent(r) && r.kind === 'review')
      .map((r) => expenseId(r.proposal_id)),
  );
  for (const r of resolutions.values()) {
    const candidate = intents.get(r.proposal_id as string);
    if (
      referenced.has(r.proposal_id as string) ||
      (candidate && object(candidate.command).format === 'family.expense-receipt-command.v1')
    ) {
      fields(
        r,
        'acknowledgement,decision,proposal_id,recorded_at,review_intent_id,withdrawn_by_person_id,withdrawn_by_user_id,withdrawn_session_id',
      );
      stamp(r.recorded_at);
      if (r.decision === 'withdrawn') {
        requireValue(r.review_intent_id === null);
        expenseId(r.withdrawn_by_person_id);
      } else {
        expenseId(r.review_intent_id);
        requireValue(
          r.withdrawn_by_person_id === null &&
            r.withdrawn_by_user_id === null &&
            r.withdrawn_session_id === null &&
            r.acknowledgement === null,
        );
      }
    }
    const parent = intents.get(r.proposal_id as string);
    if (!parent || object(parent.command).format !== 'family.expense-receipt-command.v1') continue;
    const c = parseReceiptCommand(parent.command);
    requireValue(parent.status === 'proposed' && c.publication === 'propose');
    if (r.decision === 'withdrawn') {
      requireValue(
        r.withdrawn_by_user_id === snapshot.requester_user_id &&
          r.withdrawn_by_person_id === snapshot.requester_person_id &&
          r.review_intent_id === null,
      );
      expenseId(r.withdrawn_session_id);
      requireValue(parseReceiptAcknowledgement(r.acknowledgement, c).status === 'cancelled');
    }
  }
  for (const ref of rows(tables.expense_proposal_references_v1)) {
    const parent = intents.get(ref.id as string);
    if (parent)
      requireValue(
        parent.trip_id === ref.trip_id &&
          parent.expense_id === ref.expense_id &&
          parent.request_sha256 === ref.command_sha256,
      );
  }
  return { associations: receipts, proposalHolds: holds };
}
