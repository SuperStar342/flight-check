// D 组详情：D1 默认、D2 加载（超过 P-SKELETON 转 D6）、D3 历史为空、D4 过期、D5 抓取失败、D6 加载失败、D9 无报价、D11 已暂停、
// D12 已结束（汇总、再建、删除记录 MS-13）、D13 币种不一致、D18 结束确认。
// D7 无网络、D8 通知被拒、D19 改提醒条件。去预订：D14 选择去处、D15 价格已过期、D16 打不开、D17 订好了吗（M4-4）。
import { radius, space, t } from '@flightcheck/design';
import { DEFAULT_FETCH_PARAMS, formatPercent, priceDelta } from '@flightcheck/domain';
import { useQueryClient } from '@tanstack/react-query';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { View } from 'react-native';
import { Banner } from '@/components/Banner';
import { BookedSheet } from '@/components/BookedSheet';
import { BookingSheet, type BookingStep } from '@/components/BookingSheet';
import { Button } from '@/components/Button';
import { Chip } from '@/components/Chip';
import { ConditionSheet } from '@/components/ConditionSheet';
import { NotifyBanner } from '@/components/NotifyBanner';
import { FlightRow } from '@/components/FlightRow';
import { Group } from '@/components/Group';
import { ListRow } from '@/components/ListRow';
import { NavBar } from '@/components/NavBar';
import { PriceChart } from '@/components/PriceChart';
import { RouteLine } from '@/components/RouteLine';
import { Screen } from '@/components/Screen';
import { SkeletonCard } from '@/components/SkeletonCard';
import { SourceTag } from '@/components/SourceTag';
import { StateBlock } from '@/components/StateBlock';
import { Toast } from '@/components/Toast';
import { TrendBadge } from '@/components/TrendBadge';
import { Txt } from '@/components/Txt';
import { errorNumber } from '@/lib/api';
import { bookButton, bookingChoices, needsRefreshFirst, routeText } from '@/lib/booking';
import { failedEmpty, isOffline } from '@/lib/cache';
import { absTime, cabinName, conditionNote, dayOf, formatDay, price, relTime } from '@/lib/format';
import { draftStore } from '@/lib/draft';
import { copyText } from '@/lib/handoff';
import { deleteMonitor, isPriceStale, monitorAction, refreshMonitor, useMonitor, type MonitorDetail } from '@/lib/monitors';
import { refetchFresh, useSkeletonLimit } from '@/lib/skeleton';
import { useTheme } from '@/theme/theme';

const DAY = 86_400_000;
type Range = '7' | '30' | 'all';

function History({ detail, now }: { detail: MonitorDetail; now: number }) {
  const [range, setRange] = useState<Range>('all');
  const { monitor: m, history, stats } = detail;
  const points = history
    .map((h) => ({ t: Date.parse(h.priceTime), amount: h.amountMinor }))
    .filter((p) => range === 'all' || now - p.t <= Number(range) * DAY);
  const cur = m.query.currency;
  const label = (key: 'low' | 'mid' | 'high') => t(stats?.window === '30d' ? `d.stat.${key}30` : `d.stat.${key}`);
  return (
    <View style={{ gap: space[3] }}>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: space[2] }}>
        <Txt variant="heading">{t('d.hist.title')}</Txt>
        <Txt variant="caption" color="ink-500">
          {t('d.hist.unit', { currency: cur })}
        </Txt>
      </View>
      {history.length === 0 ? (
        <Txt color="ink-700">{t('d.hist.none')}</Txt>
      ) : history.length === 1 ? (
        <Txt color="ink-700">{t('d.hist.one')}</Txt>
      ) : (
        <>
          <View role="radiogroup" aria-label={t('d.hist.title')} style={{ flexDirection: 'row', gap: space[3] }}>
            {(['7', '30', 'all'] as const).map((r) => (
              <Chip key={r} label={t(`d.hist.${r}`)} selected={range === r} onPress={() => setRange(r)} />
            ))}
          </View>
          <PriceChart
            points={points}
            target={m.condition.type === 'target' ? m.condition.targetMinor : null}
            gapMs={DEFAULT_FETCH_PARAMS.intervalMs * 2}
            label={`${t('d.hist.title')}，${points.length} 个价格`}
          />
          <Txt variant="caption" color="ink-500">
            {t('d.hist.gap')}
          </Txt>
        </>
      )}
      {stats ? (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space[4] }}>
          {(
            [
              ['low', stats.low],
              ['mid', stats.median],
              ['high', stats.high],
            ] as const
          ).map(([k, v]) => (
            <View key={k} style={{ flexGrow: 1, minWidth: 90, gap: space[1] }}>
              <Txt variant="caption" color="ink-500">
                {label(k)}
              </Txt>
              <Txt variant="price-md">{price(Math.round(v), cur)}</Txt>
            </View>
          ))}
        </View>
      ) : null}
    </View>
  );
}

export default function MonitorScreen() {
  const router = useRouter();
  const client = useQueryClient();
  const { c } = useTheme();
  // ask=booked: back from a hand-off (J-04, D17). book=1: "去预订" from an alert (E7 → D14).
  const { id, ask, book } = useLocalSearchParams<{ id: string; ask?: string; book?: string }>();
  const { session, query } = useMonitor(id);
  const [confirmEnd, setConfirmEnd] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const [bookStep, setBookStep] = useState<BookingStep | null>(null);
  // Each request from the route params is acted on once.
  const [askDone, setAskDone] = useState(false);
  const [bookDone, setBookDone] = useState(false);
  const [toast, setToast] = useState<{ text: string; ok: boolean } | null>(null);
  const autoRefreshed = useRef(false);
  const autoCopied = useRef(false);
  const token = session.data?.token;
  const leave = () => (router.canGoBack() ? router.back() : router.replace('/'));
  const reload = () => {
    void client.invalidateQueries({ queryKey: ['monitor', id] });
    void client.invalidateQueries({ queryKey: ['monitors'] });
  };

  const refresh = async (mode: 'manual' | 'auto') => {
    if (!token) return;
    const r = await refreshMonitor(token, id, mode).catch(() => null);
    if (mode === 'auto') return;
    if (r?.kind === 'tooSoon') setNotice(t('refresh.tooSoon', { minutes: Math.max(1, Math.ceil((r.retryAt - Date.now()) / 60_000)) }));
    else if (r?.kind === 'fresh') setNotice(t('refresh.none'));
    else setNotice(null);
    setTimeout(reload, 4_000);
  };

  // F-09: opening the page refreshes once when the price is older than an hour.
  useEffect(() => {
    if (!query.data || autoRefreshed.current || query.data.monitor.status !== 'active') return;
    autoRefreshed.current = true;
    void refresh('auto');
  });

  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(null), 4_000);
    return () => clearTimeout(timer);
  }, [toast]);

  const copied = (ok: boolean) => setToast({ text: t(ok ? 'd.copied' : 'd.copy.failed'), ok });

  // J-01, F-08: no destination at all means copying the route; a live price older than an hour asks to refresh first (D15).
  const firstStep = (d: MonitorDetail, at: number): BookingStep | 'copy' => {
    const { source, others } = bookingChoices(d);
    if (!source && !others.length) return 'copy';
    return source && needsRefreshFirst(d.monitor, at) ? 'stale' : 'choose';
  };
  const startBooking = (d: MonitorDetail, at: number) => {
    const step = firstStep(d, at);
    if (step === 'copy') void copyText(routeText(d.monitor)).then(copied);
    else setBookStep(step);
  };

  // E7 "去预订" arrives with book=1; D17 arrives with ask=booked after a hand-off (J-04).
  const ready = query.data && !isOffline(query) && query.data.monitor.status !== 'ended' ? query.data : null;
  const requested = ready && book === '1' && !bookDone ? firstStep(ready, query.dataUpdatedAt) : null;
  const askOpen = ready !== null && ask === 'booked' && !askDone && ready.monitor.askBooked !== false;
  useEffect(() => {
    if (requested !== 'copy' || !ready || autoCopied.current) return;
    autoCopied.current = true;
    void copyText(routeText(ready.monitor)).then((ok) => {
      setBookDone(true);
      copied(ok);
    });
  });

  const act = async (action: 'pause' | 'resume' | 'end') => {
    if (!token) return;
    setBusy(true);
    try {
      await monitorAction(token, id, action);
      setConfirmEnd(false);
      reload();
    } finally {
      setBusy(false);
    }
  };

  const remove = async () => {
    if (!token) return;
    setBusy(true);
    try {
      await deleteMonitor(token, id);
      // Leave the cached detail alone: removing it while this screen animates out makes it fetch the deleted record again.
      leave();
      void client.invalidateQueries({ queryKey: ['monitors'] });
    } finally {
      setBusy(false);
    }
  };

  // M-07: watching again is a new monitor; start C1 from this one's route and condition.
  const again = (m: MonitorDetail['monitor']) => {
    const keepDates = m.endReason !== 'expired';
    draftStore.prefill({
      trip: m.query.returnDate ? 'round' : 'oneway',
      from: m.origin,
      to: m.destination,
      departDate: keepDates ? m.query.departDate : null,
      returnDate: keepDates ? m.query.returnDate : null,
      cabin: m.query.cabin,
      adults: m.query.adults,
      condition: m.condition.type,
      ...(m.condition.type === 'target' ? { target: String(m.condition.targetMinor / 100) } : {}),
      ...(m.condition.type === 'drop' ? { drop: String(m.condition.dropPercent) } : {}),
    });
    router.push('/create');
  };

  const failed = failedEmpty(query) || (session.isError && !query.data);
  const offline = isOffline(query);
  const slow = useSkeletonLimit(!failed && !query.data);

  const header = (
    <NavBar
      kind="back"
      title={query.data ? `${query.data.monitor.origin.city} → ${query.data.monitor.destination.city}` : ''}
      onLeave={leave}
      {...(query.data?.monitor.status === 'active' && !offline ? { action: { icon: 'refresh', label: t('b5.banner.action'), onPress: () => void refresh('manual') } } : {})}
    />
  );

  if (failed || slow.overdue) {
    const retry = () => {
      slow.restart();
      void (session.isError || !session.data ? refetchFresh(client, ['session'], session.refetch) : refetchFresh(client, ['monitor', id], query.refetch));
    };
    return (
      <Screen header={header} center>
        <StateBlock
          icon="warning"
          title={t('d6.title')}
          body={t('d6.body', { errorCode: errorNumber('DT', query.error ?? session.error) })}
          primary={{ label: t('common.retry'), onPress: retry }}
          secondary={{ label: t('d6.back'), onPress: () => router.replace('/') }}
        />
      </Screen>
    );
  }
  if (!query.data) {
    return (
      <Screen header={header}>
        <SkeletonCard />
        <SkeletonCard />
        <SkeletonCard />
      </Screen>
    );
  }

  const detail = query.data;
  const m = detail.monitor;
  const now = query.dataUpdatedAt;
  const cur = m.query.currency;
  const stale = isPriceStale(m, now);
  const failing = m.status === 'active' && m.health.state === 'failing';
  const noresult = m.health.state === 'noresult';
  const dim = m.status !== 'active' || failing;
  const delta = m.price ? priceDelta({ minor: m.price.amountMinor, currency: cur }, m.price.previousMinor === null ? null : { minor: m.price.previousMinor, currency: cur }) : null;
  const priceTime = m.price ? Date.parse(m.price.priceTime) : null;
  const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const offers = failing || noresult ? [] : (detail.offers?.list ?? []);
  const offset = (m.destination.utcOffsetMinutes - m.origin.utcOffsetMinutes) / 60;

  let banner = null;
  if (m.status === 'ended') {
    // M-07, F-14, U-02: say why it ended where the reason has its own words.
    const endedDay = m.endedAt ? dayOf(m.endedAt) : '';
    const endedNote =
      m.endReason === 'booked' && m.bookedPriceMinor
        ? t('card.note.booked', { price: price(m.bookedPriceMinor, cur) })
        : m.endReason === 'source'
          ? t('d12.banner.source', { source: m.source.name || t('common.source.placeholder'), date: endedDay })
          : m.endReason === 'merge'
            ? t('d12.banner.merge', { date: endedDay })
            : null;
    banner =
      m.endReason === 'expired' ? (
        <Banner kind="info" title={t('d12.banner.title')} body={t('d12.banner.body', { date: formatDay(m.query.departDate) })} />
      ) : (
        <Banner kind="info" title={t('d12.banner.ended')} {...(endedNote ? { body: endedNote } : {})} />
      );
  } else if (m.status === 'paused') {
    banner = <Banner kind="info" icon="pause" title={t('d11.banner.title')} body={t('d11.banner.body')} />;
  } else if (m.health.state === 'currency' && m.otherCurrency) {
    banner = (
      <Banner
        kind="warn"
        title={t('d13.banner.title')}
        body={t('d13.banner.body', { other: price(m.otherCurrency.amountMinor, m.otherCurrency.currency), currency: cur })}
      />
    );
  } else if (failing) {
    const minutes = m.health.nextCheckAt ? Math.max(1, Math.round((Date.parse(m.health.nextCheckAt) - now) / 60_000)) : 15;
    banner = (
      <Banner
        kind="danger"
        title={t('d5.banner.title', { n: m.health.failures })}
        body={t('d5.banner.body', { minutes })}
        actionLabel={t('d5.banner.action')}
        onAction={() => void refresh('manual')}
      />
    );
  } else if (stale && priceTime !== null) {
    banner = (
      <Banner
        kind="warn"
        title={t('b5.banner.title')}
        body={t('d4.banner.body', { relTime: relTime(priceTime, now) })}
        actionLabel={t('b5.banner.action')}
        onAction={() => void refresh('manual')}
      />
    );
  }

  // D1 bottom: book (D14/D15), or copy the route when there is nowhere to go (J-01); D9 offers only other platforms.
  const bookBtn = bookButton(detail, offline);
  const footer =
    m.status === 'ended' ? (
      toast ? <Toast icon={toast.ok ? 'check' : 'warning'} text={toast.text} /> : undefined
    ) : (
      <>
        {toast ? <Toast icon={toast.ok ? 'check' : 'warning'} text={toast.text} /> : null}
        <Button label={t(bookBtn.label)} external={bookBtn.external} disabled={offline} onPress={() => startBooking(detail, now)} />
      </>
    );

  return (
    <Screen header={header} gap={space[5]} {...(footer ? { footer } : {})}>
      {offline ? <Banner kind="offline" title={t('common.offline.title')} body={t('d7.banner.body', { absTime: absTime(query.dataUpdatedAt) })} /> : null}
      {m.status === 'active' ? <NotifyBanner title={t('d8.banner.body')} /> : null}
      {banner}
      {notice ? <Banner kind="info" title={notice} /> : null}
      <View style={{ gap: space[4], padding: space[5], borderRadius: radius.md, borderWidth: 1, borderColor: c['border-subtle'], backgroundColor: c['surface-200'] }}>
        <RouteLine from={{ code: m.query.origin, city: m.origin.city }} to={{ code: m.query.destination, city: m.destination.city }} dim={dim} />
        <Txt variant="caption" color="ink-700">
          {t('card.meta', { date: formatDay(m.query.departDate), cabin: cabinName(m.query.cabin), pax: t('c.pax.value', { n: m.query.adults }) })}
        </Txt>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: space[3] }}>
          {m.price && !noresult ? <TrendBadge delta={delta} /> : <Txt variant="caption" color="ink-500">{t(noresult ? 'card.status.noresult' : 'card.status.pending')}</Txt>}
          <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: space[2], marginLeft: 'auto' }}>
            {m.price && !noresult ? (
              <Txt variant="caption" color="ink-500">
                {t('common.perAdult')}
              </Txt>
            ) : null}
            <Txt variant="price-xl" color={dim || stale ? 'ink-500' : 'ink-900'}>
              {m.price && !noresult ? price(m.price.amountMinor, cur) : '--'}
            </Txt>
          </View>
        </View>
        {noresult ? (
          <Txt variant="caption" color="ink-700">
            {t('d9.cmp', { date: formatDay(m.query.departDate) })}
          </Txt>
        ) : failing && m.price ? (
          <Txt variant="caption" color="ink-700">
            {t('d5.cmp')}
          </Txt>
        ) : m.price?.previousMinor ? (
          <Txt variant="caption" color="ink-700">
            {`${t('d.cmp.prev', { absTime: m.price.previousTime ? absTime(Date.parse(m.price.previousTime)) : '', price: price(m.price.previousMinor, cur) })}${
              delta !== null && Math.abs(delta) >= 0.01 ? ` ${delta < 0 ? '↓' : '↑'}${formatPercent(delta)}` : ''
            }`}
          </Txt>
        ) : null}
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space[3] }}>
          <Txt variant="caption" color={stale || failing ? 'warn' : 'ink-500'} style={{ flex: 1 }}>
            {priceTime !== null ? t('d.time', { relTime: relTime(priceTime, now), absTime: absTime(priceTime), tz }) : ''}
          </Txt>
          <SourceTag name={m.source.name || t('common.source.placeholder')} />
        </View>
      </View>

      <History detail={detail} now={now} />

      {offers.length ? (
        <View style={{ gap: space[3] }}>
          <Txt variant="heading">{t('d.offers')}</Txt>
          <Txt variant="caption" color="ink-500">
            {offset === 0
              ? t('d.offers.tz.same')
              : t(offset > 0 ? 'd.offers.tz' : 'd.offers.tz.slow', { toCity: m.destination.city, fromCity: m.origin.city, hours: Math.abs(offset) })}
          </Txt>
          <Group>
            {offers.map((o) => {
              const leg = o.legs[0];
              if (!leg) return null;
              return (
                <FlightRow
                  key={`${leg.flightNumber}-${o.amountMinor}`}
                  airline={leg.airline}
                  flightNumber={leg.flightNumber}
                  from={leg.from}
                  to={leg.to}
                  depart={leg.departLocal.slice(11, 16)}
                  arrive={leg.arriveLocal.slice(-5)}
                  dayOffset={leg.dayOffset}
                  durationMinutes={leg.durationMinutes}
                  stops={leg.stops}
                  price={price(o.amountMinor, o.currency)}
                  belowMedian={detail.stats?.window === '30d' && o.amountMinor < detail.stats.median}
                  source={m.source.name || t('common.source.placeholder')}
                />
              );
            })}
          </Group>
        </View>
      ) : null}

      <View style={{ gap: space[3] }}>
        <Txt variant="heading">{t('d.manage')}</Txt>
        {detail.summary ? (
          <Txt color="ink-700">
            {detail.summary.alerts === null
              ? t('d12.summary.noAlerts', { days: detail.summary.days, n: detail.summary.checks })
              : t('d12.summary', { days: detail.summary.days, n: detail.summary.checks, m: detail.summary.alerts })}
          </Txt>
        ) : null}
        <Group>
          <ListRow
            icon="alert"
            title={t('d.manage.cond')}
            sub={conditionNote(m.condition, cur)}
            {...(m.status !== 'ended' && !offline ? { onPress: () => setEditing(true) } : {})}
          />
          <ListRow icon="calendar" title={t('d.manage.expiry')} value={formatDay(m.query.departDate)} sub={t('d.manage.expiry.sub', { city: m.origin.city })} />
        </Group>
        {m.status === 'active' ? <Button variant="secondary" icon="pause" label={t('d.manage.pause')} busy={busy} disabled={offline} onPress={() => void act('pause')} /> : null}
        {m.status === 'paused' ? <Button icon="refresh" label={t('d.manage.resume')} busy={busy} disabled={offline} onPress={() => void act('resume')} /> : null}
        {m.status !== 'ended' && !confirmEnd ? <Button variant="danger" label={t('d.manage.end')} disabled={offline} onPress={() => setConfirmEnd(true)} /> : null}
        {confirmEnd ? (
          <View style={{ gap: space[3], padding: space[4], borderRadius: radius.md, borderWidth: 1, borderColor: c.danger }}>
            <Txt variant="body-strong">{t('d18.title')}</Txt>
            <Txt color="ink-700">{t('d18.body')}</Txt>
            <Button variant="dangerFill" label={t('d.manage.end')} busy={busy} onPress={() => void act('end')} />
            <Button variant="ghost" label={t('common.cancel')} onPress={() => setConfirmEnd(false)} />
          </View>
        ) : null}
        {m.status === 'ended' ? <Button icon="plus" label={t('d12.again')} onPress={() => again(m)} /> : null}
        {m.status === 'ended' && !confirmDelete ? <Button variant="danger" label={t('d12.delete')} disabled={offline} onPress={() => setConfirmDelete(true)} /> : null}
        {confirmDelete ? (
          <View style={{ gap: space[3], padding: space[4], borderRadius: radius.md, borderWidth: 1, borderColor: c.danger }}>
            <Txt variant="body-strong">{t('d12.delete.title')}</Txt>
            <Txt color="ink-700">{t('d12.delete.body')}</Txt>
            <Button variant="dangerFill" label={t('d12.delete')} busy={busy} onPress={() => void remove()} />
            <Button variant="ghost" label={t('common.cancel')} onPress={() => setConfirmDelete(false)} />
          </View>
        ) : null}
      </View>
      <BookingSheet
        detail={detail}
        step={bookStep ?? (requested === 'copy' ? null : requested)}
        now={now}
        onClose={() => {
          setBookStep(null);
          setBookDone(true);
        }}
        onRefresh={() => {
          setBookStep(null);
          setBookDone(true);
          void refresh('manual');
        }}
        onCopied={copied}
      />
      <BookedSheet
        monitor={m}
        token={token}
        visible={askOpen}
        onClose={() => {
          setAskDone(true);
          reload();
        }}
        onBooked={() => {
          setAskDone(true);
          reload();
          router.replace({ pathname: '/', params: { tab: 'ended' } });
        }}
      />
      <ConditionSheet
        monitor={m}
        token={token}
        visible={editing}
        onClose={() => setEditing(false)}
        onSaved={() => {
          setEditing(false);
          setNotice(t('d19.saved'));
          reload();
        }}
      />
    </Screen>
  );
}
