import userEvent from '@testing-library/user-event';

import MapSettingsTab from '../../src/components/Settings/MapSettingsTab';
import MSettingsMap from '../../src/mobile/screens/settings/MSettingsMap';
import { useAuthStore } from '../../src/store/authStore';
import { useSettingsStore } from '../../src/store/settingsStore';
import { buildSettings, buildUser } from '../helpers/factories';
import { render, screen, waitFor } from '../helpers/render';
import { resetAllStores, seedStore } from '../helpers/store';

vi.mock('../../src/components/Map/MapView', () => ({ MapView: () => null }));
vi.mock('../../src/components/Map/glLazy', () => ({
  GlMapPreviewMapbox: () => null,
  GlMapPreviewMaplibre: () => null,
}));
vi.mock('../../src/utils/webgl', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../src/utils/webgl')>()),
  hasWebGL: () => true,
}));

const MAPBOX = 'mapbox://styles/family/saved';
const MAPLIBRE = 'https://tiles.openfreemap.org/styles/bright';
const updateSettings = vi.fn();

beforeEach(() => {
  resetAllStores();
  updateSettings.mockReset().mockResolvedValue(undefined);
  seedStore(useAuthStore, { user: buildUser(), isAuthenticated: true, managed: false });
  seedStore(useSettingsStore, {
    settings: buildSettings({
      map_provider: 'mapbox-gl',
      mapbox_style: MAPBOX,
      maplibre_style: MAPLIBRE,
    }),
    updateSettings,
  });
});

describe.each([
  { shell: 'desktop', Component: MapSettingsTab },
  { shell: 'phone', Component: MSettingsMap },
])('$shell provider settings', ({ Component }) => {
  it('recalls separate saved styles and saves only the selected provider', async () => {
    const user = userEvent.setup();
    render(<Component />);
    expect(screen.getByDisplayValue(MAPBOX)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /^MapLibre/ }));
    expect(screen.getByDisplayValue(MAPLIBRE)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /^Mapbox/ }));
    expect(screen.getByDisplayValue(MAPBOX)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /^MapLibre/ }));
    await user.click(screen.getByRole('button', { name: 'Save Map' }));

    await waitFor(() => expect(updateSettings).toHaveBeenCalledTimes(1));
    expect(updateSettings.mock.calls[0][0]).toMatchObject({
      map_provider: 'maplibre-gl',
      maplibre_style: MAPLIBRE,
    });
    expect(updateSettings.mock.calls[0][0]).not.toHaveProperty('mapbox_style');
  });

  it('leaves both GL styles untouched when saving the Leaflet provider', async () => {
    const user = userEvent.setup();
    render(<Component />);
    await user.click(screen.getByRole('button', { name: /^MapLibre/ }));
    await user.click(screen.getByRole('button', { name: /^Leaflet/ }));
    await user.click(screen.getByRole('button', { name: 'Save Map' }));

    await waitFor(() => expect(updateSettings).toHaveBeenCalledTimes(1));
    expect(updateSettings.mock.calls[0][0]).toMatchObject({ map_provider: 'leaflet' });
    expect(updateSettings.mock.calls[0][0]).not.toHaveProperty('mapbox_style');
    expect(updateSettings.mock.calls[0][0]).not.toHaveProperty('maplibre_style');
  });
});
