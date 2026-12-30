import { parsePublicTrip, type PublicTripDocument } from '../../../../supabase/functions/public-trip/projection';
/** Only validated selected hotlinks and public provider credit; no SDK, Storage or tracking. */
export function PublicTripExternalCover({ document }: { document: PublicTripDocument }) {
  const d = parsePublicTrip(document),
    photo = d.trip.cover_external;
  if (!photo) return null;
  const referral = '?utm_source=familytravelsite&utm_medium=referral';
  return (
    <figure className="m-0 min-w-0">
      <img
        className="max-h-96 w-full rounded-xl object-cover"
        src={photo.image_url}
        alt={d.trip.title}
        referrerPolicy="no-referrer"
      />
      <figcaption className="mt-2 text-sm text-content-muted">
        <a href={'https://unsplash.com/@' + photo.author_username + referral} target="_blank" rel="noopener noreferrer">
          {photo.author_name}
        </a>
        {' · '}
        <a href={'https://unsplash.com/photos/' + photo.photo_id + referral} target="_blank" rel="noopener noreferrer">
          Unsplash
        </a>
      </figcaption>
    </figure>
  );
}
