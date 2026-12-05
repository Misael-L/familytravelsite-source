import type { ImportNativePayload } from './importNativeDraftContract';
import type { ImportNativeEditingSession } from './importNativeEditorPort';
export function ImportTransportProposalChoices({
  session,
  value: p,
  change,
}: {
  session: ImportNativeEditingSession;
  value: Extract<ImportNativePayload, { kind: 'transport_proposal' }>;
  change: (p: ImportNativePayload) => void;
}) {
  const c = session.context;
  if (c.kind !== 'transport_proposal') throw new Error('Open the complete transport choices.');
  return (
    <>
      <fieldset className="flex flex-wrap gap-3 rounded-xl border border-edge p-3">
        <legend>Save choice</legend>
        {(['direct', 'propose'] as const)
          .filter((choice) => c.context.admission[choice])
          .map((choice) => (
            <label key={choice}>
              <input
                type="radio"
                name="import-transport-publication"
                checked={p.publication === choice}
                onChange={() => change({ ...p, publication: choice })}
              />{' '}
              {choice === 'direct' ? 'Save directly' : 'Propose for Family review'}
            </label>
          ))}
      </fieldset>
      <fieldset className="space-y-2 rounded-xl border border-edge p-3">
        <legend>Travelers on this transport</legend>
        {session.people.map((person) => (
          <label className="flex gap-2" key={person.person_id}>
            <input
              type="checkbox"
              checked={p.travelers.includes(person.person_id)}
              onChange={(e) =>
                change({
                  ...p,
                  travelers: e.target.checked
                    ? [...p.travelers, person.person_id].sort()
                    : p.travelers.filter((id) => id !== person.person_id),
                })
              }
            />
            {person.display_name}
            {person.is_guest ? ' (guest)' : ''}
          </label>
        ))}
        {p.travelers
          .filter((id) => !session.people.some((person) => person.person_id === id))
          .map((id, i) => (
            <label className="flex gap-2" key={id}>
              <input
                type="checkbox"
                checked
                onChange={() => change({ ...p, travelers: p.travelers.filter((person) => person !== id) })}
              />
              Traveler no longer available ({i + 1}) — clear before continuing
            </label>
          ))}
      </fieldset>
      <p>
        {p.publication === 'propose'
          ? 'This complete transport will be submitted for Family review. It is not published until approved.'
          : 'This complete transport will be saved directly.'}
      </p>
    </>
  );
}
