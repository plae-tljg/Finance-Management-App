import { SafeAreaView } from 'react-native-safe-area-context';
import { Platform } from 'react-native';
import { Redirect } from 'expo-router';
import { SqlTerminal } from '@/components/settings/SqlTerminal';

export default function SqlTerminalScreen() {
  if (Platform.OS === 'web') return <Redirect href="/settings" />;
  return (
    <SafeAreaView style={{ flex: 1 }}>
      <SqlTerminal />
    </SafeAreaView>
  );
}
