import { t } from '@flightcheck/design';
import { useRouter } from 'expo-router';
import { ChoiceRow } from '@/components/ChoiceRow';
import { Group } from '@/components/Group';
import { NavBar } from '@/components/NavBar';
import { Screen } from '@/components/Screen';
import { useTheme, type ThemeMode } from '@/theme/theme';

export default function Appearance() {
  const router = useRouter();
  const { mode, setMode } = useTheme();
  const options: { value: ThemeMode; title: string }[] = [
    { value: 'system', title: t('f.follow') },
    { value: 'light', title: t('f.theme.light') },
    { value: 'dark', title: t('f.theme.dark') },
  ];
  return (
    <Screen header={<NavBar kind="back" title={t('f.theme')} onLeave={() => (router.canGoBack() ? router.back() : router.replace('/settings'))} />}>
      <Group label={t('f.theme')}>
        {options.map((o) => (
          <ChoiceRow key={o.value} title={o.title} selected={mode === o.value} onPress={() => setMode(o.value)} />
        ))}
      </Group>
    </Screen>
  );
}
