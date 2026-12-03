import { space, t } from '@flightcheck/design';
import Constants from 'expo-constants';
import { useRouter } from 'expo-router';
import { Group } from '@/components/Group';
import { ListRow } from '@/components/ListRow';
import { NavBar } from '@/components/NavBar';
import { Screen } from '@/components/Screen';
import { Txt } from '@/components/Txt';
import { useTheme } from '@/theme/theme';

export default function Settings() {
  const router = useRouter();
  const { mode } = useTheme();
  const theme = mode === 'system' ? t('f.follow') : t(`f.theme.${mode}`);
  return (
    <Screen header={<NavBar kind="root" title={t('f.nav')} />} gap={space[5]} bottomInset={false}>
      <Group>
        <ListRow icon="overnight" title={t('f.theme')} value={theme} onPress={() => router.push('/appearance')} />
        <ListRow icon="eye" title={t('privacy.nav')} onPress={() => router.push('/privacy')} />
      </Group>
      <Txt variant="caption" color="ink-500" align="center">
        {t('f.version', { version: Constants.expoConfig?.version ?? '' })}
      </Txt>
    </Screen>
  );
}
