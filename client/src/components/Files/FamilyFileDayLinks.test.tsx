import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { buildDay, buildTripFile } from '../../../tests/helpers/factories';
import { installPlannerFileCommandPort, type PlannerFileCommandPort } from '../../repo/plannerFileCommandPort';
import type { TranslationFn } from '../../types';
import { FamilyFileDayLinks } from './FamilyFileDayLinks';
let release: (() => void) | undefined;
afterEach(() => release?.());
const t: TranslationFn = (key, args) => (key === 'dayplan.dayN' ? `Day ${args?.n}` : key);
function fixture(linked = false, install = true, canEdit = () => true) {
  const addLink = vi.fn<PlannerFileCommandPort['addLink']>().mockResolvedValue(),
    removeLinkTo = vi.fn<PlannerFileCommandPort['removeLinkTo']>().mockResolvedValue(),
    refresh = vi.fn(),
    onError = vi.fn();
  const port = { addLink, removeLinkTo } as unknown as PlannerFileCommandPort;
  if (install) release = installPlannerFileCommandPort(port);
  const file = buildTripFile({ id: 11, trip_id: 4, family_linked_day_ids: linked ? [8] : [] }),
    days = [buildDay({ id: 8, day_number: 1 }), buildDay({ id: 9, day_number: 2, title: 'Museum' })];
  render(<FamilyFileDayLinks {...{ file, days, t, refresh, onError, canEdit }} />);
  return { addLink, removeLinkTo, refresh, onError };
}
it('keeps standalone and prior profiles free of the Family companion', () => {
  release = undefined;
  fixture(false, false);
  expect(screen.queryByRole('group')).toBeNull();
});
it('adds an explicit day through the retained command and awaits refresh', async () => {
  const f = fixture();
  fireEvent.click(screen.getByRole('button', { name: 'Day 2 — Museum' }));
  await waitFor(() => expect(f.refresh).toHaveBeenCalledOnce());
  expect(f.addLink).toHaveBeenCalledExactlyOnceWith(4, 11, { day_id: 9 });
  expect(f.removeLinkTo).not.toHaveBeenCalled();
});
it('removes only the selected observed day link', async () => {
  const f = fixture(true);
  expect(screen.getByRole('button', { name: 'Day 1' })).toHaveAttribute('aria-pressed', 'true');
  fireEvent.click(screen.getByRole('button', { name: 'Day 1' }));
  await waitFor(() => expect(f.refresh).toHaveBeenCalledOnce());
  const [trip, file, matches] = f.removeLinkTo.mock.calls[0];
  expect([trip, file]).toEqual([4, 11]);
  expect(matches({ day_id: 8 } as never)).toBe(true);
  expect(matches({ day_id: 9 } as never)).toBe(false);
  expect(matches({ reservation_id: 8 } as never)).toBe(false);
  expect(f.addLink).not.toHaveBeenCalled();
});
it('holds further selections until the original attempt finishes', async () => {
  const f = fixture();
  let finish!: () => void;
  f.addLink.mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        finish = resolve;
      })
  );
  fireEvent.click(screen.getByRole('button', { name: 'Day 1' }));
  for (const button of screen.getAllByRole('button')) expect(button).toBeDisabled();
  fireEvent.click(screen.getByRole('button', { name: 'Day 2 — Museum' }));
  expect(f.addLink).toHaveBeenCalledOnce();
  await act(async () => finish());
  expect(screen.getByRole('button', { name: 'Day 1' })).toBeEnabled();
});
it('surfaces refusal without publishing a successful attachment', async () => {
  const f = fixture();
  const error = Error('The selected attachment is not in this Trip.');
  f.addLink.mockRejectedValueOnce(error);
  fireEvent.click(screen.getByRole('button', { name: 'Day 1' }));
  await waitFor(() => expect(f.onError).toHaveBeenCalledWith(error));
  expect(f.refresh).not.toHaveBeenCalled();
  expect(screen.getByRole('button', { name: 'Day 1' })).toHaveAttribute('aria-pressed', 'false');
});

it('rechecks day attachment permission after an enabled render', () => {
  let allowed = true;
  const f = fixture(false, true, () => allowed);
  const target = screen.getByRole('button', { name: 'Day 1' });
  expect(target).toBeEnabled();
  allowed = false;
  fireEvent.click(target);
  expect(f.addLink).not.toHaveBeenCalled();
  expect(f.removeLinkTo).not.toHaveBeenCalled();
  expect(f.refresh).not.toHaveBeenCalled();
});
