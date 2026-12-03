// B1 列表、B2 加载、B3 空、B4 失败、B9 已结束。价格相关的 B5、B8 要等 M3 有价格后才会出现。
import { space, t } from '@flightcheck/design';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';
import { Button } from '@/components/Button';
import { Chip } from '@/components/Chip';
import { MonitorCard, type MonitorCardProps } from '@/components/MonitorCard';
import { NavBar } from '@/components/NavBar';
import { Screen } from '@/components/Screen';
import { SkeletonCard } from '@/components/SkeletonCard';
import { StateBlock } from '@/components/StateBlock';
import { Txt } from '@/components/Txt';
import { errorNumber } from '@/lib/api';
import { cabinName, conditionNote, formatDay, relTime } from '@/lib/format';
import { useMonitors, type Monitor } from '@/lib/monitors';

const ENDED_STATUS: Record<string, 'card.status.expired' | 'card.status.booked' | 'card.status.ended'> = {
  expired: 'card.status.expired',
  booked: 'card.status.booked',
};

function cardProps(m: Monitor, now: number): MonitorCardProps {
  const common = {
    from: { code: m.query.origin, city: m.origin.city },
    to: { code: m.query.destination, city: m.destination.city },
    meta: t('card.meta', { date: formatDay(m.query.departDate), cabin: cabinName(m.query.cabin), pax: t('c.pax.value', { n: m.query.adults }) }),
    price: null,
    source: t('common.source.placeholder'),
  };
  if (m.status === 'ended') {
    return {
      ...common,
      state: 'ended',
      status: t(ENDED_STATUS[m.endReason ?? ''] ?? 'card.status.ended'),
      time: t('card.time.expired', { date: formatDay(m.query.departDate) }),
    };
  }
  if (m.status === 'paused') {
    return { ...common, state: 'paused', status: t('card.status.paused'), time: '', note: t('card.note.paused') };
  }
  return {
    ...common,
    state: 'noresult',
    status: t('card.status.pending'),
    time: t('card.time.created', { relTime: relTime(Date.parse(m.createdAt), now) }),
    note: conditionNote(m.condition, m.query.currency),
  };
}

export default function Monitors() {
  const router = useRouter();
  const { session, query } = useMonitors();
  const [tab, setTab] = useState<'open' | 'ended'>('open');
  const now = query.dataUpdatedAt;
  const header = <NavBar kind="root" title={t('b.nav')} />;
  const add = <Button label={t('b.add')} icon="plus" onPress={() => router.push('/create')} />;

  if (session.isError || query.isError) {
    return (
      <Screen header={header} center bottomInset={false}>
        <StateBlock
          icon="warning"
          title={t('b4.title')}
          body={t('b4.body', { errorCode: errorNumber('HM', session.error ?? query.error) })}
          primary={{ label: t('b4.retry'), onPress: () => void (session.isError ? session.refetch() : query.refetch()) }}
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
  const { monitors, counts } = query.data;
  if (monitors.length === 0) {
    return (
      <Screen header={header} footer={add} center bottomInset={false}>
        <StateBlock icon="plane" title={t('b3.title')} body={t('b3.body')} />
      </Screen>
    );
  }
  const shown = monitors.filter((m) => (tab === 'open' ? m.status !== 'ended' : m.status === 'ended'));
  return (
    <Screen header={header} footer={add} bottomInset={false}>
      <View role="tablist" style={{ flexDirection: 'row', gap: space[3] }}>
        <Chip label={t('b.seg.active', { n: counts.open })} selected={tab === 'open'} onPress={() => setTab('open')} />
        <Chip label={t('b.seg.ended', { n: counts.ended })} selected={tab === 'ended'} onPress={() => setTab('ended')} />
      </View>
      {shown.map((m) => (
        <MonitorCard key={m.id} {...cardProps(m, now)} />
      ))}
    </Screen>
  );
}
