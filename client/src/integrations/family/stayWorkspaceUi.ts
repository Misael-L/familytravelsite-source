import { ZodError } from 'zod';
import type { StayWorkspaceChoices } from './stayWorkspacePort';
export const stayUiError = (error: unknown) =>
  error instanceof ZodError
    ? 'Check the lodging fields, dates and booking details.'
    : error instanceof Error
      ? error.message
      : 'The lodging request could not be completed. Your original work is preserved.';
export const emptyStayChoices: StayWorkspaceChoices = { revision: 0, locations: [], days: [], hotels: [] };
export function stayResultText(status: string) {
  if (status === 'review_cancelled')
    return 'The original review attempt was cancelled. The Family proposal was not decided by this cancellation. The planner is refreshed.';
  if (status === 'approved') return 'The full lodging proposal was approved. The current planner is refreshed.';
  if (status === 'review_rejected') return 'The lodging proposal was rejected. The published itinerary is kept.';
  if (status === 'proposed') return 'Proposed for Family review. The published itinerary is unchanged.';
  if (status === 'unknown') return 'The outcome is unknown. The original lodging operation is retained unchanged.';
  if (status === 'cancelled') return 'The original lodging operation was withdrawn. The planner is refreshed.';
  if (status === 'rejected') return 'The proposal was rejected. The published itinerary is kept.';
  if (status === 'superseded')
    return 'Another Family decision already resolved this proposal. The planner is refreshed.';
  return 'Saved. The current planner is refreshed.';
}
export const stayEditorTitle = (action: 'create' | 'save' | 'restore' | 'trash') =>
  ({ create: 'Add lodging', save: 'Edit lodging', restore: 'Restore lodging', trash: 'Move lodging to Trash' })[action];
