// C10 首次查询中。第一次价格要等 M3 的抓价调度；在那之前停在这里，可以先去列表。
import { t } from '@flightcheck/design';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { ActivityIndicator, View } from 'react-native';
import { Button } from '@/components/Button';
import { NavBar } from '@/components/NavBar';
import { Screen } from '@/components/Screen';
import { Txt } from '@/components/Txt';
import { formatDay } from '@/lib/format';
import { useMonitors } from '@/lib/monitors';
import { useTheme } from '@/theme/theme';

export default function Created() {
  const router = useRouter();
  const { c } = useTheme();
  const { id } = useLocalSearchParams<{ id: string }>();
  const { query } = useMonitors();
  const monitor = query.data?.monitors.find((m) => m.id === id);
  const route = monitor ? `${monitor.origin.city} → ${monitor.destination.city}` : '';
  return (
    <Screen
      header={<NavBar kind="close" title={t('c.nav')} onLeave={() => router.replace('/')} />}
      footer={<Button variant="secondary" label={t('c10.leave')} onPress={() => router.replace('/')} />}
      center
    >
      <View role="status" style={{ alignItems: 'center', gap: 16 }}>
        <ActivityIndicator color={c['brand-primary']} size="large" />
        <Txt variant="heading" align="center">
          {t('c10.title')}
        </Txt>
        {monitor ? (
          <Txt color="ink-700" align="center">
            {t('c10.body', { route, date: formatDay(monitor.query.departDate) })}
          </Txt>
        ) : null}
      </View>
    </Screen>
  );
}
