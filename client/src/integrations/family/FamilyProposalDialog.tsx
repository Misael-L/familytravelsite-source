import { useEffect, useEffectEvent, useState } from 'react';
import { useToast } from '../../components/shared/Toast';
import type { Trip } from '../../types';
import { FamilyNewTripDialog } from './FamilyNewTripDialog';
import { FamilyTripMetadataDialog } from './FamilyTripMetadataEditor';
import FamilyProposalVoteModal from './legacy/components/Trips/FamilyProposalVoteModal';
import FamilyProposeTripModal from './legacy/components/Trips/FamilyProposeTripModal';
import {
  hubPencilAction,
  indexOpenProposalsByTripId,
  listOpenTripProposals,
} from './legacy/data/supabase/tripProposals';
import { TranslationProvider, useTranslation } from './legacy/i18n';
import { newTripDialogSelected } from './newTripCommandQualification';
import { familyAuthStore, familyFrontend } from './repository';
import { tripMetadataEditorSelected } from './tripMetadataCommandQualification';
type FamilyProposalDialogProps = {
  open: boolean;
  trip?: Pick<Trip, 'id'> | null;
  onClose: () => void;
  wideCreate?: boolean;
};

export function FamilyProposalDialog(props: FamilyProposalDialogProps) {
  return (
    <TranslationProvider>
      <ProposalDialog {...props} />
    </TranslationProvider>
  );
}
function ProposalDialog({ open, trip, onClose, wideCreate }: FamilyProposalDialogProps) {
  const familyId = familyAuthStore((s) => s.familyId),
    personId = familyAuthStore((s) => s.personId);
  const [action, setAction] = useState<
    | { kind: 'create'; proposalId?: never; tripId?: never }
    | { kind: 'published'; tripId: string; proposalId?: never }
    | { kind: 'edit' | 'vote'; proposalId: string; tripId: string }
    | null
  >(null);
  const toast = useToast(),
    { t } = useTranslation();
  const tripId = trip?.id;
  const reportPublished = useEffectEvent(() => {
    toast.error(t('dashboard.toast.editPublished'));
    onClose();
  });
  const reportFailure = useEffectEvent((error: unknown) => {
    toast.error(error instanceof Error ? error.message : t('common.unknownError'));
    onClose();
  });
  useEffect(() => {
    let alive = true;
    setAction(null);
    if (!open || !familyId) return;
    if (tripId == null) {
      setAction({ kind: 'create' });
      return;
    }
    void familyFrontend
      .tripUuid(tripId)
      .then(async (tripId) => {
        if (!alive) return;
        const proposals = await listOpenTripProposals(familyId);
        const next = hubPencilAction(tripId, personId, indexOpenProposalsByTripId(proposals));
        if (!alive) return;
        if (next.kind === 'published') {
          if (tripMetadataEditorSelected()) {
            setAction({ kind: 'published', tripId });
            return;
          }
          reportPublished();
          return;
        }
        setAction({ ...next, tripId });
      })
      .catch((error) => {
        if (alive) reportFailure(error);
      });
    return () => {
      alive = false;
    };
  }, [open, tripId, familyId, personId]);
  const submitted = (changedTripId: string) => {
    // A pre-submit enriched list can still be loading while the dialog saves.
    // Retire it before dashboard listeners request the confirmed post-save list.
    familyFrontend.invalidate(changedTripId);
    window.dispatchEvent(new CustomEvent('family:trips-changed'));
    onClose();
  };
  if (!open || !action) return null;
  if (action.kind === 'create' && newTripDialogSelected())
    return <FamilyNewTripDialog onClose={onClose} onSubmitted={submitted} />;
  if (action.kind === 'published' && trip)
    return <FamilyTripMetadataDialog key={trip.id} tripId={trip.id} phone={!wideCreate} onClose={onClose} />;
  return action.kind === 'vote' ? (
    <FamilyProposalVoteModal
      isOpen
      proposalId={action.proposalId}
      familyId={familyId}
      personId={personId}
      onClose={onClose}
      onDecided={() => submitted(action.tripId)}
    />
  ) : (
    <FamilyProposeTripModal
      isOpen
      familyId={familyId}
      personId={personId}
      wideCreate={wideCreate && action.kind === 'create'}
      editingProposalId={action.proposalId}
      editingTripId={action.tripId}
      onClose={onClose}
      onSubmitted={submitted}
    />
  );
}
