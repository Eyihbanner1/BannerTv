import { type Profile, PROFILE_COLOURS } from '@bannertv/core';
import styles from './Avatar.module.css';

const COLOURS: ReadonlyArray<readonly [string, string]> = [
  ['#c4afff', '#9160ff'],
  ['#8deedb', '#2bbeb5'],
  ['#ffd5a1', '#ff956b'],
  ['#ffe68f', '#f9b753'],
  ['#9cd7ff', '#678dff'],
  ['#ffc0db', '#f868aa'],
];

/** A profile colour as a background, for avatars and the colour choice. */
export function avatarArt(colour: number): string {
  const [from, to] = COLOURS[colour % PROFILE_COLOURS]!;
  return `linear-gradient(135deg, ${from}, ${to})`;
}

interface AvatarProps {
  profile: Pick<Profile, 'name' | 'colour'>;
  size: 'small' | 'large' | 'corner';
}

/** A profile's picture: a smile in the profile colour. */
export function Avatar({ profile, size }: AvatarProps) {
  return (
    <span
      className={`${styles.avatar} ${styles[size]}`}
      style={{ backgroundImage: avatarArt(profile.colour) }}
      aria-hidden="true"
    >
      {size === 'large' ? (
        <span className={styles.face} />
      ) : (
        Array.from(profile.name)[0]?.toUpperCase()
      )}
    </span>
  );
}
