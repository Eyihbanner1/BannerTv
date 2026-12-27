import type { Profile } from '@bannertv/core';
import { profiles } from '@tv/data/profiles';
import { useSyncExternalStore } from 'react';
import { LinearGradient } from 'expo-linear-gradient';
import { StyleSheet, Text } from 'react-native';
import Svg, { Ellipse, Path } from 'react-native-svg';
import { colors, PROFILE_ART } from './theme';

export function Avatar({
  profile,
  size,
  round = false,
}: {
  profile: Pick<Profile, 'name' | 'colour'>;
  size: number;
  /** A circle, as on Home and in Settings, rather than the TV's rounded square. */
  round?: boolean;
}) {
  // Shared phones keep the active viewer’s initial visible in the small switcher.
  const { profiles: viewers } = useSyncExternalStore(profiles.subscribe, profiles.get);
  const [from, to] = PROFILE_ART[profile.colour % PROFILE_ART.length]!;
  return (
    <LinearGradient
      colors={[from, to]}
      start={{ x: 0, y: 0 }}
      end={{ x: 1, y: 1 }}
      style={[
        styles.circle,
        { width: size, height: size, borderRadius: round ? size / 2 : size / 4 },
      ]}
    >
      {round && (size > 36 || viewers.length > 1) ? (
        <Text style={{ fontSize: size * 0.46, color: colors.onPlay, fontWeight: '700' }}>
          {Array.from(profile.name)[0]?.toUpperCase()}
        </Text>
      ) : (
        <Svg accessible={false} width={size * 0.64} height={size * 0.64} viewBox="0 0 64 64">
          <Ellipse cx="14" cy="24" rx="4" ry="7" fill="#26183d" />
          <Ellipse cx="50" cy="24" rx="4" ry="7" fill="#26183d" />
          <Path
            d="M12 41 Q32 61 52 41"
            fill="none"
            stroke="#26183d"
            strokeWidth="4"
            strokeLinecap="round"
          />
        </Svg>
      )}
    </LinearGradient>
  );
}

const styles = StyleSheet.create({
  circle: {
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: colors.line,
  },
});
