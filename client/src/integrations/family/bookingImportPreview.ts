import { importItemToTransportDraft, type FamilyImportItem } from '@family/backend/booking-import';
import type { BookingImportPreviewItem } from '@trek/shared';

/** Parser facts only. Import review and persistence need their own qualified commands. */
export function familyImportPreview(item: FamilyImportItem, index: number): BookingImportPreviewItem {
  const transport = item.kind === 'transport' ? importItemToTransportDraft(item, []) : null;
  return {
    type: item.type,
    title: item.title,
    reservation_time: item.startsAt,
    reservation_end_time: item.endsAt,
    confirmation_number: item.confirmationCode,
    location: item.location,
    needs_review: true,
    metadata: {
      ...(item.url ? { url: item.url } : {}),
      ...(item.price ? { price: item.price.amount, priceCurrency: item.price.currency } : {}),
    },
    ...(item.venueName
      ? { _venue: { name: item.venueName, ...(item.location ? { address: item.location } : {}) } }
      : {}),
    ...(item.type === 'hotel'
      ? {
          _accommodation: {
            ...(item.startsAt ? { check_in: item.startsAt.slice(0, 10) } : {}),
            ...(item.endsAt ? { check_out: item.endsAt.slice(0, 10) } : {}),
            ...(item.confirmationCode ? { confirmation: item.confirmationCode } : {}),
          },
        }
      : {}),
    ...(transport
      ? {
          endpoints: transport.endpoints.map((endpoint, sequence) => ({
            role:
              sequence === 0
                ? ('from' as const)
                : sequence === transport.endpoints.length - 1
                  ? ('to' as const)
                  : ('stop' as const),
            sequence,
            name: endpoint.name ?? '',
            code: endpoint.code ?? null,
            lat: endpoint.latitude ?? null,
            lng: endpoint.longitude ?? null,
            timezone: endpoint.timeZone ?? null,
            local_time: endpoint.localTime ?? null,
            local_date: endpoint.localDate ?? null,
          })),
        }
      : {}),
    source: {
      fileName: item.sourceFileName,
      index,
      ...(item.sourceFileIndex === undefined ? {} : { fileIndex: item.sourceFileIndex }),
    },
  };
}
