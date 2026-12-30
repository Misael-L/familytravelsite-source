import { captureFamilyOperation } from '@family/backend/supabase/operationContext';
import { stayAuthIdentity } from '@family/backend/supabase/stayRpc';
import { isEffectivelyOffline } from '../../sync/networkMode';
import { getSupabaseBrowserClient } from './legacy/data/supabase/client';
import { getSupabaseUrl } from './legacy/data/supabase/env';
import { parseNewTripScope, requireNewTrip, type NewTripScope } from './newTripCommandContract';
import { newTripPhotosQualified } from './newTripCommandQualification';
import {
  NEW_TRIP_PHOTO_ENDPOINT,
  parseNewTripPhotoRequest,
  parseNewTripPhotoSelection,
} from './newTripPhotoSelectionContract';
import { createNewTripPort } from './newTripRpc';
/** One verified metadata selection, without image download, tracking or Trip creation. */
export function createNewTripPhotoSelectionPort(input: NewTripScope, draftId: string, expectedSource: string) {
  const scope = parseNewTripScope(input),
    source = getSupabaseUrl();
  requireNewTrip(source === expectedSource);
  const client = getSupabaseBrowserClient(),
    commands = createNewTripPort(scope, source);
  return {
    async select(photoId: string) {
      const owner = captureFamilyOperation(),
        args = parseNewTripPhotoRequest({ family_id: scope.family_id, draft_id: draftId, photo_id: photoId });
      const check = () => {
        owner.assertCurrent();
        requireNewTrip(
          newTripPhotosQualified() &&
            !isEffectivelyOffline() &&
            getSupabaseUrl() === source &&
            getSupabaseBrowserClient() === client
        );
      };
      const fence = async () => {
        check();
        const now = await owner.perform(() => stayAuthIdentity());
        check();
        requireNewTrip(now.user_id === scope.user_id && now.session_id === scope.session_id);
      };
      const authorize = async () => {
        await fence();
        await owner.perform(() => commands.context());
        check();
      };
      await authorize();
      let response;
      try {
        response = await owner.perform(() => {
          check();
          return client.functions.invoke(NEW_TRIP_PHOTO_ENDPOINT, {
            body: args,
            headers: { 'Content-Type': 'application/json' },
            signal: AbortSignal.timeout(20000),
          });
        });
      } finally {
        await fence();
      }
      if (response.error) throw response.error;
      const selected = parseNewTripPhotoSelection(response.data, args, scope);
      await authorize();
      return selected;
    },
  };
}
