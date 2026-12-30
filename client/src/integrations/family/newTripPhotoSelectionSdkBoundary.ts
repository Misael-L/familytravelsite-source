import { newTripPhotosQualified } from './newTripCommandQualification';
import { parseNewTripPhotoRequest } from './newTripPhotoSelectionContract';
export function allowsNewTripPhotoSelection(body?: BodyInit | null, headers?: HeadersInit) {
  if (!newTripPhotosQualified() || typeof body !== 'string' || new TextEncoder().encode(body).length > 1024)
    return false;
  try {
    if (!/^application\/json(?:\s*;\s*charset=utf-8)?$/i.test(new Headers(headers).get('content-type') ?? ''))
      return false;
    parseNewTripPhotoRequest(JSON.parse(body));
    return true;
  } catch {
    return false;
  }
}
