import type { NewTripScope } from '../../src/integrations/family/newTripCommandContract';
import { selectionFixture } from './tripCoverSelection';
export function newTripPhoto(scope: NewTripScope, draftId: string) {
  const { trip_id: _trip, ...fields } = selectionFixture();
  return { ...fields, format: 'family.new-trip-photo-selection.v1', scope: { ...scope }, draft_id: draftId };
}
