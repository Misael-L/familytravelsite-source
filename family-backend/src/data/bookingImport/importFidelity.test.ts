import JSZip from 'jszip'
import { File as NativeFile } from 'node:buffer'
import { describe, expect, it } from 'vitest'
import { extractBookingFiles } from './extractBookingFiles'
import { itemsFromJsonLd, toIsoish } from './jsonLd'
import { importItemToDraft, importItemToTransportDraft } from './mapToDraft'
import { parsePassJson } from './pkpass'

const flight = {
  '@type': 'FlightReservation',
  reservationNumber: 'ABC123',
  totalPrice: '801.7600',
  priceCurrency: 'USD',
  reservationFor: {
    name: 'Night flight',
    departureTime: '2026-12-20T00:00:12.123456-05:00',
    arrivalTime: '2026-12-21T09:30:45+09:00',
  },
}
const sourceFile = (name: string, data: string | Uint8Array) =>
  new NativeFile([typeof data === 'string' ? data : new Uint8Array(data)], name) as unknown as File
const html = (node: unknown) =>
  `<html><script type="application/ld+json">${JSON.stringify(node)}</script><body>Confirmation</body></html>`
const hotel = {
  '@type': 'LodgingReservation',
  reservationNumber: 'HTL987',
  checkinTime: '2026-12-20',
  checkoutTime: '2026-12-22',
  totalPrice: { price: '1.234,50', priceCurrency: 'EUR' },
  reservationFor: { name: 'Hotel', address: 'Address as booked' },
}

describe('source clocks and quotes before review', () => {
  it.each(['2026-12-20', '2026-12-20T00:00', '2026-12-20T00:00:12.123456-05:00', '2026-12-20T10:30:45Z'])(
    'preserves precision and offset in %s',
    (value) => expect(toIsoish(value)).toBe(value)
  )
  it.each([
    '2026-02-30',
    '2025-02-29',
    '2026-12-20T24:01:00Z',
    '2026-12-20T10:30:00+25:00',
    '2026-12-20T10:30:00garbage',
  ])('refuses invalid timestamp %s', (value) => expect(toIsoish(value)).toBeNull())
  it('keeps local dates, midnight seconds and the complete original quote without inventing an IANA zone', () => {
    const [item] = itemsFromJsonLd([flight], 'flight.html'),
      draft = importItemToTransportDraft(item, [])!
    expect(item.startsAt).toBe(flight.reservationFor.departureTime)
    expect(item.endsAt).toBe(flight.reservationFor.arrivalTime)
    expect(item.price).toEqual({ amount: '801.7600', currency: 'USD' })
    expect(draft.endpoints[0]).toMatchObject({ localDate: '2026-12-20', localTime: '00:00:12.123456' })
    expect(draft.endpoints[0].timeZone ?? null).toBeNull()
    expect(draft.endpoints[1]).toMatchObject({ localDate: '2026-12-21', localTime: '09:30:45' })
    expect(item.needsReview).toBe(true)
  })
  it('keeps a missing arrival date, day and time missing', () => {
    const [item] = itemsFromJsonLd(
      [{ ...flight, reservationFor: { name: 'One clock', departureTime: '2026-12-20T00:00' } }],
      'one.html'
    )
    const draft = importItemToTransportDraft(item, [
      { id: 'day', tripId: 'trip', civilDay: '2026-12-20', dayIndex: 0, title: null },
    ])!
    expect(draft.endpoints[0].localTime).toBe('00:00')
    expect(draft.endpoints[1].localDate).toBeNull()
    expect(draft.endpoints[1].localTime).toBeNull()
    expect(draft.endTripDayId).toBeNull()
  })
  it('carries the quote into an ordinary booking draft without supplying a currency', () => {
    const [item] = itemsFromJsonLd(
      [
        {
          '@type': 'FoodEstablishmentReservation',
          startTime: '2026-12-20',
          totalPrice: '99.50',
          reservationFor: { name: 'Dinner' },
        },
      ],
      'dinner.html'
    )
    expect(item.price).toEqual({ amount: '99.50', currency: null })
    expect(importItemToDraft(item, [], [])?.metadata).toMatchObject({ price: '99.50' })
  })
})
describe('real document extraction', () => {
  it('keeps date-only lodging and a noncanonical quote visible for review from HTML and EML', async () => {
    const eml = `From: fixture@example.invalid\r\nContent-Type: text/html; charset=utf-8\r\n\r\n${html(hotel)}`
    const { items, warnings } = await extractBookingFiles([
      sourceFile('stay.html', html(hotel)),
      sourceFile('stay.eml', eml),
    ])
    expect(items).toHaveLength(2)
    for (const item of items) {
      expect(item.startsAt).toBe('2026-12-20')
      expect(item.endsAt).toBe('2026-12-22')
      expect(item.price).toEqual({ amount: '1.234,50', currency: 'EUR' })
      expect(item.needsReview).toBe(true)
    }
    expect(warnings.some((w) => /price/i.test(w))).toBe(true)
  })
  it('retains pass offsets and seconds through actual ZIP extraction', async () => {
    const pass = {
      description: 'Flight',
      serialNumber: 'PASS123',
      boardingPass: {},
      relevantDate: '2026-12-20T00:00:12-05:00',
    }
    const archive = await new JSZip().file('pass.json', JSON.stringify(pass)).generateAsync({ type: 'uint8array' })
    const { items, warnings } = await extractBookingFiles([sourceFile('flight.pkpass', archive)])
    expect(items, JSON.stringify(warnings)).toHaveLength(1)
    expect(items[0].startsAt).toBe(pass.relevantDate)
  })
  it('does not use pass expiration as a booking start', () =>
    expect(
      parsePassJson({ eventTicket: {}, expirationDate: '2026-12-31T23:59:59Z' }, 'event.pkpass')?.startsAt
    ).toBeNull())
  it('retains a missing-currency quote and requests review', async () => {
    const result = await extractBookingFiles([
      sourceFile('price.html', html({ ...hotel, totalPrice: '99.00', priceCurrency: undefined })),
    ])
    expect(result.items[0].price).toEqual({ amount: '99.00', currency: null })
    expect(result.warnings.some((w) => /currency/i.test(w))).toBe(true)
  })
  it('keeps complete plain-text check-in and check-out clocks rather than extracting date prefixes', async () => {
    const { items } = await extractBookingFiles([
      sourceFile(
        'timed.txt',
        'Hotel booked\nConfirmation: HTL987\nCheck-in 2026-12-20T18:30:12.123456+05:45\nCheck-out 2026-12-22T00:00:00+05:45'
      ),
    ])
    expect(items[0].startsAt).toBe('2026-12-20T18:30:12.123456+05:45')
    expect(items[0].endsAt).toBe('2026-12-22T00:00:00+05:45')
  })
  it('retains RFC3339 unknown offset as written and asks for time-zone review', async () => {
    const { items, warnings } = await extractBookingFiles([
      sourceFile(
        'unknown.html',
        html({ ...flight, reservationFor: { name: 'Unknown offset', departureTime: '2026-12-20T10:00:00-00:00' } })
      ),
    ])
    expect(items[0].startsAt).toBe('2026-12-20T10:00:00-00:00')
    expect(warnings.some((w) => /offset/i.test(w))).toBe(true)
  })
  it('keeps plain text confirmation dates undated in time', async () => {
    const { items } = await extractBookingFiles([
      sourceFile('stay.txt', 'Hotel booked\nConfirmation: HTL987\nCheck-in 2026-12-20\nCheck-out 2026-12-22'),
    ])
    expect(items[0].startsAt).toBe('2026-12-20')
    expect(items[0].endsAt).toBe('2026-12-22')
    expect(items[0].needsReview).toBe(true)
  })
})
