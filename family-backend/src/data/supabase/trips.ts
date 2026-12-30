import { getSupabaseBrowserClient } from './client'
import { captureFamilyOperation } from './operationContext'
import { listHubTripPlaces } from './tripPlaces'
import { listHubTripTravelers } from './tripTravelers'
import { readTripCoverUrls } from './tripCovers'
import {
  attachHubMemberAvatars,
  listPeopleAvatarRefs,
  signAvatarUrls,
} from './personAvatars'
import {
  type FamilyDashboardTrip,
  applyHubEnrichment,
  familyTripRowToDashboardTrip,
} from '../../pages/dashboard/familyDashboardModel'

export type FamilyTripRow = {
  id: string
  family_id: string
  revision?: number
  name: string
  primary_country_id: string | null
  start_at: string | null
  end_at: string | null
  status: string
  cover_url: string | null
  notes: string | null
  occasion: string | null
  reminder_days: number | null
  archived_at: string | null
  currency_code: string | null
  trip_days?: { count: number }[]
  created_by_person_id?: string | null
}

const TRIP_SELECT =
  'id,family_id,revision,name,primary_country_id,start_at,end_at,status,cover_url,notes,occasion,reminder_days,archived_at,currency_code,created_by_person_id,trip_days(count)'

async function withDeviceCovers(trips: FamilyDashboardTrip[]): Promise<FamilyDashboardTrip[]> {
  try {
    const covers = await readTripCoverUrls(trips.filter(trip => !trip.cover_image).map(trip => trip.id))
    return trips.map(trip => {
      const cover = covers.get(trip.id)
      return cover ? { ...trip, cover_image: cover } : trip
    })
  } catch {
    return trips
  }
}

const MAX_TRIPS = 10000
const PAGE_SIZE = 100
/** Stable counted pages. Refuse a changing/oversized list instead of returning a partial dashboard. */
async function listTripPartition(familyId: string, archived: boolean): Promise<FamilyDashboardTrip[]> {
  const operation = captureFamilyOperation(), client = getSupabaseBrowserClient()
  const rows: FamilyTripRow[] = []
  let total: number | undefined, bytes = 0
  const changed = () => new Error('The complete Family Trip list changed or exceeded its read limit. Reload to retry.')
  do {
    const result = await operation.perform(async () => {
      if (getSupabaseBrowserClient() !== client) throw changed()
      const query = client.from('trips').select(TRIP_SELECT, { count: 'exact' }).eq('family_id', familyId)
      return (archived ? query.not('archived_at', 'is', null) : query.is('archived_at', null))
        .order('id', { ascending: true }).range(rows.length, rows.length + PAGE_SIZE - 1)
    })
    if (getSupabaseBrowserClient() !== client) throw changed()
    const { data, error, count } = result
    if (error) throw error
    if (!Number.isSafeInteger(count) || count === null || count < 0 || count > MAX_TRIPS ||
        (total !== undefined && count !== total) || !Array.isArray(data)) throw changed()
    total = count
    if (data.length > PAGE_SIZE || rows.length + data.length > total || (!data.length && rows.length < total)) throw changed()
    bytes += new TextEncoder().encode(JSON.stringify(data)).byteLength
    if (bytes > 16 * 1024 * 1024) throw changed()
    for (const row of data as FamilyTripRow[]) {
      if (typeof row.id !== 'string' || !row.id || row.family_id !== familyId ||
          (row.archived_at !== null) !== archived || (rows.length && rows[rows.length - 1].id >= row.id)) throw changed()
      rows.push(row)
    }
  } while (rows.length < total)
  operation.assertCurrent()
  return rows.map(familyTripRowToDashboardTrip)
}

export const listActiveTrips = (familyId: string) => listTripPartition(familyId, false)
export const listArchivedTrips = (familyId: string) => listTripPartition(familyId, true)

export async function listFamilyTrips(familyId: string): Promise<{
  trips: FamilyDashboardTrip[]
  archivedTrips: FamilyDashboardTrip[]
}> {
  const operation = captureFamilyOperation()
  const [active, archived] = await operation.perform(() => Promise.all([
    listActiveTrips(familyId),
    listArchivedTrips(familyId),
  ]))
  if (active.length + archived.length > MAX_TRIPS || new Set([...active, ...archived].map(t => t.id)).size !== active.length + archived.length)
    throw new Error('The complete Family Trip list changed or exceeded its read limit. Reload to retry.')
  const archivedIds = new Set(archived.map(t => t.id))
  const enriched = await operation.perform(async () => enrichFamilyHubTrips(await withDeviceCovers([...active, ...archived]), familyId))
  return {
    trips: enriched.filter(t => !archivedIds.has(t.id)),
    archivedTrips: enriched.filter(t => archivedIds.has(t.id)),
  }
}

/** Best-effort iOS-style hub enrichment. Each query fails independently. */
export async function enrichFamilyHubTrips(
  trips: FamilyDashboardTrip[],
  familyId?: string,
): Promise<FamilyDashboardTrip[]> {
  const tripIds = trips.map(t => t.id)
  if (tripIds.length === 0) return trips

  const operation = captureFamilyOperation()
  const travelers: Awaited<ReturnType<typeof listHubTripTravelers>> = []
  const places: Awaited<ReturnType<typeof listHubTripPlaces>> = []
  for (let offset = 0; offset < tripIds.length; offset += PAGE_SIZE) {
    const ids = tripIds.slice(offset, offset + PAGE_SIZE)
    const [travelerResult, placeResult] = await operation.perform(() => Promise.allSettled([
      listHubTripTravelers(ids), listHubTripPlaces(ids),
    ]))
    if (travelerResult.status === 'fulfilled') travelers.push(...travelerResult.value)
    if (placeResult.status === 'fulfilled') places.push(...placeResult.value)
  }
  const enriched = applyHubEnrichment(trips, travelers, places)

  if (!familyId) return enriched
  const personIds = [...new Set(enriched.flatMap(t => (t.hub_members ?? []).map(m => m.personId)))]
  if (personIds.length === 0) return enriched
  try {
    const refs = await listPeopleAvatarRefs(familyId)
    const urls = await signAvatarUrls(refs, personIds)
    return attachHubMemberAvatars(enriched, urls)
  } catch {
    return enriched
  }
}

/** Postgres RLS / privilege denial (archive/delete for non-reviewers). */
export function isPermissionDenied(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false
  const e = err as { code?: string; message?: string }
  if (e.code === '42501' || e.code === 'PGRST301') return true
  const msg = (e.message ?? '').toLowerCase()
  return msg.includes('row-level security') || msg.includes('permission denied')
}

function denied(): Error {
  return Object.assign(new Error('permission denied'), { code: '42501' })
}

/** Family-wide archive — `trips.archived_at`. Reviewer RLS. */
export async function archiveTrip(tripId: string): Promise<FamilyDashboardTrip> {
  const { data, error } = await getSupabaseBrowserClient()
    .from('trips')
    .update({ archived_at: new Date().toISOString() })
    .eq('id', tripId)
    .select(TRIP_SELECT)

  if (error) throw error
  const row = (data ?? [])[0] as FamilyTripRow | undefined
  if (!row) throw denied()
  return familyTripRowToDashboardTrip(row)
}

export async function unarchiveTrip(tripId: string): Promise<FamilyDashboardTrip> {
  const { data, error } = await getSupabaseBrowserClient()
    .from('trips')
    .update({ archived_at: null })
    .eq('id', tripId)
    .select(TRIP_SELECT)

  if (error) throw error
  const row = (data ?? [])[0] as FamilyTripRow | undefined
  if (!row) throw denied()
  return familyTripRowToDashboardTrip(row)
}

/** Family-wide hard delete. Reviewer RLS. Empty result = denied (PostgREST RLS). */
export async function deleteTrip(tripId: string): Promise<void> {
  const { data, error } = await getSupabaseBrowserClient()
    .from('trips')
    .delete()
    .eq('id', tripId)
    .select('id')

  if (error) throw error
  if (!data?.length) throw denied()
}

/** Single trip by UUID — workspace shell header (RLS). */
export async function fetchTripById(tripId: string): Promise<FamilyDashboardTrip | null> {
  const { data, error } = await getSupabaseBrowserClient()
    .from('trips')
    .select(TRIP_SELECT)
    .eq('id', tripId)
    .maybeSingle()

  if (error) throw error
  if (!data) return null
  const [trip] = await withDeviceCovers([familyTripRowToDashboardTrip(data as FamilyTripRow)])
  return trip
}
