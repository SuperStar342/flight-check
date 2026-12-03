import { radius, shadows, space, t, type ColorToken, type IconName } from '@flightcheck/design';
import { View } from 'react-native';
import { useTheme } from '@/theme/theme';
import { Icon } from './Icon';
import { RouteLine, type Place } from './RouteLine';
import { SourceTag } from './SourceTag';
import { Touch } from './Touch';
import { TrendBadge, trendText } from './TrendBadge';
import { Txt } from './Txt';

export type MonitorState = 'ok' | 'stale' | 'noresult' | 'error' | 'paused' | 'ended';

export interface MonitorCardProps {
  state: MonitorState;
  from: Place;
  to: Place;
  meta: string;
  /** 已格式化的每位成人含税价；暂无报价传 null。 */
  price: string | null;
  /** 仅 ok、stale 使用。 */
  delta?: number | null;
  /** 其余状态的文字，例如「已到期」。 */
  status?: string;
  time: string;
  /** 朗读用，含绝对时间与时区。 */
  timeLabel?: string;
  source: string;
  note?: string;
  onPress?: () => void;
}

const STATUS_ICON: Record<'noresult' | 'error' | 'paused' | 'ended', IconName> = {
  noresult: 'search',
  error: 'warning',
  paused: 'pause',
  ended: 'check',
};

export function MonitorCard(props: MonitorCardProps) {
  const { state, from, to, meta, price, delta = null, status = '', time, timeLabel, source, note, onPress } = props;
  const { c } = useTheme();
  const priced = state === 'ok' || state === 'stale';
  const dim = state === 'paused' || state === 'ended';
  const late = state === 'stale' || state === 'error';
  const timeInk: ColorToken = late ? 'warn' : 'ink-500';
  const statusInk: ColorToken = state === 'error' ? 'warn' : 'ink-500';
  const label = [
    t('card.a11y.route', { from: from.city, to: to.city }),
    meta,
    price === null ? null : t('card.a11y.price', { price }),
    priced ? trendText(delta) : status,
    timeLabel ?? time,
    t('card.a11y.source', { source }),
    note,
  ];
  return (
    <Touch
      role="button"
      aria-label={label.filter(Boolean).join('，')}
      onPress={onPress}
      pressedStyle={{ borderColor: c['border-control'] }}
      style={{
        gap: space[4],
        padding: space[5],
        borderRadius: radius.md,
        borderWidth: 1,
        borderColor: c['border-subtle'],
        backgroundColor: c['surface-200'],
        boxShadow: shadows.sm,
      }}
    >
      <RouteLine from={from} to={to} dim={dim} />
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space[2] }}>
        <Icon name="calendar" size={16} color="ink-500" />
        <Txt variant="caption" color="ink-700" style={{ flex: 1 }}>
          {meta}
        </Txt>
      </View>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: space[3] }}>
        {priced ? (
          <TrendBadge delta={delta} />
        ) : (
          <View
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              gap: space[2],
              minHeight: 26,
              paddingVertical: space[2],
              paddingHorizontal: space[3],
              borderRadius: radius.sm,
              backgroundColor: c[state === 'error' ? 'warn-tint' : 'surface-300'],
            }}
          >
            <Icon name={STATUS_ICON[state as keyof typeof STATUS_ICON]} size={16} color={statusInk} />
            <Txt variant="caption" color={statusInk}>
              {status}
            </Txt>
          </View>
        )}
        <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: space[2], marginLeft: 'auto' }}>
          {price === null ? null : (
            <Txt variant="caption" color="ink-500">
              {t('common.perAdult')}
            </Txt>
          )}
          <Txt variant="price-xl" color={priced ? 'ink-900' : 'ink-500'} align="right">
            {price ?? '--'}
          </Txt>
        </View>
      </View>
      <View style={{ height: 1, backgroundColor: c['border-subtle'] }} />
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space[3] }}>
        <View style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: space[2] }}>
          <Icon name={late ? 'warning' : 'clock'} size={16} color={timeInk} />
          <Txt variant="caption" color={timeInk} style={{ flex: 1 }}>
            {time}
          </Txt>
        </View>
        <SourceTag name={source} />
      </View>
      {note ? (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: space[2] }}>
          <Icon name={dim ? 'info' : 'alert'} size={16} color="ink-500" />
          <Txt variant="caption" color="ink-700" style={{ flex: 1 }}>
            {note}
          </Txt>
        </View>
      ) : null}
    </Touch>
  );
}
