import { ScreenNavigation } from '../ui/ScreenNavigation';
import { useLocalSearchParams } from 'expo-router';
import { useScreenName } from '../nav/use-screen';
import { CatalogScreen } from '../screens/CatalogScreen';

export default function Route() {
  useScreenName('browse');
  const { section } = useLocalSearchParams<{ section?: string }>();
  return (
    <>
      <CatalogScreen initialSection={section === 'upcoming' ? 'upcoming' : 'catalog'} />
      <ScreenNavigation />
    </>
  );
}
