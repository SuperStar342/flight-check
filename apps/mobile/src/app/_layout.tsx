import { focusManager, QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Stack } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import * as SystemUI from 'expo-system-ui';
import { useEffect, useState } from 'react';
import { AppState, Platform } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { AlertsBridge } from '@/components/AlertsBridge';
import { BookingReturn } from '@/components/BookingReturn';
import { UpgradeGate } from '@/components/UpgradeGate';
import { ApiError } from '@/lib/api';
import { OnboardingProvider, useOnboarding } from '@/lib/onboarding';
import { showGallery } from '@/lib/flags';
import { useAppFonts } from '@/theme/fonts';
import { ThemeProvider, useTheme } from '@/theme/theme';

void SplashScreen.preventAutoHideAsync();

function Routes() {
  const { name, c } = useTheme();
  const { done } = useOnboarding();
  useEffect(() => {
    void SystemUI.setBackgroundColorAsync(c['surface-100']);
  }, [c]);
  return (
    <>
      <StatusBar style={name === 'dark' ? 'light' : 'dark'} />
      <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: c['surface-100'] } }}>
        <Stack.Protected guard={done} redirectTo="/onboarding">
          <Stack.Screen name="(tabs)" />
          <Stack.Screen name="appearance" options={{ presentation: 'card' }} />
          <Stack.Screen name="create" options={{ presentation: 'card' }} />
          <Stack.Screen name="airport" options={{ presentation: 'card' }} />
          <Stack.Screen name="date" options={{ presentation: 'card' }} />
          <Stack.Screen name="created/[id]" options={{ presentation: 'card', gestureEnabled: false }} />
          <Stack.Screen name="monitor/[id]" options={{ presentation: 'card' }} />
          <Stack.Screen name="alert/[id]" options={{ presentation: 'card' }} />
          <Stack.Screen name="notifications" options={{ presentation: 'card' }} />
        </Stack.Protected>
        <Stack.Protected guard={!done} redirectTo="/">
          <Stack.Screen name="onboarding/index" />
          <Stack.Screen name="onboarding/source" />
          <Stack.Screen name="onboarding/notify" />
        </Stack.Protected>
        <Stack.Screen name="privacy" options={{ presentation: 'modal' }} />
        <Stack.Protected guard={showGallery}>
          <Stack.Screen name="gallery" />
        </Stack.Protected>
      </Stack>
      {done ? <AlertsBridge /> : null}
      {done ? <BookingReturn /> : null}
      <UpgradeGate ask={done} />
    </>
  );
}

// React Query asks again when the app comes back to the front (alerts, permission changed in system settings).
function useAppFocus() {
  useEffect(() => {
    if (Platform.OS === 'web') return;
    const sub = AppState.addEventListener('change', (state) => focusManager.setFocused(state === 'active'));
    return () => sub.remove();
  }, []);
}

export default function RootLayout() {
  const ready = useAppFonts();
  // V-03: an outdated app does not retry; A10 is already up.
  const [client] = useState(
    () => new QueryClient({ defaultOptions: { queries: { retry: (n, error) => !(error instanceof ApiError && error.status === 426) && n < 3 } } }),
  );
  useAppFocus();
  useEffect(() => {
    if (ready) void SplashScreen.hideAsync();
  }, [ready]);
  if (!ready) return null;
  return (
    <SafeAreaProvider>
      <QueryClientProvider client={client}>
        <ThemeProvider>
          <OnboardingProvider>
            <Routes />
          </OnboardingProvider>
        </ThemeProvider>
      </QueryClientProvider>
    </SafeAreaProvider>
  );
}
