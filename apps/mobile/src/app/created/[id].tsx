// C10 首次查询中 → C15 已开始（拿到第一次价格）/ C11 暂无报价；C16 成功但通知被拒。
// C15 显示了第一次价格，就告诉服务端，已经达标的那条提醒不再推送（A-12）。
import { space, t } from '@flightcheck/design';
import { DEFAULT_FETCH_PARAMS } from '@flightcheck/domain';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useRef } from 'react';
import { ActivityIndicator, View } from 'react-native';
import { NotifyBanner } from '@/components/NotifyBanner';
import { api } from '@/lib/api';
import { Banner } from '@/components/Banner';
import { Button } from '@/components/Button';
import { MonitorCard } from '@/components/MonitorCard';
import { NavBar } from '@/components/NavBar';
import { Screen } from '@/components/Screen';
import { StateBlock } from '@/components/StateBlock';
import { Txt } from '@/components/Txt';
import { cardProps } from '@/lib/cards';
import { draftStore } from '@/lib/draft';
import { formatDay } from '@/lib/format';
import { useMonitors } from '@/lib/monitors';
import { useTheme } from '@/theme/theme';

export default function Created() {
  const router = useRouter();
  const { c } = useTheme();
  const { id } = useLocalSearchParams<{ id: string }>();
  // C10 asks every 3 s until the first price or "no offers" is in; C15 and C11 then stay put.
  const { session, query } = useMonitors({
    ms: 3_000,
    until: (list) => {
      const m = list.monitors.find((x) => x.id === id);
      return m !== undefined && (m.price !== null || m.health.state === 'noresult');
    },
  });
  const monitor = query.data?.monitors.find((m) => m.id === id);
  const route = monitor ? `${monitor.origin.city} → ${monitor.destination.city}` : '';
  const toList = () => router.replace('/');
  const seen = useRef(false);
  const token = session.data?.token;
  const priced = monitor?.price !== undefined && monitor.price !== null;
  useEffect(() => {
    if (!priced || !token || seen.current) return;
    seen.current = true;
    api(`/v1/monitors/${encodeURIComponent(id)}/first-seen`, { method: 'POST', token, body: {} }).catch(() => {
      seen.current = false;
    });
  }, [priced, token, id]);

  if (monitor?.price) {
    const cond = monitor.condition;
    const reached = cond.type === 'target' && monitor.price.amountMinor <= cond.targetMinor; // A-12
    return (
      <Screen
        header={<NavBar kind="close" title={t('c15.nav')} onLeave={toList} />}
        footer={
          <>
            <Button label={t('c15.view')} onPress={() => router.replace({ pathname: '/monitor/[id]', params: { id: monitor.id } })} />
            <Button variant="secondary" label={t('c15.again')} onPress={() => router.replace('/create')} />
          </>
        }
      >
        <View style={{ gap: space[3] }}>
          <Txt variant="display-md">{t('c15.title')}</Txt>
          <Txt color="ink-700">{t('c15.body', { interval: `${DEFAULT_FETCH_PARAMS.intervalMs / 3_600_000} 小时` })}</Txt>
        </View>
        <NotifyBanner title={t('c16.banner.title')} body={t('c16.banner.body')} />
        {reached ? <Banner kind="info" icon="alert" title={t('c15.reached')} /> : null}
        <MonitorCard {...cardProps(monitor, query.dataUpdatedAt, () => router.replace({ pathname: '/monitor/[id]', params: { id: monitor.id } }))} />
      </Screen>
    );
  }

  if (monitor?.health.state === 'noresult') {
    return (
      <Screen header={<NavBar kind="close" title={t('c.nav')} onLeave={toList} />} center>
        <StateBlock
          icon="search"
          title={t('c11.title')}
          body={t('c11.body', { source: monitor.source.name, date: formatDay(monitor.query.departDate), route })}
          primary={{ label: t('c11.keep'), onPress: toList }}
          secondary={{
            label: t('c11.change'),
            onPress: () => {
              draftStore.prefill({ from: monitor.origin, to: monitor.destination, cabin: monitor.query.cabin, adults: monitor.query.adults });
              router.replace('/create');
            },
          }}
        />
      </Screen>
    );
  }

  return (
    <Screen header={<NavBar kind="close" title={t('c.nav')} onLeave={toList} />} footer={<Button variant="secondary" label={t('c10.leave')} onPress={toList} />} center>
      <View role="status" style={{ alignItems: 'center', gap: space[4] }}>
        <ActivityIndicator color={c['brand-primary']} size="large" />
        <Txt variant="heading" align="center">
          {t('c10.title')}
        </Txt>
        {monitor ? (
          <Txt color="ink-700" align="center">
            {t('c10.body', { route, date: formatDay(monitor.query.departDate) })}
          </Txt>
        ) : null}
        {monitor && monitor.health.failures > 0 ? (
          <Txt variant="caption" color="warn" align="center">
            {t('c10.failed')}
          </Txt>
        ) : null}
      </View>
    </Screen>
  );
}
