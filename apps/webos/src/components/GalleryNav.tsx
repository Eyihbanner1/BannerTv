import { useTranslation } from 'react-i18next';
import wordmark from '../../../../brand/logo/bannertv-lockup-horizontal.svg';
import { openSection, type Section } from '../app/router';
import { useVisibleSections } from '../app/sections';
import { activeProfile } from '../data/profiles';
import { Avatar } from './Avatar';
import { Clock } from './Clock';
import { Pressable } from './Pressable';
import { RailIcon } from './RailIcon';
import styles from './Rail.module.css';

// Full-screen Home galleries are focus boundaries. Their rail belongs inside
// the dialog so a remote never targets the underlying screen.
export function GalleryNav({ current, close }: { current: Section; close: () => void }) {
  const sections = useVisibleSections();
  const profile = activeProfile();
  const { t } = useTranslation();
  return (
    <nav aria-label={t('rail.label')} className={styles.rail}>
      <img src={wordmark} className={styles.logo} alt="BannerTV" />
      {profile && (
        <div className={styles.corner} aria-hidden="true">
          <Clock />
          <Avatar profile={profile} size="corner" />
        </div>
      )}
      <div className={styles.sections} data-compact={sections.length <= 5 || undefined}>
        {sections.map((item) => (
          <Pressable
            key={item}
            focusKey={'gallery-nav-' + item}
            label={t(`rail.${item}`)}
            className={item === current ? [styles.item, styles.active].join(' ') : styles.item}
            focusedClassName={styles.focused}
            onPress={() => {
              close();
              if (item !== 'home') openSection(item);
            }}
          >
            <RailIcon section={item} />
          </Pressable>
        ))}
      </div>
    </nav>
  );
}
