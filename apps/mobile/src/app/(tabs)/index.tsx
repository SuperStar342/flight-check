// B1 列表、B2 加载、B3 空、B4 失败、B5 过期、B6 无网络、B7 通知被拒、B8 抓取失败与暂停、B9 已结束；F13 数据源整体异常（F-11）；
// B1a 数据源停止（F-16）。
import { space, t } from '@flightcheck/design';
import { useQueryClient } from '@tanstack/react-query';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';
import { Banner } from '@/components/Banner';
import { Button } from '@/components/Button';
import { Chip } from '@/components/Chip';
import { MonitorCard } from '@/components/MonitorCard';
import { NavBar } from '@/components/NavBar';
import { Screen } from '@/components/Screen';
import { SkeletonCard } from '@/components/SkeletonCard';
import { StateBlock } from '@/components/StateBlock';
import { Txt } from '@/components/Txt';
import { errorNumber } from '@/lib/api';
import { cardProps } from '@/lib/cards';
import { absTime, dayOf, relDuration, relTime } from '@/lib/format';
import { failedEmpty, isOffline } from '@/lib/cache';
import { NotifyBanner } from '@/components/NotifyBanner';
import { prefs } from '@/lib/prefs';
import { isPriceStale, useMonitors } from '@/lib/monitors';
import { refetchFresh, useSkeletonLimit } from '@/lib/skeleton';

// B7: the user can close the reminder; it comes back after 7 days.
const B7_DISMISSED = 'b7.dismissedAt';
const B7_AGAIN_MS = 7 * 86_400_000;

export default function Monitors() {
  const router = useRouter();
  const client = useQueryClient();
  const { session, query } = useMonitors();
  // tab=ended: arriving from D17 after ending a monitor as booked (B9).
  const params = useLocalSearchParams<{ tab?: string }>();
  const [tab, setTab] = useState<'open' | 'ended'>(params.tab === 'ended' ? 'ended' : 'open');
  const [seenTab, setSeenTab] = useState(params.tab);
  if (params.tab !== seenTab) {
    setSeenTab(params.tab);
    if (params.tab === 'ended') setTab('ended');
  }
  const now = query.dataUpdatedAt;
  const header = (
    <NavBar kind="root" title={t('b.nav')} {...(query.data?.monitors.length ? { action: { icon: 'refresh', label: t('b5.banner.action'), onPress: () => void query.refetch() } } : {})} />
  );
  const offline = isOffline(query);
  // F-16: with no usable source nothing new can be monitored.
  const stopped = query.data?.source?.state === 'stopped';
  const add = <Button label={t(offline ? 'b.add.offline' : 'b.add')} icon="plus" disabled={offline || stopped} onPress={() => router.push('/create')} />;
  const failed = (session.isError && !query.data) || failedEmpty(query);
  const [hideB7, setHideB7] = useState(() => Date.now() - Number(prefs.get(B7_DISMISSED) ?? 0) < B7_AGAIN_MS);
  const slow = useSkeletonLimit(!failed && !query.data);

  if (failed || slow.overdue) {
    const retry = () => {
      slow.restart();
      void (session.isError || !session.data ? refetchFresh(client, ['session'], session.refetch) : refetchFresh(client, ['monitors'], query.refetch));
    };
    return (
      <Screen header={header} center bottomInset={false}>
        <StateBlock
          icon="warning"
          title={t('b4.title')}
          body={t('b4.body', { errorCode: errorNumber('HM', session.error ?? query.error) })}
          primary={{ label: t('b4.retry'), onPress: retry }}
        />
      </Screen>
    );
  }
  if (!query.data) {
    return (
      <Screen header={header} footer={add} bottomInset={false}>
        <View style={{ flexDirection: 'row', gap: space[3] }}>
          <Chip label={t('b.seg.active.loading')} selected />
          <Chip label={t('b.seg.ended.loading')} selected={false} />
        </View>
        <SkeletonCard />
        <SkeletonCard />
        <SkeletonCard />
        <Txt variant="caption" color="ink-500" align="center" role="status">
          {t('b.loading')}
        </Txt>
      </Screen>
    );
  }
  const { monitors, counts, source } = query.data;
  // B1a: cannot be closed; it replaces F13 and B5 until a source is connected again.
  const b1a =
    stopped && source.since ? (
      <Banner
        kind="warn"
        title={t('b1a.banner.title')}
        body={t('b1a.banner.body', { source: source.name || t('common.source.placeholder'), date: dayOf(source.since) })}
      />
    ) : null;
  if (monitors.length === 0) {
    if (b1a) {
      return (
        <Screen header={header} footer={add} bottomInset={false}>
          {b1a}
          <StateBlock icon="plane" title={t('b3.title')} body={t('c1c.body', { source: source.name || t('common.source.placeholder') })} />
        </Screen>
      );
    }
    return (
      <Screen header={header} footer={add} center bottomInset={false}>
        <StateBlock icon="plane" title={t('b3.title')} body={t('b3.body')} />
      </Screen>
    );
  }
  const shown = monitors.filter((m) => (tab === 'open' ? m.status !== 'ended' : m.status === 'ended'));
  const stale = monitors.filter((m) => m.status === 'active' && isPriceStale(m, now));
  const oldest = stale.reduce<number | null>((o, m) => Math.min(o ?? Infinity, Date.parse(m.price?.priceTime ?? '')), null);
  const b7 = hideB7 ? null : (
    <NotifyBanner
      title={t('b7.banner.title')}
      body={t('b7.banner.body')}
      onDismiss={() => {
        prefs.set(B7_DISMISSED, String(Date.now()));
        setHideB7(true);
      }}
    />
  );
  return (
    <Screen header={header} footer={add} bottomInset={false}>
      {offline ? <Banner kind="offline" title={t('common.offline.title')} body={t('b6.banner.body', { absTime: absTime(query.dataUpdatedAt) })} /> : null}
      {b7}
      {/* F-11: one banner for the whole source instead of B5's "missed schedule". */}
      {b1a}
      {source?.state === 'down' && source.since && !offline ? (
        <Banner kind="warn" title={t('f13.banner.title', { relDuration: relDuration(Date.parse(source.since), now) })} body={t('f13.banner.body')} />
      ) : null}
      {tab === 'open' && oldest !== null && !offline && source?.state !== 'down' && !stopped ? (
        <Banner
          kind="warn"
          title={t('b5.banner.title')}
          body={t('b5.banner.body', { relTime: relTime(oldest, now) })}
          actionLabel={t('b5.banner.action')}
          onAction={() => void query.refetch()}
        />
      ) : null}
      <View role="tablist" style={{ flexDirection: 'row', gap: space[3] }}>
        <Chip label={t('b.seg.active', { n: counts.open })} selected={tab === 'open'} onPress={() => setTab('open')} />
        <Chip label={t('b.seg.ended', { n: counts.ended })} selected={tab === 'ended'} onPress={() => setTab('ended')} />
      </View>
      {stopped && tab === 'open' && shown.length === 0 ? (
        <StateBlock
          icon="plane"
          title={t('b1a.empty.title')}
          body={t('b1a.empty.body')}
          {...(counts.ended ? { primary: { label: t('b1a.empty.action', { n: counts.ended }), onPress: () => setTab('ended') } } : {})}
        />
      ) : null}
      {shown.map((m) => (
        <MonitorCard key={m.id} {...cardProps(m, now, () => router.push({ pathname: '/monitor/[id]', params: { id: m.id } }), offline)} />
      ))}
    </Screen>
  );
}
