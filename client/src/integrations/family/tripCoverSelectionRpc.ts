import { captureFamilyOperation } from '@family/backend/supabase/operationContext';
import { stayAuthIdentity } from '@family/backend/supabase/stayRpc';
import { isEffectivelyOffline } from '../../sync/networkMode';
import { getSupabaseBrowserClient } from './legacy/data/supabase/client';
import { getSupabaseUrl } from './legacy/data/supabase/env';
import { tripCoverPhotoSelectionQualified } from './tripCoverCommandQualification';
import { createTripCoverPortV2 } from './tripCoverRpc';
import {
  parseTripCoverPhotoSelection,
  parseTripCoverPhotoSelectionRequest,
  TRIP_COVER_SELECTION_ENDPOINT,
} from './tripCoverSelectionContract';
import { metadataCommandFailure, parseTripMetadataScope, type TripMetadataScope } from './tripMetadataCommandContract';
/** One explicit selection request. No cover save, image fetch, tracking, retry,
 * v1 fallback or inference of a Trip for an uncreated proposal. */
export function createTripCoverPhotoSelectionPort(expectedScope: TripMetadataScope) {
  const scope = parseTripMetadataScope(expectedScope),
    source = getSupabaseUrl(),
    client = getSupabaseBrowserClient(),
    covers = createTripCoverPortV2(scope);
  return {
    async select(photoId: string) {
      const owner = captureFamilyOperation(),
        args = parseTripCoverPhotoSelectionRequest({ trip_id: scope.trip_id, photo_id: photoId });
      const check = () => {
        owner.assertCurrent();
        if (
          !tripCoverPhotoSelectionQualified() ||
          isEffectivelyOffline() ||
          getSupabaseUrl() !== source ||
          getSupabaseBrowserClient() !== client
        )
          throw metadataCommandFailure();
      };
      const fence = async () => {
        check();
        const now = await owner.perform(() => stayAuthIdentity());
        check();
        if (now.user_id !== scope.user_id || now.session_id !== scope.session_id) throw metadataCommandFailure();
      };
      const authorize = async () => {
        await fence();
        const context = await owner.perform(() => covers.context());
        check();
        if (context.admission.edit !== true) throw metadataCommandFailure();
      };
      await authorize();
      let response;
      try {
        response = await owner.perform(() => {
          check();
          return client.functions.invoke(TRIP_COVER_SELECTION_ENDPOINT, {
            body: args,
            headers: { 'Content-Type': 'application/json' },
            signal: AbortSignal.timeout(20000),
          });
        });
      } finally {
        await fence();
      }
      if (response.error) throw response.error;
      const value = parseTripCoverPhotoSelection(response.data, args);
      await authorize();
      return value;
    },
  };
}
