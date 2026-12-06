// E7 提醒详情：提醒时的价格与现在的价格；现价不同时说明是否仍满足条件（A-11、F-08）。
// 打开即算已读（A-10，多设备同步）。去预订（D14）在 M4-4 做。
import { radius, space, t } from '@flightcheck/design';
import { priceDelta } from '@flightcheck/domain';
import { useQueryClient } from '@tanstack/react-query';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useRef } from 'react';
import { View } from 'react-native';
import { AlertItem } from '@/components/AlertItem';
import { Banner } from '@/components/Banner';
import { Button } from '@/components/Button';
import { NavBar } from '@/components/NavBar';
import { Screen } from '@/components/Screen';
import { SkeletonCard } from '@/components/SkeletonCard';
import { SourceTag } from '@/components/SourceTag';
import { StateBlock } from '@/components/StateBlock';
import { TrendBadge } from '@/components/TrendBadge';
import { Txt } from '@/components/Txt';
import { alertItemProps } from '@/lib/alertItems';
import { bookButton } from '@/lib/booking';
import { alertPrice, markRead, useAlerts, type AlertView } from '@/lib/alerts';
import { isOffline } from '@/lib/cache';
import { dropPrice } from '@/lib/condition';
import { absTime, price, relTime } from '@/lib/format';
import { useMonitor, type Monitor } from '@/lib/monitors';
import { useTheme } from '@/theme/theme';

/** Which e7.banner text fits: is the current price still within the alert's condition? */
function bannerKind(a: AlertView, m: Monitor, now: number): 'above' | 'below' | 'other' | 'neutral' {
  if (a.condition.type === 'target' && a.condition.targetMinor !== null) return now > a.condition.targetMinor ? 'above' : 'below';
  if (a.condition.type === 'drop' && a.condition.dropPercent !== null && m.startPriceMinor !== null) {
    return now <= dropPrice(m.startPriceMinor, a.condition.dropPercent) ? 'below' : 'other';
  }
  return 'neutral';
}

export default function AlertDetail() {
  const router = useRouter();
  const client = useQueryClient();
  const { c } = useTheme();
  const { id } = useLocalSearchParams<{ id: string }>();
  const { session, query } = useAlerts();
  const alert = query.data?.alerts.find((a) => a.id === id);
  const monitor = useMonitor(alert?.monitorId ?? '');
  const marked = useRef(false);
  const token = session.data?.token;
  const leave = () => (router.canGoBack() ? router.back() : router.replace('/alerts'));

  useEffect(() => {
    if (!alert || !token || alert.readAt !== null || alert.status === 'held' || marked.current) return;
    marked.current = true;
    markRead(token, alert.id)
      .then(() => client.invalidateQueries({ queryKey: ['alerts'] }))
      .catch(() => {
        marked.current = false;
      });
  }, [alert, token, client]);

  const header = <NavBar kind="back" title={t('e7.nav')} onLeave={leave} />;
  if (!alert) {
    if (query.data || query.isError) {
      return (
        <Screen header={header} center>
          <StateBlock icon="alert-off" title={t('e7.nav')} body={t('e7.missing')} primary={{ label: t('common.back'), onPress: leave }} />
        </Screen>
      );
    }
    return (
      <Screen header={header}>
        <SkeletonCard />
      </Screen>
    );
  }

  const cur = alert.currency ?? 'CNY';
  const then = alertPrice(alert);
  const detail = monitor.query.data;
  const m = detail?.monitor;
  const nowPrice = m?.price && m.health.state !== 'noresult' ? m.price : null;
  const changed = then !== null && nowPrice !== null && nowPrice.amountMinor !== then && alert.type === 'price';
  const kind = changed && m && nowPrice ? bannerKind(alert, m, nowPrice.amountMinor) : null;
  const priceTime = nowPrice ? Date.parse(nowPrice.priceTime) : null;
  const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;

  return (
    <Screen
      header={header}
      gap={space[5]}
      footer={
        <>
          {/* E7 → D14: booking starts on the route's detail, where the destinations and the freshness check live. */}
          {monitor.query.data && monitor.query.data.monitor.status !== 'ended' && (alert.type === 'price' || alert.type === 'available') ? (
            <Button
              label={t(bookButton(monitor.query.data, isOffline(monitor.query)).label)}
              external={bookButton(monitor.query.data, isOffline(monitor.query)).external}
              disabled={isOffline(monitor.query)}
              onPress={() => router.push({ pathname: '/monitor/[id]', params: { id: alert.monitorId, book: '1' } })}
            />
          ) : null}
          {alert.type === 'source' && alert.merged >= 2 ? (
            // F-15: several monitors ended together; they are all in B9.
            <Button variant="secondary" label={t('b1a.empty.action', { n: alert.merged })} onPress={() => router.push({ pathname: '/', params: { tab: 'ended' } })} />
          ) : (
            <Button variant="secondary" label={t('e7.detail')} onPress={() => router.push({ pathname: '/monitor/[id]', params: { id: alert.monitorId } })} />
          )}
        </>
      }
    >
      {isOffline(monitor.query) ? <Banner kind="offline" title={t('common.offline.title')} body={t('d7.banner.body', { absTime: absTime(monitor.query.dataUpdatedAt) })} /> : null}
      {kind && then !== null && nowPrice ? (
        <Banner
          kind={kind === 'below' || kind === 'neutral' ? 'info' : 'warn'}
          title={t('e7.banner.title')}
          body={t(`e7.banner.${kind}`, { old: price(then, cur), now: price(nowPrice.amountMinor, cur) })}
        />
      ) : null}
      <AlertItem {...alertItemProps(alert)} />
      {then !== null ? (
        <View style={{ gap: space[3] }}>
          <Txt variant="heading">{t('e7.now')}</Txt>
          {monitor.query.isError && !detail ? (
            <Banner kind="warn" title={t('e7.loadFailed')} actionLabel={t('common.retry')} onAction={() => void monitor.query.refetch()} />
          ) : !detail ? (
            <SkeletonCard />
          ) : nowPrice ? (
            <View style={{ gap: space[3], padding: space[5], borderRadius: radius.md, borderWidth: 1, borderColor: c['border-subtle'], backgroundColor: c['surface-200'] }}>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: space[3] }}>
                <TrendBadge delta={priceDelta({ minor: nowPrice.amountMinor, currency: cur }, { minor: then, currency: cur })} />
                <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: space[2], marginLeft: 'auto' }}>
                  <Txt variant="caption" color="ink-500">
                    {t('common.perAdult')}
                  </Txt>
                  <Txt variant="price-xl">{price(nowPrice.amountMinor, cur)}</Txt>
                </View>
              </View>
              <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space[3] }}>
                <Txt variant="caption" color="ink-500" style={{ flex: 1 }}>
                  {priceTime !== null ? t('d.time', { relTime: relTime(priceTime, monitor.query.dataUpdatedAt), absTime: absTime(priceTime), tz }) : ''}
                </Txt>
                <SourceTag name={m?.source.name || t('common.source.placeholder')} />
              </View>
            </View>
          ) : (
            <Txt color="ink-700">{t('card.status.noresult')}</Txt>
          )}
        </View>
      ) : null}
    </Screen>
  );
}
