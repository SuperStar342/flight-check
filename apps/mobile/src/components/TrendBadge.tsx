import { radius, space, t } from '@flightcheck/design';
import { formatPercent, trendDirection } from '@flightcheck/domain';
import { View } from 'react-native';
import { useTheme } from '@/theme/theme';
import { Icon } from './Icon';
import { Txt } from './Txt';

export interface TrendBadgeProps {
  /** 相对上一次有效价格的比例，没有上一次价格传 null。 */
  delta: number | null;
}

export function trendText(delta: number | null): string {
  const dir = trendDirection(delta);
  const word = t(`trend.${dir}`);
  return dir === 'down' || dir === 'up' ? `${word} ${formatPercent(delta ?? 0)}` : word;
}

export function TrendBadge({ delta }: TrendBadgeProps) {
  const { c } = useTheme();
  const dir = trendDirection(delta);
  const tone = dir === 'new' ? 'flat' : dir;
  return (
    <View
      accessible
      aria-label={trendText(delta)}
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: space[2],
        minHeight: 26,
        paddingVertical: space[2],
        paddingHorizontal: space[3],
        borderRadius: radius.sm,
        backgroundColor: c[`signal-${tone}-tint`],
      }}
    >
      {dir === 'new' ? null : <Icon name={`trend-${dir}`} size={16} color={`signal-${tone}`} />}
      <Txt variant="caption" color={`signal-${tone}`}>
        {t(`trend.${dir}`)}
      </Txt>
      {dir === 'down' || dir === 'up' ? (
        <Txt variant="price-sm" color={`signal-${tone}`}>
          {formatPercent(delta ?? 0)}
        </Txt>
      ) : null}
    </View>
  );
}
