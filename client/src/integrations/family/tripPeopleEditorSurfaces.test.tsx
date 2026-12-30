import { beforeEach, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '../../../tests/helpers/render';
import TripMembersModal from '../../components/Trips/TripMembersModal';
import MTripSettingsSheet from '../../mobile/screens/trip/sheets/MTripSettingsSheet';
const fixture = vi.hoisted(() => ({
  refresh: vi.fn(),
  legacy: vi.fn(),
  confirmed: undefined as undefined | (() => unknown),
}));
vi.mock('./tripSharingQualification', () => ({ tripSharingEditorSelected: () => true }));
vi.mock('./FamilyTripSharingEditor', () => ({
  FamilyTripSharingEditor: (p: { phone?: boolean; purpose?: string }) => (
    <div
      data-phone={!!p.phone}
      role="group"
      aria-label={p.purpose === 'trip_invite' ? 'Family invitation editor' : 'Family sharing editor'}
    />
  ),
}));
vi.mock('./tripPeopleReadQualification', () => ({ tripPeopleReadSelected: () => true }));
vi.mock('./FamilyTripPeopleEditor', () => ({
  FamilyTripPeopleEditor: (p: { tripId: number; phone?: boolean; onMembersChanged: () => unknown }) => {
    fixture.confirmed = p.onMembersChanged;
    return (
      <div role="group" aria-label="Family people editor" data-trip={p.tripId} data-phone={!!p.phone}>
        <button onClick={() => void p.onMembersChanged()}>Confirm people</button>
      </div>
    );
  },
}));
vi.mock('../../components/Trips/useTripShare', () => ({
  SHARE_OPTIONS: [],
  SHARE_SECTIONS: [],
  useShareLink: () => ({}),
  useTripInviteLink: () => ({}),
  useTripMembers: () => ({
    loading: false,
    realMembers: [],
    guests: [],
    canManageMembers: false,
    canManageShare: false,
    isCurrentOwner: false,
    refreshMembers: fixture.refresh,
    add: fixture.legacy,
    remove: fixture.legacy,
    addGuest: fixture.legacy,
    transfer: fixture.legacy,
  }),
}));
vi.mock('../../components/Trips/useTripJournalLink', () => ({ useTripJournalSectionVisible: () => false }));
vi.mock('../../components/Trips/TripJournalLinkSection', () => ({ TripJournalLinkSection: () => null }));
beforeEach(() => {
  fixture.refresh.mockReset().mockResolvedValue(undefined);
  fixture.legacy.mockReset();
});
for (const phone of [false, true])
  it(`routes ${phone ? 'phone' : 'desktop'} through the shared editor and fenced roster refresh`, async () => {
    const r = render(
      phone ? (
        <MTripSettingsSheet open tripId={27} onClose={() => {}} />
      ) : (
        <TripMembersModal isOpen tripId={27} tripTitle="Scoped trip" onClose={() => {}} />
      )
    );
    expect(screen.getByRole('group', { name: 'Family people editor' })).toHaveAttribute('data-trip', '27');
    expect(screen.getByRole('group', { name: 'Family people editor' })).toHaveAttribute('data-phone', String(phone));
    fireEvent.click(screen.getByRole('button', { name: 'Confirm people' }));
    await waitFor(() => expect(fixture.refresh).toHaveBeenCalledOnce());
    expect(fixture.legacy).not.toHaveBeenCalled();
    if (!phone) fireEvent.click(screen.getByRole('button', { name: 'Sharing' }));
    expect(screen.getByRole('group', { name: 'Family sharing editor' })).toHaveAttribute('data-phone', String(phone));
    expect(screen.getByRole('group', { name: 'Family invitation editor' })).toHaveAttribute(
      'data-phone',
      String(phone)
    );
    r.rerender(
      phone ? (
        <MTripSettingsSheet open={false} tripId={27} onClose={() => {}} />
      ) : (
        <TripMembersModal isOpen={false} tripId={27} tripTitle="Scoped trip" onClose={() => {}} />
      )
    );
    expect(screen.queryByRole('group', { name: 'Family people editor' })).not.toBeInTheDocument();
    expect(screen.queryByRole('group', { name: 'Family sharing editor' })).not.toBeInTheDocument();
  });
