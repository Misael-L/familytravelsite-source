import { useMemo, useState } from 'react';
import type { BookingImportSaveReference } from './bookingImportSaveBinding';
import { FamilyImportNativeEditor } from './FamilyImportNativeEditor';
import { FamilyImportSourceReview } from './FamilyImportSourceReview';
import type { ImportNativeEditorPort } from './importNativeEditorPort';
import type { ImportSourceReviewPort } from './importSourceReviewPort';
type Props = { source: ImportSourceReviewPort; editor: ImportNativeEditorPort; tripId: string | number };
/** Candidate source → native details → exact-operation recovery flow, shared by both viewport sizes. */
export function FamilyImportReviewWorkspace(props: Props) {
  const key = useMemo(
    () => ({ trip: props.tripId, source: props.source, editor: props.editor, key: crypto.randomUUID() }),
    [props.tripId, props.source, props.editor]
  );
  return <Workspace key={key.key} {...props} />;
}
function Workspace({ source, editor, tripId }: Props) {
  const [selected, setSelected] = useState<BookingImportSaveReference | null>(null),
    [sourceStart, setSourceStart] = useState<BookingImportSaveReference | undefined>(),
    [revision, setRevision] = useState(0);
  return selected ? (
    <FamilyImportNativeEditor
      port={editor}
      tripId={tripId}
      reference={selected}
      onContinueReview={(ref) => {
        setSourceStart(ref);
        setSelected(null);
        setRevision((v) => v + 1);
      }}
      onClose={() => {
        setSourceStart(undefined);
        setSelected(null);
        setRevision((v) => v + 1);
      }}
    />
  ) : (
    <FamilyImportSourceReview
      key={revision}
      port={source}
      tripId={tripId}
      initialReference={sourceStart}
      onContinue={async (ref) => setSelected(ref)}
    />
  );
}
