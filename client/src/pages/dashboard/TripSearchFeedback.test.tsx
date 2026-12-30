import { render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { TripSearchFeedback } from './TripSearchFeedback';
vi.mock('../../i18n', () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
const search = { active: true, query: 'Café', placeSearchStatus: 'ready' };
it.each(['loading', 'refreshing', 'unavailable', 'idle'] as const)('does not claim no matches while %s', (status) => {
  render(<TripSearchFeedback search={{ ...search, placeSearchStatus: status } as never} count={0} />);
  expect(screen.queryByText('dashboard.search.empty')).toBeNull();
  expect(screen.getByRole('status')).toBeVisible();
});
it('shows no matches only after a completed place search', () => {
  render(<TripSearchFeedback search={search as never} count={0} />);
  expect(screen.getByText('dashboard.search.empty')).toBeVisible();
});
it('does not obscure matching results', () => {
  const { container } = render(<TripSearchFeedback search={search as never} count={1} />);
  expect(container.textContent).toBe('');
});
