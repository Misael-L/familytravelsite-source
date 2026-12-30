import { useTranslation } from '../../i18n';
import type { useTripSearch } from './useTripSearch';
/** A pending/refused remote read must not look like a verified empty search. */
export function TripSearchFeedback({ search, count }: { search: ReturnType<typeof useTripSearch>; count: number }) {
  const { t } = useTranslation();
  if (!search.active) return null;
  const status = search.placeSearchStatus;
  if (status === 'loading' || status === 'refreshing') return <p role="status">{t('common.loading')}</p>;
  if (status === 'unavailable') return <p role="status">{t('dashboard.search.unavailable')}</p>;
  if (status === 'idle' && [...search.query.trim()].length >= 2)
    return <p role="status">{t('dashboard.search.localOnly')}</p>;
  if (count === 0) return <p role="status">{t('dashboard.search.empty', { query: search.query.trim() })}</p>;
  return null;
}
