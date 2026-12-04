// F1 设置、F6 通知被拒。登录（F2、A4）、币种（F10）、时间显示（F11）、数据来源（F12）在 M5 做。
import { space, t } from '@flightcheck/design';
import Constants from 'expo-constants';
import { useRouter } from 'expo-router';
import { Group } from '@/components/Group';
import { ListRow } from '@/components/ListRow';
import { NavBar } from '@/components/NavBar';
import { NotifyBanner } from '@/components/NotifyBanner';
import { Screen } from '@/components/Screen';
import { Txt } from '@/components/Txt';
import { useNotifyStatus } from '@/lib/alerts';
import { useTheme } from '@/theme/theme';

export default function Settings() {
  const router = useRouter();
  const { mode } = useTheme();
  const status = useNotifyStatus();
  const theme = mode === 'system' ? t('f.follow') : t(`f.theme.${mode}`);
  const notify = status === 'granted' ? t('f.notify.on') : status === 'denied' || status === 'undetermined' ? t('f.notify.off') : undefined;
  return (
    <Screen header={<NavBar kind="root" title={t('f.nav')} />} gap={space[5]} bottomInset={false}>
      <NotifyBanner title={t('f6.banner.body')} />
      <Group>
        <ListRow icon="alert" title={t('f.notify')} {...(notify ? { value: notify } : {})} onPress={() => router.push('/notifications')} />
        <ListRow icon="overnight" title={t('f.theme')} value={theme} onPress={() => router.push('/appearance')} />
        <ListRow icon="eye" title={t('privacy.nav')} onPress={() => router.push('/privacy')} />
      </Group>
      <Txt variant="caption" color="ink-500" align="center">
        {t('f.version', { version: Constants.expoConfig?.version ?? '' })}
      </Txt>
    </Screen>
  );
}
