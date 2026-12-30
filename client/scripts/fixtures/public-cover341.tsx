/** Qualification entry wiring the actual guest reader and credited presentation.
 * Sharing-page integration is a later delivery unit. No product module is replaced. */
import { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import type { PublicTripDocument } from '../../../supabase/functions/public-trip/projection';
import { PublicTripExternalCover } from '../../src/integrations/family/PublicTripExternalCover';
import { createPublicTripReader } from '../../src/integrations/family/publicTripReader';
const token = location.hash.slice(1);
history.replaceState(null, '', location.pathname);
function Guest() {
  const [d, set] = useState<PublicTripDocument | null>(null),
    [error, fail] = useState(false);
  useEffect(() => {
    let live = true;
    const reader = createPublicTripReader(token, () => live);
    void reader.read().then(
      (v) => {
        if (live) set(v);
      },
      () => {
        if (live) fail(true);
      }
    );
    return () => {
      live = false;
      reader.retire();
    };
  }, []);
  return (
    <main style={{ maxWidth: 960, margin: 'auto', padding: 16, fontFamily: 'sans-serif' }}>
      {error ? (
        <p role="alert">Shared Trip unavailable</p>
      ) : d ? (
        <>
          <h1>{d.trip.title}</h1>
          <PublicTripExternalCover document={d} />
        </>
      ) : (
        <p role="status">Loading</p>
      )}
    </main>
  );
}
createRoot(document.getElementById('root')!).render(<Guest />);
