import Inter400 from '@expo-google-fonts/inter/400Regular/Inter_400Regular.ttf';
import Inter500 from '@expo-google-fonts/inter/500Medium/Inter_500Medium.ttf';
import Inter600 from '@expo-google-fonts/inter/600SemiBold/Inter_600SemiBold.ttf';
import Inter700 from '@expo-google-fonts/inter/700Bold/Inter_700Bold.ttf';
import Mono500 from '@expo-google-fonts/jetbrains-mono/500Medium/JetBrainsMono_500Medium.ttf';
import Mono600 from '@expo-google-fonts/jetbrains-mono/600SemiBold/JetBrainsMono_600SemiBold.ttf';
import { useFonts } from 'expo-font';

// 字体加载失败时照常进入 App，用系统字体显示。
export function useAppFonts(): boolean {
  const [loaded, error] = useFonts([
    {
      fontFamily: 'Inter',
      fontDefinitions: [
        { path: Inter400, weight: 400 },
        { path: Inter500, weight: 500 },
        { path: Inter600, weight: 600 },
        { path: Inter700, weight: 700 },
      ],
    },
    {
      fontFamily: 'JetBrains Mono',
      fontDefinitions: [
        { path: Mono500, weight: 500 },
        { path: Mono600, weight: 600 },
      ],
    },
  ]);
  return loaded || error !== null;
}
