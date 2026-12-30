import { describe, expect, it, vi } from 'vitest';
import { FamilyApiError, FamilyFrontendRepository, familyReaders, type FamilyReaders, type FamilySession } from './repository';
import { createFamilyApplicationHandler } from './applicationHandler';
const id = (n: number) => `10000000-0000-4000-8000-${n.toString().padStart(12, '0')}`;
const initial: FamilySession = { userId:id(1), personId:id(2), familyId:id(3), user:{username:'Fixture',email:'fixture@example.invalid',avatar_url:null,created_at:'2026-01-01'} };
const trip = { id:id(4), family_id:id(3), title:'Trip', description:null, start_date:'2026-08-13', end_date:'2026-08-14', cover_image:null, is_archived:0, currency:'EUR', reminder_days:7, status:'planned' };
type Days = Awaited<ReturnType<FamilyReaders['days']['listTripDays']>>;
type Booking = Awaited<ReturnType<FamilyReaders['reservations']['listTripBookings']>>[number];
type Transport = Awaited<ReturnType<FamilyReaders['reservations']['listTripTransports']>>[number];
const days: Days = [{id:id(5),tripId:trip.id,civilDay:'2026-08-13',dayIndex:0,title:'Rome'}];
const booking: Booking = { id:id(6),tripId:trip.id,title:'Inn',type:'hotel',status:'pending',startTripDayId:id(5),endTripDayId:id(5),startsAt:null,endsAt:null,confirmationCode:null,notes:null,url:null,placeId:null,hotelId:null,scheduleItemId:null,metadata:{},sortOrder:0,createdAt:'2026-01-01T00:00:00.000Z' };
const transport: Transport = { id:id(7),tripId:trip.id,title:'Flight',type:'flight',status:'pending',startTripDayId:id(5),endTripDayId:id(5),startsAt:'2099-08-13T21:00:00Z',endsAt:'2099-08-14T06:00:00Z',confirmationCode:null,notes:null,url:null,metadata:{},sortOrder:0,createdAt:'2026-01-01T00:00:00Z',endpoints:[],legs:[] };
function deferred<T>() { let resolve!:(value:T)=>void;const promise=new Promise<T>(ok=>{resolve=ok;});return {promise,resolve}; }
function setup(records=false) {
 let actor={...initial},source='https://first.invalid';
 const readers: FamilyReaders = {...familyReaders,
  trips:{...familyReaders.trips,fetchTripById:vi.fn(async tripId=>({...trip,id:tripId}))},
  days:{...familyReaders.days,listTripDays:vi.fn(async()=>days)},
  places:{...familyReaders.places,listTripPlaces:vi.fn(async()=>[])},
  schedule:{...familyReaders.schedule,listScheduleItems:vi.fn(async()=>[])},
  notes:{...familyReaders.notes,listDayNotes:vi.fn(async()=>[])},
  reservations:{...familyReaders.reservations,listTripBookings:vi.fn(async()=>records?[booking]:[]),listTripTransports:vi.fn(async()=>records?[transport]:[])},
 };
 const repo=new FamilyFrontendRepository(async()=>actor,readers,()=>({source,...actor}));
 function change(kind:string) {
  if(kind==='source')source='https://second.invalid';
  else if(kind==='clear')repo.clear();
  else if(kind==='invalidate')repo.invalidate(trip.id);
  else if(kind==='layer')repo.setLayer(trip.id,'myDraft');
  else {actor={...actor,[kind==='user'?'userId':kind==='person'?'personId':'familyId']:id(80)};repo.acceptSession(actor);}
 }
 return {repo,readers,change};
}
function noPlannerReads(r:FamilyReaders) {expect(r.places.listTripPlaces).not.toHaveBeenCalled();expect(r.schedule.listScheduleItems).not.toHaveBeenCalled();expect(r.notes.listDayNotes).not.toHaveBeenCalled();}

describe('reservation list uses the canonical header and only required days',()=>{
 it('returns an authorized empty result with three readers and no planner hydration',async()=>{
  const {repo,readers:r}=setup();await expect(repo.reservationList(trip.id)).resolves.toEqual({reservations:[]});expect(r.trips.fetchTripById).toHaveBeenCalledTimes(1);expect(r.reservations.listTripBookings).toHaveBeenCalledTimes(1);expect(r.reservations.listTripTransports).toHaveBeenCalledTimes(1);expect(r.days.listTripDays).not.toHaveBeenCalled();noPlannerReads(r);
 });
 it('projects both booking kinds using the actual days without unrelated resources',async()=>{
  const {repo,readers:r}=setup(true),views=await repo.views();const result=await repo.reservationList(trip.id);expect(result).toEqual({reservations:[views.reservation(booking,days),views.reservation(transport,days)]});expect(r.days.listTripDays).toHaveBeenCalledTimes(1);noPlannerReads(r);
 });
 it('does not let unrelated planner failures break a reservation read',async()=>{
  const {repo,readers:r}=setup(true);vi.mocked(r.places.listTripPlaces).mockRejectedValue(new Error('unrelated'));vi.mocked(r.schedule.listScheduleItems).mockRejectedValue(new Error('unrelated'));vi.mocked(r.notes.listDayNotes).mockRejectedValue(new Error('unrelated'));expect((await repo.reservationList(trip.id)).reservations).toHaveLength(2);noPlannerReads(r);
 });
 it('refuses an unavailable Trip instead of reporting an empty success',async()=>{
  const {repo,readers:r}=setup();vi.mocked(r.trips.fetchTripById).mockResolvedValue(null as never);await expect(repo.reservationList(trip.id)).rejects.toMatchObject({code:'trip_scope_unavailable'});expect(r.days.listTripDays).not.toHaveBeenCalled();
 });
 it('refuses a header belonging to another Family',async()=>{
  const {repo,readers:r}=setup();vi.mocked(r.trips.fetchTripById).mockResolvedValue({...trip,family_id:id(90)});await expect(repo.reservationList(trip.id)).rejects.toMatchObject({code:'trip_scope_unavailable'});
 });
 it('propagates header failures and allows a fresh retry',async()=>{
  const {repo,readers:r}=setup();vi.mocked(r.trips.fetchTripById).mockRejectedValueOnce(new Error('header unavailable'));await expect(repo.reservationList(trip.id)).rejects.toThrow('header unavailable');await expect(repo.reservationList(trip.id)).resolves.toEqual({reservations:[]});expect(r.trips.fetchTripById).toHaveBeenCalledTimes(2);
 });
 it('propagates day failures and allows a fresh retry',async()=>{
  const {repo,readers:r}=setup(true);vi.mocked(r.days.listTripDays).mockRejectedValueOnce(new Error('days unavailable'));await expect(repo.reservationList(trip.id)).rejects.toThrow('days unavailable');expect((await repo.reservationList(trip.id)).reservations).toHaveLength(2);expect(r.days.listTripDays).toHaveBeenCalledTimes(2);noPlannerReads(r);
 });
 it('reuses an existing canonical core without an extra header or day read',async()=>{
  const {repo,readers:r}=setup(true);await repo.core(trip.id);await repo.reservationList(trip.id);expect(r.trips.fetchTripById).toHaveBeenCalledTimes(1);expect(r.days.listTripDays).toHaveBeenCalledTimes(1);expect(r.places.listTripPlaces).toHaveBeenCalledTimes(1);
 });
 it('shares the in-flight reservation result and rereads it after invalidation',async()=>{
  const {repo,readers:r}=setup(true);await Promise.all([repo.reservationList(trip.id),repo.reservationList(trip.id)]);expect(r.days.listTripDays).toHaveBeenCalledTimes(1);expect(r.reservations.listTripBookings).toHaveBeenCalledTimes(1);repo.invalidate(trip.id);await repo.reservationList(trip.id);expect(r.days.listTripDays).toHaveBeenCalledTimes(2);expect(r.reservations.listTripBookings).toHaveBeenCalledTimes(2);
 });
 it.each(['user','person','family','source','layer','invalidate','clear'])('rejects late days after %s changes',async kind=>{
  const {repo,readers:r,change}=setup(true),gate=deferred<Days>();vi.mocked(r.days.listTripDays).mockReturnValue(gate.promise);const result=repo.reservationList(trip.id);const refused=expect(result).rejects.toBeInstanceOf(FamilyApiError);await vi.waitFor(()=>expect(r.days.listTripDays).toHaveBeenCalledTimes(1));change(kind);gate.resolve(days);await refused;noPlannerReads(r);
 });
 it('rejects a late empty result after its Family changes',async()=>{
  const {repo,readers:r,change}=setup(),gate=deferred<Awaited<ReturnType<FamilyReaders['reservations']['listTripBookings']>>>();vi.mocked(r.reservations.listTripBookings).mockReturnValue(gate.promise);const result=repo.reservationList(trip.id);const refused=expect(result).rejects.toBeInstanceOf(FamilyApiError);await vi.waitFor(()=>expect(r.trips.fetchTripById).toHaveBeenCalledTimes(1));change('family');gate.resolve([]);await refused;
 });
 it('keeps the complete 24-Trip upcoming traversal to 72 cold readers without planner bodies',async()=>{
  const {repo,readers:r}=setup(),views=await repo.views();const trips=Array.from({length:24},(_,index)=>views.trip({...trip,id:id(100+index)}));vi.spyOn(repo,'listTrips').mockResolvedValue({trips});const handle=createFamilyApplicationHandler(repo);await expect(handle({method:'GET',pathname:'/reservations/upcoming',query:new URLSearchParams(),body:undefined})).resolves.toEqual({reservations:[]});expect({headers:vi.mocked(r.trips.fetchTripById).mock.calls.length,bookings:vi.mocked(r.reservations.listTripBookings).mock.calls.length,transports:vi.mocked(r.reservations.listTripTransports).mock.calls.length,days:vi.mocked(r.days.listTripDays).mock.calls.length,places:vi.mocked(r.places.listTripPlaces).mock.calls.length,schedule:vi.mocked(r.schedule.listScheduleItems).mock.calls.length,notes:vi.mocked(r.notes.listDayNotes).mock.calls.length}).toEqual({headers:24,bookings:24,transports:24,days:0,places:0,schedule:0,notes:0});
 });
});
