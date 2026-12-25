import { loadAsync } from 'expo-font';
import medium from '../../assets/fonts/Urbanist_500Medium.ttf';
import semibold from '../../assets/fonts/Urbanist_600SemiBold.ttf';
import bold from '../../assets/fonts/Urbanist_700Bold.ttf';
import heavy from '../../assets/fonts/Urbanist_800ExtraBold.ttf';
import { font } from './theme';

// Expo's native font plugin does not run on web. Bundle the very same files
// for the browser preview without delaying launch on a failed font request.
void loadAsync([
  {
    fontFamily: font,
    fontDefinitions: [
      { path: medium, weight: 500 },
      { path: semibold, weight: 600 },
      { path: bold, weight: 700 },
      { path: heavy, weight: 800 },
    ],
  },
]).catch(() => undefined);
