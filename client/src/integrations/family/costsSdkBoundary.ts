import { completeCostsProfileEnabled } from './completeCostsProfile';
import { tripLifecycleExportQualified } from './tripLifecycleExportQualification';
import { allowsTripLifecycleRpc, tripLifecycleRpcNames } from './tripLifecycleSdkBoundary';

// Explicit schema303 financial contracts; no generic legacy export request or name-prefix admission.
const rpcs = new Set([
  'authorize_family_export_download',
  'copy_family_trip_with_fx_v2',
  'copy_family_trip_with_planning_v1',
  'copy_family_trip_with_removal_history_v2',
  'get_family_expense_bundle_context_v1',
  'get_family_expense_bundle_outcome_v1',
  'get_family_expense_bundle_proposal_v1',
  'get_family_expense_bundle_proposals_v1',
  'get_family_expense_bundle_review_outcome_v1',
  'get_family_expense_bundle_upload_preflight_v1',
  'get_family_expense_command_context_v1',
  'get_family_expense_command_outcome_v1',
  'get_family_expense_fx_author_command_v1',
  'get_family_expense_fx_context_v1',
  'get_family_expense_fx_delete_context_v1',
  'get_family_expense_fx_delete_context_v2',
  'get_family_expense_fx_delete_outcome_v1',
  'get_family_expense_fx_delete_outcome_v2',
  'get_family_expense_fx_delete_proposal_v1',
  'get_family_expense_fx_delete_proposal_v2',
  'get_family_expense_fx_delete_proposals_v1',
  'get_family_expense_fx_delete_proposals_v2',
  'get_family_expense_fx_delete_review_outcome_v1',
  'get_family_expense_fx_outcome_v1',
  'get_family_expense_fx_proposal_v1',
  'get_family_expense_fx_proposals_v1',
  'get_family_expense_fx_review_outcome_v1',
  'get_family_expense_planning_context_v1',
  'get_family_expense_planning_outcome_v1',
  'get_family_expense_planning_write_context_v1',
  'get_family_expense_proposal_v1',
  'get_family_expense_proposals_v1',
  'get_family_expense_review_outcome_v1',
  'get_family_expense_snapshot_v1',
  'get_family_expense_snapshot_v2',
  'get_family_expense_snapshot_v3',
  'get_family_payment_context_v1',
  'get_family_payment_governance_outcome_v1',
  'get_family_payment_outcome_v1',
  'get_family_payment_proposal_context_v1',
  'get_family_payment_proposal_v1',
  'get_family_payment_proposals_v1',
  'get_family_planning_governance_outcome_v1',
  'get_family_planning_proposal_context_v1',
  'get_family_planning_proposal_v1',
  'get_family_planning_proposals_v1',
  'get_family_receipt_link_context_v1',
  'get_family_receipt_link_outcome_v1',
  'get_family_receipt_link_proposal_v1',
  'get_family_receipt_link_proposals_v1',
  'get_family_receipt_link_review_outcome_v1',
  'get_family_settlement_batch_context_v1',
  'get_family_settlement_batch_outcome_v1',
  'get_family_settlement_governance_outcome_v1',
  'get_family_settlement_proposal_context_v1',
  'get_family_settlement_proposal_v1',
  'get_family_settlement_proposals_v1',
  'get_family_settlement_snapshot_v1',
  'get_family_trip_fx_copy_outcome_v2',
  'get_family_trip_planning_copy_context_v2',
  'get_family_trip_planning_copy_outcome_v2',
  'get_family_trip_planning_copy_write_context_v1',
  'get_family_trip_removal_copy_outcome_v2',
  'get_family_trip_removal_copy_outcome_v3',
  'get_family_trip_removal_copy_write_context_v2',
  'list_family_expense_fx_author_history_v1',
  'list_family_export_jobs',
  'request_family_removal_copy_cancellation_export_v2',
  'request_family_booking_lifecycle_export_v1',
  'review_family_expense_bundle_v1',
  'review_family_expense_command_v1',
  'review_family_expense_fx_command_v1',
  'review_family_expense_fx_delete_v1',
  'review_family_expense_fx_delete_v2',
  'review_family_receipt_link_command_v1',
  'save_family_expense_bundle_v1',
  'save_family_expense_command_v1',
  'save_family_expense_fx_command_v1',
  'save_family_expense_fx_delete_v1',
  'save_family_expense_fx_delete_v2',
  'save_family_expense_planning_command_v1',
  'save_family_payment_command_v1',
  'save_family_payment_governance_v1',
  'save_family_planning_governance_v1',
  'save_family_receipt_link_command_v1',
  'save_family_settlement_batch_v1',
  'save_family_settlement_governance_v1',
]);
function parameters(body: BodyInit | null | undefined): Record<string, unknown> | undefined {
  if (typeof body !== 'string' || body.length > 8388608) return;
  try {
    const value: unknown = JSON.parse(body);
    if (value && typeof value === 'object' && !Array.isArray(value)) return value as Record<string, unknown>;
  } catch {
    /* A non-JSON body never admits an SDK continuation. */
  }
}
/** SDK command parsers and SQL validate originals; this fence selects only their named HTTPS cohort. */
export function allowsCompleteCostsRpc(name: string | undefined, body?: BodyInit | null): boolean | undefined {
  if (tripLifecycleRpcNames.some((value) => value === name))
    return completeCostsProfileEnabled() && allowsTripLifecycleRpc(name, parameters(body));
  if (name === 'request_family_trip_lifecycle_export_v1') {
    const p = parameters(body);
    return (
      completeCostsProfileEnabled() &&
      tripLifecycleExportQualified() &&
      !!p &&
      Object.keys(p).join(',') === 'p_family_id' &&
      typeof p.p_family_id === 'string' &&
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(p.p_family_id)
    );
  }
  if (!name || !rpcs.has(name) || !completeCostsProfileEnabled()) return;
  const p = parameters(body);
  return !!p && Object.keys(p).every((k) => /^p_[a-z0-9_]+$/.test(k));
}
/** Requester-private download only. The managed dispatcher has no browser admission. */
export function allowsCompleteCostsPost(url: URL, body?: BodyInit | null): boolean {
  if (!completeCostsProfileEnabled() || url.search || url.pathname !== '/functions/v1/get-family-export-download')
    return false;
  const p = parameters(body),
    id = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  return (
    !!p &&
    Object.keys(p).sort().join(',') === 'family_id,job_id' &&
    typeof p.family_id === 'string' &&
    id.test(p.family_id) &&
    typeof p.job_id === 'string' &&
    id.test(p.job_id)
  );
}
