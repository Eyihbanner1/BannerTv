import { LinearGradient } from 'expo-linear-gradient';
import { StyleSheet } from 'react-native';
import { colors } from './theme';

/** Soft light behind the heading and first controls. Never owns a tap or scroll. */
export function PageGlow() {
  return (
    <LinearGradient
      pointerEvents="none"
      colors={['#251B38', colors.bg]}
      start={{ x: 0.5, y: 0 }}
      end={{ x: 0.5, y: 1 }}
      style={styles.light}
    />
  );
}

const styles = StyleSheet.create({
  light: { position: 'absolute', left: 0, right: 0, top: 0, height: 260 },
});
