import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { AuthProvider } from './auth/AuthContext';
import RootNavigator from './navigation/RootNavigator';
import { C, MoodProvider, useMood } from './theme';

// Screens read colour tokens at render, so a mood change remounts the navigator.
// The navigator keeps its own state across the remount (see RootNavigator).
function Themed() {
  const { theme } = useMood();
  return (
    <>
      <StatusBar style={C.status} />
      <RootNavigator key={theme} />
    </>
  );
}

export default function App() {
  return (
    <SafeAreaProvider>
      <MoodProvider>
        <AuthProvider>
          <Themed />
        </AuthProvider>
      </MoodProvider>
    </SafeAreaProvider>
  );
}
