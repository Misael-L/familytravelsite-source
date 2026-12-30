import { expect, it } from 'vitest';
import { selectionFixture } from '../../../tests/helpers/tripCoverSelection';
import { metadataId as id, metadataGolden } from '../../../tests/helpers/tripMetadataCommand';
import {
  parseTripCoverPhotoSelection,
  parseTripCoverPhotoSelectionRequest,
  tripCoverPhotoSelectionDesired,
} from './tripCoverSelectionContract';
const request = { trip_id: metadataGolden[0].command.scope.trip_id, photo_id: 'SyntheticPhoto1' };
it('keeps verified display credit and immutable fact identity frozen without image/tracking work', () => {
  const raw = selectionFixture(),
    p = parseTripCoverPhotoSelection(raw, request);
  raw.author.name = 'changed';
  expect(p.author.name).toBe('Synthetic Créatrice 東京');
  expect(Object.isFrozen(p)).toBe(true);
  expect(Object.isFrozen(p.author)).toBe(true);
  expect(tripCoverPhotoSelectionDesired(p, request)).toEqual({
    kind: 'external',
    fact_id: id(83),
    fact_sha256: 'a'.repeat(64),
  });
  expect(parseTripCoverPhotoSelectionRequest(request)).toEqual(request);
});
it.each([
  null,
  {},
  { trip_id: request.trip_id },
  { ...request, trip_id: null },
  { ...request, trip_id: 'NEW' },
  { ...request, photo_id: '../download' },
  { ...request, photo_id: 'x'.repeat(65) },
  { ...request, photo_id: '空' },
  { ...request, extra: true },
  { ...request, photo_id: 'same?download=1' },
])('refuses an uncreated Trip or non-exact selector %#', (raw) =>
  expect(() => parseTripCoverPhotoSelectionRequest(raw)).toThrow()
);
it.each([
  ['format', 'family.external-photo-selection.v2'],
  ['trip_id', id(99)],
  ['photo_id', 'OtherPhoto'],
  ['fact_id', 'invalid'],
  ['fact_sha256', 'A'.repeat(64)],
  ['provider', 'another'],
  ['width', 0],
  ['height', 1000000],
  ['width', 1.5],
  ['image_url', 'https://evil.invalid/photo'],
  ['thumb_url', 'http://images.unsplash.com/photo-1700000000000-a1b2c3d4e5f6'],
  ['image_url', 'https://images.unsplash.com/photo-1700000000000-a1b2c3d4e5f6?redirect=https://evil.invalid'],
  ['photo_url', 'https://unsplash.com/photos/OtherPhoto?utm_source=familytravelsite&utm_medium=referral'],
  ['provider_url', 'https://unsplash.com/'],
  ['extra', true],
  ['download_location', 'https://api.unsplash.com/photos/SyntheticPhoto1/download'],
  ['session_id', id(98)],
  ['author', { name: 'valid', profile_url: 'javascript:alert(1)' }],
  ['author', { name: ' ', profile_url: selectionFixture().author.profile_url }],
  ['author', { name: 'Name\nforged', profile_url: selectionFixture().author.profile_url }],
  ['author', { name: 'x'.repeat(513), profile_url: selectionFixture().author.profile_url }],
  ['author', { name: '\ud800', profile_url: selectionFixture().author.profile_url }],
  ['author', { ...selectionFixture().author, email: 'private@example.invalid' }],
])('refuses malformed, foreign, uncredited or expanded %s %#', (key, value) =>
  expect(() => parseTripCoverPhotoSelection({ ...selectionFixture(), [key]: value }, request)).toThrow()
);
it('requires expected identity before exposing display or desired fields', () => {
  expect(() => parseTripCoverPhotoSelection(selectionFixture(), { ...request, photo_id: 'OtherPhoto' })).toThrow();
  expect(() => tripCoverPhotoSelectionDesired(selectionFixture(), { ...request, trip_id: id(99) })).toThrow();
});
