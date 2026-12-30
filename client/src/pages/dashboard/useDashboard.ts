import type { TripLifecycleAction } from '@family/backend/lib/trips/lifecycle'
import { tripLifecycleControlsSelected } from '../../integrations/family/tripLifecycleQualification'
import type { TripLifecycleListResult } from '../../integrations/family/tripLifecycleDialogBinding'
import { useEffect, useEffectEvent, useRef, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router'
import { tripsApi, authApi, reservationsApi } from '../../api/client'
import { tripRepo } from '../../repo/tripRepo'
import { isEffectivelyOffline } from '../../sync/networkMode'
import { captureReadSession } from '../../sync/readSession'
import { useServerPing } from '../../sync/useServerPing'
import { useAuthStore } from '../../store/authStore'
import { useTranslation } from '../../i18n'
import { useToast } from '../../components/shared/Toast'
import { captureFamilyActor } from '../../integrations/family/actorContext'
import { guestCopySelected } from '../../integrations/family/guestCopyQualification'
import { expenseFxRecoveryQualificationEnabled } from '../../integrations/family/expenseFxQualification'
import type { FamilyFrontendRepository } from '../../integrations/family/repository'
import { isFamilyFrontendActive } from '../../integrations/family/runtime'
import { getApiErrorMessage } from '../../types'
import { localIsoToday } from './dashboardModel'
import { heroTrip } from '../../utils/heroTrip'
import { useTripSearch } from './useTripSearch'
import type { TripCreateRequest } from '@trek/shared'
import {
  type DashboardTrip,
  type TravelStats,
  type UpcomingReservation,
  type HeroBundle,
  getTripStatus,
  sortTrips,
} from './dashboardModel'

/**
 * Dashboard data hook — owns every bit of the page's state, data loading and
 * mutations (trip CRUD, archive/copy, travel stats, upcoming reservations,
 * the spotlight hero bundle) and exposes derived values + handlers. The
 * DashboardPage component is a pure wiring container that renders what this
 * returns. Behaviour is identical to the previous in-component logic.
 */
function dashboardError(message: string, cause: unknown) {
  return Object.assign(new Error(message), { cause })
}

export function useDashboard({ loadHeroBundle = true }: { loadHeroBundle?: boolean } = {}) {
  const [trips, setTrips] = useState<DashboardTrip[]>([])
  const [archivedTrips, setArchivedTrips] = useState<DashboardTrip[]>([])
  const [isLoading, setIsLoading] = useState<boolean>(true)
  const [showForm, setShowForm] = useState<boolean>(false)
  const [editingTrip, setEditingTrip] = useState<DashboardTrip | null>(null)
  const [viewMode, setViewMode] = useState<'grid' | 'list'>(() => (localStorage.getItem('trek_dashboard_view') as 'grid' | 'list') || 'grid')
  const [deleteTrip, chooseDeleteTrip] = useState<DashboardTrip | null>(null)
  const [copyTrip, chooseCopyTrip] = useState<DashboardTrip | null>(null)
  const [copyBusy, setCopyBusy] = useState(false)
  const [copyRetry, setCopyRetry] = useState(false)
  const copyAttempt = useRef<{
    operationId: string
    actor: ReturnType<typeof captureFamilyActor>
    title: string
    inFlight: boolean
  } | null>(null)
  const [lifecycleTrip, setLifecycleTrip] = useState<{ trip: DashboardTrip; action: TripLifecycleAction } | null>(null)
  const retainedLifecycle = isFamilyFrontendActive() && tripLifecycleControlsSelected()
  const setDeleteTrip = (trip: DashboardTrip | null) => {
    if (retainedLifecycle && trip) setLifecycleTrip({ trip, action: 'trash' })
    else chooseDeleteTrip(trip)
  }
  const familyCopy = isFamilyFrontendActive()
  const retainedCopy = familyCopy && (guestCopySelected() || expenseFxRecoveryQualificationEnabled())
  const setCopyTrip = (trip: DashboardTrip | null) => {
    if (copyAttempt.current?.inFlight) return
    copyAttempt.current = null
    setCopyRetry(false)
    chooseCopyTrip(trip)
  }
  const [tripFilter, setTripFilter] = useState<'planned' | 'archive' | 'completed'>('planned')
  const [loadError, setLoadError] = useState<boolean>(false)

  const [stats, setStats] = useState<TravelStats | null>(null)
  const [upcoming, setUpcoming] = useState<UpcomingReservation[]>([])
  const [heroBundle, setHeroBundle] = useState<HeroBundle | null>(null)

  const navigate = useNavigate()
  const [searchParams, setSearchParams] = useSearchParams()
  const toast = useToast()
  const { t, locale } = useTranslation()
  const { demoMode, authCheckFailed, loadUser } = useAuthStore()

  const toggleViewMode = () => {
    setViewMode(prev => {
      const next = prev === 'grid' ? 'list' : 'grid'
      localStorage.setItem('trek_dashboard_view', next)
      return next
    })
  }

  useEffect(() => {
    if (searchParams.get('create') === '1') {
      setShowForm(true)
      setSearchParams({}, { replace: true })
    }
  }, [searchParams])

  useEffect(() => { void loadTrips() }, [])

  // Travel stats + upcoming reservations power the atlas row and the sidebar.
  // Both are best-effort: a failure just leaves that section empty. Every trip
  // mutation below reloads them, so the counters and the booking dates don't
  // lag behind a created, copied or redated trip until the next visit. #2604
  const loadSideData = () => {
    authApi.travelStats().then(setStats).catch(() => {})
    reservationsApi.upcoming().then((r: { reservations: UpcomingReservation[] }) => setUpcoming(r.reservations || [])).catch(() => {})
  }

  useEffect(() => { loadSideData() }, [])

  const retryGeneration = useRef(0)
  const listGeneration = useRef(0)
  useEffect(() => () => { retryGeneration.current++; listGeneration.current++ }, [])

  const loadTrips = async (currentSession = () => true) => {
    const generation = ++listGeneration.current
    const current = () => currentSession() && generation === listGeneration.current
    if (!current()) return
    setIsLoading(true)
    try {
      const { trips, archivedTrips } = await tripRepo.list()
      if (!current()) return
      setTrips(sortTrips(trips))
      setArchivedTrips(sortTrips(archivedTrips))
      setLoadError(false)
    } catch {
      if (!current()) return
      setLoadError(true)
      toast.error(t('dashboard.toast.loadError'))
    } finally {
      if (current()) setIsLoading(false)
    }
  }

  // A trip created, copied or deleted by this user elsewhere (another tab, an MCP
  // client) is read back quietly, one read per burst: no loading state and no
  // toast, since nobody here asked for it. trips:changed goes to the acting user
  // only; trip:deleted goes to the trip's room, which this page is never in.
  const refreshQuietly = async () => {
    const session = captureReadSession(), generation = ++listGeneration.current
    const current = () => session.current() && generation === listGeneration.current
    try {
      const { trips, archivedTrips } = await tripRepo.list()
      if (!current()) return
      setTrips(sortTrips(trips))
      setArchivedTrips(sortTrips(archivedTrips))
      setLoadError(false)
      loadSideData()
    } catch {
      // The list on screen stays; the next visit reads it again.
    } finally {
      // A quiet post-save read may supersede the initial loading read.
      if (current()) setIsLoading(false)
    }
  }
  useServerPing('trips:changed', true, refreshQuietly)
  const refreshFamilyTrips = useEffectEvent(() => { void refreshQuietly() })
  useEffect(() => {
    const onChange = () => refreshFamilyTrips()
    window.addEventListener('family:trips-changed', onChange)
    return () => window.removeEventListener('family:trips-changed', onChange)
  }, [])

  // Re-run both the trip fetch and the auth check so a recovered backend clears
  // the error banner (loadUser resets authCheckFailed on success). #1283
  const retryLoad = async () => {
    const generation = ++retryGeneration.current
    const session = captureReadSession()
    const owner = useAuthStore.getState().user?.id
    const current = () => generation === retryGeneration.current && session.current()
      && useAuthStore.getState().isAuthenticated && useAuthStore.getState().user?.id === owner
    // A refresh temporarily retires reads. Start the list only after it settles,
    // and only for the same mounted account and the latest retry.
    await loadUser({ silent: true })
    if (current()) await loadTrips(current)
  }

  const today = localIsoToday()
  // A trip the hero features on its own merit: one that is running, else the next
  // one coming up. Only that one is taken out of the grid below, so the same trip
  // isn't shown twice.
  const featured = heroTrip(trips, today)
  // With neither, the hero still shows something rather than sitting empty — but
  // that trip is only borrowed for the header and must stay in the grid, or a user
  // whose trips are all finished (or undated) sees "No trips yet". #1706
  const spotlight = featured || trips[0] || null
  const spotlightId = spotlight?.id
  const rest = featured ? trips.filter(t => t.id !== featured.id) : trips

  // Pull the spotlight trip's members + places so the boarding pass can show
  // real buddies and place thumbnails instead of placeholders.
  useEffect(() => {
    setHeroBundle(null)
    if (!loadHeroBundle || spotlightId == null) return
    let cancelled = false
    const session = captureReadSession(), owner = useAuthStore.getState().user?.id
    const current = () => !cancelled && session.current()
      && useAuthStore.getState().isAuthenticated && useAuthStore.getState().user?.id === owner
    tripsApi.bundle(spotlightId)
      .then((b: HeroBundle) => { if (current()) setHeroBundle({ members: b.members || [], places: b.places || [] }) })
      .catch(() => { if (current()) setHeroBundle(null) })
    return () => { cancelled = true }
  }, [loadHeroBundle, spotlightId])

  const handleCreate = async (tripData: TripCreateRequest) => {
    try {
      const data = await tripsApi.create(tripData)
      setTrips(prev => sortTrips([data.trip, ...prev]))
      toast.success(t('dashboard.toast.created'))
      loadSideData()
      return data
    } catch (err: unknown) {
      throw dashboardError(getApiErrorMessage(err, t('dashboard.toast.createError')), err)
    }
  }

  const handleUpdate = async (tripData: TripCreateRequest) => {
    if (!editingTrip) return
    try {
      const data = await tripRepo.update(editingTrip.id, tripData)
      setTrips(prev => sortTrips(prev.map(t => t.id === editingTrip.id ? data.trip : t)))
      toast.success(t('dashboard.toast.updated'))
      loadSideData()
    } catch (err: unknown) {
      throw dashboardError(getApiErrorMessage(err, t('dashboard.toast.updateError')), err)
    }
  }

  // A refusal says why (no right to archive or delete this trip, say) rather
  // than only that it failed; the generic line stays for a failure without one.
  const confirmDelete = async () => {
    if (retainedLifecycle || !deleteTrip) return
    // Deleting, copying and creating a trip are the server's to do; archiving
    // and editing its name wait in the offline queue.
    if (isEffectivelyOffline()) { toast.error(t('common.needsConnection')); setDeleteTrip(null); return }
    try {
      await tripsApi.delete(deleteTrip.id)
      setTrips(prev => prev.filter(t => t.id !== deleteTrip.id))
      setArchivedTrips(prev => prev.filter(t => t.id !== deleteTrip.id))
      toast.success(t('dashboard.toast.deleted'))
      loadSideData()
    } catch (err: unknown) {
      toast.error(getApiErrorMessage(err, t('dashboard.toast.deleteError')))
    }
    setDeleteTrip(null)
  }

  const handleArchive = async (id: number) => {
    if (retainedLifecycle) {
      const trip = [...trips, ...archivedTrips].find(t => t.id === id)
      if (trip) setLifecycleTrip({ trip, action: 'archive' })
      return
    }
    try {
      const data = await tripRepo.update(id, { is_archived: true })
      setTrips(prev => prev.filter(t => t.id !== id))
      setArchivedTrips(prev => sortTrips([data.trip, ...prev]))
      toast.success(t('dashboard.toast.archived'))
      loadSideData()
    } catch (err: unknown) {
      toast.error(getApiErrorMessage(err, t('dashboard.toast.archiveError')))
    }
  }

  const handleUnarchive = async (id: number) => {
    if (retainedLifecycle) {
      const trip = [...trips, ...archivedTrips].find(t => t.id === id)
      if (trip) setLifecycleTrip({ trip, action: 'unarchive' })
      return
    }
    try {
      const data = await tripRepo.update(id, { is_archived: false })
      setArchivedTrips(prev => prev.filter(t => t.id !== id))
      setTrips(prev => sortTrips([data.trip, ...prev]))
      toast.success(t('dashboard.toast.restored'))
      loadSideData()
    } catch (err: unknown) {
      toast.error(getApiErrorMessage(err, t('dashboard.toast.restoreError')))
    }
  }

  const acceptLifecycle = (result: TripLifecycleListResult, current: () => boolean) => {
    if (!current()) return
    listGeneration.current++
    setTrips(sortTrips(result.trips)); setArchivedTrips(sortTrips(result.archivedTrips)); setLoadError(false); setIsLoading(false)
    setLifecycleTrip(null); toast.success(t('dashboard.lifecycle.confirmed')); loadSideData()
  }

  const acceptRetainedCopy = (result: Awaited<ReturnType<FamilyFrontendRepository['listTrips']>>) => {
    setTrips(sortTrips(result.trips)); toast.success(t('dashboard.toast.copied')); setCopyTrip(null); loadSideData()
  }

  const confirmCopy = async () => {
    if (retainedCopy) return // The retained dialog owns this flow; never fall back to the predecessor writer.
    if (!copyTrip || copyAttempt.current?.inFlight) return
    if (isEffectivelyOffline()) {
      toast.error(t('common.needsConnection'))
      if (!familyCopy) setCopyTrip(null)
      return
    }
    const title = `${copyTrip.title} (${t('dashboard.copySuffix')})`
    const attempt = familyCopy
      ? copyAttempt.current ?? { title, actor: captureFamilyActor(), operationId: crypto.randomUUID(), inFlight: false }
      : null
    if (attempt) {
      copyAttempt.current = attempt
      attempt.inFlight = true
      setCopyBusy(true)
    }
    let close = !attempt
    try {
      const copy = () => tripsApi.copy(copyTrip.id, attempt
        ? { title: attempt.title, operation_id: attempt.operationId }
        : { title })
      const { trip } = attempt ? await attempt.actor.perform(copy) : await copy()
      close = true
      setTrips(prev => sortTrips([trip, ...prev.filter(row => row.id !== trip.id)]))
      toast.success(t('dashboard.toast.copied'))
      loadSideData()
    } catch (err: unknown) {
      toast.error(getApiErrorMessage(err, t('dashboard.toast.copyError')))
      if (attempt?.actor.current()) setCopyRetry(true)
      else if (attempt) close = true
    } finally {
      if (attempt) {
        attempt.inFlight = false
        setCopyBusy(false)
      }
      if (close) setCopyTrip(null)
    }
  }

  // The cover can be swapped from the archive filter too, so patch both lists.
  const applyCoverUpdate = (tripId: number, coverUrl: string) => {
    const patch = (list: DashboardTrip[]) => list.map(t => t.id === tripId ? { ...t, cover_image: coverUrl } : t)
    setTrips(patch)
    setArchivedTrips(patch)
  }

  // While a search runs it spans every trip, archived ones included (#2190).
  const search = useTripSearch(trips, archivedTrips, locale, refreshQuietly)
  const gridTrips = search.active ? search.results
    : tripFilter === 'archive' ? archivedTrips
    : tripFilter === 'completed' ? rest.filter(t => getTripStatus(t) === 'past')
    : rest.filter(t => getTripStatus(t) !== 'past')

  return {
    // cross-cutting
    demoMode, locale, t, navigate,
    // data + derived
    spotlight, heroBundle, stats, upcoming, gridTrips, isLoading,
    loadError: loadError || authCheckFailed, retryLoad,
    // Pull-to-refresh on mobile: the same quiet read, no loading state.
    refreshQuietly,
    // ui state
    tripFilter, setTripFilter, viewMode, toggleViewMode,
    showForm, setShowForm, editingTrip, setEditingTrip,
    lifecycleTrip, setLifecycleTrip, acceptLifecycle,
    deleteTrip, setDeleteTrip, copyTrip, setCopyTrip, familyCopy, retainedCopy, acceptRetainedCopy, copyBusy, copyRetry, applyCoverUpdate,
    search,
    // actions
    handleCreate, handleUpdate, confirmDelete, handleArchive, handleUnarchive, confirmCopy,
  }
}
