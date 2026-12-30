import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import FamilyRecoveryPage from './FamilyRecoveryPage';
const s = vi.hoisted(() => ({
  create: vi.fn(),
  logout: vi.fn(),
  offline: false,
  privateEnd: undefined as (() => void) | undefined,
  actor: undefined as (() => void) | undefined,
}));
vi.mock('../../store/authStore', () => ({ useAuthStore: { getState: () => ({ logout: s.logout }) } }));
vi.mock('./tripGovernanceRecovery', () => ({
  createTripGovernanceRecovery: (...args: unknown[]) => s.create(...args),
  recoveryExportDownloadSupported: (job: { schemaVersion: number }) =>
    job.schemaVersion >= 14 && job.schemaVersion <= 25,
}));
vi.mock('../../hooks/useNetworkMode', () => ({ useNetworkMode: () => ({ offline: s.offline }) }));
vi.mock('./actorContext', () => ({
  onFamilyActorChange: (f: () => void) => {
    s.actor = f;
    return () => {};
  },
}));
vi.mock('../../db/privateSessionEvents', () => ({
  onPrivateSessionEnd: (f: () => void) => {
    s.privateEnd = f;
    return () => {};
  },
}));
let live: boolean;
let c: {
  current: ReturnType<typeof vi.fn>;
  retire: ReturnType<typeof vi.fn>;
  snapshot: ReturnType<typeof vi.fn>;
  jobs: ReturnType<typeof vi.fn>;
  inspect: ReturnType<typeof vi.fn>;
  archive: ReturnType<typeof vi.fn>;
  download: ReturnType<typeof vi.fn>;
};
beforeEach(() => {
  live = true;
  s.logout.mockReset().mockResolvedValue(undefined);
  s.offline = false;
  s.actor = s.privateEnd = undefined;
  Object.defineProperty(document, 'visibilityState', { value: 'visible', configurable: true });
  c = {
    current: vi.fn(() => live),
    retire: vi.fn(() => {
      live = false;
    }),
    snapshot: vi.fn(async () => ({
      items: [{ key: 'original', label: 'Sharing or invitation request', phase: 'attempted', canCheck: true }],
      otherSaved: 2,
      drafts: 1,
    })),
    jobs: vi.fn(async () => ({
      familyId: 'family',
      canManage: true,
      jobs: [{ id: 'job', status: 'completed', schemaVersion: 25 }],
    })),
    inspect: vi.fn(async () => 'committed'),
    archive: vi.fn(async () => {}),
    download: vi.fn(async () => {}),
  };
  s.create.mockReset().mockImplementation(() => c);
});
afterEach(() => vi.restoreAllMocks());
it('shows retained work and existing exports without checking results automatically', async () => {
  render(<FamilyRecoveryPage />);
  expect(await screen.findByText('Sharing or invitation request')).toBeVisible();
  expect(await screen.findByRole('button', { name: 'Download saved export' })).toBeEnabled();
  expect(screen.getByText(/other saved item/)).toBeVisible();
  expect(c.inspect).not.toHaveBeenCalled();
  expect(
    screen.queryByRole('button', { name: /retry|cancel request|create trip|request export/i })
  ).not.toBeInTheDocument();
});
it('only checks the clicked original and explains that it remains retained', async () => {
  render(<FamilyRecoveryPage />);
  const button = await screen.findByRole('button', { name: 'Check result' });
  await waitFor(() => expect(button).toBeEnabled());
  fireEvent.click(button);
  expect(await screen.findByText('Result confirmed. Your original request is still retained.')).toBeVisible();
  expect(c.inspect).toHaveBeenCalledExactlyOnceWith('original');
  expect(c.archive).not.toHaveBeenCalled();
});
it('disables network checks while offline but retains local archive access', async () => {
  s.offline = true;
  render(<FamilyRecoveryPage />);
  await screen.findByText('Sharing or invitation request');
  await waitFor(() => expect(screen.getByRole('button', { name: 'Download original work' })).toBeEnabled());
  expect(screen.getByRole('button', { name: 'Check result' })).toBeDisabled();
  fireEvent.click(screen.getByRole('button', { name: 'Download original work' }));
  await waitFor(() => expect(c.archive).toHaveBeenCalledOnce());
});
it.each(['actor', 'privateEnd', 'hidden'] as const)(
  'clears retained details after %s retirement and keeps refresh usable',
  async (kind) => {
    render(<FamilyRecoveryPage />);
    await screen.findByText('Sharing or invitation request');
    await waitFor(() => expect(screen.getByRole('button', { name: 'Check result' })).toBeEnabled());
    await act(async () => {
      if (kind === 'hidden') {
        Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true });
        document.dispatchEvent(new Event('visibilitychange'));
      } else s[kind]?.();
    });
    expect(screen.queryByText('Sharing or invitation request')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Download saved export' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Refresh recovery' })).toBeEnabled();
  }
);
it('keeps archive access when saved exports are unavailable', async () => {
  c.jobs.mockRejectedValue(Error('backend unavailable'));
  render(<FamilyRecoveryPage />);
  expect(await screen.findByText(/Saved exports are unavailable/)).toBeVisible();
  expect(screen.getByRole('button', { name: 'Download original work' })).toBeEnabled();
});
it('does not publish an in-flight result after unmount', async () => {
  let done!: (v: string) => void;
  c.inspect.mockReturnValue(
    new Promise<string>((resolve) => {
      done = resolve;
    })
  );
  const view = render(<FamilyRecoveryPage />);
  const button = await screen.findByRole('button', { name: 'Check result' });
  await waitFor(() => expect(button).toBeEnabled());
  fireEvent.click(button);
  await waitFor(() => expect(c.inspect).toHaveBeenCalledOnce());
  view.unmount();
  await act(async () => done('committed'));
  expect(c.retire).toHaveBeenCalled();
  expect(screen.queryByText(/Result confirmed/)).not.toBeInTheDocument();
});

it('keeps unsupported existing export formats visible without a misleading download action', async () => {
  c.jobs.mockResolvedValue({
    familyId: 'family',
    canManage: true,
    jobs: [{ id: 'older', status: 'completed', schemaVersion: 13 }],
  });
  render(<FamilyRecoveryPage />);
  expect(await screen.findByText('This saved export is preserved for the full editor.')).toBeVisible();
  expect(screen.queryByRole('button', { name: 'Download saved export' })).not.toBeInTheDocument();
  expect(c.download).not.toHaveBeenCalled();
});

it('allows sign-out when recovery cannot open', async () => {
  s.create.mockImplementation(() => {
    throw Error('Recovery unavailable');
  });
  render(<FamilyRecoveryPage />);
  await screen.findByText(/Recovery needs the original signed-in account/);
  const button = screen.getByRole('button', { name: 'Sign out' });
  await waitFor(() => expect(button).toBeEnabled());
  fireEvent.click(button);
  await waitFor(() => expect(s.logout).toHaveBeenCalledOnce());
});
it('allows sign-out after private recovery context retirement', async () => {
  render(<FamilyRecoveryPage />);
  await screen.findByText('Sharing or invitation request');
  await act(async () => {
    s.privateEnd?.();
  });
  fireEvent.click(screen.getByRole('button', { name: 'Sign out' }));
  await waitFor(() => expect(s.logout).toHaveBeenCalledOnce());
});

it('lets a retired in-flight check yield to sign-out without clearing the new action', async () => {
  let checked!: (v: string) => void, signedOut!: () => void;
  c.inspect.mockReturnValue(
    new Promise<string>((r) => {
      checked = r;
    })
  );
  s.logout.mockReturnValue(
    new Promise<void>((r) => {
      signedOut = r;
    })
  );
  render(<FamilyRecoveryPage />);
  const button = await screen.findByRole('button', { name: 'Check result' });
  await waitFor(() => expect(button).toBeEnabled());
  fireEvent.click(button);
  await waitFor(() => expect(c.inspect).toHaveBeenCalledOnce());
  await act(async () => {
    s.privateEnd?.();
  });
  fireEvent.click(screen.getByRole('button', { name: 'Sign out' }));
  await waitFor(() => expect(s.logout).toHaveBeenCalledOnce());
  await act(async () => {
    checked('committed');
  });
  expect(screen.getByRole('button', { name: 'Sign out' })).toBeDisabled();
  expect(screen.queryByText(/Result confirmed/)).not.toBeInTheDocument();
  await act(async () => {
    signedOut();
  });
});

it('explains current export denial while retaining local archive access', async () => {
  c.jobs.mockResolvedValue({ familyId: 'family', canManage: false, jobs: [] });
  render(<FamilyRecoveryPage />);
  expect(await screen.findByText('Your current access does not allow Family exports.')).toBeVisible();
  expect(screen.queryByText(/Saved exports are unavailable/)).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Download saved export' })).not.toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Download original work' })).toBeEnabled();
});
