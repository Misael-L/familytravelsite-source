import { useRef, useState } from 'react';
import type { TransportFormCatalog } from './transportFormCatalog';
import { TransportFormField } from './TransportFormField';
import { transportButton, transportInput } from './transportFormStyles';
import type { TransportCatalogHit, TransportCatalogKind } from './transportNativeCatalog';
import type { TransportNativeSession } from './transportNativePort';
export function FamilyTransportCatalog({
  session,
  disabled,
  add,
}: {
  session: Pick<TransportNativeSession, 'catalog' | 'current'>;
  disabled: boolean;
  add: (choices: TransportFormCatalog) => void;
}) {
  const [kind, setKind] = useState<TransportCatalogKind>('airport'),
    [query, setQuery] = useState(''),
    [hits, setHits] = useState<TransportCatalogHit[]>([]),
    [busy, setBusy] = useState(false),
    [error, setError] = useState('');
  const request = useRef(0);
  const search = async () => {
    const version = ++request.current;
    setBusy(true);
    setError('');
    setHits([]);
    try {
      const result = await session.catalog.search(kind, query);
      if (session.current() && version === request.current) setHits(result);
    } catch (e) {
      if (session.current() && version === request.current)
        setError(e instanceof Error ? e.message : 'Catalog search failed.');
    } finally {
      if (session.current() && version === request.current) setBusy(false);
    }
  };
  const choose = async (hit: TransportCatalogHit) => {
    const version = ++request.current;
    setBusy(true);
    setError('');
    try {
      const result = await session.catalog.choose(hit);
      if (session.current() && version === request.current) {
        add(result);
        setHits([]);
      }
    } catch (e) {
      if (session.current() && version === request.current)
        setError(e instanceof Error ? e.message : 'Catalog choice failed.');
    } finally {
      if (session.current() && version === request.current) setBusy(false);
    }
  };
  return (
    <fieldset
      disabled={disabled || busy}
      aria-label="Transport catalog"
      className="space-y-3 rounded-2xl border border-edge p-3"
    >
      <legend className="px-1 font-semibold">Find a catalog entry</legend>
      <TransportFormField label="Catalog kind">
        <select
          className={transportInput}
          value={kind}
          onChange={(e) => {
            const next = (['airport', 'place', 'airline'] as const).find((k) => k === e.target.value);
            if (next) {
              request.current++;
              setKind(next);
              setHits([]);
            }
          }}
        >
          <option value="airport">Airports</option>
          <option value="place">Places</option>
          <option value="airline">Airlines</option>
        </select>
      </TransportFormField>
      <TransportFormField label="Catalog search">
        <input
          className={transportInput}
          value={query}
          onChange={(e) => {
            request.current++;
            setQuery(e.target.value);
            setHits([]);
          }}
        />
      </TransportFormField>
      <button
        type="button"
        className={transportButton}
        disabled={query.trim().length < 2}
        onClick={() => void search()}
      >
        {busy ? 'Loading catalog…' : 'Search catalog'}
      </button>
      <p className="text-xs text-content-muted">
        Add a result to the form's choices, then select it in a stop or carrier field.
      </p>
      {error && <p role="alert">{error}</p>}
      {hits.map((hit) => (
        <button
          type="button"
          className={transportButton}
          key={`${hit.kind}/${hit.id}`}
          onClick={() => void choose(hit)}
        >
          Add {hit.name}
          {hit.code ? ` · ${hit.code}` : ''} to choices
        </button>
      ))}
    </fieldset>
  );
}
