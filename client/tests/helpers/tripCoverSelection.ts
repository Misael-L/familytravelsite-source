import { metadataId as id, metadataGolden } from './tripMetadataCommand';
const request = { trip_id: metadataGolden[0].command.scope.trip_id, photo_id: 'SyntheticPhoto1' };
export const selectionFixture = () => ({
  format: 'family.external-photo-selection.v1',
  trip_id: request.trip_id,
  fact_id: id(83),
  fact_sha256: 'a'.repeat(64),
  provider: 'unsplash',
  photo_id: request.photo_id,
  width: 1600,
  height: 800,
  image_url:
    'https://images.unsplash.com/photo-1700000000000-a1b2c3d4e5f6?auto=format&fit=crop&w=1080&q=80&ixid=U3ludGhldGlj%3D',
  thumb_url: 'https://images.unsplash.com/photo-1700000000000-a1b2c3d4e5f6?w=200&ixid=U3ludGhldGlj%3D',
  author: {
    name: 'Synthetic Créatrice 東京',
    profile_url: 'https://unsplash.com/@synthetic_creator?utm_source=familytravelsite&utm_medium=referral',
  },
  photo_url: 'https://unsplash.com/photos/SyntheticPhoto1?utm_source=familytravelsite&utm_medium=referral',
  provider_url: 'https://unsplash.com/?utm_source=familytravelsite&utm_medium=referral',
});
