import { icons, radius, sizes, space, t, type IconName, type ThemeName } from '@flightcheck/design';
import { formatMoney, money } from '@flightcheck/domain';
import { useLocalSearchParams } from 'expo-router';
import { useState, type ReactNode } from 'react';
import { ScrollView, View } from 'react-native';
import { AlertItem } from '@/components/AlertItem';
import { Banner } from '@/components/Banner';
import { Button, type ButtonVariant } from '@/components/Button';
import { Chip } from '@/components/Chip';
import { ChoiceRow } from '@/components/ChoiceRow';
import { Field } from '@/components/Field';
import { FlightRow } from '@/components/FlightRow';
import { Group } from '@/components/Group';
import { Icon } from '@/components/Icon';
import { ListRow } from '@/components/ListRow';
import { MonitorCard } from '@/components/MonitorCard';
import { NavBar } from '@/components/NavBar';
import { SkeletonCard } from '@/components/SkeletonCard';
import { SourceTag } from '@/components/SourceTag';
import { StateBlock } from '@/components/StateBlock';
import { TabBar, TabItem } from '@/components/TabBar';
import { Toast } from '@/components/Toast';
import { Toggle } from '@/components/Toggle';
import { TrendBadge } from '@/components/TrendBadge';
import { Txt } from '@/components/Txt';
import { ThemeProvider, useTheme } from '@/theme/theme';

const noop = () => undefined;
const source = t('common.source.placeholder');
const cny = (n: number) => formatMoney(money(n, 'CNY'));
const PVG = { code: 'PVG', city: '上海浦东' };
const NRT = { code: 'NRT', city: '东京成田' };
const CAN = { code: 'CAN', city: '广州白云' };
const SIN = { code: 'SIN', city: '新加坡樟宜' };
const meta = '12/18 周五 · 经济舱 · 1 人';

function Section({ name, children }: { name: string; children: ReactNode }) {
  return (
    <View testID={`section-${name}`} style={{ gap: space[4] }}>
      <Txt variant="overline" color="ink-500" role="heading">
        {name}
      </Txt>
      {children}
    </View>
  );
}

const row = { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space[3] } as const;

function Gallery() {
  const { c, name } = useTheme();
  const [on, setOn] = useState(true);
  const [cond, setCond] = useState(0);
  const [choice, setChoice] = useState(0);
  const [price, setPrice] = useState('2,000');
  const variants: ButtonVariant[] = ['primary', 'secondary', 'ghost', 'danger', 'dangerFill'];
  return (
    <ScrollView
      testID={`gallery-${name}`}
      style={{ flex: 1, backgroundColor: c['surface-100'] }}
      contentContainerStyle={{ gap: space[8], paddingVertical: space[7], paddingHorizontal: sizes.gutter }}
    >
      <Section name="NavBar">
        <NavBar kind="root" title={t('b.nav')} action={{ icon: 'refresh', label: t('b5.banner.action'), onPress: noop }} />
        <NavBar kind="back" title="上海 → 东京" onLeave={noop} action={{ icon: 'share', label: '分享', onPress: noop }} />
        <NavBar kind="close" title={t('c.nav')} onLeave={noop} />
      </Section>
      <Section name="Button">
        {(['lg', 'md'] as const).map((size) => (
          <View key={size} style={row}>
            {variants.map((v) => (
              <Button key={v} variant={v} size={size} label="按钮" icon="plane" onPress={noop} />
            ))}
            <Button size={size} label="不可用" disabled />
          </View>
        ))}
        <Button label={t('d.book')} external onPress={noop} />
        <Button label={t('a6.sending')} icon="refresh" busy />
      </Section>
      <Section name="Chip">
        <View role="radiogroup" aria-label={t('c.when')} style={row}>
          {[t('c.cond.target'), t('c.cond.drop'), t('c.cond.any')].map((label, i) => (
            <Chip key={label} label={label} selected={cond === i} onPress={() => setCond(i)} />
          ))}
        </View>
      </Section>
      <Section name="Toggle">
        <View style={row}>
          <Toggle label={t('f7.cond')} value={on} onChange={setOn} />
          <Toggle label={t('f7.available')} value={false} onChange={noop} />
        </View>
      </Section>
      <Section name="Field">
        <Field label={t('c.target.label')} value={price} onChangeText={setPrice} unit="CNY" help={t('c.realert')} numeric keyboardType="number-pad" />
        <Field label={t('c2.field')} icon="search" placeholder="东京" />
        <Field label={t('a4.field')} icon="mail" value="lin@example" onChangeText={noop} error={t('a5.error')} />
      </Section>
      <Section name="ListRow">
        <Group>
          <ListRow icon="takeoff" title="上海浦东 PVG" sub={t('c.from')} onPress={noop} />
          <ListRow icon="landing" title="东京成田 NRT" sub={t('c.to')} onPress={noop} />
          <ListRow icon="calendar" title={t('c.date')} value="12/18 周五" onPress={noop} />
          <ListRow icon="source" title={source} sub="最近成功 3 分钟前 · 约每 6 小时查询一次" value={t('f12.ok')} />
        </Group>
        <Group label={t('f.theme')}>
          {[t('f.follow'), t('f.theme.light'), t('f.theme.dark')].map((title, i) => (
            <ChoiceRow key={title} title={title} selected={choice === i} onPress={() => setChoice(i)} />
          ))}
        </Group>
      </Section>
      <Section name="Banner">
        <Banner kind="info" title={t('d10.banner.title', { target: cny(2000) })} body={t('d10.banner.body', { absTime: '09:38' })} icon="alert" />
        <Banner kind="warn" title={t('b7.banner.title')} body={t('b7.banner.body')} icon="alert-off" actionLabel={t('common.openSettings')} onAction={noop} />
        <Banner kind="danger" title={t('c14.title')} body={t('c14.body', { errorCode: 'CR-503' })} actionLabel={t('common.retry')} onAction={noop} />
        <Banner kind="offline" title={t('common.offline.title')} body={t('b6.banner.body', { absTime: '今天 08:36 ' })} />
      </Section>
      <Section name="TrendBadge">
        <View style={row}>
          <TrendBadge delta={-0.124} />
          <TrendBadge delta={0.068} />
          <TrendBadge delta={0.004} />
          <TrendBadge delta={null} />
        </View>
      </Section>
      <Section name="SourceTag">
        <SourceTag name={source} />
      </Section>
      <Section name="MonitorCard">
        <MonitorCard
          state="ok"
          from={PVG}
          to={NRT}
          meta={meta}
          price={cny(2180)}
          delta={-0.124}
          time={t('card.time.live', { relTime: t('time.minutes', { n: 3 }) })}
          source={source}
          note={t('card.note.target', { target: cny(2000), gap: cny(180) })}
          onPress={noop}
        />
        <MonitorCard
          state="stale"
          from={CAN}
          to={SIN}
          meta="01/22 周五 · 经济舱 · 2 人"
          price={cny(3460)}
          delta={0.068}
          time={t('card.time.stale', { relTime: t('time.hours', { n: 10 }) })}
          source={source}
          note={t('card.note.stale')}
          onPress={noop}
        />
        <MonitorCard
          state="noresult"
          from={{ code: 'TFU', city: '成都天府' }}
          to={{ code: 'KIX', city: '大阪关西' }}
          meta="03/02 周二 · 经济舱 · 1 人"
          price={null}
          status={t('card.status.noresult')}
          time={t('card.time.noresult', { relTime: t('time.minutes', { n: 12 }) })}
          source={source}
          note={t('card.note.noresult')}
          onPress={noop}
        />
        <MonitorCard
          state="error"
          from={PVG}
          to={NRT}
          meta={meta}
          price={cny(2180)}
          status={t('card.status.error')}
          time={t('card.time.error', { relTime: t('time.hours', { n: 6 }) })}
          source={source}
          note={t('card.note.error', { n: 3, minutes: 15 })}
          onPress={noop}
        />
        <MonitorCard
          state="paused"
          from={CAN}
          to={SIN}
          meta="01/22 周五 · 经济舱 · 2 人"
          price={cny(3460)}
          status={t('card.status.paused')}
          time={t('card.time.paused', { absTime: '11/28 21:40' })}
          source={source}
          note={t('card.note.paused')}
          onPress={noop}
        />
        <MonitorCard
          state="ended"
          from={PVG}
          to={NRT}
          meta="11/21 周六 · 经济舱 · 1 人"
          price={cny(2240)}
          status={t('card.status.expired')}
          time={t('card.time.expired', { date: '11/21' })}
          source={source}
          note={t('card.note.endedLow', { price: cny(1960), date: '11/08' })}
          onPress={noop}
        />
      </Section>
      <Section name="FlightRow">
        <Group>
          <FlightRow airline="云岚航空" flightNumber="YUN-218" from="PVG" to="NRT" depart="10:45" arrive="14:20" durationMinutes={155} stops={0} price={cny(2180)} belowMedian source={source} />
          <FlightRow airline="栖木航空" flightNumber="QIMU-73" from="PVG" to="NRT" depart="22:10" arrive="06:35" dayOffset={1} durationMinutes={445} stops={1} price={cny(2410)} source={source} />
        </Group>
      </Section>
      <Section name="AlertItem">
        <AlertItem unread icon="alert" title={t('e.type.target')} from="PVG" to="NRT" body="12/18 周五 · 经济舱 · 目标 ¥2,000" price={cny(1980)} delta={-0.092} time="今天 09:38 · 北京时间" source={source} onPress={noop} />
        <AlertItem unread={false} icon="calendar" title={t('e.type.expiring', { date: '12/18' })} from="PVG" to="NRT" body="12/18 周五 · 经济舱" price={cny(2180)} time="昨天 08:00 · 北京时间" source={source} onPress={noop} />
      </Section>
      <Section name="StateBlock">
        <StateBlock icon="warning" title={t('b4.title')} body={t('b4.body', { errorCode: 'HM-503' })} primary={{ label: t('b4.retry'), onPress: noop }} secondary={{ label: t('d6.back'), onPress: noop }} />
      </Section>
      <Section name="SkeletonCard">
        <SkeletonCard />
      </Section>
      <Section name="Toast">
        <Toast text="已保存" />
        <Toast icon="warning" text={t('f9.toast')} actionLabel={t('common.retry')} onAction={noop} />
      </Section>
      <Section name="TabBar">
        {([0, 1, 2] as const).map((active) => (
          <TabBar key={active} bottomInset={0}>
            <TabItem icon="plane" label={t('tab.monitors')} isFocused={active === 0} onPress={noop} />
            <TabItem icon="alert" label={t('tab.alerts')} isFocused={active === 1} badge={active === 2 ? 120 : 2} onPress={noop} />
            <TabItem icon="settings" label={t('tab.settings')} isFocused={active === 2} onPress={noop} />
          </TabBar>
        ))}
      </Section>
      <Section name="Icon">
        <View style={{ ...row, padding: space[5], borderRadius: radius.lg, backgroundColor: c['surface-200'] }}>
          {(Object.keys(icons) as IconName[]).map((n) => (
            <Icon key={n} name={n} size={24} label={n} />
          ))}
        </View>
      </Section>
    </ScrollView>
  );
}

export default function GalleryRoute() {
  const { theme } = useLocalSearchParams<{ theme?: string }>();
  const force: ThemeName | undefined = theme === 'dark' || theme === 'light' ? theme : undefined;
  return (
    <ThemeProvider force={force}>
      <Gallery />
    </ThemeProvider>
  );
}
