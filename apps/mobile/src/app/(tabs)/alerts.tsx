// E1 提醒列表、E2 加载（超过 P-SKELETON 转 E4）、E3 空、E4 加载失败、E5 无网络、E6 通知被拒、E8 为什么没有再提醒。
// 筛选（G-07）的面板还没画，先不放入口。
import { radius, space, t } from '@flightcheck/design';
import { useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';
import { AlertItem } from '@/components/AlertItem';
import { Banner } from '@/components/Banner';
import { Icon } from '@/components/Icon';
import { NavBar } from '@/components/NavBar';
import { NotifyBanner } from '@/components/NotifyBanner';
import { Screen } from '@/components/Screen';
import { SkeletonCard } from '@/components/SkeletonCard';
import { StateBlock } from '@/components/StateBlock';
import { Touch } from '@/components/Touch';
import { Txt } from '@/components/Txt';
import { WhySheet } from '@/components/WhySheet';
import { alertItemProps, groupByDay } from '@/lib/alertItems';
import { useAlerts, type AlertView } from '@/lib/alerts';
import { errorNumber } from '@/lib/api';
import { failedEmpty, isOffline } from '@/lib/cache';
import { absTime } from '@/lib/format';
import { refetchFresh, useSkeletonLimit } from '@/lib/skeleton';
import { useTheme } from '@/theme/theme';

function MergedRow({ alert, onPress }: { alert: AlertView; onPress: () => void }) {
  const { c } = useTheme();
  const route = `${alert.route.origin.city} → ${alert.route.destination.city}`;
  return (
    <Touch
      role="button"
      aria-label={`${t('e.merged', { n: alert.suppressed })}，${t('e.merged.a11y', { n: alert.suppressed })}`}
      onPress={onPress}
      pressedStyle={{ borderColor: c['border-control'] }}
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: space[4],
        paddingVertical: space[3],
        paddingHorizontal: space[5],
        borderRadius: radius.md,
        borderWidth: 1,
        borderStyle: 'dashed',
        borderColor: c['border-subtle'],
      }}
    >
      <Icon name="history" color="ink-500" />
      <View style={{ flex: 1, minWidth: 0, gap: space[1] }}>
        <Txt variant="body-strong">{t('e.merged', { n: alert.suppressed })}</Txt>
        <Txt variant="caption" color="ink-500">
          {t('e.merged.sub', { route })}
        </Txt>
      </View>
      <Icon name="chevron-right" size={16} color="ink-500" />
    </Touch>
  );
}

export default function Alerts() {
  const router = useRouter();
  const client = useQueryClient();
  const { session, query } = useAlerts();
  const [why, setWhy] = useState<AlertView | null>(null);
  const header = <NavBar kind="root" title={t('e.nav')} />;
  const failed = failedEmpty(query) || (session.isError && !query.data);
  const slow = useSkeletonLimit(!failed && !query.data);

  if (failed || slow.overdue) {
    const retry = () => {
      slow.restart();
      void (session.isError || !session.data ? refetchFresh(client, ['session'], session.refetch) : refetchFresh(client, ['alerts'], query.refetch));
    };
    return (
      <Screen header={header} center bottomInset={false}>
        <StateBlock
          icon="warning"
          title={t('e4.title')}
          body={t('e4.body', { errorCode: errorNumber('AL', query.error ?? session.error) })}
          primary={{ label: t('common.retry'), onPress: retry }}
        />
      </Screen>
    );
  }
  if (!query.data) {
    return (
      <Screen header={header} bottomInset={false}>
        <SkeletonCard />
        <SkeletonCard />
        <SkeletonCard />
        <Txt variant="caption" color="ink-500" align="center" role="status">
          {t('e.loading')}
        </Txt>
      </Screen>
    );
  }

  const notify = <NotifyBanner title={t('e6.banner.title')} body={t('e6.banner.body')} />;
  const offline = isOffline(query) ? <Banner kind="offline" title={t('common.offline.title')} body={t('e5.banner.body', { absTime: absTime(query.dataUpdatedAt) })} /> : null;
  const open = (a: AlertView) => router.push({ pathname: '/alert/[id]', params: { id: a.id } });

  if (query.data.alerts.length === 0) {
    return (
      <Screen header={header} center bottomInset={false}>
        {offline}
        {notify}
        <StateBlock icon="alert" title={t('e3.title')} body={t('e3.body')} primary={{ label: t('e3.action'), onPress: () => router.navigate('/') }} />
      </Screen>
    );
  }

  return (
    <Screen header={header} bottomInset={false} gap={space[4]}>
      {offline}
      {notify}
      {groupByDay(query.data.alerts, query.dataUpdatedAt).map((g) => (
        <View key={g.label} style={{ gap: space[3] }}>
          <Txt variant="caption" color="ink-500" role="heading">
            {g.label}
          </Txt>
          {g.alerts.map((a) => (
            <View key={a.id} style={{ gap: space[2] }}>
              <AlertItem {...alertItemProps(a, () => open(a))} />
              {a.suppressed > 0 ? <MergedRow alert={a} onPress={() => setWhy(a)} /> : null}
            </View>
          ))}
        </View>
      ))}
      <WhySheet alert={why} onClose={() => setWhy(null)} />
    </Screen>
  );
}
