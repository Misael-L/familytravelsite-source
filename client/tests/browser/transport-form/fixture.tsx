import { StrictMode, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import '../../../src/index.css';
import type { TransportDocument } from '../../../src/integrations/family/transportDocumentContract';
import { TransportDocumentFields } from '../../../src/integrations/family/TransportDocumentFields';
import {
  newTransportFormDraft,
  transportFormDocument,
  transportFormDraft,
} from '../../../src/integrations/family/transportFormDraft';
import { transportButton } from '../../../src/integrations/family/transportFormStyles';
import { richTransportFormDocument, transportFormDays } from '../../helpers/transportForm';
const catalog = {
  endpoints: [
    {
      name: 'Selected airport',
      code: 'NEW',
      latitude: 1.5,
      longitude: -2.5,
      source: { kind: 'airport' as const, id: '80000000-0000-4000-8000-000000000001', observed_sha256: 'd'.repeat(64) },
    },
  ],
  carriers: [
    {
      name: 'Selected airline',
      source: { kind: 'airline' as const, id: '80000000-0000-4000-8000-000000000002', observed_sha256: 'e'.repeat(64) },
    },
  ],
};
let inspect: (() => unknown) | undefined;
export function Editor({ kind }: { kind: 'rich' | 'new' }) {
  const [draft, change] = useState(() =>
      kind === 'rich' ? transportFormDraft(richTransportFormDocument()) : newTransportFormDraft()
    ),
    [saved, setSaved] = useState<TransportDocument | null>(null),
    [pending, routePending] = useState(false),
    [error, setError] = useState('');
  useEffect(() => {
    inspect = () => ({ draft, saved, pending, error });
  }, [draft, saved, pending, error]);
  return (
    <main className="mx-auto w-full max-w-[960px] space-y-4 p-4 text-content">
      <h1 className="text-xl font-semibold">Local transport field qualification</h1>
      <p className="text-sm">Synthetic display and validation inputs. No backend requests or saved bookings.</p>
      <form
        aria-label="Local transport form"
        className="min-w-0 space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          if (pending) return;
          setSaved(null);
          setError('');
          try {
            setSaved(transportFormDocument(draft, transportFormDays));
          } catch (err) {
            setError(err instanceof Error ? err.message : 'Invalid transport');
          }
        }}
      >
        <TransportDocumentFields
          value={draft}
          days={transportFormDays}
          catalog={catalog}
          change={change}
          routePending={routePending}
        />
        {error && <p role="alert">{error}</p>}
        {saved && <p role="status">Representation validated locally.</p>}
        <button type="submit" className={transportButton} disabled={pending}>
          Validate transport fields
        </button>
      </form>
    </main>
  );
}
const host = document.getElementById('root');
if (!host) throw new Error('Fixture root required');
const root = createRoot(host);
function load(kind: 'rich' | 'new') {
  inspect = undefined;
  root.render(
    <StrictMode>
      <Editor key={crypto.randomUUID()} kind={kind} />
    </StrictMode>
  );
}
Object.assign(globalThis, {
  transportFormFixture: { load, model: () => structuredClone(inspect?.()), original: richTransportFormDocument },
});
load('rich');
