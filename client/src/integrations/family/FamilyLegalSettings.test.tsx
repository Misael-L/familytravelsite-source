import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { buildSettings } from '../../../tests/helpers/factories';
import { render, screen } from '../../../tests/helpers/render';
import { resetAllStores, seedStore } from '../../../tests/helpers/store';
import MSettings from '../../mobile/screens/settings/MSettings';
import SettingsPage from '../../pages/SettingsPage';
import { useSettingsStore } from '../../store/settingsStore';
import * as runtime from './runtime';
import { FAMILY_SOURCE_URL } from './sourceOffer';

vi.mock('../../pages/settings/useSettings', () => ({
  useSettings: () => ({
    hasPlugins: false,
    hasIntegrations: false,
    appVersion: 'family-local',
    activeTab: 'display',
    setActiveTab: () => {},
    managed: true,
  }),
}));

beforeEach(() => {
  resetAllStores();
  seedStore(useSettingsStore, { settings: buildSettings({ language: 'en' }) });
  vi.spyOn(runtime, 'isFamilyFrontendActive').mockReturnValue(true);
});
afterEach(() => vi.restoreAllMocks());

describe('Family Settings source and legal access', () => {
  it.each([
    ['desktop', SettingsPage],
    ['phone', MSettings],
  ] as const)('%s keeps the exact Family source offer and local license access', (_name, Component) => {
    render(<Component />, { initialEntries: ['/settings'] });
    expect(screen.getByRole('link', { name: 'vfamily-local' })).toHaveAttribute('href', FAMILY_SOURCE_URL);
    const licenses = screen.getByRole('link', { name: 'Licenses and credits' });
    expect(licenses).toHaveAttribute('href', '/legal/index.html');
    expect(licenses).toHaveAttribute('rel', 'noopener noreferrer');
    expect(licenses).toHaveAttribute('target', '_blank');
  });
  it('phone stock mode retains its upstream source and hides Family-only links', () => {
    vi.mocked(runtime.isFamilyFrontendActive).mockReturnValue(false);
    render(<MSettings />, { initialEntries: ['/settings'] });
    expect(screen.getByRole('link', { name: 'vfamily-local' })).toHaveAttribute(
      'href',
      'https://github.com/liketrek/TREK'
    );
    expect(screen.queryByRole('link', { name: 'Licenses and credits' })).not.toBeInTheDocument();
  });
  it('uses the Spanish Family label', async () => {
    seedStore(useSettingsStore, { settings: buildSettings({ language: 'es' }) });
    render(<MSettings />, { initialEntries: ['/settings'] });
    expect(await screen.findByRole('link', { name: 'Licencias y créditos' })).toHaveAttribute(
      'href',
      '/legal/index.html'
    );
  });
});
