import type { Checkin } from '../types';

export const checkinPhotos = (checkin: Pick<Checkin, 'photo_url' | 'photo_urls'> | null) =>
  checkin?.photo_urls?.length ? checkin.photo_urls : checkin?.photo_url ? [checkin.photo_url] : [];

export function CheckinPhotos({ checkin, alt }: { checkin: Checkin; alt: string }) {
  const photos = checkinPhotos(checkin);
  if (!photos.length) return null;
  return (
    <div className={`checkin-photos ${photos.length === 1 ? 'single-photo' : ''}`}>
      {photos.map((url, index) => (
        <a key={url} href={url} target="_blank" rel="noopener noreferrer">
          <img src={url} loading="lazy" alt={`${alt} · ${index + 1} / ${photos.length}`} />
        </a>
      ))}
    </div>
  );
}
