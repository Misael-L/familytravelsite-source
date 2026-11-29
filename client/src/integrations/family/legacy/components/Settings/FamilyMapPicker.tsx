import { Map } from 'lucide-react';
import React, { useMemo } from 'react';
import Section from '../../../../../components/Settings/Section';
import ToggleSwitch from '../../../../../components/Settings/ToggleSwitch';
import { useToast } from '../../../../../components/shared/Toast';
import { useTranslation } from '../../../../../i18n';
import { MSetCard } from '../../../../../mobile/screens/settings/MSettingsUi';
import { useSettingsStore } from '../../../../../store/settingsStore';
import {
  map3dEnabled,
  mapAntialiasEnabled,
  mapDisplayPatch,
  mapGlobeEnabled,
  mapTerrainEnabled,
} from '../../../../../utils/mapDisplaySettings';
import { mapEngineAvailable } from '../../../../../utils/mapDistribution';
import { captureFamilyActor } from '../../../actorContext';
import type { FamilyMapErrorKind } from '../../data/supabase/familyMaps';
import { useFamilyMapStore } from '../../store/familyMapStore';
import { FAMILY_MAP_OPTIONS, optionIsUsable, type FamilyMapOptionId } from '../Map/mapRegistry';
import { useEffectiveMapConfig } from '../Map/useEffectiveMapConfig';
import FamilyMapPreview, { FamilyMapBuildNotice } from './FamilyMapPreview';

function errorCopy(
  kind: FamilyMapErrorKind | null,
  fallback: string | null,
  t: (key: string) => string
): string | null {
  if (kind === 'missing_rpc') return t('settings.mapFamilyMissingBackend');
  if (kind === 'permission') return t('settings.mapFamilyPermissionError');
  if (kind === 'network') return t('settings.mapFamilyNetworkError');
  if (kind === 'save' || kind === 'load') return fallback || t('settings.mapFamilyLoadError');
  return fallback;
}

export default function FamilyMapPicker({ phone = false }: { phone?: boolean }): React.ReactElement {
  const { t } = useTranslation();
  const toast = useToast();
  const { settings, updateSettings } = useSettingsStore();
  const map = useEffectiveMapConfig();
  const Card = phone ? MSetCard : Section;
  const hydrated = useFamilyMapStore((s) => s.hydrated);
  const family = useFamilyMapStore((s) => s.settings);
  const saving = useFamilyMapStore((s) => s.saving);
  const error = useFamilyMapStore((s) => s.error);
  const errorKind = useFamilyMapStore((s) => s.errorKind);
  const selectOption = useFamilyMapStore((s) => s.selectOption);
  const enable3d = map3dEnabled(settings, map.engine);
  const quality = mapAntialiasEnabled(settings, map.engine);
  const globe = mapGlobeEnabled(settings, map.engine);
  const terrain = mapTerrainEnabled(settings, map.engine);
  const threeDLabel = t(map.engine === 'maplibre-gl' ? 'settings.mapTilted3d' : 'settings.map3dBuildings');
  const qualityLabel = t(map.engine === 'maplibre-gl' ? 'settings.mapSmoothEdges' : 'settings.mapHighQuality');

  const credentials = useMemo(
    () => ({
      mapbox: family?.mapboxPublicToken ?? null,
      carto: family?.cartoApiKey ?? null,
    }),
    [family?.mapboxPublicToken, family?.cartoApiKey]
  );
  const enabled = family?.enabledOptionIds ?? ['osm'];
  const usableOptions = FAMILY_MAP_OPTIONS.filter(
    (option) =>
      mapEngineAvailable(option.engine) && enabled.includes(option.id) && optionIsUsable(option.id, credentials)
  );
  const sourceLabel =
    map.source === 'member'
      ? t('settings.mapSource.member')
      : map.source === 'family'
        ? t('settings.mapSource.family')
        : t('settings.mapSource.builtin');
  const statusMessage = errorCopy(errorKind, error, t);

  const pick = async (id: FamilyMapOptionId | null) => {
    const actor = captureFamilyActor();
    try {
      await selectOption(id);
      if (actor.current()) toast.success(t('settings.toast.mapSaved'));
    } catch (err: unknown) {
      if (actor.current()) toast.error(err instanceof Error ? err.message : t('common.error'));
    }
  };

  const saveDeviceToggles = async (next3d: boolean, nextQuality: boolean) => {
    const actor = captureFamilyActor();
    const previous = mapDisplayPatch(map.engine, enable3d, quality);
    const patch = mapDisplayPatch(map.engine, next3d, nextQuality);
    try {
      await updateSettings(patch);
    } catch (err: unknown) {
      if (!actor.current()) return;
      useSettingsStore.setState(({ settings: current }) => ({
        settings: { ...current, ...previous },
      }));
      toast.error(err instanceof Error ? err.message : t('common.error'));
    }
  };

  const saveSurface = async (key: 'maplibre_globe_enabled' | 'maplibre_terrain_enabled', value: boolean) => {
    const actor = captureFamilyActor();
    const previous = settings[key];
    try {
      await updateSettings({ [key]: value });
    } catch (err: unknown) {
      if (!actor.current()) return;
      useSettingsStore.setState(({ settings: current }) => ({ settings: { ...current, [key]: previous } }));
      toast.error(err instanceof Error ? err.message : t('common.error'));
    }
  };

  return (
    <Card title={t('settings.map')} icon={Map}>
      <p className="text-caption text-content-muted">{t('settings.mapFamilyHint')}</p>
      <FamilyMapBuildNotice map={map} />
      <p className="text-caption text-content-muted">
        {t('settings.mapSource.label')}: {sourceLabel}
      </p>
      {statusMessage && (
        <p className="text-body text-danger" role="status">
          {statusMessage}
        </p>
      )}
      <div className="grid gap-2">
        {usableOptions.map((option) => {
          const active = map.optionId === option.id;
          const isFamilyDefault = family?.defaultOptionId === option.id;
          return (
            <button
              key={option.id}
              type="button"
              disabled={!hydrated || saving}
              onClick={() => void pick(option.id)}
              aria-label={t(option.labelKey)}
              aria-pressed={active}
              className={`flex items-start gap-3 rounded-lg border p-3 text-start ${
                active
                  ? 'border-edge bg-surface-secondary dark:border-edge dark:bg-inverse'
                  : 'border-edge dark:border-edge'
              }`}
            >
              <div>
                <div className="text-body font-medium text-content dark:text-inverse-text">{t(option.labelKey)}</div>
                <div className="text-caption text-content-muted">
                  {option.familyKey}
                  {isFamilyDefault ? ` · ${t('settings.mapFamilyDefaultOption')}` : ''}
                </div>
              </div>
            </button>
          );
        })}
      </div>
      {family?.selectedOptionId && (
        <button
          type="button"
          disabled={!hydrated || saving}
          onClick={() => void pick(null)}
          className="cursor-pointer border-none bg-transparent text-caption text-content-muted underline"
        >
          {t('settings.mapResetToFamily')}
        </button>
      )}
      {map.engine !== 'leaflet' && (
        <>
          <div className="flex items-start gap-3 rounded-lg border border-edge p-3 dark:border-edge">
            <div className="flex-1">
              <div className="text-body font-medium text-content dark:text-inverse-text">{threeDLabel}</div>
              <div className="mt-0.5 text-caption text-content-muted">{t('settings.mapDeviceLocalHint')}</div>
            </div>
            <ToggleSwitch
              label={threeDLabel}
              on={enable3d}
              onToggle={() => void saveDeviceToggles(!enable3d, quality)}
            />
          </div>
          <div className="flex items-start gap-3 rounded-lg border border-edge p-3 dark:border-edge">
            <div className="flex-1">
              <div className="text-body font-medium text-content dark:text-inverse-text">{qualityLabel}</div>
              <div className="mt-0.5 text-caption text-content-muted">{t('settings.mapDeviceLocalHint')}</div>
            </div>
            <ToggleSwitch
              label={qualityLabel}
              on={quality}
              onToggle={() => void saveDeviceToggles(enable3d, !quality)}
            />
          </div>
        </>
      )}
      {map.engine === 'maplibre-gl' && (
        <>
          {(
            [
              ['maplibre_globe_enabled', 'settings.mapGlobeView', globe],
              ['maplibre_terrain_enabled', 'settings.mapTerrainRelief', terrain],
            ] as const
          ).map(([key, label, on]) => (
            <div key={key} className="flex items-start gap-3 rounded-lg border border-edge p-3 dark:border-edge">
              <div className="flex-1">
                <div className="text-body font-medium text-content dark:text-inverse-text">{t(label)}</div>
                <div className="mt-0.5 text-caption text-content-muted">{t('settings.mapDeviceLocalHint')}</div>
              </div>
              <ToggleSwitch label={t(label)} on={on} onToggle={() => void saveSurface(key, !on)} />
            </div>
          ))}
        </>
      )}
      <div style={{ position: 'relative', inset: 0, height: '200px', width: '100%' }}>
        <FamilyMapPreview map={map} enable3d={enable3d} quality={quality} globe={globe} terrain={terrain} />
      </div>
    </Card>
  );
}
