import { space, t } from '@flightcheck/design';
import { View } from 'react-native';
import { useTheme } from '@/theme/theme';
import { Icon } from './Icon';
import { SourceTag } from './SourceTag';
import { Txt } from './Txt';

export interface FlightRowProps {
  airline: string;
  flightNumber: string;
  from: string;
  to: string;
  /** 当地时间。 */
  depart: string;
  arrive: string;
  dayOffset?: number;
  durationMinutes: number;
  stops: number;
  price: string;
  belowMedian?: boolean;
  source: string;
}

export function FlightRow(p: FlightRowProps) {
  const { c } = useTheme();
  const stopText = p.stops === 0 ? t('d.direct') : t('d.stops', { n: p.stops });
  const duration = `${Math.floor(p.durationMinutes / 60)}h ${String(p.durationMinutes % 60).padStart(2, '0')}m`;
  return (
    <View style={{ gap: space[4], padding: space[5], backgroundColor: c['surface-200'] }}>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space[3] }}>
        <Txt variant="body-strong">{p.airline}</Txt>
        <Txt variant="price-sm" color="ink-500">
          {p.flightNumber}
        </Txt>
      </View>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space[4] }}>
        <View style={{ gap: space[1] }}>
          <Txt variant="price-md">{p.depart}</Txt>
          <Txt variant="price-sm" color="ink-500">
            {p.from}
          </Txt>
        </View>
        <View style={{ flex: 1, minWidth: 0, alignItems: 'center', gap: space[1] }}>
          <Txt variant="price-sm" color="ink-500">
            {duration}
          </Txt>
          <View style={{ alignSelf: 'stretch', height: 1, backgroundColor: c['border-control'] }} />
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: space[2] }}>
            <Icon name={p.stops === 0 ? 'direct' : 'stopover'} size={16} color="ink-500" />
            <Txt variant="caption" color="ink-500" style={{ flexShrink: 1 }}>
              {stopText}
            </Txt>
          </View>
        </View>
        <View style={{ alignItems: 'flex-end', gap: space[1] }}>
          <View style={{ flexDirection: 'row', gap: space[1] }}>
            <Txt variant="price-md">{p.arrive}</Txt>
            {p.dayOffset ? (
              <Txt variant="price-sm" color="ink-700">
                {`+${p.dayOffset}`}
              </Txt>
            ) : null}
          </View>
          <Txt variant="price-sm" color="ink-500">
            {p.to}
          </Txt>
        </View>
      </View>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space[3] }}>
        <SourceTag name={p.source} />
        <View style={{ marginLeft: 'auto', alignItems: 'flex-end', gap: space[1] }}>
          <Txt variant="price-lg" align="right">
            {p.price}
          </Txt>
          {p.belowMedian ? (
            <Txt variant="caption" color="ink-700" align="right">
              {t('d.offers.low')}
            </Txt>
          ) : null}
        </View>
      </View>
    </View>
  );
}
