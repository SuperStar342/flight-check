import { radius, space, t, type IconName } from '@flightcheck/design';
import { View } from 'react-native';
import { useTheme } from '@/theme/theme';
import { Icon } from './Icon';
import { SourceTag } from './SourceTag';
import { Touch } from './Touch';
import { TrendBadge, trendText } from './TrendBadge';
import { Txt } from './Txt';

export interface AlertItemProps {
  unread: boolean;
  icon: IconName;
  title: string;
  /** Left out when the alert is about several routes at once (F-15). */
  from?: string;
  to?: string;
  body: string;
  /** 提醒时的价格；到期、连续失败这类提醒没有价格。 */
  price?: string;
  /** 不显示徽标时省略。 */
  delta?: number | null;
  time: string;
  source: string;
  onPress?: () => void;
}

export function AlertItem({ unread, icon, title, from, to, body, price, delta, time, source, onPress }: AlertItemProps) {
  const { c } = useTheme();
  const label = [
    unread ? t('e.unread') : null,
    title,
    from && to ? t('card.a11y.route', { from, to }) : null,
    body,
    price,
    delta === undefined ? null : trendText(delta),
    time,
    t('card.a11y.source', { source }),
  ];
  return (
    <Touch
      role={onPress ? 'button' : 'group'}
      aria-label={label.filter(Boolean).join('，')}
      onPress={onPress}
      disabled={!onPress}
      pressedStyle={{ borderColor: c['border-control'] }}
      style={{
        flexDirection: 'row',
        gap: space[4],
        paddingVertical: space[4],
        paddingHorizontal: space[5],
        borderRadius: radius.md,
        borderWidth: 1,
        borderColor: c[unread ? 'brand-tint' : 'border-subtle'],
        backgroundColor: c[unread ? 'brand-tint' : 'surface-200'],
      }}
    >
      <Icon name={icon} size={24} color={unread ? 'brand-primary' : 'ink-500'} />
      <View style={{ flex: 1, minWidth: 0, gap: space[2] }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: space[3] }}>
          <Txt variant="body-strong" style={{ flex: 1 }}>
            {title}
          </Txt>
          {unread ? (
            <View style={{ paddingHorizontal: space[3], paddingVertical: space[1], borderRadius: radius.full, backgroundColor: c['brand-primary'] }}>
              <Txt variant="caption" color="ink-inverse">
                {t('e.unread')}
              </Txt>
            </View>
          ) : null}
        </View>
        {from && to ? <Txt variant="price-md">{`${from} → ${to}`}</Txt> : null}
        <Txt variant="caption" color="ink-700">
          {body}
        </Txt>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: space[3] }}>
          {delta === undefined ? null : <TrendBadge delta={delta} />}
          {price ? (
            <Txt variant="price-lg" align="right" style={{ marginLeft: 'auto' }}>
              {price}
            </Txt>
          ) : null}
        </View>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space[3] }}>
          <Txt variant="caption" color="ink-500" style={{ flex: 1 }}>
            {time}
          </Txt>
          <SourceTag name={source} />
        </View>
      </View>
    </Touch>
  );
}
