import { useState } from 'react';
import { transportButton } from './transportFormStyles';
export function ImportReviewContinuationPrompt({
  kind,
  busy,
  proceed,
}: {
  kind: 'source' | 'attempt';
  busy: boolean;
  proceed: () => Promise<void>;
}) {
  const [open, setOpen] = useState(false),
    [confirmed, setConfirmed] = useState(false);
  return (
    <div className="space-y-3">
      <button
        type="button"
        className={transportButton}
        disabled={busy}
        onClick={() => {
          setOpen(true);
          setConfirmed(false);
        }}
      >
        {kind === 'source' ? 'Review source again…' : 'Start another attempt…'}
      </button>
      {open && (
        <fieldset disabled={busy} className="min-w-0 space-y-3 rounded-xl border border-edge p-3">
          <legend className="font-semibold">
            {kind === 'source'
              ? 'Keep an earlier review and start a new one'
              : 'Keep the original and start another review'}
          </legend>
          <p className="text-sm">
            Your documents, earlier source review, booking edits and any original save remain kept. A new entry starts
            with unchecked source choices and fresh booking details. You can read earlier edits alongside it.
          </p>
          <label className="flex gap-2 text-sm">
            <input type="checkbox" checked={confirmed} onChange={(e) => setConfirmed(e.target.checked)} />I want a
            separate review entry and understand earlier work stays read only.
          </label>
          <div className="flex flex-wrap gap-2">
            <button type="button" className={transportButton} onClick={() => setOpen(false)}>
              Keep this entry
            </button>
            <button type="button" className={transportButton} disabled={!confirmed} onClick={() => void proceed()}>
              Create separate review entry
            </button>
          </div>
        </fieldset>
      )}
    </div>
  );
}
