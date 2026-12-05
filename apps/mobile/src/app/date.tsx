// C7 选择日期：按出发地当地日历，最早明天，最远 P-ADVANCE（M-04、T-06）。
// C7a 选返程时把出发到返程画成一段区间（G-01）。
import { radius, sizes, space, t } from '@flightcheck/design';
import { DEFAULT_MONITOR_PARAMS, departWindow } from '@flightcheck/domain';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';
import { Button } from '@/components/Button';
import { Icon } from '@/components/Icon';
import { NavBar } from '@/components/NavBar';
import { Screen } from '@/components/Screen';
import { Touch } from '@/components/Touch';
import { Txt } from '@/components/Txt';
import { draftStore, useDraft } from '@/lib/draft';
import { formatDay, formatMonth } from '@/lib/format';
import { useTheme } from '@/theme/theme';

const WEEK = ['一', '二', '三', '四', '五', '六', '日'];

function monthDays(month: string): (string | null)[] {
  const [y, m] = month.split('-').map(Number);
  const first = new Date(Date.UTC(y ?? 2000, (m ?? 1) - 1, 1));
  const lead = (first.getUTCDay() + 6) % 7; // Monday first
  const count = new Date(Date.UTC(y ?? 2000, m ?? 1, 0)).getUTCDate();
  const cells: (string | null)[] = Array.from({ length: lead }, () => null);
  for (let d = 1; d <= count; d++) cells.push(`${month}-${String(d).padStart(2, '0')}`);
  while (cells.length % 7) cells.push(null);
  return cells;
}

const shiftMonth = (month: string, n: number) =>
  new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)) - 1 + n, 1)).toISOString().slice(0, 7);

export default function DatePicker() {
  const router = useRouter();
  const { c } = useTheme();
  const { field } = useLocalSearchParams<{ field?: string }>();
  const isReturn = field === 'return';
  const draft = useDraft();
  const tz = draft.from?.timeZone ?? Intl.DateTimeFormat().resolvedOptions().timeZone;
  const [openedAt] = useState(() => Date.now());
  const window = departWindow(openedAt, tz);
  const earliest = isReturn && draft.departDate ? draft.departDate : window.earliest;
  const initial = (isReturn ? draft.returnDate : draft.departDate) ?? null;
  const [picked, setPicked] = useState<string | null>(initial && initial >= earliest && initial <= window.latest ? initial : null);
  const [month, setMonth] = useState((picked ?? earliest).slice(0, 7));
  const leave = () => (router.canGoBack() ? router.back() : router.replace('/create'));
  // C7a: the departure is already chosen, so the picker shows departure to return as one range.
  const depart = isReturn ? draft.departDate : null;
  const range = depart && picked ? { from: depart, to: picked } : null;

  const confirm = () => {
    if (!picked) return;
    if (isReturn) draftStore.update({ returnDate: picked });
    else draftStore.update({ departDate: picked, ...(draft.returnDate && draft.returnDate < picked ? { returnDate: null } : {}) });
    leave();
  };

  const canPrev = month > earliest.slice(0, 7);
  const canNext = month < window.latest.slice(0, 7);
  const nav = (label: string, icon: 'chevron-left' | 'chevron-right', enabled: boolean, n: number) => (
    <Touch
      role="button"
      aria-label={label}
      aria-disabled={!enabled}
      disabled={!enabled}
      onPress={() => setMonth(shiftMonth(month, n))}
      style={{ minWidth: sizes.touchMin, minHeight: sizes.touchMin, alignItems: 'center', justifyContent: 'center', borderRadius: radius.full }}
    >
      <Icon name={icon} color={enabled ? 'ink-900' : 'ink-500'} />
    </Touch>
  );

  return (
    <Screen
      header={<NavBar kind="back" title={t(isReturn ? 'c7.nav.return' : 'c7.nav')} onLeave={leave} />}
      footer={
        <Button
          label={range ? t('c7a.confirm', { date: formatDay(range.from), returnDate: formatDay(range.to) }) : picked ? t('c7.confirm', { date: formatDay(picked) }) : t('c.pick')}
          disabled={!picked}
          onPress={confirm}
        />
      }
    >
      <Txt variant="caption" color="ink-700" aria-live="polite">
        {range
          ? t('c7a.range', { date: formatDay(range.from), returnDate: formatDay(range.to) })
          : t('c7.note', { city: draft.from?.city ?? tz, days: DEFAULT_MONITOR_PARAMS.advanceMaxDays })}
      </Txt>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
        {nav(t('c7.prev'), 'chevron-left', canPrev, -1)}
        <Txt variant="heading">{formatMonth(month)}</Txt>
        {nav(t('c7.next'), 'chevron-right', canNext, 1)}
      </View>
      {/* 320 宽的屏幕上，留 6 的边距才能让 7 列都不小于 44 的触控尺寸。 */}
      <View role="grid" style={{ gap: space[1], marginHorizontal: -(sizes.gutter - 6) }}>
        <View style={{ flexDirection: 'row' }}>
          {WEEK.map((w) => (
            <Txt key={w} variant="caption" color="ink-500" align="center" style={{ flex: 1 }}>
              {w}
            </Txt>
          ))}
        </View>
        {Array.from({ length: monthDays(month).length / 7 }, (_, row) => (
          <View key={row} role="row" style={{ flexDirection: 'row' }}>
            {monthDays(month)
              .slice(row * 7, row * 7 + 7)
              .map((date, i) => {
                if (!date) return <View key={`e${i}`} style={{ flex: 1 }} />;
                const enabled = date >= earliest && date <= window.latest;
                const selected = date === picked;
                const end = selected || date === depart; // both ends of the range are filled
                const inside = range !== null && date > range.from && date < range.to;
                return (
                  <Touch
                    key={date}
                    role="button"
                    aria-label={formatDay(date)}
                    aria-selected={selected}
                    aria-disabled={!enabled}
                    disabled={!enabled}
                    onPress={() => setPicked(date)}
                    style={{
                      flex: 1,
                      minHeight: sizes.touchMin,
                      alignItems: 'center',
                      justifyContent: 'center',
                      borderRadius: radius.md,
                      backgroundColor: end ? c['brand-primary'] : inside ? c['brand-tint'] : undefined,
                    }}
                  >
                    <Txt color={end ? 'ink-inverse' : inside ? 'brand-primary' : enabled ? 'ink-900' : 'ink-500'}>
                      {Number(date.slice(8))}
                    </Txt>
                  </Touch>
                );
              })}
          </View>
        ))}
      </View>
    </Screen>
  );
}
