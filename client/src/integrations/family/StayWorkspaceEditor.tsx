import { useEffect, useRef, useState } from 'react';
import { StayBasicFields, StayHotelFields, StayPublication, stayButton } from './StayWorkspaceFields';
import { stayDraft, stayDraftIntent, stayHotelSelection, type StayDraft } from './stayWorkspaceModel';
import type { StayWorkspaceData, StayWorkspaceRow, StayWorkspaceSession } from './stayWorkspacePort';
import { emptyStayChoices, stayEditorTitle, stayUiError } from './stayWorkspaceUi';
export type StayEditSelection =
  { action: 'create'; dayId?: string } | { action: 'save' | 'restore' | 'trash'; row: StayWorkspaceRow };
type Prepared = Awaited<ReturnType<StayWorkspaceSession['create']>>;
type Props = {
  session: StayWorkspaceSession;
  data: StayWorkspaceData;
  selection: StayEditSelection;
  done: (result: { status: string; data: StayWorkspaceData }) => void;
  failed: () => void;
  cancel: () => void;
};
export function StayWorkspaceEditor({ session, data, selection, done, failed, cancel }: Props) {
  const [opening] = useState(() => data);
  const choices = opening.choices,
    row = selection.action === 'create' ? undefined : selection.row;
  const [draft, setDraft] = useState(() =>
      stayDraft(choices ?? emptyStayChoices, row, selection.action === 'create' ? selection.dayId : undefined)
    ),
    [keep, setKeep] = useState(false),
    [busy, setBusy] = useState(false),
    [locked, setLocked] = useState(false),
    [error, setError] = useState('');
  const prepared = useRef<{ form: Prepared; intent: unknown } | null>(null),
    live = useRef(true),
    flight = useRef(false);
  useEffect(() => {
    live.current = true;
    return () => {
      live.current = false;
      prepared.current?.form.close();
    };
  }, []);
  const change = <K extends keyof StayDraft>(key: K, value: StayDraft[K]) => setDraft((d) => ({ ...d, [key]: value }));
  const submit = async () => {
    if (flight.current || !live.current || !session.current()) return;
    flight.current = true;
    setBusy(true);
    setError('');
    try {
      if (!prepared.current) {
        const packet = await prepareEditor(session, opening, selection, draft, keep);
        if (!live.current || !session.current()) {
          packet.form.close();
          return;
        }
        prepared.current = packet;
        setLocked(true);
      }
      const result = await prepared.current.form.submit(prepared.current.intent);
      if (live.current && session.current()) done(result);
    } catch (e) {
      if (live.current && session.current()) {
        setError(stayUiError(e));
        failed();
      }
    } finally {
      flight.current = false;
      if (live.current && session.current()) setBusy(false);
    }
  };
  const title = stayEditorTitle(selection.action);
  return (
    <form
      className="space-y-4"
      aria-label={title}
      onSubmit={(e) => {
        e.preventDefault();
        void submit();
      }}
    >
      <h3 className="text-lg font-semibold">{title}</h3>
      {selection.action === 'trash' ? (
        <fieldset disabled={busy || locked} className="space-y-3">
          <p>
            {row?.location.name}: move the stay to Trash? Its hotel reservation is kept. Shared arrivals are preserved.
          </p>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={keep} onChange={(e) => setKeep(e.target.checked)} />
            Keep its own arrival as an independent stop
          </label>
          <label className="flex flex-col gap-1 text-sm">
            Save as
            <select
              className={stayButton}
              value={draft?.publication ?? 'direct'}
              onChange={(e) => change('publication', e.target.value as StayDraft['publication'])}
            >
              <option value="direct">Publish now · requires permission</option>
              <option value="propose">Propose for Family review</option>
            </select>
          </label>
        </fieldset>
      ) : choices ? (
        <fieldset disabled={busy || locked} className="space-y-4">
          {row && !row.calendar.valid_order && (
            <p role="alert">The retained day order changed. Choose a valid arrival and departure before restoring.</p>
          )}
          <StayBasicFields draft={draft} choices={choices} change={change} existing={!!row} />
          <StayHotelFields draft={draft} choices={choices} change={change} existing={!!row} />
          <StayPublication draft={draft} change={change} />
        </fieldset>
      ) : (
        <p role="alert">Reload lodging choices before editing.</p>
      )}
      {locked && (
        <p className="text-sm text-content-muted">
          This original save is retained. Retry keeps the same fields and choices.
        </p>
      )}
      {error && <p role="alert">{error}</p>}
      <div className="flex flex-wrap justify-end gap-2">
        <button type="button" className={stayButton} disabled={busy} onClick={cancel}>
          Back to lodgings
        </button>
        <button type="submit" className={stayButton} disabled={busy || (selection.action !== 'trash' && !choices)}>
          {busy
            ? 'Saving…'
            : locked
              ? 'Retry original lodging save'
              : selection.action === 'trash'
                ? 'Confirm move to Trash'
                : 'Save lodging'}
        </button>
      </div>
    </form>
  );
}
async function prepareEditor(
  session: StayWorkspaceSession,
  data: StayWorkspaceData,
  selection: StayEditSelection,
  d: StayDraft | null,
  keep: boolean
) {
  if (selection.action === 'trash') {
    const form = await session.change(selection.row, { location_id: null, booking: { kind: 'retain' } });
    const publication = d?.publication ?? 'direct';
    checkAdmission(form, publication);
    return {
      form,
      intent: { publication, stay_id: selection.row.calendar.stay_id, action: 'trash', payload: { keep_stop: keep } },
    };
  }
  if (!d || !data.choices) throw new Error('Reload the lodging choices before saving.');
  const intent = stayDraftIntent(d, data.choices, selection.action);
  const form =
    selection.action === 'create'
      ? await session.create(data.view.revision, d.location, d.newBooking)
      : await session.change(selection.row, { location_id: d.location, booking: stayHotelSelection(d) });
  checkAdmission(form, d.publication);
  return { form, intent };
}
function checkAdmission(form: Prepared, publication: 'direct' | 'propose') {
  if (!form.admission[publication]) {
    form.close();
    throw new Error(
      publication === 'direct'
        ? 'You cannot publish this lodging directly. Choose Propose for Family review if available.'
        : 'You cannot propose this lodging in the current Family session.'
    );
  }
}
