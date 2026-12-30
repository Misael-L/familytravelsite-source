import { useEffect, useState, type Dispatch, type SetStateAction } from 'react';
import { searchCountries, type CatalogCountryHit } from './legacy/data/supabase/catalogCountries';
import { listPlacesByIds, searchCatalogPlaces, type CatalogPlaceHit } from './legacy/data/supabase/catalogPlaces';
import { listMyCatalogSavesInCountries, type CatalogSaveHint } from './legacy/data/supabase/catalogSaves';
import {
  listFamilyPeople,
  listTravelerPresets,
  type FamilyPerson,
  type TravelerPreset,
} from './legacy/data/supabase/familyRoster';
import { listTripCurrencies } from './tripCurrencies';
import type { useNewTripDialog } from './useNewTripDialog';
type State = ReturnType<typeof useNewTripDialog>;
export function useNewTripCatalogues(state: State) {
  const [hints, setHints] = useState<CatalogSaveHint[]>([]);
  const [presets, setPresets] = useState<TravelerPreset[]>([]);
  const [roster, setRoster] = useState<FamilyPerson[]>([]),
    [currencies, setCurrencies] = useState<string[]>([]),
    [countries, setCountries] = useState<CatalogCountryHit[]>([]),
    [places, setPlaces] = useState<CatalogPlaceHit[]>([]),
    [placeCountries, setPlaceCountries] = useState<Record<string, string | null>>({}),
    [catalogError, setCatalogError] = useState(false),
    [reload, setReload] = useState(0);
  const d = state.draft,
    f = d?.fields,
    b = state.binding,
    countryKey = f?.country_ids.join(',') ?? '',
    placeKey = f?.place_ids.join(',') ?? '';
  useEffect(() => {
    if (!b) return;
    let alive = true;
    void b
      .read(() =>
        Promise.all([
          listFamilyPeople(b.scope.family_id),
          listTripCurrencies(),
          listTravelerPresets(b.scope.family_id, b.scope.person_id).catch(() => []),
        ])
      )
      .then(
        ([people, codes, groups]) => {
          if (alive && b.current()) {
            setRoster(people);
            setCurrencies(codes);
            setPresets(groups);
          }
        },
        () => {
          if (alive && b.current()) setCatalogError(true);
        }
      );
    return () => {
      alive = false;
    };
  }, [b, reload]);
  useNewTripSearch(b, d, reload, { setCountries, setPlaces, setPlaceCountries, setCatalogError });
  useEffect(() => {
    if (!b || !placeKey) return;
    let alive = true;
    void b
      .read(() => listPlacesByIds(placeKey.split(',')))
      .then(
        (rows) => {
          if (alive && b.current())
            setPlaceCountries((m) => ({ ...m, ...Object.fromEntries(rows.map((r) => [r.id, r.countryId])) }));
        },
        () => {
          if (alive && b.current()) setCatalogError(true);
        }
      );
    return () => {
      alive = false;
    };
  }, [b, placeKey, reload]);
  useEffect(() => {
    if (!b || !countryKey) return;
    let alive = true;
    void b
      .read(() => listMyCatalogSavesInCountries({ familyId: b.scope.family_id, countryIds: countryKey.split(',') }))
      .then(
        (rows) => {
          if (alive && b.current()) setHints(rows);
        },
        () => {
          if (alive && b.current()) setHints([]);
        }
      );
    return () => {
      alive = false;
    };
  }, [b, countryKey]);
  return {
    hints,
    presets,
    roster,
    currencies,
    countries,
    places,
    placeCountries,
    setPlaceCountries,
    catalogError,
    setCatalogError,
    retryCatalog: () => {
      setCatalogError(false);
      setReload((n) => n + 1);
    },
  };
}
function useNewTripSearch(
  b: State['binding'],
  d: State['draft'],
  reload: number,
  {
    setCountries,
    setPlaces,
    setPlaceCountries,
    setCatalogError,
  }: {
    setCountries: Dispatch<SetStateAction<CatalogCountryHit[]>>;
    setPlaces: Dispatch<SetStateAction<CatalogPlaceHit[]>>;
    setPlaceCountries: Dispatch<SetStateAction<Record<string, string | null>>>;
    setCatalogError: Dispatch<SetStateAction<boolean>>;
  }
) {
  const step = d?.step,
    countryQuery = d?.queries.country ?? '',
    placeQuery = d?.queries.place ?? '',
    countryKey = d?.fields.country_ids.join(',') ?? '';
  useEffect(() => {
    if (!b || step !== 'countries') return;
    let alive = true;
    const timer = setTimeout(() => {
      void b
        .read(() => searchCountries({ query: countryQuery, limit: 80 }))
        .then(
          (rows) => {
            if (alive && b.current()) setCountries(rows);
          },
          () => {
            if (alive && b.current()) setCatalogError(true);
          }
        );
    }, 200);
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [b, step, countryQuery, reload, setCatalogError, setCountries]);
  useEffect(() => {
    if (!b || step !== 'cities') return;
    let alive = true;
    const timer = setTimeout(() => {
      void b
        .read(() =>
          searchCatalogPlaces({ query: placeQuery, countryIds: countryKey ? countryKey.split(',') : [], limit: 120 })
        )
        .then(
          (rows) => {
            if (alive && b.current()) {
              setPlaces(rows);
              setPlaceCountries((m) => ({ ...m, ...Object.fromEntries(rows.map((r) => [r.id, r.countryId])) }));
            }
          },
          () => {
            if (alive && b.current()) setCatalogError(true);
          }
        );
    }, 200);
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [b, step, placeQuery, countryKey, reload, setCatalogError, setPlaceCountries, setPlaces]);
}
