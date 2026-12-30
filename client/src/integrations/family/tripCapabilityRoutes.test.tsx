import { Route, Routes } from 'react-router';
import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '../../../tests/helpers/render';
import JoinTripPage from '../../pages/JoinTripPage';
import SharedTripPage from '../../pages/SharedTripPage';
const legacy = vi.hoisted(() => vi.fn());
vi.mock('./tripSharingQualification', () => ({ tripSharingEditorSelected: () => false }));
vi.mock('./FamilyTripInvitationPage', () => ({
  FamilyTripInvitationPage: () => <p role="status">Family invitation reader</p>,
}));
vi.mock('./FamilyPublicTripPage', () => ({ FamilyPublicTripPage: () => <p role="status">Family public reader</p> }));
vi.mock('../../pages/join/useJoinTrip', () => ({
  useJoinTrip: () => {
    legacy();
    throw Error('Unexpected legacy invitation');
  },
}));
vi.mock('../../pages/sharedTrip/useSharedTrip', () => ({
  useSharedTrip: () => {
    legacy();
    throw Error('Unexpected legacy public reader');
  },
}));
afterEach(() => {
  cleanup();
  vi.unstubAllEnvs();
  legacy.mockClear();
});
for (const route of ['join', 'shared'])
  for (const prefix of ['pr1_', 'ti1_'])
    it(`${route}/${prefix} never sends either new capability into a legacy reader with the profile off`, () => {
      vi.stubEnv('VITE_FAMILY_PUBLIC_TRIP_READ_QUALIFICATION', '');
      render(
        <Routes>
          <Route path="/join/:token" element={<JoinTripPage />} />
          <Route path="/shared/:token" element={<SharedTripPage />} />
        </Routes>,
        { initialEntries: ['/' + route + '/' + prefix + 'A'.repeat(43)] }
      );
      expect(screen.getByRole('status')).toHaveTextContent(
        route === 'join' ? 'Family invitation reader' : 'Family public reader'
      );
      expect(legacy).not.toHaveBeenCalled();
    });
