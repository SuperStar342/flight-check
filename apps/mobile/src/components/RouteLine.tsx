import { space } from '@flightcheck/design';
import { View } from 'react-native';
import { useTheme } from '@/theme/theme';
import { Icon } from './Icon';
import { Txt } from './Txt';

export interface Place {
  readonly code: string;
  readonly city: string;
}

export function RouteLine({ from, to, dim = false }: { from: Place; to: Place; dim?: boolean }) {
  const { c } = useTheme();
  const ink = dim ? 'ink-700' : 'ink-900';
  const line = <View style={{ flex: 1, minWidth: 8, height: 1, backgroundColor: c['border-control'] }} />;
  return (
    <View style={{ gap: space[1] }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space[4] }}>
        <Txt variant="price-lg" color={ink}>
          {from.code}
        </Txt>
        <View style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: space[2] }}>
          {line}
          <Icon name="plane" size={16} color={dim ? 'ink-500' : 'brand-primary'} />
          {line}
        </View>
        <Txt variant="price-lg" color={ink}>
          {to.code}
        </Txt>
      </View>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: space[4] }}>
        <Txt variant="caption" color="ink-500" style={{ flexShrink: 1 }}>
          {from.city}
        </Txt>
        <Txt variant="caption" color="ink-500" align="right" style={{ flexShrink: 1 }}>
          {to.city}
        </Txt>
      </View>
    </View>
  );
}
