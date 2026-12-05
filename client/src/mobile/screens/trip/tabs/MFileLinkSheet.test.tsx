import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, expect, it, vi } from 'vitest';
import { buildDay, buildTripFile } from '../../../../../tests/helpers/factories';
import { installPlannerFileCommandPort, type PlannerFileCommandPort } from '../../../../repo/plannerFileCommandPort';
import type { TripPlanner } from '../MTripShell';
import MFileLinkSheet from './MFileLinkSheet';
const toggle = vi.hoisted(() => vi.fn().mockResolvedValue(undefined));
vi.mock('../../../../components/Files/fileActions', () => ({ PHONE_FILE_LINK_RULES: {}, toggleFileLink: toggle }));
vi.mock('../../../components/MSheet', () => ({
  default: ({ children }: { children: ReactNode }) => <div>{children}</div>,
}));
let release: (() => void) | undefined;
afterEach(() => {
  release?.();
  release = undefined;
  vi.clearAllMocks();
});
function fixture(allowed = true) {
  const refresh = vi.fn().mockResolvedValue(undefined),
    onError = vi.fn();
  const addLink = vi.fn().mockResolvedValue(undefined),
    removeLinkTo = vi.fn().mockResolvedValue(undefined);
  release = installPlannerFileCommandPort({ addLink, removeLinkTo } as unknown as PlannerFileCommandPort);
  const can = vi.fn(() => allowed);
  const planner = {
    t: (key: string) => key,
    tripId: 4,
    trip: { id: 4 },
    places: [{ id: 1, name: 'Museum' }],
    reservations: [{ id: 2, title: 'Hotel', type: 'hotel' }],
    days: [buildDay({ id: 8, day_number: 1 })],
    TRANSPORT_TYPES: new Set(),
    tripActions: { loadFiles: refresh },
    toast: { error: onError },
    can,
  } as unknown as TripPlanner;
  const file = buildTripFile({ trip_id: 4, family_linked_day_ids: [] });
  const props = { planner, file, onClose: vi.fn() };
  const view = render(<MFileLinkSheet {...props} />);
  return { can, planner, props, view, refresh, addLink, removeLinkTo };
}
it('disables every attachment kind while the planner refreshes', () => {
  const f = fixture(false);
  expect(screen.getByRole('button', { name: 'Museum' })).toBeDisabled();
  expect(screen.getByRole('button', { name: 'Hotel' })).toBeDisabled();
  expect(screen.getByRole('button', { name: 'dayplan.dayN' })).toBeDisabled();
  fireEvent.click(screen.getByRole('button', { name: 'Museum' }));
  expect(toggle).not.toHaveBeenCalled();
  expect(f.addLink).not.toHaveBeenCalled();
});
it('follows permission when refreshed rows become editable', async () => {
  const f = fixture(false);
  f.can.mockReturnValue(true);
  f.view.rerender(<MFileLinkSheet {...f.props} />);
  const target = screen.getByRole('button', { name: 'Museum' });
  expect(target).toBeEnabled();
  fireEvent.click(target);
  await waitFor(() => expect(f.refresh).toHaveBeenCalledOnce());
  expect(toggle).toHaveBeenCalledOnce();
});
it('rechecks permission after the enabled render', () => {
  const f = fixture();
  const target = screen.getByRole('button', { name: 'Museum' });
  expect(target).toBeEnabled();
  f.can.mockReturnValue(false);
  fireEvent.click(target);
  expect(toggle).not.toHaveBeenCalled();
  expect(f.refresh).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'dayplan.dayN' }));
  expect(f.addLink).not.toHaveBeenCalled();
});
