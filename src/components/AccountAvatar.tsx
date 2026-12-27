import { useMemo, useState } from 'react';
import { Avatar, Style } from '@dicebear/core';
import jonnaKids from '@dicebear/styles/jonna-kids.json';
const style = new Style(jonnaKids);
export function AccountAvatar({
  seed,
  image,
  className = '',
}: {
  seed: string;
  image?: string | null;
  className?: string;
}) {
  const fallback = useMemo(() => new Avatar(style, { seed, size: 128 }).toDataUri(), [seed]);
  const [failed, setFailed] = useState<string>();
  const source = image && failed !== image ? image : fallback;
  return (
    <img
      className={`account-avatar ${className}`}
      src={source}
      alt=""
      width="36"
      height="36"
      referrerPolicy="no-referrer"
      onError={() => {
        if (image) setFailed(image);
      }}
    />
  );
}
