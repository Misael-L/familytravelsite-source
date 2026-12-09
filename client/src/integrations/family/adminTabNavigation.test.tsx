import { useState } from 'react';
import { useLocation } from 'react-router';
import { afterEach, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen } from '../../../tests/helpers/render';
import { useAdminTabNavigation } from './adminTabNavigation';
const options = { supabasePlane: true, mcpEnabled: false, devMode: false };
function Tabs() {
  const [tab, select] = useAdminTabNavigation(options);
  return (
    <>
      <p role="status">{tab}</p>
      <button onClick={() => select('export')}>Export tab</button>
      <button onClick={() => select('users')}>Users tab</button>
      <button onClick={() => select('plugins')}>Hidden tab</button>
    </>
  );
}
function Harness() {
  const [live, setLive] = useState(true);
  const location = useLocation();
  return (
    <>
      <div data-testid="location">{location.pathname + location.search}</div>
      <button onClick={() => setLive((v) => !v)}>Remount</button>
      {live && <Tabs />}
    </>
  );
}
afterEach(cleanup);
it.each(['plugins', 'backup', 'github', 'unknown', 'https://outside.invalid'])(
  'refuses hidden or unknown tab %s',
  (tab) => {
    render(<Harness />, { initialEntries: ['/admin?tab=' + encodeURIComponent(tab)] });
    expect(screen.getByRole('status')).toHaveTextContent('users');
  }
);
it('keeps a validated export selection across private-page unmount and remount', () => {
  render(<Harness />, { initialEntries: ['/admin?keep=1'] });
  fireEvent.click(screen.getByText('Export tab'));
  expect(screen.getByTestId('location')).toHaveTextContent('/admin?keep=1&tab=export');
  fireEvent.click(screen.getByText('Remount'));
  fireEvent.click(screen.getByText('Remount'));
  expect(screen.getByRole('status')).toHaveTextContent('export');
  fireEvent.click(screen.getByText('Hidden tab'));
  expect(screen.getByRole('status')).toHaveTextContent('export');
  fireEvent.click(screen.getByText('Users tab'));
  expect(screen.getByTestId('location')).toHaveTextContent('/admin?keep=1');
});
it('opens the existing export tab directly from its URL', () => {
  render(<Harness />, { initialEntries: ['/admin?tab=export'] });
  expect(screen.getByRole('status')).toHaveTextContent('export');
});
