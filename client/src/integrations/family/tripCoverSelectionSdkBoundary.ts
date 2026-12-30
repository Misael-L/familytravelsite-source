import { tripCoverPhotoSelectionQualified } from './tripCoverCommandQualification';
import { parseTripCoverPhotoSelectionRequest } from './tripCoverSelectionContract';
export function allowsTripCoverPhotoSelection(body?: BodyInit | null, headers?: HeadersInit) {
  if (!tripCoverPhotoSelectionQualified() || typeof body !== 'string' || new TextEncoder().encode(body).length > 1024)
    return false;
  try {
    if (!/^application\/json(?:\s*;\s*charset=utf-8)?$/i.test(new Headers(headers).get('content-type') ?? ''))
      return false;
    parseTripCoverPhotoSelectionRequest(JSON.parse(body));
    return true;
  } catch {
    return false;
  }
}
